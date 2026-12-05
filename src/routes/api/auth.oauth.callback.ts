import { audit } from "@/server/audit";
import { createFileRoute } from "@tanstack/react-router";
import { context, sessionCookies } from "@/server/auth";
import { createSession, findOrCreateUser } from "@/server/db";
import { safeNext } from "@/server/http";
import {
  SignInError,
  clearPending,
  finishImport,
  finishSignIn,
  pendingImport,
} from "@/server/oauth";
import { assertOrgAdmin } from "@/server/db";
import { saveImport } from "@/server/directory";

// Microsoft and Google send the browser back here. Same session as a magic link once the email is verified.
export const Route = createFileRoute("/api/auth/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const ctx = await context(request);
        if (ctx instanceof Response) return ctx;
        const headers = new Headers({ "cache-control": "no-store" });
        headers.append("set-cookie", clearPending(request));
        // A directory import: the admin is already signed in here; read their directory once and hand the list to the portal.
        const imp = pendingImport(request);
        if (imp) {
          try {
            if (!ctx.access) throw new SignInError("state");
            await assertOrgAdmin(ctx.db, ctx.access, imp);
            const out = await finishImport(ctx.env, request);
            const id = await saveImport(
              ctx.db,
              out.orgId,
              ctx.access.user.id,
              out.provider,
              out.people,
            );
            await audit(ctx.db, request, {
              userId: ctx.access.user.id,
              email: ctx.access.user.email,
              area: "org",
              action: "directory_import",
              target: `orgId=${imp} people=${out.people.length}`,
            });
            headers.set("location", `/portal?o=${encodeURIComponent(imp)}&t=people&import=${id}`);
          } catch (err) {
            const code = err instanceof SignInError ? err.code : "failed";
            if (!(err instanceof SignInError)) console.error("[import]", err);
            const detail =
              err instanceof SignInError && err.detail
                ? `&import_detail=${encodeURIComponent(err.detail)}`
                : "";
            headers.set(
              "location",
              `/portal?o=${encodeURIComponent(imp)}&t=people&import_error=${code}${detail}`,
            );
          }
          return new Response(null, { status: 302, headers });
        }
        try {
          const { email, next } = await finishSignIn(ctx.env, request);
          const user = await findOrCreateUser(ctx.db, email);
          const session = await createSession(ctx.db, user.id);
          await audit(ctx.db, request, {
            userId: user.id,
            email: user.email,
            area: "auth",
            action: "signin_sso",
          });
          for (const c of sessionCookies(request, session.token, session.maxAge)) headers.append("set-cookie", c);
          headers.set("location", safeNext(next));
        } catch (err) {
          const code = err instanceof SignInError ? err.code : "failed";
          if (!(err instanceof SignInError)) console.error("[oauth]", err);
          headers.set("location", `/login?error=sso_${code}`);
        }
        return new Response(null, { status: 302, headers });
      },
    },
  },
});
