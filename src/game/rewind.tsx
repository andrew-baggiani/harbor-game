import { useEffect, useRef, useSyncExternalStore } from "react";
import { tapeRewind } from "@/game/audio";

/**
 * The flashback: when a mistake comes back later in the shift, the night winds back to the call that caused it for a
 * moment before the consequence lands. The scene drains to grey and gold, a timecode runs backwards, and the decision
 * you made is quoted back to you; then the world snaps back and the consequence card takes over.
 *
 * DOM only (blend-mode layers over the canvas): no new shaders, nothing extra for the GPU to compile mid-play, and it
 * costs nothing when it isn't running. Reduced motion: a plain cross-fade with no moving lines.
 */

export type Rewind = {
  /** "21:14" now, and when the call was made: the timecode runs from one to the other. Null hides the timecode. */
  fromMinute: number | null;
  toMinute: number | null;
  /** What you chose, as the record wrote it. */
  line: string;
  /** Where (the beat's place). */
  where: string;
};

type Live = Rewind & { t0: number; dur: number };

let live: Live | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Start a flashback. Returns how long it runs (ms). */
export function rewind(r: Rewind): number {
  if (typeof window === "undefined") return 0;
  const dur = reduced() ? 1600 : 2300;
  live = { ...r, t0: performance.now(), dur };
  tapeRewind(0.85);
  emit();
  window.setTimeout(() => {
    if (live && performance.now() - live.t0 >= live.dur - 5) {
      live = null;
      emit();
    }
  }, dur);
  return dur;
}

/** True while a flashback is on screen: hold consequence cards (and anything else) until it's done. */
export function rewindBusy(): boolean {
  return !!live && performance.now() - live.t0 < live.dur;
}

if (typeof window !== "undefined") {
  // Test hook: is a flashback up, and the last one shown.
  (window as unknown as { __drcRewind?: unknown }).__drcRewind = { busy: () => rewindBusy(), last: () => live };
}

/** Reset between runs. */
export function clearRewind() {
  live = null;
  emit();
}

function useLive() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => live,
    () => null,
  );
}

const hhmm = (m: number) => {
  const h = Math.floor(m / 60) % 24;
  return `${String(h).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;
};

export function RewindOverlay() {
  const r = useLive();
  const root = useRef<HTMLDivElement>(null);
  const clock = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!r) return;
    let id = 0;
    const calm = reduced();
    // The 3D view itself drains to a warm grey (a CSS filter on the canvas: blend-mode layers can't reach it from
    // inside the HUD's stacking context). Restored when the flashback ends or unmounts.
    const canvas = document.querySelector<HTMLCanvasElement>("canvas[data-engine]");
    const prevFilter = canvas?.style.filter ?? "";
    const tick = () => {
      const el = root.current;
      if (!el) return;
      const t = (performance.now() - r.t0) / r.dur;
      // In fast, hold, out fast: 0..0.12 drain, 0.12..0.82 hold, 0.82..1 snap back.
      const a = Math.max(0, Math.min(1, t < 0.12 ? t / 0.12 : t > 0.82 ? (1 - t) / 0.18 : 1));
      el.style.opacity = String(a);
      if (canvas) {
        canvas.style.filter =
          a > 0.01 ? `saturate(${(1 - 0.85 * a).toFixed(3)}) sepia(${(0.45 * a).toFixed(3)}) brightness(${(1 - 0.22 * a).toFixed(3)}) contrast(${(1 + 0.12 * a).toFixed(3)})` : prevFilter;
      }
      if (clock.current && r.fromMinute != null && r.toMinute != null) {
        // The timecode winds back over the first half, then sits on the moment of the call.
        const k = Math.min(1, t / 0.5);
        const e = 1 - (1 - k) * (1 - k);
        clock.current.textContent = hhmm(r.fromMinute + (r.toMinute - r.fromMinute) * (calm ? 1 : e));
      }
      if (t < 1) id = requestAnimationFrame(tick);
      else if (canvas) canvas.style.filter = prevFilter;
    };
    id = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(id);
      if (canvas) canvas.style.filter = prevFilter;
    };
  }, [r]);
  if (!r) return null;
  const calm = reduced();
  return (
    <div ref={root} aria-live="polite" className="pointer-events-none absolute inset-0 z-[35]" style={{ opacity: 0 }}>
      {/* A violet-to-gold wash over the drained view: a memory, not the present. */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#2a2244]/45 via-[#c4a574]/[0.06] to-[#2a2244]/50" />
      <div
        className={`absolute inset-0 opacity-60 ${calm ? "" : "drc-rewind-lines"}`}
        style={{ backgroundImage: "repeating-linear-gradient(to bottom, transparent 0 3px, rgba(244,240,230,0.05) 3px 4px)" }}
      />
      {!calm && <div className="drc-rewind-band absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-white/10 to-transparent" />}
      <div className="absolute inset-0 shadow-[inset_0_0_160px_60px_rgba(7,9,14,0.85)]" />
      <div className="absolute inset-x-0 top-[14%] h-[34%] bg-gradient-to-b from-transparent via-[#07090e]/55 to-transparent" />
      <div className="absolute left-1/2 top-[22%] w-[min(40rem,calc(100%-2.5rem))] -translate-x-1/2 text-center">
        <p className="font-game text-[11px] tracking-[0.34em] text-[#c4a574] uppercase">
          <span aria-hidden="true" className="mr-2 inline-block">◂◂</span>
          Rewind
          {r.fromMinute != null && r.toMinute != null ? (
            <span ref={clock} className="ml-3 tabular-nums text-[#f4f0e6]">
              {hhmm(r.fromMinute)}
            </span>
          ) : null}
        </p>
        <p className="mt-3 font-game text-xs tracking-[0.24em] text-[#a8a59c] uppercase">Earlier tonight · {r.where}</p>
        <p className="mt-2 font-display text-2xl leading-snug text-balance text-[#f4f0e6] [text-shadow:0_2px_18px_rgba(0,0,0,0.7)] md:text-3xl">
          “{r.line}”
        </p>
      </div>
    </div>
  );
}
