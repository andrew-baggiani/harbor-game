import { createFileRoute } from "@tanstack/react-router";
import { context, guard } from "@/server/auth";
import { normEmail } from "@/server/db";
import { addLead, type LeadKind } from "@/server/leads";
import { bad, json, readJson } from "@/server/http";
import { take } from "@/server/ratelimit";

const KINDS: LeadKind[] = ["waitlist", "demo", "partner", "trial"];

// POST (public): { kind, email, name, company, role, seats, message, website } starts a free trial, joins the
// waitlist, asks for a demo, or applies to the partner program. `website` is a honeypot: people never fill it in.
// Owner reads and actions: /api/owner/leads.
export const Route = createFileRoute("/api/leads")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          const body = await readJson<Record<string, unknown>>(request);
          if (!body) return bad("Send JSON.");
          // Owner actions moved to /api/owner/leads (one Access rule covers /api/owner/*).
          if (typeof body.action === "string") return bad("Not here: owner actions live at /api/owner/leads.", 404);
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
