import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { PlaybookNote } from "@/game/PlaybookNote";
import { AppScreen } from "@/game/apps/AppScreen";
import { sayLine, sayLineNext, stopVoices, unlockAudio } from "@/game/audio";
import type { Course, Step, StepChoice } from "@/game/course/steps";
import type { CheckItem } from "@/game/scenarios";
import { clearSave, readSave, writeSave } from "@/game/save";
import { checkLearner, currentRun, logDecision, logShiftComplete, newShiftRun, resumeRun } from "@/game/telemetry";
import { saveWeek } from "@/game/weekplay/progress";

// The click-through course for one shift: each decision as its app screen with the voice, your choice, what
// happens next, and why. Same events, same scoring and same knowledge check as the game, so it counts the same.
// Progress uses the game's save, so you can switch between the two mid-shift and carry on at the same decision.

export type ShiftSave = {
  runId: string;
  index: number;
  picked: Record<string, string>;
  flipped: Record<string, boolean>;
  found: Record<string, true>;
  onTask: number;
  exploring: number;
  at?: Record<string, number>;
};

const shuffle = <T,>(xs: T[]) => {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
};

export function Frame({ label, progress, onGame, onExit, children }: { label: string; progress: number; onGame?: () => void; onExit: () => void; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-[#0b0e14] text-[#f4f0e6]">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0b0e14]/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3 sm:px-6">
          <span className="font-game text-xs tracking-[0.2em] text-[#c4a574]">CLICK-THROUGH</span>
          <span className="text-sm">{label}</span>
          <span className="ml-auto flex items-center gap-4 text-sm">
            {onGame && (
              <button type="button" onClick={onGame} className="text-[#a8a59c] underline-offset-4 hover:text-[#f4f0e6] hover:underline">
                Play it as a game instead
              </button>
            )}
            <button type="button" onClick={onExit} className="text-[#a8a59c] underline-offset-4 hover:text-[#f4f0e6] hover:underline">
              Leave
            </button>
          </span>
        </div>
        <div className="h-1 bg-white/5">
          <div className="h-full bg-[#c4a574] transition-[width] duration-500" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8">{children}</main>
    </div>
  );
}

function Verdict({ score }: { score: number }) {
  const [label, cls] = score >= 100 ? ["Good call", "bg-[#0d1f18] text-[#8fe0b4] border-[#2c6b4c]"] : score > 0 ? ["Partly right", "bg-[#241d0c] text-[#f0cf7a] border-[#6b5a2c]"] : ["Not safe", "bg-[#2a0f0f] text-[#ff9b8a] border-[#7a2c2c]"];
  return <span className={`inline-block rounded-full border px-3 py-1 font-game text-xs tracking-[0.14em] ${cls}`}>{label.toUpperCase()}</span>;
}

function StepScreen({ step, after }: { step: Step; after: boolean }) {
  if (step.screens) return <AppScreen screen={after ? (step.screens.b ?? step.screens.a) : step.screens.a} maxHeight={step.screens.a.kind === "phone" ? 620 : 700} />;
  if (step.image) return <img src={after ? step.image.b : step.image.a} alt="" className="mx-auto max-h-[60dvh] rounded-xl border border-white/10 object-contain" />;
  return (
    <div className="flex aspect-[16/10] w-full flex-col justify-end rounded-xl border border-white/10 bg-gradient-to-br from-[#1b2230] to-[#0d1118] p-6">
      <p className="font-display text-3xl">{step.who}</p>
      <p className="text-[#a8a59c]">{step.role}</p>
    </div>
  );
}

/** One decision: the screen, who's asking, the choices. Then what happened, and why. */
export function Decision({ step, n, total, onDone }: { step: Step; n: number; total: number; onDone: (c: StepChoice) => void }) {
  const choices = useMemo(() => shuffle(step.choices), [step]);
  const best = useMemo(() => [...step.choices].sort((a, b) => b.score - a.score)[0]!, [step]);
  const [picked, setPicked] = useState<StepChoice | null>(null);
  const [shown, setShown] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setPicked(null);
    setShown(0);
    top.current?.scrollIntoView({ block: "start" });
    if (step.line) sayLine(step.line.id, step.line.text, step.line.kind, step.line.who, "dialog");
    return () => stopVoices();
  }, [step]);
  // Outcomes arrive one after another, like they do in the room, with their voices.
  useEffect(() => {
    if (!picked) return;
    if (shown >= picked.outcomes.length) return;
    const o = picked.outcomes[shown]!;
    if (o.line) sayLineNext(o.line.id, o.line.text, o.line.kind, o.line.who, "dialog");
    const t = window.setTimeout(() => setShown((s) => s + 1), shown === 0 ? 300 : 1400);
    return () => window.clearTimeout(t);
  }, [picked, shown]);
  const choose = (c: StepChoice) => {
    if (picked) return;
    unlockAudio();
    stopVoices();
    setPicked(c);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const k = Number(e.key);
      if (!picked && k >= 1 && k <= choices.length) choose(choices[k - 1]!);
      if (picked && e.key === "Enter") onDone(picked);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  // The "gone wrong" screen only for the choices whose story turns it, exactly as the game does.
  const after = !!picked && picked.outcomes.some((o) => o.flip);
  return (
    <div ref={top} className="grid scroll-mt-24 gap-6 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-start">
      <div className="min-w-0">
        <p className="mb-3 font-game text-xs tracking-[0.18em] text-[#a8a59c]">
          DECISION {n} OF {total} · {step.place.toUpperCase()}
        </p>
        <StepScreen step={step} after={after} />
      </div>
      <div className="rounded-2xl border border-white/10 bg-[#10141b] p-5 lg:sticky lg:top-24">
        <p className="font-game text-xs tracking-[0.2em] text-[#c4a574]">
          {step.who.toUpperCase()} · {step.role}
        </p>
        <p className="mt-2 text-lg leading-snug">{step.text}</p>
        {!picked ? (
          <div className="mt-4 grid gap-2">
            {choices.map((c, i) => (
              <button
                key={c.id}
                type="button"
                onClick={() => choose(c)}
                className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left hover:border-[#c4a574]/60 hover:bg-white/[0.06] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#c4a574]"
              >
                <span className="font-game text-sm text-[#c4a574]">{i + 1}</span>
                <span>{c.label}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-4">
            <p className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-[#d8d2c4]">You chose: {picked.label}</p>
            {picked.outcomes.slice(0, shown).map((o, i) => (
              <p key={i} className="mt-3 border-l-2 border-[#c4a574]/50 pl-3 text-[15px]">
                {o.who && <span className="font-semibold">{o.who}: </span>}
                {o.text}
              </p>
            ))}
            {shown >= picked.outcomes.length && (
              <div className="mt-5">
                <Verdict score={picked.score} />
                <p className="mt-3 leading-relaxed text-[#e8e2d4]">{picked.debrief}</p>
                <PlaybookNote scenarioId={step.id} className="mt-3" />
                {picked.score < 100 && best.id !== picked.id && (
                  <div className="mt-4 rounded-xl border border-[#2c6b4c] bg-[#0d1f18] p-4">
                    <p className="font-game text-xs tracking-[0.16em] text-[#8fe0b4]">THE SAFER MOVE</p>
                    <p className="mt-1 font-semibold">{best.label}</p>
                    <p className="mt-1 text-[15px] text-[#cfe9db]">{best.debrief}</p>
                  </div>
                )}
                <button type="button" onClick={() => onDone(picked)} className="mt-5 w-full rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]">
                  {n >= total ? "ON TO THE CHECK" : "NEXT DECISION"}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Five questions; pass at the course's mark. */
export function KnowledgeCheck({ items, onDone }: { items: CheckItem[]; onDone: (ratio: number) => void }) {
  const draw = useMemo(() => shuffle(items).slice(0, 5).map((q) => ({ ...q, choices: shuffle(q.choices) })), [items]);
  const [at, setAt] = useState(0);
  const [right, setRight] = useState(0);
  const [shown, setShown] = useState<string | null>(null);
  const q = draw[at]!;
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-[#10141b] p-6">
      <p className="font-game text-xs tracking-[0.2em] text-[#c4a574]">
        KNOWLEDGE CHECK · {at + 1} OF {draw.length}
      </p>
      <p className="mt-2 text-lg">{q.prompt}</p>
      <div className="mt-4 grid gap-2">
        {q.choices.map((c) => {
          const state = shown ? (c.correct ? "right" : c.id === shown ? "wrong" : "") : "";
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                if (shown) return;
                setShown(c.id);
                if (c.correct) setRight((r) => r + 1);
              }}
              className={`rounded-xl border px-4 py-3 text-left ${state === "right" ? "border-[#7fd6a8] bg-[#0d1f18]" : state === "wrong" ? "border-[#ff7a66] bg-[#2a0f0f]" : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"}`}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      {shown && (
        <button
          type="button"
          onClick={() => {
            if (at + 1 >= draw.length) onDone(right / draw.length);
            else {
              setAt(at + 1);
              setShown(null);
            }
          }}
          className="mt-5 rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]"
        >
          {at + 1 >= draw.length ? "FINISH" : "NEXT"}
        </button>
      )}
    </div>
  );
}

export function Result({ score, ratio, passed, pass, onRetry, onExit }: { score: number; ratio: number; passed: boolean; pass: number; onRetry: () => void; onExit: () => void }) {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-white/10 bg-[#10141b] p-6 text-center">
      <p className="font-game text-xs tracking-[0.22em] text-[#c4a574]">{passed ? "SHIFT FILED" : "ALMOST"}</p>
      <p className="mt-2 font-display text-5xl">{score}%</p>
      <p className="mt-2 text-[#d8d2c4]">
        Decisions: {score}%. Knowledge check: {Math.round(ratio * 100)}% {passed ? "(passed)" : `(need ${pass * 100}%)`}.
      </p>
      <p className="mt-1 text-sm text-[#a8a59c]">{passed ? "It's on your training record, the same as playing it." : "Your decisions are saved. Take the check again to finish."}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {!passed && (
          <button type="button" onClick={onRetry} className="rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]">
            TRY THE CHECK AGAIN
          </button>
        )}
        <button type="button" onClick={onExit} className="rounded-full border border-white/20 px-6 py-3 font-game tracking-[0.12em]">
          BACK TO THE WEEK
        </button>
      </div>
    </div>
  );
}

/** A weekday, weekend, AI or role-track shift as a click-through. */
export function CourseRunner({ course, onExit, onGame }: { course: Course; onExit: () => void; onGame: () => void }) {
  const saved = useMemo(() => readSave<ShiftSave>(course.id), [course.id]);
  const [phase, setPhase] = useState<"intro" | "step" | "check" | "result">("intro");
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [result, setResult] = useState<{ score: number; ratio: number; passed: boolean } | null>(null);
  const started = useRef(Date.now());
  const seconds = useRef(0);

  useEffect(() => {
    void checkLearner();
  }, []);

  const save = (i: number, p: Record<string, string>) => {
    writeSave<ShiftSave>(course.id, {
      runId: currentRun(),
      index: i,
      picked: p,
      flipped: saved?.flipped ?? {},
      found: saved?.found ?? {},
      onTask: (saved?.onTask ?? 0) + seconds.current + (Date.now() - started.current) / 1000,
      exploring: saved?.exploring ?? 0,
    });
  };

  const begin = (resume: boolean) => {
    unlockAudio();
    if (resume && saved) {
      resumeRun(saved.runId);
      setPicked(saved.picked);
      setIndex(Math.min(saved.index, course.steps.length - 1));
    } else {
      newShiftRun();
      setPicked({});
      setIndex(0);
    }
    started.current = Date.now();
    setPhase("step");
  };

  const decided = (c: StepChoice) => {
    const step = course.steps[index]!;
    logDecision(c.id, course.id);
    const p = { ...picked, [step.id]: c.id };
    setPicked(p);
    const next = index + 1;
    if (next >= course.steps.length) {
      save(index, p);
      setPhase("check");
    } else {
      save(next, p);
      setIndex(next);
    }
  };

  const checked = (ratio: number) => {
    const score = Math.round(course.steps.reduce((sum, s) => sum + (s.choices.find((c) => c.id === picked[s.id])?.score ?? 0), 0) / course.steps.length);
    const passed = ratio >= course.pass;
    saveWeek(course.id, score, passed);
    if (passed) {
      clearSave(course.id);
      const onTask = Math.round((saved?.onTask ?? 0) + (Date.now() - started.current) / 1000);
      logShiftComplete(course.id, { onTask, exploring: saved?.exploring ?? 0, finds: 0, findsTotal: 0, mode: "course" });
    }
    setResult({ score, ratio, passed });
    setPhase("result");
  };

  // Hand over to the game at the same decision: the game's own save offers to pick up there.
  const toGame = () => {
    if (phase === "step") save(index, picked);
    onGame();
  };

  const total = course.steps.length;
  const progress = phase === "intro" ? 0 : phase === "step" ? index / (total + 1) : phase === "check" ? total / (total + 1) : 1;
  return (
    <Frame label={`${course.day}: ${course.title}`} progress={progress} onGame={phase === "result" ? undefined : toGame} onExit={onExit}>
      {phase === "intro" && (
        <div className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-[#10141b] p-6">
          <p className="font-game text-xs tracking-[0.2em] text-[#c4a574]">{course.day.toUpperCase()}</p>
          <h1 className="mt-1 font-display text-4xl">{course.title}</h1>
          <p className="mt-3 text-[#d8d2c4]">{course.intro}</p>
          <p className="mt-3 text-sm text-[#a8a59c]">
            {total} decisions, each on the real screen you'd see at work, then five quick questions. About {Math.max(5, Math.round(total * 1.5))} minutes. It counts the same as playing the
            game, and you can switch to the game at any point.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {saved && saved.index > 0 && saved.index < total ? (
              <>
                <button type="button" onClick={() => begin(true)} className="rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]">
                  CARRY ON AT DECISION {saved.index + 1}
                </button>
                <button type="button" onClick={() => begin(false)} className="rounded-full border border-white/20 px-6 py-3 font-game tracking-[0.12em]">
                  START OVER
                </button>
              </>
            ) : (
              <button type="button" onClick={() => begin(false)} className="rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]">
                START
              </button>
            )}
          </div>
        </div>
      )}
      {phase === "step" && <Decision step={course.steps[index]!} n={index + 1} total={total} onDone={decided} />}
      {phase === "check" && <KnowledgeCheck items={course.check} onDone={checked} />}
      {phase === "result" && result && <Result {...result} pass={course.pass} onRetry={() => setPhase("check")} onExit={onExit} />}
    </Frame>
  );
}
