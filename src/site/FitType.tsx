import type React from "react";
import { useEffect, useRef } from "react";
import { subscribe } from "@/site/night/bus";

/** A headline set as one solid block: every line is sized from its measured width (Archivo 800, width 125,
 *  uppercase) so all lines end on the same edge at any width, with CSS container units and no script.
 *  Measure new lines with scripts/fit-measure.mjs. `bigFirst` tightens spacing when the first line is the big one.
 *
 *  `depth` (default on) turns the block into real 3D type: the same lines stacked as thin layers in a preserve-3d rig,
 *  so tilting it shows an extruded violet side. The letters assemble along Archivo's width axis (62% to 125%), and
 *  the block tilts toward the pointer (or the phone's tilt, where that needs no permission) with a light sheen that
 *  follows it. The face layer is the only one with real text styling; every layer is aria-hidden and the heading
 *  keeps its accessible name in aria-label. Reduced motion: no tilt, no assembly, a short static extrusion. */
const LAYERS = 9;

export function FitType({
  as: Tag,
  id,
  label,
  lines,
  bigFirst = false,
  animate = true,
  depth = true,
  className = "",
}: {
  as: "h1" | "h2";
  id: string;
  label: string;
  lines: readonly (readonly [string, number])[];
  bigFirst?: boolean;
  /** true: assemble on load; "view": assemble when scrolled to; false: no entrance. */
  animate?: boolean | "view";
  depth?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useDepthTilt(ref, depth, animate === "view");

  if (!depth) {
    return (
      <Tag
        id={id}
        aria-label={label}
        className={`fit-head ${bigFirst ? "fit-close" : ""} ${animate ? "" : "fit-still"} ${className}`}
      >
        {lines.map(([t, w], i) => (
          <span
            key={t}
            className="fl"
            aria-hidden="true"
            style={{ "--w": w, "--i": i } as React.CSSProperties}
          >
            {t}
          </span>
        ))}
      </Tag>
    );
  }

  let n = 0;
  const letters = lines.map(([t]) => [...t].map(() => n++));
  const block = () =>
    lines.map(([t, w], i) => (
      <span key={t} className="fl" style={{ "--w": w, "--i": i } as React.CSSProperties}>
        {animate
          ? [...t].map((ch, j) => (
              <span key={j} className="ch" style={{ "--c": letters[i]![j] } as React.CSSProperties}>
                {ch}
              </span>
            ))
          : t}
      </span>
    ));

  return (
    <Tag
      ref={ref}
      id={id}
      aria-label={label}
      className={`fit-head fit-depth ${bigFirst ? "fit-close" : ""} ${animate ? "fit-assemble" : "fit-still"} ${animate === "view" ? "fit-wait" : ""} ${className}`}
    >
      <span className="fd-rig" aria-hidden="true">
        {Array.from({ length: LAYERS }, (_, k) => (
          <span key={k} className="fd-layer" style={{ "--z": LAYERS - k } as React.CSSProperties}>
            {block()}
          </span>
        ))}
        <span className="fd-face">{block()}</span>
      </span>
    </Tag>
  );
}

/** Drives --rx/--ry (tilt) and --sx/--sy (light) on the heading from the shared motion bus while it's on screen. */
function useDepthTilt(
  ref: React.RefObject<HTMLHeadingElement | null>,
  on: boolean,
  waitForView: boolean,
) {
  useEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (waitForView && !reduced) document.documentElement.classList.add("fit-armed");
    let unsub: () => void = () => {};
    let top = 0;
    let h = 1;
    const measure = () => {
      const r = el.getBoundingClientRect();
      top = r.top + window.scrollY;
      h = r.height;
    };
    measure();
    window.addEventListener("resize", measure, { passive: true });
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e) return;
        if (e.isIntersecting) {
          el.classList.add("is-in");
          measure();
          unsub = subscribe((s) => {
            // Leaving the top of the screen tips the block back, like it's being left behind on its floor.
            const out = Math.max(0, Math.min(1, (window.scrollY - top + 120) / (h + 200)));
            const rx = -s.y * 7 + out * 22 + Math.max(-4, Math.min(4, s.v * 0.12));
            const ry = s.x * 11;
            el.style.setProperty("--rx", `${rx.toFixed(2)}deg`);
            el.style.setProperty("--ry", `${ry.toFixed(2)}deg`);
            el.style.setProperty("--sx", (0.5 + s.x * 0.5).toFixed(3));
            el.style.setProperty("--sy", (0.5 + s.y * 0.5).toFixed(3));
          });
        } else {
          unsub();
          unsub = () => {};
        }
      },
      { rootMargin: "0px 0px -10% 0px" },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      unsub();
      window.removeEventListener("resize", measure);
    };
  }, [ref, on, waitForView]);
}
