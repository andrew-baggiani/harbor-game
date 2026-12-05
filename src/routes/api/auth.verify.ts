import { createFileRoute } from "@tanstack/react-router";
import { cookieHeaders } from "@/server/http";
import { context, sessionCookies } from "@/server/auth";
import { activateMembership, consumeMagicLink, createSession, peekMagicLink } from "@/server/db";
import { safeNext } from "@/server/http";
import { audit } from "@/server/audit";
import { formFields, page } from "@/server/page";

// GET ?token= shows "Sign in as <email>?" and changes nothing: an email scanner or link preview that opens the link
// can't use it up, and a link someone else sends you can't sign your browser in to their account behind your back.
// POST token= (from that page's button) uses the link, sets the session cookie and redirects to where it was headed.
export const Route = createFileRoute("/api/auth/verify")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await context(request);
        if (ctx instanceof Response) return ctx;
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const found = token ? await peekMagicLink(ctx.db, token) : null;
        if (!found) return new Response(null, { status: 302, headers: { location: "/login?error=expired", "cache-control": "no-store" } });
        const already = ctx.access?.user.email === found.email;
        return page({
          title: `Sign in as ${found.email}?`,
          lead: already
            ? "You're already signed in with this email. Continue to pick up where the link was going."
            : ctx.access
              ? `You're signed in as ${ctx.access.user.email} in this browser. Continuing signs you in as ${found.email} instead. If you didn't ask for this link, close this page.`
              : "Press the button to finish signing in. If you didn't ask for this link, close this page: nothing happens until you press it.",
          form: { action: "/api/auth/verify", fields: { token }, button: `Sign in as ${found.email}` },
        });
      },
      POST: async ({ request }) => {
        const ctx = await context(request);
        if (ctx instanceof Response) return ctx;
        const { token = "" } = await formFields(request);
        const found = token ? await consumeMagicLink(ctx.db, token) : null;
        if (!found) return new Response(null, { status: 303, headers: { location: "/login?error=expired", "cache-control": "no-store" } });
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
          status: 303,
          headers: cookieHeaders({ location: safeNext(found.next), "cache-control": "no-store" }, sessionCookies(request, session.token, session.maxAge)),
        });
      },
    },
  },
});
