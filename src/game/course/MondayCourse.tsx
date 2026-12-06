import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import mailJson from "@/content/scenarios/mon-02-phishing-v2.json";
import callJson from "@/content/scenarios/mon-03-vishing-v2.json";
import signinJson from "@/content/scenarios/mon-07-signin-v2.json";
import doorJson from "@/content/scenarios/mon-01-tailgate-v2.json";
import usbJson from "@/content/scenarios/mon-04-usb-v2.json";
import updatesJson from "@/content/scenarios/mon-06-updates-v2.json";
import wireJson from "@/content/scenarios/mon-05-wire-v2.json";
import cleandeskJson from "@/content/scenarios/mon-09-cleandesk-v2.json";
import misdirectJson from "@/content/scenarios/mon-08-misdirect-v2.json";
import { unlockAudio } from "@/game/audio";
import { Frame, KnowledgeCheck, Result } from "@/game/course/CourseRunner";
import { Scene } from "@/game/course/Scenes";
import { PlaybookNote } from "@/game/PlaybookNote";
import { addFallout, FALLOUT_FROM_CHOICE, hasFallout, resetFallout } from "@/game/fallout";
import { ComposeApp, type ComposeContent } from "@/game/mail/ComposeApp";
import { MailClient } from "@/game/mail/MailClient";
import type { InboxContent } from "@/game/mail/mailLogic";
import type { CallContent } from "@/game/phone/callLogic";
import { PhoneCall } from "@/game/phone/PhoneCall";
import { choiceOf, drawKnowledgeCheck, fillText, knowledgePool, mondayScenarios, PASS_MARK, pickVariants, type CheckItem, type Scenario } from "@/game/scenarios";
import { cutSaveKey, cutShiftId, inCut, isExpress, setCut, type Cut } from "@/game/cut";
import { EXPRESS_CHECK_SKILLS, EXPRESS_SCENARIOS } from "@/content/week/packages";
import { SigninPush, type SigninContent } from "@/game/signin/SigninPush";
import type { TalkContent } from "@/game/talk/dialogue";
import { TalkPanel } from "@/game/talk/TalkPanel";
import { clearSave, readSave, writeSave } from "@/game/save";
import { checkLearner, logDecision, logShiftComplete, newShiftRun, resumeRun, currentRun } from "@/game/telemetry";
import { saveWeek } from "@/game/weekplay/progress";
import type { MondaySave } from "@/game/mondaySave";

// Monday as a click-through: the same interactive apps the game opens on the desk monitor, the phone and at the
// door (the inbox, the call, the sign-in push, the compose window, the conversations), one after another without
// the walk between them. Each app hands back the same choice ids, so the record is the same.

type App = "door" | "mail" | "call" | "usb" | "wire" | "updates" | "signin" | "misdirect" | "cleandesk";
const ALL: { app: App; scenario: string; place: string }[] = [
  { app: "door", scenario: "MON-01-tailgate", place: "The lobby doors" },
  { app: "mail", scenario: "MON-02-phishing", place: "Floor 14 · Your desk" },
  { app: "call", scenario: "MON-03-vishing-mfa", place: "Floor 14 · Your desk phone" },
  { app: "usb", scenario: "MON-04-usb", place: "The break counter" },
  { app: "wire", scenario: "MON-05-wire", place: "Floor 14 · By the elevators" },
  { app: "updates", scenario: "MON-06-updates", place: "Floor 14 · Hot desk 14-08" },
  { app: "signin", scenario: "MON-07-signin", place: "Your phone" },
  { app: "misdirect", scenario: "MON-08-misdirect", place: "Floor 14 · Your desk" },
  { app: "cleandesk", scenario: "MON-09-cleandesk", place: "Floor 14 · End of shift" },
];
const TALKS: Partial<Record<App, TalkContent>> = {
  door: doorJson as unknown as TalkContent,
  usb: usbJson as unknown as TalkContent,
  updates: updatesJson as unknown as TalkContent,
  wire: wireJson as unknown as TalkContent,
  cleandesk: cleandeskJson as unknown as TalkContent,
};

type MondayCourseSave = { runId: string; index: number; picked: string[] };
const saveId = () => (isExpress() ? "monday-express-course" : "monday-course");

/** Monday Express's own short check: one question on each of its five beats, from Monday's pool. */
function expressCheck(): CheckItem[] {
  const bag = [...knowledgePool].sort(() => Math.random() - 0.5);
  return EXPRESS_CHECK_SKILLS.map((skill) => bag.find((q) => q.skill === skill)).filter(Boolean) as CheckItem[];
}

/** Decisions already made in Monday's game (its save keeps one flag per decision), so switching carries on. */
function fromGame(ORDER: typeof ALL): MondayCourseSave | null {
  const g = readSave<MondaySave>(cutSaveKey());
  const flags = g?.store?.flags;
  if (!g || !flags) return null;
  const picked: string[] = [];
  let index = 0;
  for (const o of ORDER) {
    const sc = (mondayScenarios as Scenario[]).find((s) => s.id === o.scenario);
    const v = sc ? flags[sc.flagKey] : undefined;
    const c = v == null ? undefined : sc!.choices.find((x) => x.flag === v);
    if (!c) break;
    if (c.stage === 2) picked.push(...sc!.choices.filter((x) => x.stage === 1 && x.then?.includes(c.id)).map((x) => x.id));
    picked.push(c.id);
    index += 1;
  }
  return index > 0 ? { runId: g.runId, index, picked } : null;
}

export function MondayCourse({ onExit, onGame, cut = "full" }: { onExit: () => void; onGame: () => void; cut?: Cut }) {
  setCut(cut);
  // Monday Express plays five of the nine apps, in the same order (src/content/week/packages.ts).
  const ORDER = useMemo(
    () =>
      cut === "express"
        ? ALL.filter((o) => inCut(o.scenario)).sort((a, b) => EXPRESS_SCENARIOS.indexOf(a.scenario as never) - EXPRESS_SCENARIOS.indexOf(b.scenario as never))
        : ALL,
    [cut],
  );
  const express = cut === "express";
  const SAVE_ID = saveId();
  const saved = useMemo(() => readSave<MondayCourseSave>(SAVE_ID) ?? fromGame(ORDER), [SAVE_ID, ORDER]);
  const [phase, setPhase] = useState<"intro" | "app" | "after" | "check" | "result">("intro");
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [last, setLast] = useState<string[]>([]);
  const [result, setResult] = useState<{ score: number; ratio: number; passed: boolean } | null>(null);
  const check = useMemo(() => (express ? expressCheck() : drawKnowledgeCheck(8)), [express]);
  const started = useRef(Date.now());
  useEffect(() => {
    void checkLearner();
  }, []);

  const begin = (resume: boolean) => {
    unlockAudio();
    resetFallout();
    pickVariants();
    if (resume && saved) {
      resumeRun(saved.runId);
      setPicked(saved.picked);
      for (const id of saved.picked) {
        const f = FALLOUT_FROM_CHOICE[id];
        if (f) addFallout(f);
      }
      setIndex(Math.min(saved.index, ORDER.length - 1));
    } else newShiftRun();
    started.current = Date.now();
    setPhase("app");
  };

  const finished = (ids: string[], extra?: () => void) => {
    extra?.();
    for (const id of ids) {
      logDecision(id, express ? cutShiftId() : undefined);
      const f = FALLOUT_FROM_CHOICE[id];
      if (f) addFallout(f);
    }
    const p = [...picked, ...ids];
    setPicked(p);
    setLast(ids);
    writeSave<MondayCourseSave>(SAVE_ID, { runId: currentRun(), index: index + 1, picked: p });
    setPhase("after");
  };

  const next = () => {
    if (index + 1 >= ORDER.length) setPhase("check");
    else {
      setIndex(index + 1);
      setPhase("app");
    }
  };

  const checked = (ratio: number) => {
    // Score each decision by its final choice (the misdirect beat can be two steps: send, then report or hide).
    const per = ORDER.map((o) => {
      const sc = (mondayScenarios as Scenario[]).find((s) => s.id === o.scenario);
      const mine = picked.filter((id) => sc?.choices.some((c) => c.id === id));
      return mine.length ? (choiceOf(mine[mine.length - 1]!)?.choice.score ?? 0) : 0;
    });
    const score = Math.round(per.reduce((a, b) => a + b, 0) / ORDER.length);
    const passed = ratio >= PASS_MARK;
    saveWeek(cutShiftId(), score, passed);
    if (passed) {
      clearSave(SAVE_ID);
      logShiftComplete(cutShiftId(), { onTask: Math.round((Date.now() - started.current) / 1000), exploring: 0, finds: 0, findsTotal: 0, mode: "course" });
    }
    setResult({ score, ratio, passed });
    setPhase("result");
  };

  const step = ORDER[index]!;
  const progress = phase === "intro" ? 0 : phase === "check" ? 0.92 : phase === "result" ? 1 : (index + (phase === "after" ? 1 : 0)) / (ORDER.length + 1);
  return (
    <Frame label={express ? "Monday Express" : "Monday: First night"} progress={progress} onGame={phase === "result" ? undefined : onGame} onExit={onExit}>
      {phase === "intro" && (
        <div className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-[#10141b] p-6">
          <p className="font-game text-xs tracking-[0.2em] text-[#c4a574]">{express ? "MONDAY EXPRESS" : "MONDAY"}</p>
          <h1 className="mt-1 font-display text-4xl">First night</h1>
          {express ? (
            <>
              <p className="mt-3 text-[#d8d2c4]">
                Monday night, the short version. Five moments where someone wants something from you: a courier at the door, an email from the &ldquo;CFO&rdquo;, a sign-in you
                didn&rsquo;t start, a USB stick, and a wire that &ldquo;has to go out now&rdquo;.
              </p>
              <p className="mt-3 text-sm text-[#a8a59c]">
                Each one opens the same screen or conversation as the game. Then five quick questions. About 10 minutes. It counts the same as playing Monday Express in the game.
              </p>
            </>
          ) : (
            <>
              <p className="mt-3 text-[#d8d2c4]">Your first night on floor 14. Nine moments where someone wants something from you: at the door, in your inbox, on the phone, at your desk.</p>
              <p className="mt-3 text-sm text-[#a8a59c]">
                Each one opens the same screen or conversation as the game: read it, ask questions, then decide. Then eight quick questions. About 20 minutes. It counts the same as
                playing the game.
              </p>
            </>
          )}
          <div className="mt-6 flex flex-wrap gap-3">
            {saved && saved.index > 0 && saved.index < ORDER.length ? (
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
      {phase === "app" && (
        <>
          <p className="mb-3 font-game text-xs tracking-[0.18em] text-[#a8a59c]">
            DECISION {index + 1} OF {ORDER.length} · {step.place.toUpperCase()}
          </p>
          <MondayApp key={step.app} app={step.app} onDone={finished} />
        </>
      )}
      {phase === "after" && <After scenario={step.scenario} ids={last} n={index + 1} total={ORDER.length} onNext={next} />}
      {phase === "check" && <KnowledgeCheck items={check} onDone={checked} />}
      {phase === "result" && result && <Result {...result} pass={PASS_MARK} onRetry={() => setPhase("check")} onExit={onExit} />}
    </Frame>
  );
}

/** The game's own app for this decision, in a full-width box instead of on the 3D monitor. */
function MondayApp({ app, onDone }: { app: App; onDone: (ids: string[]) => void }) {
  if (app === "mail")
    return (
      <Box>
        <MailClient content={mailJson as unknown as InboxContent} variant={0} embedded showSummary onDone={(r) => onDone([r.choiceId])} />
      </Box>
    );
  if (app === "misdirect")
    return (
      <Box>
        <ComposeApp content={misdirectJson as unknown as ComposeContent} variant={0} onDone={(r) => onDone(r.steps)} />
      </Box>
    );
  if (app === "call") return <PhoneCall content={callJson as unknown as CallContent} onDone={(r) => onDone([r.choiceId])} />;
  if (app === "signin") {
    const fallout = hasFallout("code_given") ? "code_given" : hasFallout("creds_phished") ? "creds_phished" : null;
    return <SigninPush content={signinJson as unknown as SigninContent} fallout={fallout} onDone={(r) => onDone([r.choiceId])} />;
  }
  const talk = TALKS[app]!;
  return (
    <>
      <Scene kind={app as "door" | "usb" | "wire" | "updates" | "cleandesk"} />
      <TalkPanel content={talk} onDone={(r) => onDone([r.choiceId])} />
    </>
  );
}

function Box({ children }: { children: ReactNode }) {
  return <div className="relative mx-auto h-[min(78dvh,820px)] w-full max-w-[1280px] overflow-hidden rounded-xl border border-white/10 bg-white">{children}</div>;
}

/** What your choice did, and the safer move if there was one. */
function After({ scenario, ids, n, total, onNext }: { scenario: string; ids: string[]; n: number; total: number; onNext: () => void }) {
  const sc = (mondayScenarios as Scenario[]).find((s) => s.id === scenario)!;
  const mine = ids.map((id) => sc.choices.find((c) => c.id === id)).filter(Boolean) as Scenario["choices"];
  const final = mine[mine.length - 1];
  const best = [...sc.choices].sort((a, b) => b.score - a.score)[0]!;
  const score = final?.score ?? 0;
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-white/10 bg-[#10141b] p-6">
      <p className="font-game text-xs tracking-[0.18em] text-[#a8a59c]">
        DECISION {n} OF {total}
      </p>
      <p className={`mt-3 inline-block rounded-full border px-3 py-1 font-game text-xs tracking-[0.14em] ${score >= 100 ? "border-[#2c6b4c] text-[#8fe0b4]" : score > 0 ? "border-[#6b5a2c] text-[#f0cf7a]" : "border-[#7a2c2c] text-[#ff9b8a]"}`}>
        {score >= 100 ? "GOOD CALL" : score > 0 ? "PARTLY RIGHT" : "NOT SAFE"}
      </p>
      {mine.map((c) => (
        <p key={c.id} className="mt-3 text-lg leading-snug">
          {fillText(c.bark, sc)}
        </p>
      ))}
      {score < 100 && best && !ids.includes(best.id) && (
        <div className="mt-4 rounded-xl border border-[#2c6b4c] bg-[#0d1f18] p-4">
          <p className="font-game text-xs tracking-[0.16em] text-[#8fe0b4]">THE SAFER MOVE</p>
          <p className="mt-1 font-semibold">{fillText(best.label, sc)}</p>
          <p className="mt-1 text-[15px] text-[#cfe9db]">{fillText(best.bark, sc)}</p>
        </div>
      )}
      <PlaybookNote scenarioId={sc.id} className="mt-4" />
      <button type="button" onClick={onNext} className="mt-6 w-full rounded-full bg-[#c4a574] px-6 py-3 font-game tracking-[0.12em] text-[#14110c]">
        {n >= total ? "ON TO THE CHECK" : "NEXT DECISION"}
      </button>
    </div>
  );
}
