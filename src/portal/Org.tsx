// One organization: people, leaderboard, training plan, settings.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { BillingCard } from "@/portal/Billing";
import { IntegrationsPanel } from "@/portal/Integrations";
import { ProgramEditor } from "@/portal/ProgramEditor";
import { PlaybookEditor, PlaybookSetupCard } from "@/portal/Playbook";
import { PACES, programDone, programFor } from "@/content/week/program";
import { packageDef } from "@/content/week/packages";
import { AGENTS_ENTRY, AI_ENTRY, TRACK_LIST, WEEK } from "@/game/week";
import { api, type Board, type Learner, type OrgDetail } from "@/site/portal-api";
import { ActivityFeed, ReportButton, Segmented, clientStatus } from "@/portal/Partner";
import {
  Avatar,
  Shield,
  Back,
  Calendar,
  Check,
  ConfirmButton,
  Copy,
  EmptyState,
  ErrorState,
  Hud,
  Meter,
  Skeleton,
  Stat,
  StatusPill,
  Download,
  Gauge,
  Gear,
  LiveDot,
  Lock,
  Mail,
  Panel,
  PanelHead,
  Pill,
  Plus,
  SCENARIOS,
  Search,
  Sheet,
  Switch,
  Trash,
  Trophy,
  Users,
  ago,
  btn,
  daysUntil,
  field,
  personName,
  shortDate,
  useToast,
} from "@/portal/ui";

export type OrgTab = "people" | "leaderboard" | "plan" | "settings";
const MAX = 950;

type Props = {
  orgId: string;
  tab: OrgTab;
  setTab: (t: OrgTab) => void;
  onPartner: (partnerId: string | null) => void;
  backTo: { label: string; go: () => void } | null;
  onChanged: () => void;
};

export function useBoard(orgId: string) {
  const [board, setBoard] = useState<Board | null>(null);
  useEffect(() => {
    let stop = false;
    let timer = 0;
    const tick = async () => {
      try {
        const b = await api<Board>(`/api/leaderboard?org=${encodeURIComponent(orgId)}`);
        if (!stop) setBoard(b);
      } catch {
        /* keep the last one */
      }
      if (!stop) timer = window.setTimeout(tick, 15_000);
    };
    void tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [orgId]);
  return board;
}

/**
 * Where a directory import came back to (?o=<org>&import=<id>), read when the portal first loads: the portal tidies
 * its address bar before this client's page mounts.
 */
const LANDED_IMPORT = (() => {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search);
  const id = q.get("import");
  const failed = q.get("import_error");
  return id || failed ? { org: q.get("o"), id, failed, detail: q.get("import_detail") } : null;
})();

export function OrgView({ orgId, tab, setTab, onPartner, backTo, onChanged }: Props) {
  const toast = useToast();
  const [d, setD] = useState<OrgDetail | null>(null);
  // Back from a directory import (?import=<id>): open the invite sheet with the people found, ready to review.
  const [imported, setImported] = useState<{ emails: string; note: string } | null>(null);
  // Read on first render: the portal tidies its address bar straight after, which drops these.
  const [pendingImport] = useState(() => (LANDED_IMPORT?.org === orgId ? LANDED_IMPORT : null));
  const handledImport = useRef(false);
  useEffect(() => {
    if (!d || !pendingImport || handledImport.current) return;
    handledImport.current = true;
    const { id, failed, detail } = pendingImport;
    if (failed) {
      toast(
        (failed === "unchecked"
          ? "The directory permission wasn't ticked on the sign-in screen. Try again and tick the box to see users in your domain."
          : failed === "api_off"
            ? "Google directory access isn't switched on for Dry Run yet. We're on it; try again later."
            : failed === "not_admin"
              ? "That account can't read the company directory. Sign in as a Google Workspace super admin, or turn on Contact sharing in Google Admin (Directory settings, Sharing settings) and try again."
              : failed === "denied"
                ? "The directory didn't share its people. Your admin may need to approve read access, or try the other provider."
                : failed === "config"
                  ? "Directory import isn't set up for that provider yet."
                  : "The directory import didn't finish. Try again.") +
          (detail ? ` Google said: ${detail}` : ""),
        "err",
      );
      return;
    }
    void api<{
      provider: string | null;
      people: { email: string; name: string | null; enrolled: boolean }[];
    }>(`/api/org?org=${encodeURIComponent(orgId)}&import=${encodeURIComponent(id!)}`)
      .then((r) => {
        if (!r.provider) return toast("That import has expired. Run it again.", "err");
        const dom = d?.org.domain?.toLowerCase() ?? null;
        const fresh = r.people.filter((p) => !p.enrolled);
        const pick = fresh.filter((p) => !dom || p.email.endsWith(`@${dom}`));
        const src = r.provider === "google" ? "Google Workspace" : "Microsoft 365";
        setImported({
          emails: pick.map((p) => p.email).join("\n"),
          note: `Found ${r.people.length} ${r.people.length === 1 ? "person" : "people"} in ${src}. ${pick.length} selected${dom ? ` at ${dom}` : ""}${r.people.length - fresh.length ? `; ${r.people.length - fresh.length} already on the team` : ""}. Remove anyone who shouldn't train (shared mailboxes, service accounts), then invite.`,
        });
        setInviting(true);
      })
      .catch((err: Error) => toast(err.message, "err"));
    // d is read once it's loaded; re-run when it arrives so the domain filter applies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, !!d, pendingImport]);
  const [err, setErr] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const load = useCallback(() => {
    api<OrgDetail>(`/api/org?org=${encodeURIComponent(orgId)}`)
      .then((x) => {
        setD(x);
        onPartner(x.org.partnerId);
      })
      .catch((e) => setErr((e as Error).message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId]);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 15_000);
    return () => window.clearInterval(t);
  }, [load]);
  const refresh = () => {
    load();
    onChanged();
  };

  if (err && !d)
    return (
      <ErrorState
        message={err}
        onRetry={() => {
          setErr(null);
          load();
        }}
      />
    );
  if (!d)
    return (
      <div className="space-y-6" aria-busy="true">
        <Skeleton className="h-[300px] !rounded-[28px]" />
        <Skeleton className="h-14" />
        <Skeleton className="h-[360px] !rounded-[22px]" />
      </div>
    );

  const people = d.learners.filter((l) => l.role === "learner");
  // Finished = everything the program requires (Monday's record lives apart from the rest of the week).
  const finishedSet = (l: Learner) => [
    ...(l.monday === "Complete" ? ["monday"] : []),
    ...Object.entries(l.week ?? {})
      .filter(([, v]) => v === "Complete")
      .map(([k]) => k),
  ];
  // Each person's own program: with the new-hire shift if they joined since it was switched on.
  const mineOf = (l: Learner) => programFor(d.program, l.start ?? 0);
  const done = people.filter((l) => programDone(mineOf(l), finishedSet(l))).length;
  // Started but not finished the program: any shift underway or done.
  const playing = people.filter(
    (l) =>
      !programDone(mineOf(l), finishedSet(l)) &&
      (l.monday !== "Not started" || Object.keys(l.week ?? {}).length > 0),
  ).length;
  const scored = people.filter((l) => l.monday !== "Not started");
  const avg = scored.length
    ? Math.round(scored.reduce((a, l) => a + l.score, 0) / scored.length)
    : null;
  const completion = people.length ? Math.round((done / people.length) * 100) : 0;
  const dueAt = d.campaign?.dueAt ?? null;
  const status = clientStatus({
    learners: people.length,
    completion,
    inProgress: playing,
    dueAt,
  });
  const pace =
    d.program.package === "week" ? PACES.find((p) => p.id === d.program.pace)!.label.toLowerCase() : packageDef(d.program.package).name;
  const left = daysUntil(dueAt);

  return (
    <div className="space-y-6">
      {backTo ? (
        <button type="button" onClick={backTo.go} className={btn.quiet + " -ml-2"}>
          <Back size={16} /> {backTo.label}
        </button>
      ) : null}

      <section className="aurora px-5 py-6 sm:px-9 sm:py-8" aria-labelledby="org-h">
        <div className="flex items-start justify-between gap-5 md:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusPill tone={status.tone}>{status.label}</StatusPill>
              {d.org.domain ? <span className="text-sm text-site-mist">{d.org.domain}</span> : null}
            </div>
            <h1
              id="org-h"
              className="display mt-3 text-[clamp(1.9rem,4.4vw,3.1rem)] font-extrabold leading-[1.02]"
              style={{ fontStretch: "118%" }}
            >
              {d.org.name}
            </h1>
            <p className="mt-3 text-[16px] leading-relaxed text-site-mist sm:text-[17px]">
              {people.length ? (
                <>
                  <b className="font-semibold text-site-paper">
                    {done} of {people.length}
                  </b>{" "}
                  finished the program ({d.program.shifts.length} {d.program.shifts.length === 1 ? "shift" : "shifts"}, {pace})
                  {dueAt ? (
                    <>
                      {". "}
                      <span className={left !== null && left < 0 ? "text-site-alarm" : left !== null && left <= 3 ? "text-[#ffc56b]" : ""}>
                        {left !== null && left < 0 ? `Was due ${shortDate(dueAt)}.` : `Due ${shortDate(dueAt)}.`}
                      </span>
                    </>
                  ) : (
                    "."
                  )}
                </>
              ) : (
                "No one's enrolled yet. Invite the team and their training starts the day they're invited."
              )}
            </p>
          </div>
          <div className="hidden md:block">
            <Gauge value={completion} size={172} sub="finished" />
          </div>
          <div className="md:hidden">
            <Gauge value={completion} size={96} sub="done" />
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:gap-3">
          <button type="button" className={`${btn.primary} col-span-2`} onClick={() => setInviting(true)}>
            <Plus /> Invite people
          </button>
          <a
            href={`/evidence?org=${encodeURIComponent(orgId)}`}
            target="_blank"
            rel="noopener"
            className={btn.ghost}
            title="Printable evidence pack for an auditor or insurer. Opens in a new tab."
          >
            <Shield /> Evidence pack
          </a>
          <a href={`/api/export?org=${encodeURIComponent(orgId)}`} className={btn.ghost} title="Every decision, as a CSV">
            <Download /> Decision log
          </a>
          <span className="col-span-2 grid sm:contents">
            <ReportButton path="/api/org" body={{ action: "reportPreview", orgId }} />
          </span>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-2.5 sm:mt-7 sm:grid-cols-4 sm:gap-3">
          <Stat label="Enrolled" value={people.length} />
          <Stat label="Finished" value={done} />
          <Stat label="Part way" value={playing} live={playing > 0} hint="Started their training but not finished it" />
          <Stat label="Avg. score" value={avg} sub={avg !== null ? `/ ${MAX}` : undefined} />
        </dl>
      </section>

      <Tabs
        tab={tab}
        setTab={setTab}
        items={[
          ["people", "People", "People", <Users key="i" size={17} />, people.length],
          ["leaderboard", "Leaderboard", "Board", <Trophy key="i" size={17} />, null],
          ["plan", "Training program", "Program", <Calendar key="i" size={17} />, null],
          ["settings", "Settings", "Settings", <Gear key="i" size={17} />, null],
        ]}
      />

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="fade-up" key={tab}>
        {tab === "people" ? (
          <div className="mb-6">
            <PlaybookSetupCard
              orgId={orgId}
              onOpen={() => {
                setTab("settings");
                window.setTimeout(() => document.getElementById("playbook")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
              }}
            />
          </div>
        ) : null}
        {tab === "people" ? (
          <People
            orgId={orgId}
            d={d}
            people={people}
            onInvite={() => setInviting(true)}
            onChanged={load}
          />
        ) : null}
        {tab === "leaderboard" ? (
          <LeaderboardTab
            orgId={orgId}
            enabled={d.org.leaderboardEnabled}
            onSettings={() => setTab("settings")}
          />
        ) : null}
        {tab === "plan" ? (
          <ProgramEditor
            value={d.program}
            intro={
              d.programSet
                ? "This client's training program. Changes apply to everyone, with dates counted from the day each person was invited."
                : `Nothing's been chosen yet, so the default applies: ${packageDef(d.program.package).name}${d.program.package === "week" ? " (the work week, the weekend and AI at work, one shift a month)" : ""}. Change anything and save.`
            }
            onSave={async (p) => {
              try {
                await api("/api/org", {
                  action: "campaign",
                  orgId,
                  shifts: p.shifts,
                  pace: p.pace,
                  windowDays: p.windowDays,
                  dueAt: p.dueAt ? new Date(p.dueAt).toISOString() : null,
                  package: p.package,
                  extras: { newHire: p.extras.newHire, drills: p.extras.drills },
                });
                toast("Program saved. Everyone's schedule is updated.");
                refresh();
              } catch (err) {
                toast((err as Error).message, "err");
              }
            }}
          />
        ) : null}
        {tab === "settings" ? <Settings orgId={orgId} d={d} onDone={refresh} /> : null}
        {tab === "settings" ? (
          <section id="playbook" aria-labelledby="playbook-h" className="mt-10 scroll-mt-6 space-y-3">
            <h2 id="playbook-h" className="text-xl font-bold">
              Playbook
            </h2>
            <p className="max-w-2xl text-[15px] text-site-mist">
              {d.org.name}'s own security procedures, practiced inside the game: on the props, in the inbox and in the feedback after each decision.{" "}
              {d.org.partnerId ? "Anything set to inherit uses the MSP's default." : "Leave a field blank and the game uses its generic wording."}
            </p>
            <PlaybookEditor level="org" id={orgId} />
          </section>
        ) : null}
      </div>

      <Invite
        open={inviting}
        onClose={() => setInviting(false)}
        orgId={orgId}
        domain={d.org.domain}
        onDone={refresh}
        preset={imported?.emails}
        note={imported?.note}
      />
    </div>
  );
}

/** The client's sections. Arrow keys move between tabs; phones get short labels so all four fit. */
function Tabs({
  tab,
  setTab,
  items,
}: {
  tab: OrgTab;
  setTab: (t: OrgTab) => void;
  items: readonly (readonly [OrgTab, string, string, React.ReactNode, number | null])[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      role="tablist"
      aria-label="Client sections"
      className="grid grid-cols-4 gap-1 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-1.5 sm:flex"
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const i = items.findIndex(([k]) => k === tab);
        const n = (i + (e.key === "ArrowRight" ? 1 : items.length - 1)) % items.length;
        setTab(items[n][0]);
        ref.current?.querySelectorAll<HTMLButtonElement>("[role=tab]")[n]?.focus();
        e.preventDefault();
      }}
    >
      {items.map(([k, label, short, icon, count]) => (
        <button
          key={k}
          id={`tab-${k}`}
          role="tab"
          type="button"
          aria-selected={tab === k}
          aria-controls={`panel-${k}`}
          tabIndex={tab === k ? 0 : -1}
          onClick={() => setTab(k)}
          className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-[12.5px] font-semibold transition sm:shrink-0 sm:flex-row sm:gap-2 sm:px-4 sm:py-2.5 sm:text-[15px] ${tab === k ? "bg-site-violet text-site-paper shadow-[0_8px_24px_-10px_rgba(139,44,245,.8)]" : "text-site-mist hover:bg-white/[0.05] hover:text-site-paper"}`}
        >
          {icon}
          <span className="truncate sm:hidden">{short}</span>
          <span className="hidden sm:inline">{label}</span>
          {count !== null ? (
            <span className={`num hidden rounded-full px-1.5 text-[12px] sm:inline ${tab === k ? "bg-white/20" : "bg-white/[0.06]"}`}>{count}</span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ people */

type Filter = "all" | "Complete" | "In progress" | "Not started";

function People({
  orgId,
  d,
  people,
  onInvite,
  onChanged,
}: {
  orgId: string;
  d: OrgDetail;
  people: Learner[];
  onInvite: () => void;
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [tracksFor, setTracksFor] = useState<Learner | null>(null);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState<Learner[] | null>(null);
  const toast = useToast();
  // People who are also admins of this org (their admin row sits beside their learner row).
  const adminIds = new Set(d.learners.filter((l) => l.role === "org_admin").map((l) => l.userId));
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // Status against the whole program: finished means every required shift, not just Monday.
  const status = (p: Learner): Learner["monday"] => {
    const fin = [
      ...(p.monday === "Complete" ? ["monday"] : []),
      ...Object.entries(p.week ?? {})
        .filter(([, v]) => v === "Complete")
        .map(([k]) => k),
    ];
    if (programDone(programFor(d.program, p.start ?? 0), fin)) return "Complete";
    return p.monday !== "Not started" || Object.keys(p.week ?? {}).length
      ? "In progress"
      : "Not started";
  };
  const counts = {
    all: people.length,
    Complete: people.filter((p) => status(p) === "Complete").length,
    "In progress": people.filter((p) => status(p) === "In progress").length,
    "Not started": people.filter((p) => status(p) === "Not started").length,
  };
  // Not started first, then part way, then finished: the people who need something from you on top.
  const order = { "Not started": 0, "In progress": 1, Complete: 2 } as const;
  const shown = people
    .filter(
      (p) =>
        (filter === "all" || status(p) === filter) &&
        `${p.email} ${p.displayName ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()),
    )
    .sort((a, b) => order[status(a)] - order[status(b)]);
  const notStarted = people.filter((p) => status(p) === "Not started");

  async function remind(emails: string[]) {
    try {
      const out = await api<{ reminded: string[]; skipped: string[] }>("/api/org", {
        action: "remind",
        orgId,
        emails: emails.join(","),
      });
      if (out.reminded.length)
        toast(
          `Reminder sent to ${out.reminded.length === 1 ? personName(out.reminded[0]) : `${out.reminded.length} people`}.`,
        );
      else if (out.skipped.length) toast("They already got a link in the last 15 minutes.");
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  async function remindMonthly(emails: string[]) {
    try {
      const out = await api<{ reminded: string[]; skipped: string[] }>("/api/org", {
        action: "remind",
        orgId,
        emails: emails.join(","),
        next: "/reminder",
      });
      toast(
        out.reminded.length
          ? `This month's reminder went to ${out.reminded.length === 1 ? "1 person" : `${out.reminded.length} people`}.`
          : "Everyone got a link in the last 15 minutes.",
      );
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }

  if (!people.length) {
    return (
      <EmptyState
        icon={<Mail size={28} />}
        title={`Invite ${d.org.name}'s team`}
        action={
          <button type="button" className={btn.primary} onClick={onInvite}>
            <Plus /> Invite people
          </button>
        }
      >
        Paste emails or load a CSV. Everyone gets a personal link to Monday's shift, and you'll see their decisions here as they make them.
      </EmptyState>
    );
  }

  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
      <Panel className="!p-0">
        <div className="flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center">
          <Segmented
            wrap
            label="Show"
            value={filter}
            onChange={setFilter}
            options={(["all", "Not started", "In progress", "Complete"] as const).map(
              (k) =>
                [
                  k,
                  <span key={k}>
                    {k === "all" ? "Everyone" : k === "Complete" ? "Finished" : k === "In progress" ? "Part way" : k}{" "}
                    <span className="num opacity-60">{counts[k]}</span>
                  </span>,
                ] as const,
            )}
          />
          <label className="relative min-w-0 flex-1 lg:ml-auto lg:max-w-[260px]">
            <span className="sr-only">Search people</span>
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-site-dim"
            />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by name or email"
              className={`${field} !py-2.5 pl-9 text-sm`}
            />
          </label>
        </div>

        {notStarted.length && (filter === "all" || filter === "Not started") ? (
          <div className="mx-4 mb-4 flex flex-col gap-3 rounded-2xl bg-site-violet/[0.09] px-4 py-3 ring-1 ring-inset ring-site-violet/25 sm:mx-5 sm:flex-row sm:items-center">
            <p className="flex-1 text-[14.5px] leading-snug">
              <b className="num">{notStarted.length}</b>{" "}
              {notStarted.length === 1 ? "person hasn't" : "people haven't"} started yet.{" "}
              <span className="text-site-mist">A reminder sends each a fresh sign-in link.</span>
            </p>
            <span className="flex flex-wrap items-center gap-2">
              <ConfirmButton
                className={`${btn.primary} !py-2 text-sm`}
                confirm={`Send ${notStarted.length} reminder${notStarted.length === 1 ? "" : "s"}`}
                onConfirm={() => remind(notStarted.map((p) => p.email))}
              >
                <Mail size={16} /> Remind {notStarted.length === 1 ? "them" : "all"}
              </ConfirmButton>
              <button
                type="button"
                className={btn.quiet}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(notStarted.map((p) => p.email).join(", "));
                    toast("Emails copied.");
                  } catch {
                    toast("Couldn't copy here. Select the emails from the list instead.", "err");
                  }
                }}
              >
                <Copy size={16} /> Copy emails
              </button>
            </span>
          </div>
        ) : null}

        {selected.size ? (
          <div className="mx-4 mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-white/[0.04] px-4 py-3 ring-1 ring-inset ring-white/10 sm:mx-5" data-testid="bulk-bar">
            <p className="flex-1 text-[14.5px]">
              <b className="num">{selected.size}</b> selected
            </p>
            <button type="button" className={btn.quiet} onClick={() => setSelected(new Set())}>
              Clear
            </button>
            <button
              type="button"
              className={`${btn.ghost} !py-2 text-sm text-site-alarm`}
              onClick={() => setRemoving(people.filter((p) => selected.has(p.userId)))}
            >
              <Trash size={16} /> Remove selected
            </button>
          </div>
        ) : null}

        <div className="hidden grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_128px_150px] gap-4 border-t border-white/[0.06] px-6 py-2.5 md:grid" aria-hidden="true">
          <Hud className="!text-[11.5px] text-site-dim">Person</Hud>
          <Hud className="!text-[11.5px] text-site-dim">Shifts</Hud>
          <Hud className="!text-[11.5px] text-site-dim">Status</Hud>
          <span />
        </div>
        <ul className="divide-y divide-white/[0.05] border-t border-white/[0.06]">
          {shown.map((p) => {
            const st = status(p);
            const name = personName(p.email, p.displayName);
            return (
              <li
                key={p.userId}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2.5 px-4 py-3.5 transition hover:bg-white/[0.02] [grid-template-areas:'who_status''dots_act''time_time'] sm:px-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_128px_150px] md:px-6 md:[grid-template-areas:'who_dots_status_act''time_dots_status_act']"
              >
                <div className="flex min-w-0 items-center gap-3 [grid-area:who]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 shrink-0 cursor-pointer accent-[#8b2cf5]"
                    aria-label={`Select ${name}`}
                    checked={selected.has(p.userId)}
                    onChange={() => toggle(p.userId)}
                  />
                  <Avatar name={name} size={36} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{name}</div>
                    <div className="truncate text-[13px] text-site-dim">
                      {p.email}
                      {adminIds.has(p.userId) ? <span className="ml-1.5 rounded bg-white/[0.07] px-1.5 py-px text-[11px] font-semibold text-site-mist">Admin</span> : null}
                      {p.pending ? <span className="ml-2 text-site-mist">· Invited, hasn't accepted yet</span> : null}
                    </div>
                  </div>
                </div>
                <div className="[grid-area:dots] md:self-center">
                  <ShiftDots p={p} program={d.program} />
                </div>
                <div className="flex flex-col items-end gap-1 [grid-area:status] md:items-start">
                  <StatusPill tone={st === "Complete" ? "mint" : st === "In progress" ? "violet" : "dim"}>
                    {st === "Complete" ? "Finished" : st === "In progress" ? "Part way" : "Not started"}
                  </StatusPill>
                  <span className="text-[12px] text-site-dim">
                    {p.monday !== "Not started" ? (
                      <>
                        <span className="num text-site-mist">{p.score}</span>/{MAX} ·{" "}
                      </>
                    ) : null}
                    {p.lastActive ? ago(p.lastActive) : "Invited"}
                  </span>
                </div>
                <div className="min-w-0 text-[12px] text-site-dim [grid-area:time] md:pl-[48px] md:-mt-1">
                  {p.time ? (
                    <span title="Exploring is optional play. It never counts toward the score or completion.">
                      On task {mins(p.time.onTask)} · Exploring {mins(p.time.exploring)}
                    </span>
                  ) : null}
                  {p.nightShift && d.org.afterHoursEnabled !== false ? (
                    <span className="ml-2" title="After Hours bonus missions. Optional; never part of the score, completion or evidence.">
                      {p.time ? "· " : ""}Night shift: {p.nightShift}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center justify-end gap-1 [grid-area:act]">
                  {st !== "Complete" ? (
                    <button
                      type="button"
                      aria-label={`Send ${name} a reminder`}
                      title="Send a reminder"
                      onClick={() => remind([p.email])}
                      className={`${btn.quiet} !px-2.5`}
                    >
                      <Mail size={17} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    aria-label={`Role tracks for ${name}`}
                    onClick={() => setTracksFor(p)}
                    className={`${btn.quiet} shrink-0 !px-2.5 !text-[12.5px]`}
                  >
                    {p.tracks?.length ? `${p.tracks.length} track${p.tracks.length > 1 ? "s" : ""}` : "Tracks"}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${name}`}
                    title="Remove from training"
                    onClick={() => setRemoving([p])}
                    className={`${btn.quiet} !px-2.5 hover:!text-site-alarm`}
                  >
                    <Trash size={17} />
                  </button>
                </div>
              </li>
            );
          })}
          {!shown.length ? (
            <li className="px-6 py-10 text-center text-site-dim">
              Nobody matches that.{" "}
              <button
                type="button"
                className="font-semibold text-site-violet-hi hover:underline"
                onClick={() => {
                  setQ("");
                  setFilter("all");
                }}
              >
                Show everyone
              </button>
            </li>
          ) : null}
        </ul>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/[0.06] px-6 py-3 text-[12px] text-site-dim" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-site-mint" /> Finished</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-site-violet-hi" /> Started</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm ring-1 ring-inset ring-white/25" /> Not yet</span>
          <span>Dashed: optional, not part of the program</span>
        </p>
      </Panel>

      <RemoveSheet
        orgId={orgId}
        orgName={d.org.name}
        people={removing}
        adminIds={adminIds}
        onClose={() => setRemoving(null)}
        onDone={(ids) => {
          setSelected((s) => new Set([...s].filter((x) => !ids.includes(x))));
          setRemoving(null);
          onChanged();
        }}
      />
      <TrackSheet
        orgId={orgId}
        person={tracksFor}
        onClose={() => setTracksFor(null)}
        onChanged={onChanged}
      />
      <div className="space-y-6">
        <TracksCard people={people} onRemind={() => remindMonthly(people.map((p) => p.email))} />
        <Slips scenarios={d.scenarios} />
        <ActivityFeed scope={`org=${encodeURIComponent(orgId)}`} />
      </div>
    </div>
  );
}

/** Confirm step for removing one or more people. Their decisions stay in the evidence record. */
function RemoveSheet({
  orgId,
  orgName,
  people,
  adminIds,
  onClose,
  onDone,
}: {
  orgId: string;
  orgName: string;
  people: Learner[] | null;
  adminIds: Set<string>;
  onClose: () => void;
  onDone: (removedIds: string[]) => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [alsoAdmin, setAlsoAdmin] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setAlsoAdmin(false);
    setErr(null);
  }, [people]);
  const list = people ?? [];
  const admins = list.filter((p) => adminIds.has(p.userId));
  const one = list.length === 1 ? personName(list[0].email, list[0].displayName) : null;
  async function confirm() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ removed: { userId: string }[]; skipped: { email: string | null; reason: string }[] }>("/api/people", {
        action: "remove",
        orgId,
        userIds: list.map((p) => p.userId),
        includeAdmin: alsoAdmin,
      });
      if (r.skipped.length) setErr(r.skipped.map((s) => `${s.email ?? "Someone"}: ${s.reason}`).join(" "));
      if (r.removed.length) {
        toast(r.removed.length === 1 ? `${one ?? "1 person"} removed. Their training record stays in the evidence pack.` : `${r.removed.length} people removed. Their training records stay in the evidence pack.`);
        if (!r.skipped.length) onDone(r.removed.map((x) => x.userId));
      }
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <Sheet open={!!people} onClose={onClose} title={one ? `Remove ${one}?` : `Remove ${list.length} people?`} hint={`From ${orgName}'s training.`}>
      <ul className="space-y-2 text-[14.5px] text-site-mist">
        <li className="flex gap-2"><Check size={17} className="mt-0.5 shrink-0 text-site-mint" /> They stop counting as active learners (and in billing sync) right away.</li>
        <li className="flex gap-2"><Check size={17} className="mt-0.5 shrink-0 text-site-mint" /> No more reminders or due dates for them.</li>
        <li className="flex gap-2"><Check size={17} className="mt-0.5 shrink-0 text-site-mint" /> Every decision they made stays in the decision log and evidence pack.</li>
      </ul>
      {list.length > 1 ? (
        <ul className="mt-5 max-h-48 space-y-1 overflow-y-auto rounded-xl border border-white/[0.07] bg-black/20 px-3.5 py-2.5 text-sm">
          {list.map((p) => (
            <li key={p.userId} className="truncate">{personName(p.email, p.displayName)} <span className="text-site-dim">{p.email}</span></li>
          ))}
        </ul>
      ) : null}
      {admins.length ? (
        <label className="mt-5 flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/[0.07] bg-black/20 px-3.5 py-3 text-sm">
          <input type="checkbox" className="mt-1 accent-[#8b2cf5]" checked={alsoAdmin} onChange={(e) => setAlsoAdmin(e.target.checked)} />
          <span>
            Also remove their admin access{admins.length > 1 ? ` (${admins.length} are admins)` : ""}
            <span className="mt-0.5 block text-[12.5px] text-site-dim">The organization's last admin can't be removed.</span>
          </span>
        </label>
      ) : null}
      {err ? <p className="mt-4 text-sm text-site-alarm" role="alert">{err}</p> : null}
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button type="button" className={btn.ghost} onClick={onClose}>Cancel</button>
        <button type="button" className={`${btn.primary} !bg-[#c2334d] hover:!bg-[#d9405b]`} disabled={busy || !list.length} onClick={confirm} data-testid="confirm-remove">
          <Trash size={16} /> {busy ? "Removing…" : list.length === 1 ? "Remove" : `Remove ${list.length}`}
        </button>
      </div>
    </Sheet>
  );
}

/** Per-decision results: where this team gets it right, and where it slips. */
function Slips({ scenarios }: { scenarios: OrgDetail["scenarios"] }) {
  const rows = SCENARIOS.map((s) => {
    const r = scenarios.find((x) => x.id === s.id);
    return {
      ...s,
      total: r?.total ?? 0,
      rate: r && r.total ? Math.round((r.good / r.total) * 100) : null,
    };
  });
  const any = rows.some((r) => r.total);
  const weakest = rows
    .filter((r) => r.rate !== null)
    .sort((a, b) => (a.rate as number) - (b.rate as number))[0];
  return (
    <Panel>
      <PanelHead
        title="Decision by decision"
        hint={
          any
            ? weakest && (weakest.rate as number) < 100
              ? `Weakest spot: ${weakest.name}.`
              : "A clean sweep so far."
            : "Fills in as people play."
        }
      />
      <ul className="mt-5 space-y-3">
        {rows.map((r) => (
          <li key={r.id}>
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
              <span className={r.total ? "" : "text-site-dim"}>{r.name}</span>
              <span
                className={`num font-bold ${r.rate === null ? "text-site-dim" : r.rate >= 80 ? "text-site-mint" : r.rate >= 50 ? "text-[#ffc56b]" : "text-site-alarm"}`}
              >
                {r.rate === null ? "–" : `${r.rate}%`}
              </span>
            </div>
            <Meter
              className="mt-1.5 h-1.5"
              total={100}
              parts={r.rate !== null ? [{ n: Math.max(4, r.rate), className: `rounded-full ${r.rate >= 80 ? "bg-site-mint" : r.rate >= 50 ? "bg-[#ffb547]" : "bg-site-alarm"}` }] : []}
            />
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ------------------------------------------------------------------ leaderboard */

export function Podium({ board, compact }: { board: Board | null; compact?: boolean }) {
  if (!board) return <p className="text-site-dim">Loading…</p>;
  if (!board.enabled) return <p className="text-site-dim">The leaderboard is off for this team.</p>;
  if (!board.rows.length)
    return (
      <div className="rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center text-site-dim">
        No scores yet. The first decision puts someone on the board.
      </div>
    );
  const top = board.rows.slice(0, 3);
  const order = [top[1], top[0], top[2]];
  const heights = compact ? ["h-20", "h-28", "h-14"] : ["h-28", "h-40", "h-20"];
  return (
    <div>
      <div className="grid grid-cols-3 items-end gap-3">
        {order.map((r, i) =>
          r ? (
            <div key={`${r.rank}-${r.name}`} className="flex flex-col items-center text-center">
              <Avatar name={r.name} size={compact ? 40 : i === 1 ? 64 : 52} />
              <div
                className={`mt-2 max-w-full truncate font-bold ${r.you ? "text-site-mint" : ""}`}
              >
                {r.you ? "You" : r.name}
              </div>
              <div className="num text-sm text-site-mist">{r.score}</div>
              <div
                className={`podium-bar ${i === 1 ? "gold" : ""} mt-3 grid w-full place-items-start justify-center rounded-t-2xl pt-3 ${heights[i]}`}
              >
                <span className="num text-2xl font-extrabold text-white/80">{r.rank}</span>
              </div>
            </div>
          ) : (
            <div key={i} />
          ),
        )}
      </div>
      {board.rows.length > 3 ? (
        <ol className="mt-4 divide-y divide-white/[0.05]">
          {board.rows.slice(3, 25).map((r) => (
            <li
              key={`${r.rank}-${r.name}`}
              className={`flex items-center gap-3 px-1 py-2.5 ${r.you ? "text-site-paper" : "text-site-mist"}`}
            >
              <span className="num w-6 text-right font-bold text-site-dim">{r.rank}</span>
              <Avatar name={r.name} size={28} />
              <span className="min-w-0 flex-1 truncate">{r.you ? "You" : r.name}</span>
              {r.complete ? <Check size={15} className="text-site-mint" /> : null}
              <span className="num font-bold text-site-paper">{r.score}</span>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function LeaderboardTab({
  orgId,
  enabled,
  onSettings,
}: {
  orgId: string;
  enabled: boolean;
  onSettings: () => void;
}) {
  const board = useBoard(orgId);
  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Panel>
        <PanelHead title="This week's standings" action={<LiveDot label="Updates live" />} />
        <div className="mt-8">
          <Podium board={board} />
        </div>
      </Panel>
      <Panel>
        <PanelHead title="How scoring works" />
        <ul className="mt-4 space-y-3 text-[14.5px] text-site-mist">
          <li className="flex justify-between gap-3">
            <span>Right call</span>
            <b className="num text-site-mint">+100</b>
          </li>
          <li className="flex justify-between gap-3">
            <span>Missed it</span>
            <b className="num">0</b>
          </li>
          <li className="flex justify-between gap-3">
            <span>Finished the shift</span>
            <b className="num text-site-mint">+50</b>
          </li>
        </ul>
        <p className="mt-4 text-sm text-site-dim">
          Best run counts. People without a display name show as "Teammate N", so nobody's put on
          the spot.
        </p>
        {!enabled ? (
          <button type="button" className={`${btn.ghost} mt-5 w-full`} onClick={onSettings}>
            Turn the leaderboard on
          </button>
        ) : null}
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ settings */

function Settings({ orgId, d, onDone }: { orgId: string; d: OrgDetail; onDone: () => void }) {
  const toast = useToast();
  const [on, setOn] = useState(d.org.leaderboardEnabled);
  useEffect(() => setOn(d.org.leaderboardEnabled), [d.org.leaderboardEnabled]);
  const [night, setNight] = useState(d.org.afterHoursEnabled !== false);
  useEffect(() => setNight(d.org.afterHoursEnabled !== false), [d.org.afterHoursEnabled]);
  return (
    <div className="max-w-2xl space-y-6">
      <Panel>
        <Switch
          checked={on}
          label="Show the leaderboard"
          hint="People see where they rank on their own team. Names are optional."
          onChange={async (v) => {
            setOn(v);
            try {
              await api("/api/org", { action: "settings", orgId, leaderboardEnabled: v });
              toast(v ? "Leaderboard is on." : "Leaderboard is off.");
              onDone();
            } catch (e) {
              setOn(!v);
              toast((e as Error).message, "err");
            }
          }}
        />
      </Panel>
      <Panel>
        <Switch
          checked={night}
          label="Offer After Hours bonus missions"
          hint="After Monday is filed, people can stay late for four optional missions on a dark floor 14 and earn a Night shift badge. Bonus only: it never changes scores, completion, compliance status, the evidence pack or billing."
          onChange={async (v) => {
            setNight(v);
            try {
              await api("/api/org", { action: "settings", orgId, afterHoursEnabled: v });
              toast(v ? "After Hours is offered." : "After Hours is hidden.");
              onDone();
            } catch (e) {
              setNight(!v);
              toast((e as Error).message, "err");
            }
          }}
        />
      </Panel>
      <Panel>
        <PanelHead title="Organization" />
        <dl className="mt-4 grid gap-3 text-[15px] sm:grid-cols-[160px_1fr]">
          <dt className="text-site-dim">Name</dt>
          <dd>{d.org.name}</dd>
          <dt className="text-site-dim">Email domain</dt>
          <dd>{d.org.domain ?? "Not set"}</dd>
        </dl>
      </Panel>
      {d.org.partnerId ? null : <BillingCard orgId={orgId} />}
      {/* Direct customers get their own API access; an MSP's clients are covered by the MSP's keys. */}
      {d.org.partnerId ? null : (
        <div id="integrations" className="space-y-3 pt-4">
          <h2 className="text-xl font-bold">API & webhooks</h2>
          <p className="text-[15px] text-site-mist">
            Read your training status and evidence from your own tools, and get told when something changes.{" "}
            <a href="/developers" target="_blank" rel="noreferrer" className="text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60">
              Developer docs
            </a>
          </p>
          <IntegrationsPanel scope={{ orgId }} />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ invite */

const EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/;

function Invite({
  open,
  onClose,
  orgId,
  domain,
  onDone,
  preset,
  note,
}: {
  open: boolean;
  onClose: () => void;
  orgId: string;
  domain: string | null;
  onDone: () => void;
  /** Emails to start with (from a directory import). */
  preset?: string;
  note?: string | null;
}) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (preset) setText(preset);
  }, [preset]);
  const [providers, setProviders] = useState<{ microsoft: boolean; google: boolean }>({
    microsoft: false,
    google: false,
  });
  useEffect(() => {
    fetch("/api/auth/providers")
      .then((r) => r.json() as Promise<{ microsoft: boolean; google: boolean }>)
      .then(setProviders)
      .catch(() => {});
  }, []);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const parsed = useMemo(() => {
    const tokens = text
      .split(/[\s,;]+/)
      .map((t) => t.replace(/^["'<]|["'>]$/g, "").toLowerCase())
      .filter(Boolean);
    const ok = [...new Set(tokens.filter((t) => EMAIL.test(t)))];
    const bad = tokens.filter((t) => t.includes("@") && !EMAIL.test(t));
    const off = domain ? ok.filter((e) => !e.endsWith(`@${domain.toLowerCase()}`)) : [];
    return { ok, bad, off };
  }, [text, domain]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const out = await api<{ invited: string[]; already: string[] }>("/api/org", {
        action: "invite",
        orgId,
        emails: parsed.ok.join(","),
      });
      toast(
        `Invited ${out.invited.length} ${out.invited.length === 1 ? "person" : "people"}.${out.already.length ? ` ${out.already.length} already on the team.` : ""}`,
      );
      setText("");
      onClose();
      onDone();
    } catch (err) {
      toast((err as Error).message, "err");
    }
    setBusy(false);
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Invite people"
      hint="Each person gets their own link to Monday. No passwords to set up."
    >
      <form onSubmit={submit} className="space-y-4">
        {providers.microsoft || providers.google ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4">
            <p className="text-sm font-semibold">Import from the company directory</p>
            <p className="mt-1 text-[13px] text-site-dim">
              Read-only, once. You pick who to invite; nothing is synced or stored beyond the list.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {providers.microsoft ? (
                <a
                  href={`/api/auth/oauth/start?provider=microsoft&import=${encodeURIComponent(orgId)}`}
                  className={btn.ghost}
                >
                  Microsoft 365
                </a>
              ) : null}
              {providers.google ? (
                <a
                  href={`/api/auth/oauth/start?provider=google&import=${encodeURIComponent(orgId)}`}
                  className={btn.ghost}
                >
                  Google Workspace
                </a>
              ) : null}
            </div>
            <p className="mt-3 text-[12px] leading-relaxed text-site-dim">
              Sign in as a Microsoft 365 or Google Workspace admin. For Google, use a super admin,
              or turn on Contact sharing in Google Admin (Directory, Directory settings, Sharing
              settings).
            </p>
          </div>
        ) : null}
        {note ? (
          <p className="rounded-xl bg-site-violet/10 px-3.5 py-2.5 text-sm text-site-paper ring-1 ring-site-violet/30">
            {note}
          </p>
        ) : null}
        <label htmlFor="emails" className="block text-sm font-semibold">
          Work emails
        </label>
        <textarea
          id="emails"
          rows={6}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`alex@${domain ?? "company.com"}\nsam@${domain ?? "company.com"}`}
          className={field}
        />
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="text-site-mist">
            Paste a list, or load a CSV export from your directory.
          </span>
          <label className={`${btn.quiet} cursor-pointer`}>
            Load CSV
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              className="sr-only"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setText((await f.text()).slice(0, 200_000));
                e.target.value = "";
              }}
            />
          </label>
        </div>
        {parsed.ok.length ? (
          <div className="rounded-2xl border border-white/[0.07] bg-black/20 p-3">
            <div className="flex flex-wrap gap-1.5">
              {parsed.ok.slice(0, 18).map((e) => (
                <span
                  key={e}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] ring-1 ring-inset ${parsed.off.includes(e) ? "bg-[#ffb547]/10 text-[#ffc56b] ring-[#ffb547]/25" : "bg-white/[0.05] ring-white/10"}`}
                >
                  <Avatar name={e} size={16} />
                  {e}
                </span>
              ))}
              {parsed.ok.length > 18 ? (
                <span className="px-2 py-1 text-[13px] text-site-dim">
                  +{parsed.ok.length - 18} more
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
        {parsed.off.length ? (
          <p className="text-sm text-[#ffc56b]">
            {parsed.off.length} {parsed.off.length === 1 ? "address isn't" : "addresses aren't"} on{" "}
            {domain}. Double-check before sending.
          </p>
        ) : null}
        {parsed.bad.length ? (
          <p className="text-sm text-site-alarm">
            Skipping {parsed.bad.length} that {parsed.bad.length === 1 ? "doesn't" : "don't"} look
            like an email.
          </p>
        ) : null}
        <button
          type="submit"
          disabled={busy || !parsed.ok.length}
          className={`${btn.primary} w-full !py-3`}
        >
          {busy
            ? "Sending…"
            : parsed.ok.length
              ? `Send ${parsed.ok.length} invite${parsed.ok.length === 1 ? "" : "s"}`
              : "Send invites"}
        </button>
      </form>
    </Sheet>
  );
}

const SHORT: Record<string, string> = { "monday-express": "Express", newhire: "New hire", monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu", friday: "Fri", saturday: "Sat", sunday: "Sun", ai: "AI", agents: "Agents" };

/**
 * One chip per shift the program requires, plus assigned role tracks, plus any optional extra they've opened.
 * Mint is finished, violet is started, outlined is not yet; optional ones are dashed.
 */
function ShiftDots({ p, program }: { p: Learner; program: OrgDetail["program"] }) {
  const state = (id: string) => (id === "monday" ? (p.monday === "Complete" ? "Complete" : p.monday === "In progress" ? "In progress" : undefined) : p.week?.[id]);
  const required = programFor(program, p.start ?? 0).shifts;
  const extras = [...WEEK.map((w) => w.href.split("/").pop() ?? ""), AI_ENTRY.id, AGENTS_ENTRY.id].filter((id) => id && !required.includes(id) && state(id));
  const items = [
    ...required.map((id) => ({ id, label: SHORT[id] ?? id, optional: false })),
    ...(p.tracks ?? []).map((id) => ({ id, label: TRACK_LIST.find((t) => t.id === id)?.day ?? id, optional: false })),
    ...extras.map((id) => ({ id, label: SHORT[id] ?? id, optional: true })),
  ];
  const finished = required.filter((id) => state(id) === "Complete").length;
  return (
    <div className="flex flex-wrap gap-1" role="img" aria-label={`${finished} of ${required.length} required shifts finished`}>
      {items.map((it) => {
        const st = state(it.id);
        const tone =
          st === "Complete"
            ? "bg-site-mint/15 text-site-mint ring-site-mint/35"
            : st
              ? "bg-site-violet/15 text-site-violet-hi ring-site-violet/35"
              : "text-site-dim ring-white/12";
        return (
          <span
            key={it.id}
            title={`${it.label}: ${st === "Complete" ? "finished" : st ? "started" : "not started"}${it.optional ? " (optional)" : ""}`}
            className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${tone} ${it.optional ? "!ring-0 outline-1 outline-dashed -outline-offset-1 outline-current/40" : ""} ${it.id.startsWith("track-") ? "border-l-2 border-site-violet" : ""}`}
          >
            {it.label}
          </span>
        );
      })}
    </div>
  );
}

function TrackSheet({
  orgId,
  person,
  onClose,
  onChanged,
}: {
  orgId: string;
  person: Learner | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [on, setOn] = useState<string[]>([]);
  useEffect(() => setOn(person?.tracks ?? []), [person]);
  if (!person) return null;
  const toggle = async (track: string, value: boolean) => {
    setOn((list) => (value ? [...list, track] : list.filter((t) => t !== track)));
    try {
      await api("/api/org", { action: "track", orgId, userId: person.userId, track, on: value });
      onChanged();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  };
  return (
    <Sheet
      open={!!person}
      onClose={onClose}
      title={`Role tracks for ${personName(person.email, person.displayName)}`}
      hint="Assign the tracks that match their job. Each one is a short shift on top of the week."
    >
      <div className="space-y-5">
        {TRACK_LIST.map((t) => (
          <Switch
            key={t.id}
            checked={on.includes(t.id)}
            onChange={(v) => void toggle(t.id, v)}
            label={`${t.day}: ${t.title}`}
            hint={t.topics.replaceAll(" · ", ", ")}
          />
        ))}
      </div>
      <p className="mt-6 text-sm text-site-dim">
        These map to NIST 800-53 AT-3, 800-171 3.2.2, CMMC AT.L2-3.2.2, CIS 14.9 and CSF PR.AT-02.
      </p>
    </Sheet>
  );
}

function TracksCard({ people, onRemind }: { people: Learner[]; onRemind: () => void }) {
  const month = new Date().toLocaleString("en-US", { month: "long" });
  const remindedThisMonth = people.filter(
    (p) => p.lastReminder && new Date(p.lastReminder).getMonth() === new Date().getMonth(),
  ).length;
  return (
    <Panel>
      <PanelHead
        title="Tracks and reminders"
        hint="Role-based training and HIPAA security reminders."
      />
      <ul className="mt-4 space-y-2 text-[14.5px]">
        {TRACK_LIST.map((t) => {
          const assigned = people.filter((p) => p.tracks?.includes(t.id));
          const done = assigned.filter((p) => p.week?.[t.id] === "Complete").length;
          return (
            <li key={t.id} className="flex items-center justify-between gap-3">
              <span>{t.day}</span>
              <span className={`num ${assigned.length && done === assigned.length ? "text-site-mint" : "text-site-dim"}`}>
                {assigned.length ? `${done} of ${assigned.length} done` : "Nobody assigned"}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="mt-5 border-t border-white/[0.06] pt-4">
        <p className="text-[14.5px]">
          {month} reminder: <b className="num">{remindedThisMonth}</b> of {people.length} answered
        </p>
        <div className="mt-3">
          <ConfirmButton className={`${btn.ghost} !py-2 text-sm`} confirm={`Send to all ${people.length}`} onConfirm={onRemind}>
            <Mail size={16} /> Send this month's reminder
          </ConfirmButton>
        </div>
      </div>
    </Panel>
  );
}

function mins(sec: number) {
  return sec < 60 ? "<1m" : `${Math.round(sec / 60)}m`;
}
