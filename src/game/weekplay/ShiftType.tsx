import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { clearCards, showCard, slotBusy } from "@/game/cards";
import { player } from "@/game/weekplay/Scene";
import { WorldType, type Tag } from "@/game/worldtype";

/** A breath between one card leaving and the next title arriving, so titles never land nose to tail. */
const BREATH = 1500;

/**
 * World-space titles for the week's shifts: the shift's name as it opens, a short title over each decision's spot as
 * you walk up to it (anchored there, so it tracks as you move), and a name tag over whoever the decision is about.
 * Nothing shows while a decision panel is up.
 */
export function ShiftType({
  shiftKey,
  day,
  title,
  playing,
  beatIndex,
  beatCount,
  spot,
  tag,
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
  /** The person this decision is about, standing at the spot (head height in world space). */
  tag?: { name: string; role: string; x: number; y: number; z: number } | null;
}) {
  const opened = useRef(false);
  const shown = useRef(new Set<number>());
  const lastBusy = useRef(0);
  const live = useRef({ playing, beatIndex, tag });
  live.current = { playing, beatIndex, tag };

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
    const now = performance.now();
    if (slotBusy.main || slotBusy.callout) lastBusy.current = now;
    if (!playing || !spot || shown.current.has(beatIndex)) return;
    if (now - lastBusy.current < BREATH) return;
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

  // One tag, re-pointed at whoever the live decision is about. Its words change between beats (cheap: the glyphs are
  // already in the atlas), its mesh never does.
  const tags = useMemo<Tag[]>(
    () => [
      {
        id: "cast",
        name: tag?.name || "Name",
        role: tag?.role || "Role",
        at: () => {
          const t = live.current.tag;
          return live.current.playing && t ? { x: t.x, y: t.y, z: t.z } : null;
        },
      },
    ],
    [tag?.name, tag?.role],
  );

  return <WorldType tags={tags} hideTags={() => slotBusy.main} />;
}
