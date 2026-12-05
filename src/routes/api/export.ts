import { createFileRoute } from "@tanstack/react-router";
import { guard, requireAccess } from "@/server/auth";
import { exportEvents } from "@/server/db";
import { bad } from "@/server/http";
import { decisionLogCsv } from "@/server/evidence";
import { orgProgram } from "@/server/program";
import { playbookTimeline } from "@/server/playbook";


// GET ?org= → CSV of every recorded decision for the org (admins only).
export const Route = createFileRoute("/api/export")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const orgId = new URL(request.url).searchParams.get("org");
          if (!orgId) return bad("org required");
          const rows = await exportEvents(ctx.db, ctx.access, orgId);
          const csv = decisionLogCsv(rows, (await orgProgram(ctx.db, orgId)).package, await playbookTimeline(ctx.db, orgId));
          return new Response(csv, {
            headers: {
              "content-type": "text/csv; charset=utf-8",
              "content-disposition": `attachment; filename="dryrun-decisions-${orgId}.csv"`,
              "cache-control": "no-store",
            },
          });
        }),
    },
  },
});
