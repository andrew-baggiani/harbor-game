import { createFileRoute } from "@tanstack/react-router";
import { cookieHeaders } from "@/server/http";
import { getDb, getEnv } from "@/server/env";
import { consumeConfirmation, peekConfirmation } from "@/server/confirm";
import { confirmPartnerApplication, confirmSelfTrial, confirmWaitlist } from "@/server/leads";
import { formFields, page } from "@/server/page";
import { sessionCookies } from "@/server/auth";

// GET ?token= shows a "Confirm" page (scanners and link previews only ever GET, so they can't use the link up);
// POST token= does it: a partner application goes through, or a self-serve trial is created and its admin signed in.
export const Route = createFileRoute("/api/confirm")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const db = await getDb();
        if (!db) return page({ title: "Not available", lead: "The portal database isn't connected here.", status: 503 });
        const token = new URL(request.url).searchParams.get("token") ?? "";
        const row = await peekConfirmation(db, token);
        if (!row) return expired();
        return page({
          title: row.kind === "partner" ? "Confirm your partner application" : row.kind === "waitlist" ? "Confirm your place on the waitlist" : "Confirm your free trial",
          lead: `For ${row.email}. Press the button to confirm this is your email address.`,
          form: { action: "/api/confirm", fields: { token }, button: row.kind === "partner" ? "Confirm my application" : row.kind === "waitlist" ? "Confirm my place" : "Confirm and start my trial" },
        });
      },
      POST: async ({ request }) => {
        const db = await getDb();
        if (!db) return page({ title: "Not available", lead: "The portal database isn't connected here.", status: 503 });
        const env = await getEnv();
        const { token = "" } = await formFields(request);
        const row = await consumeConfirmation(db, token);
        if (!row) return expired();
        const origin = new URL(request.url).origin;
        if (row.kind === "partner") {
          const out = await confirmPartnerApplication(db, env, origin, row.lead_id);
          if ("approved" in out && out.approved)
            return page({ title: "You're approved", lead: "Thanks for confirming. Your partner portal is ready: we've emailed you a sign-in link to it." });
          return page({ title: "Thanks, you're confirmed", lead: "Your application is confirmed and waiting for a quick review. We reply within two business days, usually sooner." });
        }
        if (row.kind === "waitlist") {
          const w = await confirmWaitlist(db, row.lead_id, row.email);
          if ("error" in w) return page({ title: "That didn't work", lead: String(w.error), status: 400 });
          return page({
            title: "You're on the list",
            lead: w.founder
              ? "Confirmed. You've locked in founding pricing, and we'll email you the moment it opens. Want your team on a free 14-day trial before then? Start one from the pricing page."
              : "Confirmed. We'll email you the moment it opens.",
            link: { href: "/pricing", label: "See pricing" },
          });
        }
        const out = await confirmSelfTrial(db, env, row.lead_id, row.email);
        if ("error" in out) return page({ title: "That didn't work", lead: String(out.error), status: 400 });
        // The mailbox owner just proved it's theirs: sign them straight in to their workspace.
        return new Response(null, {
          status: 303,
          headers: cookieHeaders({ location: out.next, "cache-control": "no-store" }, sessionCookies(request, out.session.token, out.session.maxAge)),
        });
      },
    },
  },
});

function expired() {
  return page({ title: "That link has expired", lead: "It may have been used already, or it's more than a day old. Fill in the form on the website again.", link: { href: "/", label: "Back to the website" }, status: 410 });
}
