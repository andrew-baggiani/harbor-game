import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { weekScenarios } from "@/content/week";
import { DRILL_ID, drillScenarioFor } from "@/content/week/packages";
import { checkLearner, logDecision, newShiftRun } from "@/game/telemetry";

// The two-minute drill (an add-on for any package): one existing decision a month, the same scenario, choices and
// scoring as in its shift, recorded on the learner's training record under the "drill" shift. Not a completion and
// never required. Minimal version: a card with the prompt and the choices; the debrief shows after the pick.
export const Route = createFileRoute("/two-minute-drill")({
  validateSearch: (s: Record<string, unknown>) => ({
    m: typeof s.m === "number" && s.m >= 1 && s.m <= 12 ? s.m : undefined,
  }),
  head: () => ({ meta: [{ title: "Two-minute drill · Dry Run Cyber" }] }),
  component: DrillPage,
});

function DrillPage() {
  const { m } = Route.useSearch();
  const [month, setMonth] = useState<number | null>(m ?? null);
  useEffect(() => {
    if (!m) setMonth(new Date().getMonth() + 1);
  }, [m]);
  if (!month) return <div className="min-h-dvh bg-[#07090e]" />;
  return <Drill month={month} />;
}

function Drill({ month }: { month: number }) {
  const id = drillScenarioFor(month);
  const scenario = weekScenarios.find((s) => s.id === id)!;
  // Shuffled after mount, so the server render and the first client render agree.
  const [options, setOptions] = useState(scenario.choices);
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => {
    setOptions([...scenario.choices].sort(() => Math.random() - 0.5));
    newShiftRun();
    void checkLearner();
  }, [scenario]);
  const choice = options.find((o) => o.id === picked);
  const best = [...scenario.choices].sort((a, b) => b.score - a.score)[0]!;
  const name = new Date(2026, month - 1, 1).toLocaleString("en-US", { month: "long" });

  return (
    <div className="min-h-dvh bg-[#07090e] px-5 py-12 text-[#f4f0e6]">
      <div className="mx-auto max-w-xl">
        <Link to="/week" className="font-game text-xs tracking-[0.28em] text-[#c4a574]">
          DRY RUN CYBER · {name.toUpperCase()} · TWO-MINUTE DRILL
        </Link>
        <p className="mt-6 font-game text-xs tracking-[0.2em] text-[#a8a59c] uppercase">
          {scenario.prompt.who} · {scenario.prompt.role}
        </p>
        <h1 className="mt-2 font-display text-3xl leading-snug sm:text-4xl">
          {scenario.prompt.text}
        </h1>
        <p className="mt-6 text-sm text-[#a8a59c]">One decision. What do you do?</p>
        <div className="mt-3 grid gap-2">
          {options.map((o) => {
            const state = picked ? (o.id === picked ? (o.ok ? "right" : "wrong") : "") : "";
            return (
              <button
                key={o.id}
                type="button"
                disabled={!!picked}
                onClick={() => {
                  setPicked(o.id);
                  logDecision(o.id, DRILL_ID);
                }}
                className={`rounded-xl border px-4 py-3 text-left ${
                  state === "right"
                    ? "border-[#7fd6a8] bg-[#0d1f18]"
                    : state === "wrong"
                      ? "border-[#ff7a66] bg-[#2a0f0f]"
                      : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
        {choice && (
          <div className="mt-5 space-y-3 text-[#d8d2c4]">
            <p>
              <span
                className={
                  choice.score >= 100
                    ? "text-[#8fe0b4]"
                    : choice.ok
                      ? "text-[#f0cf7a]"
                      : "text-[#ff9c8a]"
                }
              >
                {choice.score >= 100 ? "Good call. " : choice.ok ? "Partly right. " : "Not safe. "}
              </span>
              {choice.debrief}
            </p>
            {choice.id !== best.id && (
              <div className="rounded-xl border border-[#2c6b4c] bg-[#0d1f18] p-4">
                <p className="font-game text-xs tracking-[0.16em] text-[#8fe0b4]">THE SAFER MOVE</p>
                <p className="mt-1 font-semibold">{best.label}</p>
                <p className="mt-1 text-[15px] text-[#cfe9db]">{best.debrief}</p>
              </div>
            )}
            <p className="text-sm text-[#a8a59c]">
              That's this month's drill. It's on your training record.
            </p>
          </div>
        )}
        <Link
          to="/week"
          className="mt-10 inline-block text-sm text-[#a8a59c] underline underline-offset-4"
        >
          Back to the week
        </Link>
      </div>
    </div>
  );
}
