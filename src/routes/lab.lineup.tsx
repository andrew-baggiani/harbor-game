import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ComponentType } from "react";

export const Route = createFileRoute("/lab/lineup")({
  head: () => ({ meta: [{ title: "Lineup · Dry Run Cyber" }, { name: "robots", content: "noindex" }] }),
  component: Lineup,
});

/** Renders the cast for marketing stills (scripts capture it with a transparent background). */
function Lineup() {
  const [View, setView] = useState<ComponentType | null>(null);
  useEffect(() => {
    void import("@/game/LineupView").then((m) => setView(() => m.LineupView));
  }, []);
  return View ? <View /> : null;
}
