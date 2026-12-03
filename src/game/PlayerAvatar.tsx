import { useEffect, useState, type ReactNode } from "react";
import { GenChar } from "@/game/genchar";
import { readPlayer, type PlayerDef } from "@/game/players";

/** The learner's chosen character, or `fallback` (the shared body) before one is picked or while it loads. */
export function PlayerAvatar({ speedOf, fallback }: { speedOf: () => number; fallback: ReactNode }) {
  const [p, setP] = useState<PlayerDef | null>(null);
  useEffect(() => {
    const read = () => setP(readPlayer());
    read();
    window.addEventListener("drc-player", read);
    return () => window.removeEventListener("drc-player", read);
  }, []);
  if (!p) return <>{fallback}</>;
  return <GenChar key={p.id} url={p.url} height={p.height} speedOf={speedOf} fallback={fallback} />;
}
