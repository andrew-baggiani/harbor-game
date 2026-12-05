import { createFileRoute } from "@tanstack/react-router";
import { context, guard } from "@/server/auth";
import { isOwner } from "@/server/billing";
import { approvePartner, confirmPartnerLead, declinePartnerLead, listLeads, setFounder, setLeadStatus, startLeadTrial } from "@/server/leads";
import { bad, json, readJson } from "@/server/http";

// Owner only, under /api/owner/* so one Cloudflare Access rule can cover every owner API.
// GET: every lead. POST { action, leadId }: approvePartner, confirmPartner, declinePartner, startTrial, founder, status.
// (The public sign-up form posts to /api/leads.)
export const Route = createFileRoute("/api/owner_/leads")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          if (!isOwner(ctx.env, ctx.access)) return bad("Not allowed.", 403);
          return json({ leads: await listLeads(ctx.db) });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          if (!isOwner(ctx.env, ctx.access)) return bad("Not allowed.", 403);
          const body = await readJson<Record<string, unknown>>(request);
          if (!body || typeof body.action !== "string") return bad("Send { action, leadId }.");
          const origin = new URL(request.url).origin;
          const id = String(body.leadId ?? "");
          if (body.action === "approvePartner") return json(await approvePartner(ctx.db, ctx.env, origin, id));
          if (body.action === "confirmPartner") return json(await confirmPartnerLead(ctx.db, ctx.env, id));
          if (body.action === "declinePartner") return json(await declinePartnerLead(ctx.db, id));
          if (body.action === "startTrial") return json(await startLeadTrial(ctx.db, ctx.env, origin, id));
          if (body.action === "founder") return json(await setFounder(ctx.db, id, body.on === true));
          if (body.action === "status" && typeof body.status === "string") {
            await setLeadStatus(ctx.db, id, body.status);
            return json({ ok: true });
          }
          return bad("Unknown action.");
        }),
    },
  },
});
