import type React from "react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { prefersReducedMotion, useInView } from "@/site/motion";

/** Monday's nine decisions as a shift you can scrub: one decision at a time on a lit "window", with the night
 *  getting darker as the shift goes on. A rail of nine stops underneath takes a click, a drag, or the arrow keys.
 *  While it's on screen it walks through the night by itself (pausable, and never with reduced motion), and
 *  stops for good the moment someone touches it. Every decision's text is in the HTML; only one panel shows. */

export type Beat = readonly [title: string, body: string];

const ICONS: string[] = [
  // the door
  "M6 21V3.5h12V21 M3 21h18 M14.5 12.5h.01 M9 7.5h6",
  // the inbox
  "M3 6.5h18v11H3z M3 7.5l9 6 9-6",
  // the call
  "M6 3.5h3.2l1.8 4.6-2.3 1.4a10.5 10.5 0 0 0 5.8 5.8l1.4-2.3 4.6 1.8V18a2.5 2.5 0 0 1-2.5 2.5A15 15 0 0 1 3.5 6 2.5 2.5 0 0 1 6 3.5z",
  // the drive
  "M9.5 2.5h5v5h-5z M7.5 7.5h9V18a3 3 0 0 1-3 3h-3a3 3 0 0 1-3-3z M11 4.5v1 M13 4.5v1",
  // the wire
  "M3 9.5l9-6 9 6 M5.5 10v8 M10 10v8 M14 10v8 M18.5 10v8 M3 20.5h18",
  // the update
  "M19.5 12a7.5 7.5 0 1 1-2.2-5.3 M19.5 4v4.5H15",
  // the push
  "M7 2.5h10v19H7z M10.5 18.5h3 M9.5 9.5l2 2 3.5-4",
  // the send
  "M21 3L10.5 13.5 M21 3l-6.5 18-4-7.5-7.5-4z",
  // the desk
  "M2.5 13h19 M4.5 13v7.5 M19.5 13v7.5 M8 13V6.5h6V13 M16 10.5h2.5V13",
];

const pad = (n: number) => String(n).padStart(2, "0");

export function ShiftScrubber({ beats, label }: { beats: readonly Beat[]; label: string }) {
  const uid = useId();
  const n = beats.length;
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [touched, setTouched] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const onScreen = useInView(root, { once: false, margin: "-20% 0px -20% 0px" });

  // Autoplay only for people who haven't asked for less motion, and only until they take over.
  useEffect(() => {
    if (!prefersReducedMotion()) setPlaying(true);
  }, []);
  useEffect(() => {
    if (!playing || touched || !onScreen) return;
    const id = window.setTimeout(() => setI((v) => (v + 1) % n), 3600);
    return () => window.clearTimeout(id);
  }, [playing, touched, onScreen, i, n]);

  const go = useCallback(
    (v: number, focus = false) => {
      const next = Math.max(0, Math.min(n - 1, v));
      setTouched(true);
      setPlaying(false);
      setI(next);
      if (focus) tabs.current[next]?.focus();
    },
    [n],
  );

  // Scrub: press anywhere on the rail and drag along it.
  const fromX = (x: number) => {
    const r = rail.current?.getBoundingClientRect();
    if (!r) return i;
    return Math.round(((x - r.left) / r.width) * (n - 1));
  };
  const drag = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    drag.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    go(fromX(e.clientX));
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (drag.current) go(fromX(e.clientX));
  };
  const endDrag = () => {
    drag.current = false;
  };

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowDown") go(i + 1, true);
    else if (k === "ArrowLeft" || k === "ArrowUp") go(i - 1, true);
    else if (k === "Home") go(0, true);
    else if (k === "End") go(n - 1, true);
    else return;
    e.preventDefault();
  };

  const t = i / (n - 1);
  return (
    <div
      ref={root}
      className="scrub"
      style={{ "--t": t, "--p": `${t * 100}%` } as React.CSSProperties}
    >
      <div className="scrub-stage">
        <div className="scrub-sky" aria-hidden="true" />
        <span className="scrub-ghost display" aria-hidden="true" key={i}>
          {pad(i + 1)}
        </span>
        {beats.map(([title, body], k) => (
          <div
            key={title}
            id={`${uid}-p${k}`}
            role="tabpanel"
            aria-labelledby={`${uid}-t${k}`}
            hidden={k !== i}
            className="scrub-panel"
          >
            <div className="scrub-window" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="scrub-icon">
                <path d={ICONS[k] ?? ICONS[0]} pathLength={1} />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="hud text-[13px] text-[#c4a574]">
                Decision {pad(k + 1)} <span className="text-site-dim">of {pad(n)}</span>
              </p>
              <h3
                className="display mt-3 text-[34px] uppercase !leading-[0.95] sm:text-[48px] lg:text-[60px]"
                data-no-glue
              >
                {title}
              </h3>
              <p className="mt-4 max-w-[30rem] text-[17px] leading-relaxed text-site-mist sm:text-lg">
                {body}
              </p>
            </div>
          </div>
        ))}
        {!touched ? (
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="scrub-play"
            aria-label={playing ? "Pause the walkthrough" : "Play the walkthrough"}
          >
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
              {playing ? (
                <path d="M4 3h3v10H4zM9 3h3v10H9z" fill="currentColor" />
              ) : (
                <path d="M4 2.5l9 5.5-9 5.5z" fill="currentColor" />
              )}
            </svg>
          </button>
        ) : null}
      </div>

      <div
        ref={rail}
        className="scrub-rail"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <span className="scrub-track" aria-hidden="true">
          <span className="scrub-fill" />
        </span>
        <div role="tablist" aria-label={label} className="scrub-stops" onKeyDown={onKey}>
          {beats.map(([title], k) => (
            <button
              key={title}
              ref={(el) => {
                tabs.current[k] = el;
              }}
              id={`${uid}-t${k}`}
              type="button"
              role="tab"
              aria-selected={k === i}
              aria-controls={`${uid}-p${k}`}
              tabIndex={k === i ? 0 : -1}
              onClick={() => go(k)}
              className="scrub-stop"
              data-state={k < i ? "past" : k === i ? "now" : "next"}
            >
              <span className="scrub-dot" aria-hidden="true" />
              <span className="scrub-num hud">{pad(k + 1)}</span>
              <span className="scrub-name" data-no-glue>
                {title}
              </span>
            </button>
          ))}
        </div>
      </div>
      {!touched ? (
        <p className="mt-4 text-[13px] text-site-dim" aria-hidden="true">
          Drag along the shift, or pick a decision.
        </p>
      ) : null}
    </div>
  );
}
