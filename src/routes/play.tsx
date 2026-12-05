import { AccessGate } from "@/site/AccessGate";
import { PlayerGate } from "@/game/PlayerPicker";
import { playersFirst } from "@/game/players";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useProgress } from "@/lib/progress";

export const Route = createFileRoute("/play")({
  // ?cut=express: Monday Express, the Short Shift package's ~15 minute cut of Monday (src/game/cut.ts).
  validateSearch: (s: Record<string, unknown>): { cut?: "express" } => (s.cut === "express" ? { cut: "express" } : {}),
  head: () => ({ meta: [{ title: "The Night Shift · Dry Run Cyber" }] }),
  component: CityPage,
});

function CityPage() {
  const { cut } = Route.useSearch();
  const callsign = useProgress((state) => state.callsign);
  const recordShift = useProgress((state) => state.recordShift);
  const [Game, setGame] = useState<typeof import("@/game/Harbor").Harbor | null>(null);

  useEffect(() => {
    let live = true;
    void playersFirst()
      .then(() => import("@/game/Harbor"))
      .then((mod) => {
        if (live) setGame(() => mod.Harbor);
      });
    return () => {
      live = false;
    };
  }, []);

  return (
    <AccessGate shift={cut === "express" ? "monday-express" : "monday"}>
      <PlayerGate>
        {Game ? (
          <Game key={cut ?? "full"} cut={cut === "express" ? "express" : "full"} callsign={callsign} onDone={(score, clean) => recordShift(score, clean)} />
        ) : (
          <div className="flex h-dvh w-full flex-col items-center justify-center bg-[#07090e] text-[#f4f0e6]">
            <p className="text-xs tracking-[0.28em] text-[#c4a574]">DRY RUN CYBER</p>
            <h1 className="mt-3 font-display text-6xl">Harbor</h1>
          </div>
        )}
      </PlayerGate>
    </AccessGate>
  );
}
