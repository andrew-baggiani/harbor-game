import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SCREENS } from "@/content/week/screens";
import { AppScreen, RawScreen } from "@/game/apps/AppScreen";

// Every decision's app screen, before and after. ?id=<beat>&b=1 shows one screen at its design size with no frame:
// scripts/render-screens.mjs screenshots those into the 3D monitor and phone textures.
export const Route = createFileRoute("/lab/screens")({
  head: () => ({ meta: [{ title: "Screens · Dry Run Cyber" }, { name: "robots", content: "noindex" }] }),
  component: Screens,
});

function Screens() {
  const [q, setQ] = useState<{ id: string | null; b: boolean } | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setQ({ id: p.get("id"), b: p.get("b") === "1" });
  }, []);
  if (!q) return null;
  if (q.id) {
    const s = SCREENS[q.id];
    const screen = s ? (q.b ? (s.b ?? s.a) : s.a) : null;
    return screen ? <RawScreen screen={screen} /> : <p>No screen for {q.id}</p>;
  }
  return (
    <div className="min-h-dvh bg-[#101319] px-6 py-8 text-[#f4f0e6]">
      <h1 className="text-2xl font-semibold">Decision screens</h1>
      <div className="mt-6 space-y-10">
        {Object.entries(SCREENS).map(([id, s]) => (
          <section key={id}>
            <h2 className="font-mono text-sm text-[#c4a574]">{id}</h2>
            <div className="mt-2 grid gap-4 md:grid-cols-2">
              <AppScreen screen={s.a} maxHeight={420} />
              {s.b && <AppScreen screen={s.b} maxHeight={420} />}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
