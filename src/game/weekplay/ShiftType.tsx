import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { clearCards, showCard } from "@/game/cards";
import { player } from "@/game/weekplay/Scene";
import { WorldType } from "@/game/worldtype";

/**
 * World-space titles for the week's shifts: the shift's name as it opens, and a short title over each decision's spot
 * as you walk up to it (anchored there, so it tracks as you move). Nothing shows while a decision panel is up.
 */
export function ShiftType({
  shiftKey,
  day,
  title,
  playing,
  beatIndex,
  beatCount,
  spot,
}: {
  shiftKey: string;
  day: string;
  title: string;
  /** True while walking around (not on the intro, a panel, or the debrief). */
  playing: boolean;
  beatIndex: number;
  beatCount: number;
  /** The live decision's spot; py is the prop's height in world space. */
  spot: { x: number; z: number; py: number; label: string } | null;
}) {
  const opened = useRef(false);
  const shown = useRef(new Set<number>());
  const live = useRef({ playing, beatIndex });
  live.current = { playing, beatIndex };

  useEffect(() => {
    opened.current = false;
    shown.current = new Set();
    clearCards();
  }, [shiftKey]);

  // The shift's title, once, as play starts.
  useEffect(() => {
    if (!playing || opened.current) return;
    opened.current = true;
    const t0 = performance.now();
    showCard({
      kind: "open",
      kicker: day.toUpperCase(),
      title: title.toUpperCase(),
      at: { screenX: 0, screenY: 0.42, depth: 6 },
      size: 0.32,
      hold: 3,
      ready: () => performance.now() - t0 > 700,
      until: () => !live.current.playing,
    });
  }, [playing, day, title]);

  useFrame(() => {
    if (!playing || !spot || shown.current.has(beatIndex)) return;
    if (Math.hypot(player.x - spot.x, player.z - spot.z) > 7) return;
    shown.current.add(beatIndex);
    const index = beatIndex;
    const gone = () => !live.current.playing || live.current.beatIndex !== index;
    showCard({
      kind: "beat",
      kicker: `${day.toUpperCase()} · ${index + 1} OF ${beatCount}`,
      title: spot.label.toUpperCase(),
      at: { x: spot.x, y: spot.py + 1.05, z: spot.z },
      hold: 3.2,
      until: gone,
      stale: gone,
    });
  });

  return <WorldType hideTags={() => true} />;
}
