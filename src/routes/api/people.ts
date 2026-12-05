import { createFileRoute } from "@tanstack/react-router";
import { guard, requireAccess } from "@/server/auth";
import { audit } from "@/server/audit";
import { bad, json, readJson } from "@/server/http";
import { MAX_REMOVE_AT_ONCE, removeLearners } from "@/server/members";

// POST { action: "remove", orgId, userIds: string[], includeAdmin?: boolean }
// Partner admins (for their clients) and org admins (for their own org) end people's training membership. Their
// decisions stay in the evidence record; see src/server/members.ts. Same-origin only (apiGuard), like every portal POST.
export const Route = createFileRoute("/api/people")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const b = (await readJson<{ action?: string; orgId?: string; userIds?: unknown; includeAdmin?: boolean }>(request)) ?? {};
          if (b.action !== "remove") return bad("Unknown action");
          if (!b.orgId) return bad("orgId required");
          const userIds = Array.isArray(b.userIds) ? b.userIds.map(String) : [];
          if (!userIds.length) return bad("Pick at least one person.");
          if (userIds.length > MAX_REMOVE_AT_ONCE) return bad(`Remove up to ${MAX_REMOVE_AT_ONCE} people at a time.`);
          const out = await removeLearners(ctx.db, ctx.env, ctx.access, b.orgId, userIds, { includeAdmin: !!b.includeAdmin });
          for (const r of out.removed)
            await audit(ctx.db, request, {
              userId: ctx.access.user.id,
              email: ctx.access.user.email,
              area: "org",
              action: r.adminRemoved ? "learner.remove+admin" : "learner.remove",
              target: `orgId=${b.orgId} userId=${r.userId}`,
              status: 200,
            });
          for (const s of out.skipped)
            await audit(ctx.db, request, {
              userId: ctx.access.user.id,
              email: ctx.access.user.email,
              area: "org",
              action: "learner.remove",
              target: `orgId=${b.orgId} userId=${s.userId} skipped`,
              status: 409,
            });
          return json(out);
        }),
    },
  },
});
