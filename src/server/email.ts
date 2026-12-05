import type { Env } from "@/server/env";
import { cleanName, quoteData } from "@/server/rules/text";

export type SendResult = { sent: boolean; provider: "resend" | "log" };

/**
 * Magic-link email. Resend when RESEND_API_KEY is set; otherwise the link is only logged (locally).
 * Org and brand names are typed by customers, so they never go in the subject. In the body they appear quoted,
 * cleaned of links, email addresses and phone numbers, and capped (src/server/rules/text.ts).
 */
export async function sendMagicLink(
  env: Env,
  to: string,
  link: string,
  purpose: "signin" | "invite",
  orgName?: string,
  brandName?: string | null,
): Promise<SendResult> {
  const org = quoteData(orgName, 60, "");
  const brand = cleanName(brandName, 40);
  const subject = purpose === "invite" ? "Your Dry Run Cyber security training is ready" : "Your Dry Run Cyber sign-in link";
  const lead =
    purpose === "invite"
      ? brand
        ? `Your IT provider (shown in your portal as ${quoteData(brand, 40)}) has set up security training${org ? ` for ${org}` : " for your team"} on Dry Run Cyber. You play it as a first-person night shift: real calls, real consequences, about twenty minutes.`
        : `You've been invited to Dry Run Cyber${org ? ` by the workspace ${org}` : ""}: security awareness training you play as a first-person night shift. If you weren't expecting this, you can ignore it: nothing happens unless you open the link.`
      : "Here's your link to sign in to Dry Run Cyber.";
  // An MSP that set its brand sends invites under its own (cleaned) name; Dry Run Cyber stays as the platform.
  const from = purpose === "invite" && brand ? `${brand.replace(/[<>",;:()@]/g, "")} via Dry Run Cyber <hello@dryruncyber.com>` : "Dry Run Cyber <hello@dryruncyber.com>";
  return sendLinkEmail(env, to, link, { subject, lead, button: purpose === "invite" ? "Start your shift" : "Sign in", from });
}

/**
 * A one-time sign-in link wrapped in our own words: a trial that's ready, a partner portal that's live.
 * `lead` may hold several paragraphs separated by blank lines.
 */
export async function sendLinkEmail(
  env: Env,
  to: string,
  link: string,
  opts: { subject: string; lead: string; button: string; from?: string; after?: string; expiresIn?: string },
): Promise<SendResult> {
  const { subject, lead, button } = opts;
  const from = opts.from ?? "Dry Run Cyber <hello@dryruncyber.com>";
  const after = opts.after ? `\n\n${opts.after}` : "";
  const within = opts.expiresIn ?? "15 minutes";
  const text = `${lead}\n\nOpen this link within ${within}:\n${link}\n\nAfter that, sign in any time at dryruncyber.com/login with this email. If you didn't ask for this, you can ignore this email.${after}`;
  const paras = (t: string) =>
    t
      .split(/\n\n+/)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
      .join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#101319">
${paras(lead)}
<p><a href="${escapeHtml(link)}" style="display:inline-block;background:#8b2cf5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(button)}</a></p>
<p style="color:#555">The link works once and expires in ${escapeHtml(within)}. After that, sign in any time at dryruncyber.com/login with this email. If you didn't ask for this, ignore this email.</p>${opts.after ? `\n${paras(opts.after)}` : ""}</div>`;

  if (!env.RESEND_API_KEY) {
    // A sign-in link in a log is a sign-in for anyone who can read the log: only ever print it on a local dev server.
    if (isLocalLink(link)) console.log(`[email] link for ${to} (${subject}): ${link}`);
    else console.warn(`[email] not sent (no RESEND_API_KEY): ${subject}. The link is not logged.`);
    return { sent: false, provider: "log" };
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, text, html }),
  });
  if (!res.ok) {
    console.error(`[email] resend failed ${res.status}: ${await res.text().catch(() => "")}`);
    return { sent: false, provider: "resend" };
  }
  return { sent: true, provider: "resend" };
}

/** A plain notification or confirmation email. Logged instead of sent when Resend isn't set up. */
export async function sendMail(env: Env, to: string, subject: string, text: string, replyTo?: string, html?: string): Promise<SendResult> {
  if (!env.RESEND_API_KEY) {
    console.log(`[email] (not sent, no RESEND_API_KEY): ${subject}`);
    return { sent: false, provider: "log" };
  }
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ from: "Dry Run Cyber <hello@dryruncyber.com>", to: [to], subject, text, ...(html ? { html } : {}), ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  if (!res.ok) {
    console.error(`[email] resend failed ${res.status}`);
    return { sent: false, provider: "resend" };
  }
  return { sent: true, provider: "resend" };
}

/** True when the link points at this machine (wrangler dev), never in production. */
function isLocalLink(link: string): boolean {
  try {
    const h = new URL(link).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]";
  } catch {
    return false;
  }
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
}
