import { createFileRoute } from "@tanstack/react-router";
import { afterHoursEnabled, nightShiftsForOrg, setAfterHoursEnabled } from "@/server/afterhours";
import { guard, requireAccess } from "@/server/auth";
import { addLearners, assertOrgAdmin, createMagicLink, createOrg, normEmail, orgDetail, setCampaign, setDisplayName, setLeaderboardEnabled, setTrack, type TrackId } from "@/server/db";
import { sendMagicLink } from "@/server/email";
import { bad, isLocal, json, readJson } from "@/server/http";
import { brandForOrg } from "@/server/brand";
import { cleanProgram, programFor, type Program } from "@/content/week/program";
import { isPackage } from "@/content/week/packages";
import { orgProgram } from "@/server/program";
import { sendOrgReport } from "@/server/report";
import { readImport } from "@/server/directory";
import { take, type Limit } from "@/server/ratelimit";

/** Invite emails: per workspace per hour, and per admin per day. */
const inviteLimits = (orgId: string, userId: string): Limit[] => [
  { key: `invite:org:${orgId}`, limit: 1000, seconds: 3600 },
  { key: `invite:user:${userId}`, limit: 2000, seconds: 86400 },
];
/** Reminder emails: per workspace and per admin, per day (on top of one per person every 15 minutes). */
const remindLimits = (orgId: string, userId: string): Limit[] => [
  { key: `remind:org:${orgId}`, limit: 1000, seconds: 86400 },
  { key: `remind:user:${userId}`, limit: 2000, seconds: 86400 },
];

type Body = {
  action?: "create" | "invite" | "remind" | "campaign" | "settings" | "displayName" | "track" | "reportPreview";
  userId?: string;
  track?: string;
  on?: boolean;
  next?: string;
  orgId?: string;
  name?: string;
  domain?: string;
  emails?: string;
  dueAt?: string | null;
  /** The training program: required shifts, pace, sprint window in days. */
  shifts?: string[];
  pace?: string;
  windowDays?: number;
  /** Package (short | full | week) and add-ons (newHire, drills). src/content/week/packages.ts */
  package?: string;
  extras?: { newHire?: boolean; drills?: boolean };
  leaderboardEnabled?: boolean;
  /** The After Hours bonus offer after Monday (src/server/afterhours.ts). */
  afterHoursEnabled?: boolean;
  displayName?: string | null;
};

/** Where an invite or reminder link may send someone. */
const NEXT_OK = /^\/(reminder|two-minute-drill|play\?cut=express|week\/[a-z-]+)$/;

/** Where an invite lands by default: the first shift this org's package asks of someone joining today. */
async function landing(db: Parameters<typeof orgProgram>[0], orgId: string): Promise<string> {
  const first = programFor(await orgProgram(db, orgId), Date.now()).shifts[0] ?? "monday";
  if (first === "monday") return "/play";
  if (first === "monday-express") return "/play?cut=express";
  return `/week/${first}`;
}

// GET ?org= → learners, status and score (admins). POST actions below.
export const Route = createFileRoute("/api/org")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const q = new URL(request.url).searchParams;
          const orgId = q.get("org");
          if (!orgId) return bad("org required");
          // ?import=<id>: the people a directory import found, for the admin to choose from.
          const imp = q.get("import");
          if (imp) return json((await readImport(ctx.db, ctx.access, orgId, imp)) ?? { provider: null, people: [] });
          const d = await orgDetail(ctx.db, ctx.access, orgId);
          // After Hours (bonus): the client's switch, and each person's cosmetic "Night shift" tier. Kept out of
          // orgDetail, so the API, reports and evidence never see it.
          const [afterHoursOn, nights] = await Promise.all([afterHoursEnabled(ctx.db, orgId), nightShiftsForOrg(ctx.db, orgId).catch(() => new Map())]);
          return json({ ...d, org: { ...d.org, afterHoursEnabled: afterHoursOn }, learners: d.learners.map((l) => ({ ...l, nightShift: afterHoursOn ? (nights.get(l.userId) ?? null) : null })) });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const body = (await readJson<Body>(request)) ?? {};
          const { db, access } = ctx;

          if (body.action === "create") {
            const name = body.name?.trim().slice(0, 120);
            if (!name) return bad("Name your organization.");
            return json(await createOrg(db, access, { name, domain: body.domain?.trim() || null, package: isPackage(body.package) ? body.package : null }));
          }
          if (!body.orgId) return bad("orgId required");

          if (body.action === "invite") {
            // Accept a pasted list or a CSV: any token that looks like an email.
            const raw = (body.emails ?? "").split(/[\s,;]+/).map((e) => normEmail(e.replace(/^["']|["']$/g, ""))).filter(Boolean) as string[];
            const emails = [...new Set(raw)].slice(0, 500);
            if (!emails.length) return bad("Paste at least one email address.");
            await assertOrgAdmin(db, access, body.orgId);
            // Invite emails per workspace and per admin (counted up front, so a refused batch sends nothing).
            const wait = await take(db, inviteLimits(body.orgId, access.user.id), emails.length);
            if (wait !== null) return bad(`That's more invites than we send in a short time. Try again in ${Math.ceil(wait / 60)} minutes, or email hello@dryruncyber.com to lift it.`, 429);
            const { added, already } = await addLearners(db, access, body.orgId, emails);
            const origin = new URL(request.url).origin;
            const org = await db.prepare("SELECT name FROM orgs WHERE id = ?").bind(body.orgId).first<{ name: string }>();
            const brand = await brandForOrg(db, body.orgId);
            const devLinks: Record<string, string> = {};
            let provider = "log";
            for (const u of added) {
              // The link carries the invite: signing in through it is how someone with an existing account accepts.
              const token = await createMagicLink(db, u.id, body.next && NEXT_OK.test(body.next) ? body.next : await landing(db, body.orgId), u.membershipId);
              const link = `${origin}/api/auth/verify?token=${encodeURIComponent(token)}`;
              const sent = await sendMagicLink(ctx.env, u.email, link, "invite", org?.name, brand?.name);
              provider = sent.provider;
              if (sent.provider === "log" && isLocal(request)) devLinks[u.email] = link;
            }
            return json({ invited: added.map((u) => u.email), already, provider, ...(Object.keys(devLinks).length ? { devLinks } : {}) });
          }
          if (body.action === "track") {
            if (!body.orgId || !body.userId || !body.track) return bad("orgId, userId and track required");
            return json(await setTrack(db, access, body.orgId, body.userId, body.track as TrackId, !!body.on));
          }

          if (body.action === "remind") {
            // Fresh sign-in links for learners already on the team (at most one per person every 15 minutes).
            const org = await assertOrgAdmin(db, access, body.orgId);
            const wanted = new Set((body.emails ?? "").split(/[\s,;]+/).map((e) => normEmail(e)).filter(Boolean) as string[]);
            const { results: team } = await db
              .prepare("SELECT u.id, u.email, m.id AS membership_id, m.status FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? AND m.role = 'learner'")
              .bind(body.orgId)
              .all<{ id: string; email: string; membership_id: string; status: string }>();
            const origin = new URL(request.url).origin;
            const reminded: string[] = [];
            const skipped: string[] = [];
            const devLinks: Record<string, string> = {};
            const targets = team.filter((t) => wanted.has(t.email)).slice(0, 200);
            const wait = await take(db, remindLimits(body.orgId, access.user.id), Math.max(1, targets.length));
            if (wait !== null) return bad(`That's more reminders than we send in a day. Try again in ${Math.ceil(wait / 3600)} hours.`, 429);
            for (const u of targets) {
              const recent = await db
                .prepare("SELECT COUNT(*) AS n FROM magic_links WHERE user_id = ? AND expires_at > ?")
                .bind(u.id, Date.now())
                .first<{ n: number }>();
              if ((recent?.n ?? 0) > 0) {
                skipped.push(u.email);
                continue;
              }
              const token = await createMagicLink(db, u.id, body.next && NEXT_OK.test(body.next) ? body.next : await landing(db, body.orgId), u.status === "pending" ? u.membership_id : null);
              const link = `${origin}/api/auth/verify?token=${encodeURIComponent(token)}`;
              const sent = await sendMagicLink(ctx.env, u.email, link, "invite", org.name, (await brandForOrg(db, body.orgId))?.name);
              if (sent.provider === "log" && isLocal(request)) devLinks[u.email] = link;
              reminded.push(u.email);
            }
            return json({ reminded, skipped, ...(Object.keys(devLinks).length ? { devLinks } : {}) });
          }
          if (body.action === "reportPreview") {
            await assertOrgAdmin(db, access, body.orgId);
            return json({ sent: await sendOrgReport(db, ctx.env, body.orgId, { to: [access.user.email], preview: true }), to: access.user.email });
          }
          if (body.action === "campaign") {
            const dueAt = body.dueAt ? Date.parse(body.dueAt) : null;
            if (body.dueAt && Number.isNaN(dueAt)) return bad("Bad due date");
            const program = cleanProgram({
              shifts: Array.isArray(body.shifts) ? body.shifts.map(String) : undefined,
              pace: body.pace as Program["pace"],
              windowDays: body.windowDays,
              dueAt,
              package: isPackage(body.package) ? body.package : undefined,
              extras: { newHire: !!body.extras?.newHire, drills: !!body.extras?.drills },
            });
            return json(await setCampaign(db, access, body.orgId, program));
          }
          if (body.action === "settings") {
            // Each switch only when it's sent: turning one on or off leaves the other alone.
            if (typeof body.leaderboardEnabled === "boolean") await setLeaderboardEnabled(db, access, body.orgId, body.leaderboardEnabled);
            if (typeof body.afterHoursEnabled === "boolean") await setAfterHoursEnabled(db, access, body.orgId, body.afterHoursEnabled);
            return json({ ok: true });
          }
          if (body.action === "displayName") {
            const name = body.displayName?.trim().slice(0, 40) || null;
            await setDisplayName(db, access, body.orgId, name);
            return json({ ok: true, displayName: name });
          }
          return bad("Unknown action");
        }),
    },
  },
});
