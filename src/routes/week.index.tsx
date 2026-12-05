import { createFileRoute, Link } from "@tanstack/react-router";
import { playOrg } from "@/game/playOrg";
import { useEffect, useState } from "react";
import { AGENTS_ENTRY, AI_ENTRY, TRACK_LIST, WEEK } from "@/game/week";
import { readFinds, readWeek, type WeekRecord } from "@/game/weekplay/progress";
import { shiftById } from "@/content/week";
import { FINDS, placeOf } from "@/content/week/play";
import { minutesFor, nextShift, shiftName, weekMinutes } from "@/content/week/order";
import { PACES, programDue, programLock, programMinutes, schedule, type Program, type ProgramLock } from "@/content/week/program";

type Lock = ProgramLock;
const shortDate = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
import type { Me } from "@/site/portal-api";
import { shiftHref } from "@/site/AccessGate";
import { packageDef } from "@/content/week/packages";

function LockIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="h-3.5 w-3.5">
      <path d="M4.5 7V5a3.5 3.5 0 0 1 7 0v2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" />
    </svg>
  );
}

/** A shift card: a link when it's open, a quiet locked tile when it isn't. */
function Card({ href, lock, className, children }: { href: string; lock: Lock; className: string; children: React.ReactNode }) {
  if (lock.open) return <a href={href} className={className}>{children}</a>;
  return (
    <div aria-disabled="true" className={`${className} pointer-events-none opacity-45`}>
      {children}
      <p className="mt-3 flex items-center gap-1.5 font-game text-xs tracking-[0.14em] text-[#a8a59c]">
        <LockIcon /> {"opensAt" in lock ? `OPENS ${shortDate(lock.opensAt).toUpperCase()}` : `OPENS AFTER ${shiftName(lock.after).toUpperCase()}`}
      </p>
    </div>
  );
}

/** Security finds still hidden in a shift's rooms, once it has been played. */
function findsLeft(id: string, seen: Record<string, string[]>): number {
  const shift = shiftById(id);
  if (!shift) return 0;
  const places = new Set(shift.beats.map((b) => placeOf(b.set)));
  const mine = new Set(seen[id] ?? []);
  return FINDS.filter((f) => places.has(f.place) && !mine.has(f.id)).length;
}

export const Route = createFileRoute("/week/")({
  head: () => ({ meta: [{ title: "The week · Dry Run Cyber" }] }),
  component: WeekHub,
});

const idOf = (href: string) => (href === "/play" ? "monday" : href.split("/").at(-1)!);

type Mode = "game" | "course";
/** Where a shift's card goes: the 3D game, or the click-through course (Sunday is already a quick 2D sort). */
const hrefFor = (href: string, mode: Mode) => (mode === "course" && href !== "/week/sunday" ? `/course/${idOf(href)}` : href);

function WeekHub() {
  const [done, setDone] = useState<Record<string, WeekRecord>>({});
  const [seen, setSeen] = useState<Record<string, string[]>>({});
  const [mode, setMode] = useState<Mode>("game");
  const [server, setServer] = useState<{ done: string[]; all: boolean; plan: { program: Program; start: number } | null }>({ done: [], all: false, plan: null });
  useEffect(() => {
    const org = playOrg();
    fetch(`/api/me${org ? `?org=${encodeURIComponent(org)}` : ""}`, { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<Me>) : null))
      .then((me) => me?.user && setServer({ done: me.done ?? [], all: !!me.allShifts, plan: me.program ?? null }))
      .catch(() => {});
    setDone(readWeek());
    setSeen(readFinds());
    try {
      if (window.localStorage.getItem("drc-mode") === "course") setMode("course");
    } catch {
      /* default to the game */
    }
  }, []);
  const pickMode = (m: Mode) => {
    setMode(m);
    try {
      window.localStorage.setItem("drc-mode", m);
    } catch {
      /* fine */
    }
  };

  // The server's record wins; this browser's passes fill in for a learner who isn't signed in yet.
  const finished = [...new Set([...server.done, ...Object.entries(done).filter(([, r]) => r.passed).map(([id]) => id)])];
  const plan = server.plan;
  const lock = (id: string): Lock => (server.all ? { open: true } : programLock(id, finished, plan ? { ...plan, now: Date.now() } : null));
  const slots = plan ? new Map(schedule(plan.program, plan.start).map((s) => [s.id, s])) : null;
  /** Required with a due date, or optional, under this learner's program. */
  const tag = (id: string, optional = true) => {
    if (!slots) return null;
    const slot = slots.get(id);
    if (!slot) return optional ? <span className="font-game text-xs tracking-[0.14em] text-[#a8a59c]">OPTIONAL</span> : null;
    if (finished.includes(id)) return null;
    const late = Date.now() > slot.dueAt;
    return <span className={`font-game text-xs tracking-[0.14em] ${late ? "text-[#ff8a7a]" : "text-[#d8d2c4]"}`}>{late ? "OVERDUE" : `DUE ${shortDate(slot.dueAt).toUpperCase()}`}</span>;
  };
  const upNext = plan ? (plan.program.shifts.find((s) => !finished.includes(s)) ?? null) : nextShift(finished);
  const upNextHref = upNext ? shiftHref(upNext, mode === "course") : null;
  // Package shifts that aren't on the week grid: Monday Express (Short Shift) and the new-hire shift.
  const extraCards = [
    { id: "monday-express", title: "Monday Express", topics: "The door · the CFO's email · a sign-in you didn't start · the USB stick · the wire" },
    { id: "newhire", title: "Your first week", topics: "Shadow IT · AI tools · reporting · a found badge" },
  ].filter((c) => plan?.program.shifts.includes(c.id) || finished.includes(c.id));

  return (
    <div className="min-h-dvh bg-[#07090e] px-5 py-10 text-[#f4f0e6] sm:px-10">
      <div className="mx-auto max-w-5xl">
        <Link to="/" className="font-game text-xs tracking-[0.28em] text-[#c4a574]">
          DRY RUN CYBER
        </Link>
        <h1 className="mt-3 font-display text-5xl sm:text-6xl">The week</h1>
        <p className="mt-3 max-w-xl text-[#d8d2c4]">
          Five night shifts, two weekend games, two AI shifts for everyone, and a short track for whatever your job hands you. Each one maps to its own block of required training.
          They open in order: finish one and the next unlocks.
          {!plan && (
            <>
              {" "}The whole week takes about {Math.round(weekMinutes(mode) / 5) * 5} minutes{mode === "game" ? " in the game" : " as a click-through"}, one shift at a
              time, whenever suits you.
            </>
          )}
        </p>
        {plan && (
          <p className="mt-4 max-w-xl rounded-xl border border-[#c4a574]/30 bg-[#c4a574]/[0.06] px-4 py-3 text-sm text-[#d8d2c4]">
            Your training: {plan.program.shifts.length} {plan.program.shifts.length === 1 ? "shift" : "shifts"}, about {Math.round(programMinutes(plan.program, mode) / 5) * 5} minutes in all,{" "}
            {plan.program.package && plan.program.package !== "week"
              ? packageDef(plan.program.package).name
              : PACES.find((p) => p.id === plan.program.pace)!.label.toLowerCase()}
            . Finish by {shortDate(programDue(plan.program, plan.start))}. Anything marked
            optional is extra.
          </p>
        )}
        {upNext && upNextHref && (
          <a
            href={upNextHref}
            className="mt-6 inline-flex items-center gap-3 rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c] transition hover:brightness-110"
          >
            {finished.length ? "CONTINUE" : "START"}: {shiftName(upNext).toUpperCase()}
          </a>
        )}

        <div className="mt-8 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:flex sm:items-center sm:justify-between sm:gap-6">
          <div>
            <p className="font-semibold">How do you want to take it?</p>
            <p className="mt-1 text-sm text-[#a8a59c]">
              {mode === "game"
                ? "Walk the floor and make each call in 3D. Switch to the click-through any time, at the same decision."
                : "The same decisions on the same screens, one after another, no walking. Switch to the game any time."}{" "}
              Both count the same.
            </p>
          </div>
          <div className="mt-3 inline-flex shrink-0 rounded-full border border-white/15 p-1 sm:mt-0" role="group" aria-label="How to take the training">
            {(["game", "course"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => pickMode(m)}
                className={`rounded-full px-4 py-1.5 text-sm ${mode === m ? "bg-[#c4a574] font-semibold text-[#14110c]" : "text-[#d8d2c4] hover:bg-white/10"}`}
              >
                {m === "game" ? "Play the game" : "Click-through"}
              </button>
            ))}
          </div>
        </div>

        {extraCards.length || plan?.program.extras?.drills ? (
          <ol className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Your package">
            {extraCards.map((c) => (
              <li key={c.id}>
                <Card
                  href={shiftHref(c.id, mode === "course")}
                  lock={lock(c.id)}
                  className="block h-full rounded-2xl border border-[#c4a574]/50 bg-[#c4a574]/[0.06] p-5 transition hover:border-[#c4a574]"
                >
                  <span className="font-game text-sm tracking-[0.18em] text-[#c4a574]">
                    {shiftName(c.id).toUpperCase()} <span className="ml-1 text-[#a8a59c]">· {minutesFor(c.id, mode)} MIN</span>
                  </span>
                  <p className="mt-2 font-display text-2xl">{c.title}</p>
                  <p className="mt-2 text-sm text-[#a8a59c]">{c.topics.replaceAll(" · ", ", ")}.</p>
                  {finished.includes(c.id) ? (
                    <p className="mt-3 font-game text-xs tracking-[0.14em] text-[#8fe0b4]">DONE</p>
                  ) : lock(c.id).open ? (
                    <p className="mt-3">{tag(c.id)}</p>
                  ) : null}
                </Card>
              </li>
            ))}
            {plan?.program.extras?.drills ? (
              <li>
                <a href="/two-minute-drill" className="block h-full rounded-2xl border border-white/10 bg-white/[0.03] p-5 transition hover:border-[#c4a574]/60">
                  <span className="font-game text-sm tracking-[0.18em] text-[#c4a574]">
                    TWO-MINUTE DRILL <span className="ml-1 text-[#a8a59c]">· 2 MIN</span>
                  </span>
                  <p className="mt-2 font-display text-2xl">This month's decision</p>
                  <p className="mt-2 text-sm text-[#a8a59c]">One call, recorded on your training record. A new one each month.</p>
                </a>
              </li>
            ) : null}
          </ol>
        ) : null}

        <ol className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {WEEK.map((s) => {
            const rec = done[idOf(s.href)];
            return (
              <li key={s.day}>
                <Card href={hrefFor(s.href, mode)} lock={lock(idOf(s.href))} className="block h-full rounded-2xl border border-white/10 bg-white/[0.03] p-5 transition hover:border-[#c4a574]/60 hover:bg-white/[0.06]">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-game text-sm tracking-[0.18em] text-[#c4a574]">
                      {s.day.toUpperCase()} <span className="ml-1 text-[#a8a59c]">· {minutesFor(idOf(s.href), mode)} MIN</span>
                    </span>
                    {rec?.passed ? (
                      <span className="font-game text-xs tracking-[0.14em] text-[#8fe0b4]">DONE · {rec.best}%</span>
                    ) : finished.includes(idOf(s.href)) ? (
                      <span className="font-game text-xs tracking-[0.14em] text-[#8fe0b4]">DONE</span>
                    ) : rec ? (
                      <span className="font-game text-xs tracking-[0.14em] text-[#a8a59c]">{rec.best}%</span>
                    ) : null}
                  </div>
                  <p className="mt-2 font-display text-2xl">{s.title}</p>
                  <p className="mt-2 text-sm text-[#a8a59c]">{s.topics.replaceAll(" · ", ", ")}.</p>
                  {lock(idOf(s.href)).open && <p className="mt-3">{tag(idOf(s.href))}</p>}
                  {rec && findsLeft(idOf(s.href), seen) > 0 && (
                    <p className="mt-3 font-game text-xs tracking-[0.14em] text-[#8fe0b4]">{findsLeft(idOf(s.href), seen)} FINDS STILL HIDDEN</p>
                  )}
                </Card>
              </li>
            );
          })}
        </ol>

        <Card
          href={hrefFor(AI_ENTRY.href, mode)}
          lock={lock(AI_ENTRY.id)}
          className="mt-14 block rounded-2xl border border-[#c4a574]/40 bg-gradient-to-br from-[#c4a574]/[0.10] to-transparent p-6 transition hover:border-[#c4a574]"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-game text-sm tracking-[0.18em] text-[#c4a574]">
              {AI_ENTRY.day.toUpperCase()} <span className="ml-1 text-[#a8a59c]">· {minutesFor(AI_ENTRY.id, mode)} MIN</span>
            </span>
            {done[AI_ENTRY.id]?.passed || finished.includes(AI_ENTRY.id) ? (
              <span className="font-game text-xs tracking-[0.14em] text-[#8fe0b4]">DONE{done[AI_ENTRY.id]?.passed ? ` · ${done[AI_ENTRY.id].best}%` : ""}</span>
            ) : (
              <span className="font-game text-xs tracking-[0.14em] text-[#a8a59c]">{plan && !plan.program.shifts.includes(AI_ENTRY.id) ? "OPTIONAL" : "FOR EVERYONE"}</span>
            )}
          </div>
          <p className="mt-2 font-display text-3xl">{AI_ENTRY.title}</p>
          <p className="mt-2 max-w-2xl text-[#d8d2c4]">
            The assistant you were given, the answers it invents, the apps that want your mailbox, and the people using AI against you.
          </p>
          <p className="mt-2 text-sm text-[#a8a59c]">{AI_ENTRY.topics.replaceAll(" · ", ", ")}.</p>
          {lock(AI_ENTRY.id).open && <p className="mt-3">{tag(AI_ENTRY.id, false)}</p>}
        </Card>

        <Card
          href={hrefFor(AGENTS_ENTRY.href, mode)}
          lock={lock(AGENTS_ENTRY.id)}
          className="mt-4 block rounded-2xl border border-[#c4a574]/40 bg-gradient-to-br from-[#c4a574]/[0.10] to-transparent p-6 transition hover:border-[#c4a574]"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-game text-sm tracking-[0.18em] text-[#c4a574]">
              {AGENTS_ENTRY.day.toUpperCase()} <span className="ml-1 text-[#a8a59c]">· {minutesFor(AGENTS_ENTRY.id, mode)} MIN</span>
            </span>
            {done[AGENTS_ENTRY.id]?.passed || finished.includes(AGENTS_ENTRY.id) ? (
              <span className="font-game text-xs tracking-[0.14em] text-[#8fe0b4]">DONE{done[AGENTS_ENTRY.id]?.passed ? ` · ${done[AGENTS_ENTRY.id].best}%` : ""}</span>
            ) : (
              <span className="font-game text-xs tracking-[0.14em] text-[#a8a59c]">{plan && !plan.program.shifts.includes(AGENTS_ENTRY.id) ? "OPTIONAL" : "FOR EVERYONE"}</span>
            )}
          </div>
          <p className="mt-2 font-display text-3xl">{AGENTS_ENTRY.title}</p>
          <p className="mt-2 max-w-2xl text-[#d8d2c4]">
            When the AI stops answering and starts doing: logging in, sending mail, installing connectors and following links. One assistant stars in each scene.
          </p>
          <p className="mt-2 text-sm text-[#a8a59c]">{AGENTS_ENTRY.topics.replaceAll(" · ", ", ")}.</p>
          {lock(AGENTS_ENTRY.id).open && <p className="mt-3">{tag(AGENTS_ENTRY.id, false)}</p>}
        </Card>

        <h2 className="mt-14 font-display text-3xl">Role tracks</h2>
        <p className="mt-2 max-w-xl text-[#a8a59c]">For people with a security duty in their job. Your admin assigns these, or take any that fits.</p>
        <ul className="mt-5 grid gap-3 sm:grid-cols-3">
          {TRACK_LIST.map((t) => {
            const rec = done[t.id];
            return (
              <li key={t.id}>
                <Card href={hrefFor(t.href, mode)} lock={lock(t.id)} className="block h-full rounded-2xl border border-white/10 bg-white/[0.03] p-5 transition hover:border-[#c4a574]/60 hover:bg-white/[0.06]">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-game text-sm tracking-[0.18em] text-[#c4a574]">
                      {t.day.toUpperCase()} <span className="ml-1 text-[#a8a59c]">· {minutesFor(t.id, mode)} MIN</span>
                    </span>
                    {(rec?.passed || finished.includes(t.id)) && <span className="font-game text-xs tracking-[0.14em] text-[#8fe0b4]">DONE</span>}
                  </div>
                  <p className="mt-2 font-display text-2xl">{t.title}</p>
                  <p className="mt-2 text-sm text-[#a8a59c]">{t.topics.replaceAll(" · ", ", ")}.</p>
                </Card>
              </li>
            );
          })}
        </ul>

        <a href="/reminder" className="mt-10 flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] p-5 hover:border-[#c4a574]/60">
          <div>
            <p className="font-game text-sm tracking-[0.18em] text-[#c4a574]">THIS MONTH</p>
            <p className="mt-1 font-display text-2xl">Monthly reminder</p>
            <p className="mt-1 text-sm text-[#a8a59c]">One minute, one question. A new one each month.</p>
          </div>
          <span className="font-game text-lg text-[#c4a574]">Open</span>
        </a>
      </div>
    </div>
  );
}
