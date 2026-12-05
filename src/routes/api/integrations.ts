import { createFileRoute } from "@tanstack/react-router";
import { guard, requireAccess } from "@/server/auth";
import { assertPartnerAdmin, Forbidden, type Access } from "@/server/db";
import { audit } from "@/server/audit";
import { bad, json, readJson } from "@/server/http";
import type { D1Database } from "@/server/env";
import { EVENT_TYPES, ISSUABLE_SCOPES, maskKey, RATE_LIMIT, type Principal } from "@/server/api/core";
import { createKey, listKeys, MAX_ACTIVE_KEYS, revokeKey, setKeyHideNames } from "@/server/api/store";
import { listConnections, revokeConnection } from "@/server/oauth/store";
import { cleanEvents, createEndpoint, deleteEndpoint, listEndpoints, MAX_ENDPOINTS, recentDeliveries, sendTest, updateEndpoint } from "@/server/api/webhooks";

// The portal's "API & webhooks" screen: API keys and webhook endpoints for an MSP (all its clients) or a
// direct-customer org (just itself). Cookie session + apiGuard's same-origin check, like every portal route.
// GET ?partner= | ?org=  → keys, endpoints, recent deliveries. POST { action, partnerId | orgId, ... }.

/** The tenant the signed-in admin is managing. MSP client orgs are covered by the MSP's own keys, not their own. */
async function ownerFor(db: D1Database, a: Access, q: { partnerId?: string | null; orgId?: string | null }): Promise<Principal> {
  if (q.partnerId) {
    assertPartnerAdmin(a, q.partnerId);
    return { kind: "partner", id: q.partnerId };
  }
  if (q.orgId) {
    const org = await db.prepare("SELECT id, partner_id FROM orgs WHERE id = ?").bind(q.orgId).first<{ id: string; partner_id: string | null }>();
    if (!org || !a.memberships.some((m) => m.role === "org_admin" && m.org_id === org.id)) throw new Forbidden("Not an admin of this org");
    if (org.partner_id) throw new Forbidden("This organization's API access comes through its MSP's partner portal.");
    return { kind: "org", id: org.id };
  }
  throw new Forbidden("partnerId or orgId required");
}

const who = (a: Access) => ({ userId: a.user.id, email: a.user.email });
const tag = (o: Principal) => `${o.kind === "partner" ? "partner" : "org"}=${o.id}`;

export const Route = createFileRoute("/api/integrations")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const q = new URL(request.url).searchParams;
          const owner = await ownerFor(ctx.db, ctx.access, { partnerId: q.get("partner"), orgId: q.get("org") });
          return json({
            keys: (await listKeys(ctx.db, owner)).map((k) => ({ ...k, display: maskKey(k.last4) })),
            webhooks: await listEndpoints(ctx.db, owner),
            deliveries: await recentDeliveries(ctx.db, owner, 50),
            connections: await listConnections(ctx.db, owner),
            events: EVENT_TYPES,
            limits: { keys: MAX_ACTIVE_KEYS, endpoints: MAX_ENDPOINTS, requestsPerMinute: RATE_LIMIT.requests },
          });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const b = (await readJson<{ action?: string; partnerId?: string; orgId?: string; id?: string; name?: string; url?: string; events?: unknown; active?: boolean; hideNames?: boolean }>(request)) ?? {};
          const { db, env, access } = ctx;
          const owner = await ownerFor(db, access, b);
          const log = (action: string, target: string, status = 200) => audit(db, request, { ...who(access), area: "integrations", action, target: `${tag(owner)} ${target}`, status });
          try {
            switch (b.action) {
              case "createKey": {
                const name = (b.name ?? "").trim().slice(0, 60);
                if (!name) return bad("Name the key after what will use it, like “ConnectWise billing sync”.");
                const out = await createKey(db, owner, { name, scopes: [...ISSUABLE_SCOPES], ...who(access), hideNames: b.hideNames === true });
                await log("api_key.create", `key=${out.view.id} last4=${out.view.last4} hide_names=${b.hideNames === true}`);
                // The only time the key is ever returned.
                return json({ key: out.key, created: { ...out.view, display: maskKey(out.view.last4) } });
              }
              case "revokeKey": {
                if (!b.id) return bad("id required");
                const ok = await revokeKey(db, owner, b.id, access.user.id);
                await log("api_key.revoke", `key=${b.id}`, ok ? 200 : 404);
                return ok ? json({ ok: true }) : bad("That key isn't active here.", 404);
              }
              case "setKeyHideNames": {
                if (!b.id || typeof b.hideNames !== "boolean") return bad("id and hideNames required");
                const ok = await setKeyHideNames(db, owner, b.id, b.hideNames);
                await log("api_key.hide_names", `key=${b.id} hide_names=${b.hideNames}`, ok ? 200 : 404);
                return ok ? json({ ok: true }) : bad("That key isn't active here.", 404);
              }
              case "revokeConnection": {
                if (!b.id) return bad("id required");
                const ok = await revokeConnection(db, owner, b.id, access.user.id);
                await log("oauth.revoke", `grant=${b.id}`, ok ? 200 : 404);
                return ok ? json({ ok: true }) : bad("That assistant isn't connected here.", 404);
              }
              case "createWebhook": {
                const events = cleanEvents(b.events);
                if (!events) return bad("Pick at least one event to send.");
                const out = await createEndpoint(db, env, owner, { url: b.url ?? "", events, userId: access.user.id });
                await log("webhook.create", `webhook=${out.endpoint.id} host=${new URL(out.endpoint.url).host} events=${events.length}`);
                // The only time the signing secret is ever returned.
                return json({ secret: out.secret, webhook: out.endpoint });
              }
              case "updateWebhook": {
                if (!b.id) return bad("id required");
                const events = b.events === undefined ? undefined : cleanEvents(b.events);
                if (events === null) return bad("Pick at least one event to send.");
                const ok = await updateEndpoint(db, owner, b.id, { active: typeof b.active === "boolean" ? b.active : undefined, events });
                await log("webhook.update", `webhook=${b.id}${typeof b.active === "boolean" ? ` active=${b.active}` : ""}${events ? ` events=${events.length}` : ""}`, ok ? 200 : 404);
                return ok ? json({ ok: true }) : bad("No such webhook here.", 404);
              }
              case "deleteWebhook": {
                if (!b.id) return bad("id required");
                const ok = await deleteEndpoint(db, owner, b.id);
                await log("webhook.delete", `webhook=${b.id}`, ok ? 200 : 404);
                return ok ? json({ ok: true }) : bad("No such webhook here.", 404);
              }
              case "testWebhook": {
                if (!b.id) return bad("id required");
                const out = await sendTest(db, env, owner, b.id);
                await log("webhook.test", `webhook=${b.id}`, out ? 200 : 404);
                return out ? json({ status: out.status, httpStatus: out.last_status, error: out.last_error }) : bad("No such webhook here.", 404);
              }
              default:
                return bad("Unknown action");
            }
          } catch (err) {
            if (err instanceof Forbidden) throw err;
            // Validation messages from the key and webhook code (limits, URL checks) are safe to show.
            if (err instanceof Error && !/D1|SQLITE|sql/i.test(err.message)) return bad(err.message, 400);
            throw err;
          }
        }),
    },
  },
});
