import { createFileRoute } from "@tanstack/react-router";
import { guard, requireAccess, context } from "@/server/auth";
import { audit } from "@/server/audit";
import { homeOrg } from "@/server/db";
import { bad, json, readJson } from "@/server/http";
import { editorForOrg, editorForPartner, playbookForLearner, savePlaybook } from "@/server/playbook";
import { EMPTY_PLAYBOOK, PlaybookError } from "@/content/playbook";
import { afterHoursEnabled } from "@/server/afterhours";

// "Your playbook" (src/content/playbook.ts, src/server/playbook.ts).
//   GET                 → the signed-in learner's merged playbook (for the game and their home page). Anonymous: empty.
//   GET ?org=<id>       → the client's editor view (its admins and its MSP).
//   GET ?partner=<id>   → the MSP's defaults editor (its admins).
//   POST { level: "org" | "partner", id, fields } → saves that level. At org level, a field left out inherits.
export const Route = createFileRoute("/api/playbook")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const q = new URL(request.url).searchParams;
          const org = q.get("org");
          const partner = q.get("partner");
          if (!org && !partner) {
            const ctx = await context(request);
            if (ctx instanceof Response || !ctx.access) return json({ playbook: EMPTY_PLAYBOOK });
            const pb = await playbookForLearner(ctx.db, ctx.access, homeOrg(ctx.access));
            // The game also learns here whether the client offers the After Hours bonus (src/server/afterhours.ts).
            const afterHours = await afterHoursEnabled(ctx.db, homeOrg(ctx.access));
            // The logo is for the portal card; the game doesn't need it, and it's the bulk of the payload.
            return json({ playbook: q.get("logo") ? pb : { ...pb, logo: pb.logo ? "set" : "" }, afterHours });
          }
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          return json(org ? await editorForOrg(ctx.db, ctx.access, org) : await editorForPartner(ctx.db, ctx.access, partner!));
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const body = await readJson<{ level?: string; id?: string; fields?: unknown }>(request);
          if (!body || (body.level !== "org" && body.level !== "partner") || typeof body.id !== "string" || !body.id) return bad("level and id required");
          try {
            await savePlaybook(ctx.db, ctx.access, body.level, body.id, body.fields);
          } catch (err) {
            if (err instanceof PlaybookError) return json({ error: err.message, field: err.field }, 400);
            throw err;
          }
          await audit(ctx.db, request, { userId: ctx.access.user.id, email: ctx.access.user.email, area: "playbook", action: "save", target: `${body.level}:${body.id}`, status: 200 }).catch(() => {});
          return json(body.level === "org" ? await editorForOrg(ctx.db, ctx.access, body.id) : await editorForPartner(ctx.db, ctx.access, body.id));
        }),
    },
  },
});
