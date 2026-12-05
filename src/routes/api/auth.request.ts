import { createFileRoute } from "@tanstack/react-router";
import { context } from "@/server/auth";
import { createSignInLink, normEmail } from "@/server/db";
import { ipKey, take } from "@/server/ratelimit";
import { sendMagicLink } from "@/server/email";
import { bad, isLocal, json, readJson, safeNext } from "@/server/http";

// POST { email, next? } → emails a one-time sign-in link (15 minutes). Anyone can request a link;
// what they can see after signing in depends on their memberships. No account row is created until a link is used.
export const Route = createFileRoute("/api/auth/request")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const ctx = await context(request);
        if (ctx instanceof Response) return ctx;
        const body = await readJson<{ email?: string; next?: string }>(request);
        const email = normEmail(body?.email ?? "");
        if (!email) return bad("Enter a valid work email.");
        // Per address, per network and overall (D1 counters): one inbox can't be flooded, and nobody can spray links.
        const wait = await take(ctx.db, [
          { key: `signin:email:${email}`, limit: 15, seconds: 86400 },
          { key: `signin:ip:${await ipKey(request)}`, limit: 30, seconds: 3600 },
          { key: "signin:all", limit: 1000, seconds: 3600 },
        ]);
        if (wait !== null) return new Response(JSON.stringify({ error: "Too many sign-in requests. Wait a little and try again, or use the latest email." }), { status: 429, headers: { "content-type": "application/json", "cache-control": "no-store", "retry-after": String(wait) } });
        const out = await createSignInLink(ctx.db, email, safeNext(body?.next));
        if ("tooMany" in out) return bad("Too many sign-in links. Use the latest email or wait 15 minutes.", 429);
        const token = out.token;
        const link = `${new URL(request.url).origin}/api/auth/verify?token=${encodeURIComponent(token)}`;
        const sent = await sendMagicLink(ctx.env, email, link, "signin");
        return json({ ok: true, provider: sent.provider, ...(sent.provider === "log" && isLocal(request) ? { devLink: link } : {}) });
      },
    },
  },
});
