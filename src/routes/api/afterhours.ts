import { createFileRoute } from "@tanstack/react-router";
import { guard, requireAccess } from "@/server/auth";
import { json, readJson } from "@/server/http";
import { recordNightShift } from "@/server/afterhours";

// After Hours, the bonus missions after Monday (src/content/afterhours.ts, src/server/afterhours.ts).
//   POST { orgId?, missions: string[], files: string[] } → the learner's merged night-shift note and tier.
// Bonus only: this writes its own table and nothing else. Not the events table, so no decision, completion, score,
// compliance status, evidence item or billing count can come from here.
export const Route = createFileRoute("/api/afterhours")({
  server: {
    handlers: {
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const body = (await readJson<{ orgId?: unknown; missions?: unknown; files?: unknown }>(request)) ?? {};
          const out = await recordNightShift(ctx.db, ctx.access, typeof body.orgId === "string" ? body.orgId : null, body);
          return json({ ok: true, tier: out.tier, missions: out.missions.length, files: out.files.length });
        }),
    },
  },
});
