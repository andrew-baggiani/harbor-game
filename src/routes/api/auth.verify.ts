import { createFileRoute } from "@tanstack/react-router";
import { context, sessionCookie } from "@/server/auth";
import { activateMembership, consumeMagicLink, createSession } from "@/server/db";
import { safeNext } from "@/server/http";
import { audit } from "@/server/audit";

// GET ?token= → sets the session cookie and redirects to where the link was headed.
export const Route = createFileRoute("/api/auth/verify")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await context(request);
        if (ctx instanceof Response) return ctx;
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const found = token ? await consumeMagicLink(ctx.db, token) : null;
        if (!found)
          return new Response(null, { status: 302, headers: { location: "/login?error=expired" } });
        // An invite link: signing in through it accepts that pending membership.
        if (found.membershipId) await activateMembership(ctx.db, found.userId, found.membershipId);
        const session = await createSession(ctx.db, found.userId);
        await audit(ctx.db, request, {
          userId: found.userId,
          email: null,
          area: "auth",
          action: "signin_email",
        });
        return new Response(null, {
          status: 302,
          headers: {
            location: safeNext(found.next),
            "set-cookie": sessionCookie(request, session.token, session.maxAge),
            "cache-control": "no-store",
          },
        });
      },
    },
  },
});
