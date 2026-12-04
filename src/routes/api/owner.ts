import { createFileRoute } from "@tanstack/react-router";
import { context, guard } from "@/server/auth";
import { isOwner } from "@/server/billing";
import { bad, json, readJson } from "@/server/http";
import {
  addNote,
  deleteNote,
  ownerOverview,
  ownerTimeline,
  recentAudit,
  setCrm,
} from "@/server/owner";

// Owner only. GET → the console overview. GET ?account=p:<id>|o:<id> → that account's notes and history.
// GET ?audit=1 → the latest audit log entries. POST { action: "crm" | "note" | "deleteNote", account, … }.
export const Route = createFileRoute("/api/owner")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          if (!isOwner(ctx.env, ctx.access)) return bad("Not allowed.", 403);
          const q = new URL(request.url).searchParams;
          const account = q.get("account");
          if (account) return json(await ownerTimeline(ctx.db, account));
          if (q.get("audit"))
            return json({ audit: await recentAudit(ctx.db, Number(q.get("limit")) || 150) });
          return json(await ownerOverview(ctx.db));
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          if (!isOwner(ctx.env, ctx.access)) return bad("Not allowed.", 403);
          const body = await readJson<{
            action?: string;
            account?: string;
            stage?: string | null;
            followUp?: number | null;
            text?: string;
            id?: string;
          }>(request);
          if (!body?.account) return bad("Which account?");
          try {
            if (body.action === "crm") {
              await setCrm(ctx.db, body.account, { stage: body.stage, followUp: body.followUp });
              return json({ ok: true });
            }
            if (body.action === "note") {
              await addNote(ctx.db, body.account, body.text ?? "");
              return json({ ok: true });
            }
            if (body.action === "deleteNote" && body.id) {
              await deleteNote(ctx.db, body.account, body.id);
              return json({ ok: true });
            }
          } catch (err) {
            return bad((err as Error).message);
          }
          return bad("Unknown action.");
        }),
    },
  },
});
