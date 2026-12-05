import { createFileRoute } from "@tanstack/react-router";
import { clearCookie, clearLegacyCookie, context } from "@/server/auth";
import { deleteSession } from "@/server/db";
import { cookieHeaders } from "@/server/http";

export const Route = createFileRoute("/api/auth/signout")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ctx = await context(request);
        if (!(ctx instanceof Response) && ctx.token) await deleteSession(ctx.db, ctx.token);
        return new Response(JSON.stringify({ ok: true }), {
          headers: cookieHeaders({ "content-type": "application/json", "cache-control": "no-store" }, [clearCookie(request), clearLegacyCookie(request)]),
        });
      },
    },
  },
});
