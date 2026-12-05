import { createFileRoute } from "@tanstack/react-router";
import { guard, requireAccess } from "@/server/auth";
import { activateMembership, leaveOrg, myOrgs } from "@/server/db";
import { bad, json, readJson } from "@/server/http";

// "Your organizations": a person's own learner memberships. GET lists them (active and invited);
// POST { action: "accept" | "leave", membershipId } accepts an invite, or leaves (declines) one.
export const Route = createFileRoute("/api/memberships")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          return json({ orgs: await myOrgs(ctx.db, ctx.access.user.id) });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const body = await readJson<{ action?: string; membershipId?: string }>(request);
          const id = typeof body?.membershipId === "string" ? body.membershipId : "";
          if (!id) return bad("membershipId required");
          if (body?.action === "accept") {
            const ok = await activateMembership(ctx.db, ctx.access.user.id, id);
            return ok ? json({ ok: true }) : bad("No pending invite like that.", 404);
          }
          if (body?.action === "leave") return json(await leaveOrg(ctx.db, ctx.access.user.id, id));
          return bad("Unknown action");
        }),
    },
  },
});
