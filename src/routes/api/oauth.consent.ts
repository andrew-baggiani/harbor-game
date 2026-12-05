import { createFileRoute } from "@tanstack/react-router";
import { context, guard } from "@/server/auth";
import { audit } from "@/server/audit";
import { bad, json, readJson } from "@/server/http";
import type { Access } from "@/server/db";
import type { Principal } from "@/server/api/core";
import { isLoopback, withParams } from "@/server/oauth/core";
import { createGrant, findClient, loadRequest, takeRequest } from "@/server/oauth/store";

// The consent screen's API (/connect). GET ?request= → what the assistant asks for, who is signed in and which
// workspaces they can connect. POST { request, decision, workspace, hideNames } → the redirect back to the assistant.
// Cookie session + apiGuard's same-origin check, like every portal route.

type Workspace = { id: string; kind: "partner" | "org"; name: string };

/** Where this person can connect an assistant: MSPs they admin, and direct-customer orgs they admin. Learners: none. */
function workspaces(a: Access | null): Workspace[] {
  if (!a) return [];
  const out: Workspace[] = [];
  for (const m of a.memberships) {
    if (m.role === "partner_admin" && m.partner_id && !out.some((w) => w.id === `p:${m.partner_id}`))
      out.push({ id: `p:${m.partner_id}`, kind: "partner", name: m.partner_name ?? "Your MSP" });
    // An MSP's client org gets its assistant access through the MSP (the same rule as API keys).
    if (m.role === "org_admin" && m.org_id && !m.org_partner_id && !out.some((w) => w.id === `o:${m.org_id}`))
      out.push({ id: `o:${m.org_id}`, kind: "org", name: m.org_name ?? "Your organization" });
  }
  return out;
}

const principalOf = (w: Workspace): Principal => ({ kind: w.kind, id: w.id.slice(2) });

export const Route = createFileRoute("/api/oauth/consent")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          const req = await loadRequest(ctx.db, new URL(request.url).searchParams.get("request"));
          if (!req) return bad("This sign-in request has expired or was already used. Start again from your assistant.", 404);
          const found = await findClient(ctx.db, ctx.env, req.clientId, { refresh: false });
          if (!found.client) return bad("This assistant's registration is no longer valid. Start again from your assistant.", 404);
          const c = found.client;
          const redirect = new URL(req.redirectUri);
          return json({
            client: {
              name: c.name,
              kind: c.kind,
              // For a Client ID Metadata Document, the host that vouches for the name.
              metadataHost: c.kind === "cimd" ? new URL(c.id).host : null,
              clientUri: c.clientUri,
            },
            redirect: { host: redirect.host, loopback: isLoopback(req.redirectUri), onlyLoopback: c.redirectUris.every(isLoopback) },
            scopes: req.scopes,
            expiresAt: req.expiresAt,
            user: ctx.access ? { email: ctx.access.user.email } : null,
            workspaces: workspaces(ctx.access),
          });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          const b = (await readJson<{ request?: string; decision?: string; workspace?: string; hideNames?: boolean }>(request)) ?? {};
          const req = await loadRequest(ctx.db, b.request);
          if (!req || typeof b.request !== "string") return bad("This sign-in request has expired or was already used. Start again from your assistant.", 404);
          const origin = new URL(request.url).origin;
          if (b.decision === "deny") {
            if (!(await takeRequest(ctx.db, b.request))) return bad("This request was already answered.", 409);
            await audit(ctx.db, request, { userId: ctx.access?.user.id ?? null, email: ctx.access?.user.email ?? null, area: "oauth", action: "consent.deny", target: `client=${req.clientId.slice(0, 80)}` });
            return json({ redirect: withParams(req.redirectUri, { error: "access_denied", error_description: "The person declined.", state: req.state, iss: origin }) });
          }
          if (b.decision !== "approve") return bad("decision must be approve or deny");
          if (!ctx.access) return bad("Sign in first.", 401);
          const ws = workspaces(ctx.access).find((w) => w.id === b.workspace);
          if (!ws) return bad("Pick a workspace you're an admin of. Learner accounts can't connect an assistant.", 403);
          const found = await findClient(ctx.db, ctx.env, req.clientId, { refresh: false });
          if (!found.client) return bad("This assistant's registration is no longer valid. Start again from your assistant.", 404);
          if (!(await takeRequest(ctx.db, b.request))) return bad("This request was already answered.", 409);
          const owner = principalOf(ws);
          const { grantId, code } = await createGrant(ctx.db, {
            client: found.client,
            owner,
            userId: ctx.access.user.id,
            email: ctx.access.user.email,
            scopes: req.scopes,
            resource: req.resource,
            hideNames: b.hideNames === true,
            redirectUri: req.redirectUri,
            codeChallenge: req.codeChallenge,
          });
          await audit(ctx.db, request, {
            userId: ctx.access.user.id,
            email: ctx.access.user.email,
            area: "oauth",
            action: "consent.approve",
            target: `grant=${grantId} ${owner.kind}=${owner.id} client=${found.client.name.slice(0, 50)} hide_names=${b.hideNames === true}`,
          });
          return json({ redirect: withParams(req.redirectUri, { code, state: req.state, iss: origin }) });
        }),
    },
  },
});
