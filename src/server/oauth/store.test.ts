// The OAuth store against a real SQL engine: Node's built-in SQLite (the engine D1 runs) behind a tiny D1-shaped
// wrapper. Covers code single use and expiry, refresh rotation and reuse detection (the whole family is revoked),
// audience binding, scope, admin checks and the portal's tenant-scoped list and revoke.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";

// The store imports "@/server/..." like the rest of the app; map that alias to src/ for plain Node.
register(
  "data:text/javascript," +
    encodeURIComponent(`
const SRC = ${JSON.stringify(new URL("../../", import.meta.url).href)};
export async function resolve(spec, ctx, next) {
  if (spec.startsWith("@/")) return next(SRC + spec.slice(2) + ".ts", ctx);
  return next(spec, ctx);
}`),
  import.meta.url,
);

type Store = typeof import("./store.ts");
type Core = typeof import("./core.ts");
let S: Store;
let C: Core;

/** D1's API over node:sqlite. */
function fakeD1() {
  S.forgetTablesForTests();
  const sqlite = new DatabaseSync(":memory:");
  const prep = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => prep(sql, a),
    first: async <T>() => (sqlite.prepare(sql).get(...(args as never[])) ?? null) as T | null,
    all: async <T>() => ({ results: sqlite.prepare(sql).all(...(args as never[])) as T[], success: true }),
    run: async () => {
      const r = sqlite.prepare(sql).run(...(args as never[]));
      return { results: [], success: true, meta: { changes: Number(r.changes) } };
    },
  });
  const db = {
    prepare: (sql: string) => prep(sql),
    batch: async (stmts: ReturnType<typeof prep>[]) => {
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  sqlite.exec(`
    CREATE TABLE orgs (id TEXT PRIMARY KEY, partner_id TEXT, name TEXT);
    CREATE TABLE memberships (id TEXT PRIMARY KEY, user_id TEXT, role TEXT, org_id TEXT, partner_id TEXT);
    INSERT INTO orgs VALUES ('o_direct', NULL, 'Bayfield Veterinary'), ('o_client', 'p_a', 'Kittredge Freight');
    INSERT INTO memberships VALUES ('m1', 'u_admin', 'partner_admin', NULL, 'p_a'), ('m2', 'u_vet', 'org_admin', 'o_direct', NULL),
      ('m3', 'u_clientadmin', 'org_admin', 'o_client', NULL), ('m4', 'u_learner', 'learner', 'o_client', NULL);
  `);
  return { db: db as never, sqlite };
}

const RESOURCE = "https://dryruncyber.com/mcp";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

before(async () => {
  S = await import("./store.ts");
  C = await import("./core.ts");
});

async function setup(opts: { owner?: { kind: "partner" | "org"; id: string }; userId?: string; hideNames?: boolean } = {}) {
  const { db, sqlite } = fakeD1();
  const reg = await S.registerClient(db, { client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }, null);
  assert.ok(reg.ok);
  const client = reg.client;
  const verifier = "v".repeat(43) + "_A1";
  const challenge = await C.s256(verifier);
  const { grantId, code } = await S.createGrant(db, {
    client,
    owner: opts.owner ?? { kind: "partner", id: "p_a" },
    userId: opts.userId ?? "u_admin",
    email: "admin@copperline-qa.example",
    scopes: ["read"],
    resource: RESOURCE,
    hideNames: opts.hideNames ?? false,
    redirectUri: REDIRECT,
    codeChallenge: challenge,
  });
  return { db, sqlite, client, grantId, code, verifier, challenge };
}

test("codes are stored hashed and are single use", async () => {
  const { db, sqlite, code } = await setup();
  const raw = sqlite.prepare("SELECT code_hash FROM oauth_codes").all() as { code_hash: string }[];
  assert.equal(raw.length, 1);
  assert.notEqual(raw[0].code_hash, code);
  assert.equal(raw[0].code_hash, await C.hashCredential(code));
  const first = await S.redeemCode(db, code);
  assert.ok(first.ok);
  const second = await S.redeemCode(db, code);
  assert.deepEqual(second, { ok: false, reason: "reused" });
});

test("a reused code revokes the grant and the tokens it produced", async () => {
  const { db, code, grantId } = await setup();
  assert.ok((await S.redeemCode(db, code)).ok);
  const t = await S.issueTokens(db, grantId, ["read"]);
  assert.ok(await S.authenticateAccessToken(db, t.access, RESOURCE));
  await S.redeemCode(db, code);
  assert.equal(await S.authenticateAccessToken(db, t.access, RESOURCE), null);
  assert.equal((await S.spendRefresh(db, t.refresh)).ok, false);
});

test("expired codes are refused (and still spent)", async () => {
  const { db, sqlite, code } = await setup();
  sqlite.prepare("UPDATE oauth_codes SET expires_at = ?").run(Date.now() - 1);
  assert.deepEqual(await S.redeemCode(db, code), { ok: false, reason: "expired" });
  assert.deepEqual(await S.redeemCode(db, code), { ok: false, reason: "reused" });
  assert.deepEqual(await S.redeemCode(db, "drc_ac_" + "x".repeat(43)), { ok: false, reason: "unknown" });
  assert.deepEqual(await S.redeemCode(db, "not-a-code"), { ok: false, reason: "unknown" });
});

test("refresh rotation: each refresh token works once and yields a new pair", async () => {
  const { db, grantId } = await setup();
  const t1 = await S.issueTokens(db, grantId, ["read"]);
  const s1 = await S.spendRefresh(db, t1.refresh);
  assert.ok(s1.ok && s1.grantId === grantId);
  const t2 = await S.issueTokens(db, grantId, ["read"]);
  assert.notEqual(t2.refresh, t1.refresh);
  assert.ok(await S.authenticateAccessToken(db, t2.access, RESOURCE));
  assert.ok((await S.spendRefresh(db, t2.refresh)).ok);
});

test("refresh reuse detection revokes the whole family", async () => {
  const { db, grantId, sqlite } = await setup();
  const t1 = await S.issueTokens(db, grantId, ["read"]);
  assert.ok((await S.spendRefresh(db, t1.refresh)).ok);
  const t2 = await S.issueTokens(db, grantId, ["read"]);
  // An attacker (or a confused client) presents the old refresh token again.
  assert.deepEqual(await S.spendRefresh(db, t1.refresh), { ok: false, reason: "reused" });
  assert.equal(await S.authenticateAccessToken(db, t2.access, RESOURCE), null, "newest access token dead");
  assert.equal(await S.authenticateAccessToken(db, t1.access, RESOURCE), null);
  assert.deepEqual(await S.spendRefresh(db, t2.refresh), { ok: false, reason: "revoked" }, "newest refresh token dead");
  const g = sqlite.prepare("SELECT revoked_at, revoked_reason FROM oauth_grants WHERE id = ?").get(grantId) as { revoked_at: number; revoked_reason: string };
  assert.ok(g.revoked_at);
  assert.equal(g.revoked_reason, "refresh token reused");
});

test("expired refresh tokens are refused", async () => {
  const { db, grantId, sqlite } = await setup();
  const t = await S.issueTokens(db, grantId, ["read"]);
  sqlite.prepare("UPDATE oauth_tokens SET expires_at = ? WHERE kind = 'refresh'").run(Date.now() - 1);
  assert.deepEqual(await S.spendRefresh(db, t.refresh), { ok: false, reason: "expired" });
});

test("audience: an access token only works for the resource it was issued for", async () => {
  const { db, grantId } = await setup();
  const t = await S.issueTokens(db, grantId, ["read"]);
  assert.ok(await S.authenticateAccessToken(db, t.access, RESOURCE));
  assert.equal(await S.authenticateAccessToken(db, t.access, "https://dryruncyber.com/api/v1"), null);
  assert.equal(await S.authenticateAccessToken(db, t.access, "https://staging.dryruncyber.com/mcp"), null);
  // A refresh token is never accepted as an access token.
  assert.equal(await S.authenticateAccessToken(db, t.refresh, RESOURCE), null);
});

test("access tokens expire and carry the granted scope, owner, hide-names setting and who connected it", async () => {
  const { db, grantId, sqlite } = await setup({ hideNames: true });
  const t = await S.issueTokens(db, grantId, ["read"]);
  const k = await S.authenticateAccessToken(db, t.access, RESOURCE);
  assert.ok(k);
  assert.deepEqual(k.scopes, ["read"]);
  assert.deepEqual(k.owner, { kind: "partner", id: "p_a" });
  assert.equal(k.hideNames, true);
  assert.match(k.pseudonymSalt ?? "", /^[0-9a-f]{64}$/);
  assert.equal(k.via?.clientName, "Claude");
  assert.equal(k.via?.email, "admin@copperline-qa.example");
  sqlite.prepare("UPDATE oauth_tokens SET expires_at = ? WHERE kind = 'access'").run(Date.now() - 1);
  assert.equal(await S.authenticateAccessToken(db, t.access, RESOURCE), null);
});

test("the person must still be an admin of the workspace", async () => {
  const { db, grantId, sqlite } = await setup();
  const t = await S.issueTokens(db, grantId, ["read"]);
  assert.ok(await S.authenticateAccessToken(db, t.access, RESOURCE));
  sqlite.exec("DELETE FROM memberships WHERE id = 'm1'");
  assert.equal(await S.authenticateAccessToken(db, t.access, RESOURCE), null);
  assert.equal(await S.stillAdmin(db, "u_admin", { kind: "partner", id: "p_a" }), false);
  assert.equal(await S.stillAdmin(db, "u_vet", { kind: "org", id: "o_direct" }), true);
  // An org admin of an MSP's client org connects through the MSP, not directly.
  assert.equal(await S.stillAdmin(db, "u_clientadmin", { kind: "org", id: "o_client" }), false);
  assert.equal(await S.stillAdmin(db, "u_learner", { kind: "org", id: "o_client" }), false);
});

test("revocation (RFC 7009): only the token's own client can revoke it; a refresh token takes the grant down", async () => {
  const { db, grantId, client } = await setup();
  const t = await S.issueTokens(db, grantId, ["read"]);
  await S.revokeToken(db, t.refresh, "drc_client_" + "Z".repeat(24));
  assert.ok(await S.authenticateAccessToken(db, t.access, RESOURCE), "another client can't revoke it");
  await S.revokeToken(db, t.refresh, client.id);
  assert.equal(await S.authenticateAccessToken(db, t.access, RESOURCE), null);
});

test("portal list and revoke are scoped to the workspace", async () => {
  const { db, grantId } = await setup();
  assert.equal((await S.listConnections(db, { kind: "partner", id: "p_a" })).length, 0, "not listed until a token was issued");
  const t = await S.issueTokens(db, grantId, ["read"]);
  const list = await S.listConnections(db, { kind: "partner", id: "p_a" });
  assert.equal(list.length, 1);
  assert.equal(list[0].clientName, "Claude");
  assert.equal(list[0].connectedBy, "admin@copperline-qa.example");
  assert.equal((await S.listConnections(db, { kind: "partner", id: "p_b" })).length, 0);
  assert.equal(await S.revokeConnection(db, { kind: "partner", id: "p_b" }, grantId, "u_other"), false);
  assert.ok(await S.authenticateAccessToken(db, t.access, RESOURCE));
  assert.equal(await S.revokeConnection(db, { kind: "partner", id: "p_a" }, grantId, "u_admin"), true);
  assert.equal(await S.authenticateAccessToken(db, t.access, RESOURCE), null);
  assert.equal((await S.listConnections(db, { kind: "partner", id: "p_a" })).length, 0);
});

test("client authentication: public clients send no secret; confidential ones must send theirs", async () => {
  const { db } = fakeD1();
  const conf = await S.registerClient(db, { client_name: "Assistant", redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_post" }, null);
  assert.ok(conf.ok && conf.secret);
  const stored = (await S.findClient(db, {}, conf.client.id)).client!;
  assert.ok(await S.clientAuthenticates(stored, conf.secret));
  assert.ok(!(await S.clientAuthenticates(stored, null)));
  assert.ok(!(await S.clientAuthenticates(stored, "drc_cs_" + "x".repeat(43))));
  const pub = await S.registerClient(db, { client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }, null);
  assert.ok(pub.ok);
  const p = (await S.findClient(db, {}, pub.client.id)).client!;
  assert.ok(await S.clientAuthenticates(p, null));
  assert.ok(!(await S.clientAuthenticates(p, "anything")));
});
