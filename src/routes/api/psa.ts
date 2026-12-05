import { createFileRoute } from "@tanstack/react-router";
import { guard, requireAccess } from "@/server/auth";
import { assertPartnerAdmin, Forbidden } from "@/server/db";
import { audit } from "@/server/audit";
import { bad, json, readJson } from "@/server/http";
import { aesKey } from "@/server/api/webhooks";
import { clientFor, devLocalPsa, PsaError, resolveBase } from "@/server/psa/adapters";
import { credsDisplay, isPsaKind, readCreds, syncHour } from "@/server/psa/core";
import {
  connectionView,
  deleteConnection,
  deleteMapping,
  getConnection,
  listMappings,
  noteConnectionError,
  PsaKeyMissing,
  recentLog,
  recentTickets,
  saveConnection,
  saveMapping,
  sealCreds,
  updateSettings,
} from "@/server/psa/store";
import { openClient, runSync } from "@/server/psa/sync";

// The portal's Integrations → "Billing sync": one PSA connection per MSP partner, client mappings, sync log, tickets.
// Partner admins only (assertPartnerAdmin on every request); cookie session + apiGuard's same-origin check.
// GET ?partner=  → connection (never credentials), clients and their mappings, recent log and tickets.
// POST { action, partnerId, ... } → connect | test | disconnect | settings | search | map | unmap | preview | sync.

type Body = Record<string, unknown> & { action?: string; partnerId?: string };

const str = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export const Route = createFileRoute("/api/psa")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const partnerId = new URL(request.url).searchParams.get("partner") ?? "";
          assertPartnerAdmin(ctx.access, partnerId);
          const { db, env } = ctx;
          const conn = await getConnection(db, partnerId);
          const mappings = conn ? await listMappings(db, partnerId) : [];
          const { results: orgs } = await db
            .prepare(
              `SELECT o.id, o.name, (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.role = 'learner') AS learners
                 FROM orgs o WHERE o.partner_id = ? ORDER BY o.name`,
            )
            .bind(partnerId)
            .all<{ id: string; name: string; learners: number }>();
          return json({
            connection: conn ? connectionView(conn) : null,
            clients: orgs.map((o) => {
              const m = mappings.find((x) => x.org_id === o.id);
              return {
                id: o.id,
                name: o.name,
                activeLearners: o.learners,
                mapping: m
                  ? {
                      companyId: m.company_id,
                      companyName: m.company_name,
                      agreementId: m.agreement_id,
                      agreementName: m.agreement_name,
                      lineId: m.line_id,
                      lineName: m.line_name,
                      lastQty: m.last_qty,
                      lastSyncedAt: m.last_synced_at,
                      brokenAt: m.broken_at,
                      brokenReason: m.broken_reason,
                    }
                  : null,
              };
            }),
            log: conn ? await recentLog(db, partnerId, 100) : [],
            tickets: conn ? await recentTickets(db, partnerId, 30) : [],
            keyReady: !!(await aesKey(env)),
            devLocal: devLocalPsa(env),
            syncHourUtc: syncHour(env.PSA_SYNC_HOUR_UTC),
          });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const b = ((await readJson<Body>(request)) ?? {}) as Body;
          const partnerId = str(b.partnerId, 80);
          assertPartnerAdmin(ctx.access, partnerId);
          const { db, env, access } = ctx;
          const log = (action: string, target = "", status = 200) =>
            audit(db, request, { userId: access.user.id, email: access.user.email, area: "psa", action, target: `partnerId=${partnerId}${target ? ` ${target}` : ""}`, status });
          const needConn = async () => {
            const conn = await getConnection(db, partnerId);
            if (!conn) throw new PsaError("Connect a PSA first.", null, "bad_request");
            const client = await openClient(env, conn);
            if (!client) throw new PsaError("Saved credentials can't be decrypted (the encryption key changed). Reconnect to enter them again.", null, "auth");
            return { conn, client };
          };
          try {
            switch (b.action) {
              case "connect": {
                const kind = b.kind;
                if (!isPsaKind(kind)) return bad("Pick ConnectWise PSA, Autotask or HaloPSA.");
                // Refuse before anything leaves the building: credentials are only ever stored encrypted.
                if (!(await aesKey(env))) throw new PsaKeyMissing();
                const parsed = readCreds(kind, b);
                if (!parsed.ok) return bad(parsed.reason);
                const base = await resolveBase(env, kind, {
                  url: str(b.url, 300),
                  username: kind === "autotask" ? str(b.username) : undefined,
                  devZoneLookup: devLocalPsa(env) ? str(b.devZoneLookup, 300) || null : null,
                });
                const client = clientFor(env, kind, base, parsed.creds);
                const confirmed = await client.test();
                const shown = credsDisplay(kind, parsed.creds);
                const out = await saveConnection(db, partnerId, {
                  kind,
                  baseUrl: base,
                  account: shown.account,
                  sealed: await sealCreds(env, parsed.creds),
                  last4: shown.last4,
                  productIdentifier: str(b.productIdentifier, 80) || null,
                  userId: access.user.id,
                });
                await log("psa.connect", `kind=${kind} host=${new URL(base).host}${out.replacedKind ? ` replaced=${out.replacedKind}` : ""}`);
                return json({ ok: true, confirmed, connection: connectionView((await getConnection(db, partnerId))!) });
              }
              case "test": {
                const { client } = await needConn();
                try {
                  const confirmed = await client.test();
                  await db.prepare("UPDATE psa_connections SET last_test_at = ? WHERE partner_id = ?").bind(Date.now(), partnerId).run();
                  await noteConnectionError(db, partnerId, null);
                  await log("psa.test");
                  return json({ ok: true, confirmed });
                } catch (err) {
                  if (err instanceof PsaError) await noteConnectionError(db, partnerId, err.message);
                  await log("psa.test", "", err instanceof PsaError ? (err.status ?? 502) : 500);
                  throw err;
                }
              }
              case "disconnect": {
                const ok = await deleteConnection(db, partnerId);
                await log("psa.disconnect", "", ok ? 200 : 404);
                return ok ? json({ ok: true }) : bad("Nothing is connected.", 404);
              }
              case "settings": {
                const t = (b.tickets ?? null) as Record<string, unknown> | null;
                const tickets = t
                  ? {
                      enabled: !!t.enabled,
                      boardId: /^\d{1,18}$/.test(str(t.boardId)) ? str(t.boardId) : null,
                      boardName: str(t.boardName, 120) || null,
                      priorityId: /^\d{1,18}$/.test(str(t.priorityId)) ? str(t.priorityId) : null,
                      priorityName: str(t.priorityName, 120) || null,
                      closeOnComplete: t.closeOnComplete !== false,
                    }
                  : undefined;
                if (tickets?.enabled && !tickets.boardId) return bad("Pick where overdue tickets should go.");
                const ok = await updateSettings(db, partnerId, {
                  productIdentifier: b.productIdentifier === undefined ? undefined : str(b.productIdentifier, 80) || null,
                  enabled: typeof b.enabled === "boolean" ? b.enabled : undefined,
                  tickets,
                });
                await log("psa.settings", `${typeof b.enabled === "boolean" ? `enabled=${b.enabled} ` : ""}${tickets ? `tickets=${tickets.enabled} board=${tickets.boardId ?? "-"}` : ""}`.trim(), ok ? 200 : 404);
                return ok ? json({ ok: true }) : bad("Connect a PSA first.", 404);
              }
              case "search": {
                const { client } = await needConn();
                const id = (v: unknown) => {
                  const s = str(v, 20);
                  if (!/^\d{1,18}$/.test(s)) throw new PsaError("Pick from the list first.", null, "bad_request");
                  return s;
                };
                switch (b.what) {
                  case "companies":
                    return json({ options: await client.companies(str(b.q, 60)) });
                  case "agreements":
                    return json({ options: await client.agreements(id(b.companyId)) });
                  case "lines":
                    return json({ options: await client.lines(id(b.agreementId)) });
                  case "boards":
                    return json({ options: await client.boards() });
                  case "priorities":
                    return json({ options: await client.priorities() });
                  default:
                    return bad("Unknown list");
                }
              }
              case "map": {
                await needConn();
                const orgId = str(b.orgId, 80);
                const m = await saveMapping(db, partnerId, orgId, {
                  companyId: b.companyId,
                  companyName: b.companyName,
                  agreementId: b.agreementId,
                  agreementName: b.agreementName,
                  lineId: b.lineId,
                  lineName: b.lineName,
                });
                await log("psa.mapping.set", `orgId=${orgId} company=${m.company_id} agreement=${m.agreement_id} line=${m.line_id}`);
                return json({ ok: true });
              }
              case "unmap": {
                const orgId = str(b.orgId, 80);
                const ok = await deleteMapping(db, partnerId, orgId);
                await log("psa.mapping.remove", `orgId=${orgId}`, ok ? 200 : 404);
                return ok ? json({ ok: true }) : bad("That client isn't mapped.", 404);
              }
              case "preview": {
                const out = await runSync(db, env, partnerId, { dryRun: true, trigger: "preview" });
                await log("psa.preview", `clients=${out.rows.length}`);
                return json(out);
              }
              case "sync": {
                const out = await runSync(db, env, partnerId, { trigger: "manual" });
                await log("psa.sync", `run=${out.runId} updated=${out.rows.filter((r) => r.outcome === "updated").length} errors=${out.rows.filter((r) => r.outcome === "error").length}`);
                return json(out);
              }
              default:
                return bad("Unknown action");
            }
          } catch (err) {
            if (err instanceof Forbidden) throw err;
            if (err instanceof PsaKeyMissing) {
              await log(`psa.${b.action ?? "?"}`, "refused=no-encryption-key", 409);
              return bad(err.message, 409);
            }
            // PSA answers (and validation messages) are partner-facing and scrubbed of secrets (adapters.ts).
            if (err instanceof PsaError) return json({ error: err.message, psaStatus: err.status, code: err.code }, err.code === "bad_request" || err.code === "refused" ? 400 : 502);
            if (err instanceof Error && !/D1|SQLITE|sql/i.test(err.message)) return bad(err.message, 400);
            throw err;
          }
        }),
    },
  },
});

