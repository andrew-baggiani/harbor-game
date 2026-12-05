import { createFileRoute } from "@tanstack/react-router";
import { context } from "@/server/auth";
import { finishedShifts, homeOrg, skipsOrder } from "@/server/db";
import { canPlay, isOwner } from "@/server/billing";
import { json } from "@/server/http";
import { brandForOrg } from "@/server/brand";
import { learnerProgram } from "@/server/program";

// Who is signed in, and where they belong. { user: null } for anonymous visitors.
export const Route = createFileRoute("/api/me")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await context(request);
        if (ctx instanceof Response || !ctx.access) return json({ user: null });
        const { user, memberships } = ctx.access;
        // ?org= picks which of the person's learner orgs the screens (and the decision log) are for.
        const learnerOrgs = memberships.filter((m) => m.role === "learner" && m.org_id).map((m) => m.org_id as string);
        const asked = new URL(request.url).searchParams.get("org");
        const learnerOrg = asked && learnerOrgs.includes(asked) ? asked : learnerOrgs.length ? homeOrg(ctx.access) : null;
        const owner = isOwner(ctx.env, ctx.access);
        return json({
          user: { id: user.id, email: user.email },
          canPlay: await canPlay(ctx.db, ctx.env, ctx.access),
          owner,
          // Shifts unlock in order (src/content/week/order.ts): what this person has finished, and whether they skip it.
          done: await finishedShifts(ctx.db, user.id),
          allShifts: await skipsOrder(ctx.db, ctx.access, owner, learnerOrg),
          // Their org's training program and the day their schedule started.
          program: learnerOrg ? await learnerProgram(ctx.db, user.id, learnerOrg) : null,
          learnerOrg,
          learnerOrgs,
          // The MSP's own name and logo, for the learner's screens.
          brand: await brandForOrg(ctx.db, learnerOrg),
          memberships: memberships.map((m) => ({
            role: m.role,
            orgId: m.org_id,
            orgName: m.org_name,
            partnerId: m.partner_id,
            partnerName: m.partner_name,
            displayName: m.display_name,
          })),
        });
      },
    },
  },
});
