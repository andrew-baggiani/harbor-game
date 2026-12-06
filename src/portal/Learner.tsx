// A learner's home, and the first-run setup for someone with no workspace yet.
import { PackagePicker } from "@/portal/PackagePicker";
import { NEW_TEAM_PACKAGE, type PackageId } from "@/content/week/packages";
import { useEffect, useState, type FormEvent } from "react";
import { setPlayOrg } from "@/game/playOrg";
import { AGENTS_ENTRY, AI_ENTRY, WEEK } from "@/game/week";
import { minutesFor, shiftName } from "@/content/week/order";
import { programLock, schedule } from "@/content/week/program";
import { api, type Brand, type Me, type Membership } from "@/site/portal-api";
import { Podium, useBoard } from "@/portal/Org";
import { NightShiftBadge } from "@/game/afterhours/Badge";
import { CompanyRulesCard } from "@/portal/Playbook";
import type { View } from "@/routes/portal";
import { Building, Check, Gauge, Hud, LiveDot, Lock, Panel, PanelHead, Play, SCENARIOS, Users, btn, field, shortDate, useToast } from "@/portal/ui";

const ENTRIES = [
  ...WEEK.map((w) => ({ id: w.day.toLowerCase(), day: w.day, title: w.title, href: w.href })),
  AI_ENTRY,
  AGENTS_ENTRY,
  // Packages (src/content/week/packages.ts).
  { id: "monday-express", day: "Monday Express", title: "Five decisions from Monday night", href: "/play?cut=express" },
  { id: "newhire", day: "New-hire shift", title: "Your first week", href: "/week/newhire" },
];
const entry = (id: string) => ENTRIES.find((e) => e.id === id) ?? { id, day: shiftName(id), title: "", href: `/week/${id}` };

type Row = { id: string; day: string; title: string; href: string; state: "done" | "open" | "later" | "locked"; note: string; minutes: number };

/** The learner's own program, in order, with what's done, what's open now and when the rest opens. */
function plan(done: string[], lp: Me["program"], allShifts: boolean): Row[] {
  const finished = new Set(done);
  const ids = lp?.program.shifts ?? ["monday", ...WEEK.slice(1).map((w) => w.day.toLowerCase()), "ai"];
  // Program start is stored in milliseconds; a few early workspaces stored seconds.
  const ctx = lp ? { program: lp.program, start: lp.start < 1e11 ? lp.start * 1000 : lp.start, now: Date.now() } : null;
  const dueAt = lp ? schedule(lp.program, ctx!.start) : [];
  return ids.map((id, i) => {
    const e = entry(id);
    const lock = allShifts ? ({ open: true } as const) : programLock(id, finished, ctx);
    const due = dueAt[i]?.dueAt;
    const state: Row["state"] = finished.has(id) ? "done" : lock.open ? "open" : "opensAt" in lock ? "later" : "locked";
    const note =
      state === "done"
        ? "Finished"
        : state === "open"
          ? due && lp?.program.pace !== "monthly"
            ? due < Date.now()
              ? `Open now · was due ${shortDate(due)}`
              : `Open now · due ${shortDate(due)}`
            : "Open now"
          : state === "later" && "opensAt" in lock
            ? `Opens ${shortDate((lock as { opensAt: number }).opensAt)}`
            : !lock.open
              ? `After ${shiftName(lock.needs)}`
              : "";
    return { id, day: e.day, title: e.title, href: e.href, state, note, minutes: minutesFor(id) };
  });
}

export function LearnerHome({ orgId, membership, brand, me: meAll }: { orgId: string; membership?: Membership; brand?: Brand | null; me?: Me | null }) {
  const board = useBoard(orgId);
  // Training for this org from now on: the game files decisions under it. The program and progress shown are its own.
  const [meOrg, setMeOrg] = useState<Me | null>(null);
  useEffect(() => {
    setPlayOrg(orgId);
    if (meAll?.learnerOrg === orgId) return;
    api<Me>(`/api/me?org=${encodeURIComponent(orgId)}`).then(setMeOrg).catch(() => {});
  }, [orgId, meAll?.learnerOrg]);
  const me = meAll?.learnerOrg === orgId ? meAll : (meOrg ?? meAll);
  const toast = useToast();
  const [name, setName] = useState(membership?.displayName ?? "");
  const [saving, setSaving] = useState(false);
  const mine = board?.rows.find((r) => r.you);
  const own = me?.learnerOrg === orgId;
  const done = own ? (me?.done ?? []) : mine?.complete ? ["monday"] : [];
  const rows = plan(done, own ? (me?.program ?? null) : null, !!me?.allShifts);
  const finished = rows.filter((r) => r.state === "done").length;
  const next = rows.find((r) => r.state === "open");
  const upcoming = rows.find((r) => r.state === "later" || r.state === "locked");
  const allDone = finished === rows.length;
  const started = finished > 0 || (mine?.score ?? 0) > 0;
  // Short Shift has Monday Express instead of Monday; the new-hire shift can come first. Then "Monday" isn't the hook.
  const mondayFirst = rows[0]?.id === "monday" || !own || !me?.program;
  const mondayDone = mondayFirst ? done.includes("monday") : true;
  const drills = own && me?.program?.program.extras?.drills;

  const headline = allDone ? "All done. Nicely handled." : !started ? "Your shift starts tonight." : !mondayDone ? "Pick up where you left off." : next ? `Next up: ${next.day}.` : "You're caught up.";
  const body = allDone
    ? "You've finished everything your team asked for. Replay any shift whenever you like; your best run is the one that counts."
    : !started
      ? mondayFirst
        ? "Monday is about 20 minutes: nine decisions across one night shift, from the front door to the wire. Make the call and see what happens next."
        : `${next ? `${next.day}${next.title ? `: ${next.title.toLowerCase()}` : ""}. ` : ""}About ${next?.minutes ?? 15} minutes. Make the call and see what happens next.`
      : !mondayDone
        ? "Monday saves as you go. Jump back in and finish the night."
        : next
          ? `${next.title ? `${next.title}. ` : ""}About ${next.minutes} minutes. Each shift is short and stands on its own.`
          : upcoming
            ? `Your next shift, ${upcoming.day}, ${upcoming.state === "later" ? upcoming.note.toLowerCase() : "opens soon"}. We'll email you a link when it does.`
            : "";
  const cta = !mondayDone
    ? { href: "/play", label: started ? "Resume Monday" : "Start Monday" }
    : next
      ? { href: next.href, label: `Play ${next.day}` }
      : { href: rows[0]?.href ?? "/play", label: `Replay ${rows[0]?.day ?? "Monday"}` };

  return (
    <div className="space-y-6">
      <section className="aurora px-5 py-7 sm:px-10 sm:py-10" aria-labelledby="learner-h">
        <div className="flex flex-col gap-7 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            {brand ? (
              <p className="mb-5 flex items-center gap-3 text-sm text-site-mist">
                {brand.logo ? <img src={brand.logo} alt={brand.name} className="h-10 max-w-[170px] rounded-lg bg-white/95 object-contain px-2 py-1" /> : null}
                <span>
                  Training from <span className="font-semibold text-site-paper">{brand.name}</span>
                </span>
              </p>
            ) : null}
            <Hud>{membership?.orgName ?? "Your team"}</Hud>
            <h1 id="learner-h" className="display mt-2 text-[clamp(2rem,5vw,3.4rem)] font-extrabold leading-[1.02]" style={{ fontStretch: "118%" }}>
              {headline}
            </h1>
            {body ? <p className="mt-4 text-[17px] leading-relaxed text-site-mist">{body}</p> : null}
            <a href={cta.href} className={`${btn.primary} mt-7 w-full !px-6 !py-3.5 text-[17px] sm:w-auto`}>
              <Play /> {cta.label}
            </a>
            {drills ? (
              <a href="/two-minute-drill" className="ml-0 mt-3 block text-sm text-site-mist underline underline-offset-4 sm:ml-5 sm:inline-block">
                This month's two-minute drill
              </a>
            ) : null}
          </div>
          <div className={`items-center gap-5 md:flex-col md:gap-4 ${started ? "flex" : "hidden md:flex"}`}>
            <Gauge value={rows.length ? Math.round((finished / rows.length) * 100) : 0} size={148} sub={`${finished} of ${rows.length} shifts`} label="of your training finished" />
            {mine && started && board?.enabled ? (
              <div className="rounded-2xl border border-white/10 bg-black/25 px-5 py-3 text-center backdrop-blur-sm">
                <Hud>Team rank</Hud>
                <div className="num mt-1 text-3xl font-extrabold">#{mine.rank}</div>
                <div className="num text-sm text-site-mist">{mine.score} points</div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-6">
          <Panel>
            <PanelHead title="Your shifts" hint={me?.allShifts ? "As an admin, every shift is open to you, in any order." : own && me?.program ? "In order. Each one opens when the one before is done." : "Short shifts, each one on its own."} />
            <ol className="mt-4 space-y-1.5">
              {rows.map((r, i) => (
                <li key={r.id}>
                  <div className={`flex items-center gap-3.5 rounded-2xl px-3 py-3 ${r.state === "open" ? "bg-site-violet/[0.09] ring-1 ring-inset ring-site-violet/30" : ""}`}>
                    <span
                      className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold ${r.state === "done" ? "bg-site-mint/15 text-site-mint" : r.state === "open" ? "bg-site-violet text-site-paper" : "bg-white/[0.05] text-site-dim"}`}
                      aria-hidden="true"
                    >
                      {r.state === "done" ? <Check size={17} /> : r.state === "open" ? <Play size={14} /> : r.state === "later" ? <Lock size={15} /> : <span className="num">{i + 1}</span>}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold leading-snug">
                        {r.day}
                        {r.title ? <span className="font-normal text-site-dim"> · {r.title}</span> : null}
                      </span>
                      <span className={`block text-[13px] ${r.state === "done" ? "text-site-mint" : r.state === "open" ? "text-site-violet-hi" : "text-site-dim"}`}>
                        {r.note} · about {r.minutes} min
                      </span>
                    </span>
                    {r.state === "open" || r.state === "done" ? (
                      <a href={r.href} className={`${r.state === "open" ? btn.primary : btn.ghost} !px-3.5 !py-2 text-sm`}>
                        {r.state === "open" ? "Play" : "Replay"}
                        <span className="sr-only"> {r.day}</span>
                      </a>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
          <Panel>
            <PanelHead title="Team standings" action={<LiveDot />} />
            <div className="mt-8">
              <Podium board={board} />
            </div>
          </Panel>
        </div>
        <div className="space-y-6">
          {own ? <CompanyRulesCard /> : null}
          {own && me?.nightShift?.tier ? (
            <Panel>
              <div className="flex items-center gap-4">
                <NightShiftBadge tier={me.nightShift.tier} size={64} />
                <div className="min-w-0">
                  <Hud>After Hours · bonus</Hud>
                  <div className="mt-1 text-lg font-bold">Night shift: {me.nightShift.tier}</div>
                  <p className="mt-1 text-[13.5px] leading-snug text-site-mist">
                    {me.nightShift.missions} of 4 missions, {me.nightShift.files} of 5 Dry Run files. Just for fun: it doesn't change your training record.
                  </p>
                </div>
              </div>
            </Panel>
          ) : null}
          <Panel>
            <PanelHead title="Your name on the board" hint="Leave it blank to stay anonymous as “Teammate N”." />
            <form
              className="mt-4 flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                try {
                  await api("/api/org", { action: "displayName", orgId, displayName: name });
                  toast(name.trim() ? `You'll show as ${name.trim()}.` : "You're anonymous on the board.");
                } catch (err) {
                  toast((err as Error).message, "err");
                }
                setSaving(false);
              }}
            >
              <label htmlFor="dn" className="sr-only">
                Display name
              </label>
              <input id="dn" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="First name and an initial" className={field} />
              <button type="submit" disabled={saving} className={btn.ghost}>
                {saving ? "Saving…" : "Save"}
              </button>
            </form>
          </Panel>
          <Panel>
            <PanelHead title="What Monday covers" hint="Nine moments, about 20 minutes." />
            <ul className="mt-4 space-y-2 text-[14.5px] text-site-mist">
              {SCENARIOS.map((s) => (
                <li key={s.id} className="flex items-center gap-2.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-site-violet-hi" /> {s.name}
                </li>
              ))}
            </ul>
          </Panel>
          <MyOrgs />
          <Panel>
            <PanelHead title="Stuck or unsure?" />
            <p className="mt-2 text-[14.5px] leading-relaxed text-site-mist">
              There's nothing to install. It runs in your browser, on a phone or a computer. If something looks off, tell whoever invited you{brand ? ` at ${brand.name}` : ""}.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}

export function Setup({ onDone }: { onDone: (v: View) => void }) {
  const [kind, setKind] = useState<"partner" | "org">("partner");
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  // New self-serve teams start on Full Shift unless they pick another package.
  const [pkg, setPkg] = useState<PackageId>(NEW_TEAM_PACKAGE);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      if (kind === "org") {
        const o = await api<{ id: string }>("/api/org", { action: "create", name, domain, package: pkg });
        onDone({ kind: "org", id: o.id, tab: "people" });
      } else {
        // Partner workspaces come from an approved application.
        window.location.href = "/partners#apply";
        return;
      }
    } catch (error) {
      setErr((error as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <MyOrgs />
      </div>
      <section className="aurora px-6 py-9 sm:px-10">
        <Hud>Welcome</Hud>
        <h1 className="display mt-2 text-[clamp(2rem,4.6vw,3rem)] font-extrabold leading-[1.03]" style={{ fontStretch: "118%" }}>
          Let's set up your workspace.
        </h1>
        <p className="mt-3 text-[17px] text-site-mist">Takes a minute. If someone invited you to play, open the link in their email instead.</p>
      </section>
      <form onSubmit={submit} className="panel mt-6 space-y-6">
        <fieldset>
          <legend className="text-sm font-semibold">Who's this for?</legend>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {(
              [
                ["partner", "My MSP's clients", "Apply for partner access: 25 free internal seats, one portal for every client.", <Building key="i" size={22} />],
                ["org", "My own company", "Start a free 14-day trial for up to 10 people.", <Users key="i" size={22} />],
              ] as const
            ).map(([k, label, hint, icon]) => (
              <label key={k} className={`flex cursor-pointer gap-3 rounded-2xl border p-4 transition ${kind === k ? "border-site-violet bg-site-violet/10" : "border-white/10 hover:border-white/20"}`}>
                <input type="radio" name="kind" className="sr-only" checked={kind === k} onChange={() => setKind(k)} />
                <span className={kind === k ? "text-site-violet-hi" : "text-site-dim"}>{icon}</span>
                <span>
                  <span className="block font-semibold">{label}</span>
                  <span className="mt-0.5 block text-sm text-site-dim">{hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {kind === "org" ? (
          <>
            <div>
              <label htmlFor="name" className="block text-sm font-semibold">
                Company name
              </label>
              <input id="name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kittredge Freight" className={`mt-2 ${field}`} />
            </div>
            <div>
              <label htmlFor="domain" className="block text-sm font-semibold">
                Email domain <span className="font-normal text-site-dim">(optional)</span>
              </label>
              <input id="domain" placeholder="company.com" value={domain} onChange={(e) => setDomain(e.target.value)} className={`mt-2 ${field}`} />
              <p className="mt-2 text-sm text-site-dim">Invites to other domains get a warning first, so nobody outside the company is added by mistake.</p>
            </div>
            <fieldset>
              <legend className="text-sm font-semibold">How much time can each person spare a year?</legend>
              <p className="mt-1 text-sm text-site-dim">You can change this any time on the Training program tab.</p>
              <div className="mt-3">
                <PackagePicker value={pkg} onChange={setPkg} compact />
              </div>
            </fieldset>
          </>
        ) : (
          <p className="rounded-2xl border border-white/[0.07] bg-black/20 px-4 py-3.5 text-[15px] leading-relaxed text-site-mist">
            Partner workspaces open from a short application. MSPs applying from a business email usually get their portal straight away.
          </p>
        )}
        {err ? (
          <p className="text-sm text-site-alarm" role="alert">
            {err}
          </p>
        ) : null}
        <button type="submit" disabled={busy || (kind === "org" && !name.trim())} className={`${btn.primary} w-full !py-3`}>
          {kind === "partner" ? "Apply for partner access" : busy ? "Creating…" : "Start the free trial"}
        </button>
      </form>
    </div>
  );
}

type MyOrg = { membershipId: string; orgId: string; orgName: string; partnerName: string | null; status: "active" | "pending" };

/**
 * "Your organizations": every org this person trains with, and invites waiting for them. Someone who already had an
 * account joins a new org only by accepting here (or by signing in through the invite's link), and can leave any.
 */
export function MyOrgs({ onChanged }: { onChanged?: () => void }) {
  const [orgs, setOrgs] = useState<MyOrg[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    api<{ orgs: MyOrg[] }>("/api/memberships")
      .then((r) => setOrgs(r.orgs))
      .catch(() => setOrgs([]));
  useEffect(() => {
    void load();
  }, []);
  async function act(action: "accept" | "leave", m: MyOrg) {
    if (action === "leave" && !window.confirm(`Leave ${m.orgName}? Its admins keep the training record you already made there.`)) return;
    setBusy(m.membershipId);
    setErr(null);
    try {
      await api("/api/memberships", { action, membershipId: m.membershipId });
      await load();
      onChanged?.();
      if (action === "accept" || action === "leave") window.location.reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  if (!orgs || !orgs.length) return null;
  return (
    <Panel>
      <PanelHead title="Your organizations" hint="Where your training is recorded. Accept an invite to join, or leave an organization." />
      <ul className="mt-3 divide-y divide-site-rule">
        {orgs.map((m) => (
          <li key={m.membershipId} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="truncate font-semibold text-site-paper">{m.orgName}</p>
              <p className="text-[13px] text-site-mist">
                {m.status === "pending" ? "Invited: not joined yet" : "Member"}
                {m.partnerName ? ` · through ${m.partnerName}` : ""}
              </p>
            </div>
            <div className="flex gap-2">
              {m.status === "pending" ? (
                <button type="button" disabled={busy === m.membershipId} className={`${btn.primary} !px-4 !py-2 text-sm`} onClick={() => act("accept", m)}>
                  Accept
                </button>
              ) : null}
              <button type="button" disabled={busy === m.membershipId} className={`${btn.ghost} !px-4 !py-2 text-sm`} onClick={() => act("leave", m)}>
                {m.status === "pending" ? "Decline" : "Leave"}
              </button>
            </div>
          </li>
        ))}
      </ul>
      {err ? (
        <p className="mt-2 text-sm text-site-alarm" role="alert">
          {err}
        </p>
      ) : null}
    </Panel>
  );
}
