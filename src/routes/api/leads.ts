import { createFileRoute } from "@tanstack/react-router";
import { context, guard } from "@/server/auth";
import { isOwner } from "@/server/billing";
import { normEmail } from "@/server/db";
import {
  addLead,
  approvePartner,
  confirmPartnerLead,
  declinePartnerLead,
  listLeads,
  setFounder,
  setLeadStatus,
  startLeadTrial,
  type LeadKind,
} from "@/server/leads";
import { bad, json, readJson } from "@/server/http";
import { take } from "@/server/ratelimit";

const KINDS: LeadKind[] = ["waitlist", "demo", "partner", "trial"];

// POST (public): { kind, email, name, company, role, seats, message, website } starts a free trial, joins the
// waitlist, asks for a demo, or applies to the partner program. `website` is a honeypot: people never fill it in.
// GET (owner): every lead. POST { action } (owner): approvePartner, startTrial, status.
export const Route = createFileRoute("/api/leads")({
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
          const body = await readJson<Record<string, unknown>>(request);
          if (!body) return bad("Send JSON.");
          const origin = new URL(request.url).origin;
          if (typeof body.action === "string") {
            if (!isOwner(ctx.env, ctx.access)) return bad("Not allowed.", 403);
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
          }
          if (typeof body.website === "string" && body.website) return json({ ok: true });
          const kind = body.kind as LeadKind;
          if (!KINDS.includes(kind)) return bad("Pick waitlist, demo or partner.");
          const email = normEmail(String(body.email ?? ""));
          if (!email) return bad("Enter a valid work email.");
          // Every public sign-up sends at least one email: an overall hourly cap keeps the form from being a mail cannon.
          const wait = await take(ctx.db, [{ key: "leads:all", limit: 60, seconds: 3600 }]);
          if (wait !== null) return bad("We're getting a lot of sign-ups right now. Try again in a little while, or email hello@dryruncyber.com.", 429);
          const out = await addLead(ctx.db, ctx.env, request, { ...body, kind, email });
          if ("error" in out) return bad(out.error, out.status);
          // The same answer whether or not the email already has an account: nothing to learn from it.
          return json({ ok: true, confirm: !!out.confirm });
        }),
    },
  },
});
