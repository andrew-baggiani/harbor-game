import type React from "react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { FitType } from "@/site/FitType";
import { useMagnetic } from "@/site/night/Reticle";
import { prefersReducedMotion, useInView } from "@/site/motion";

/**
 * The lit close: the building across the street switches its windows on as the band scrolls in, under a 3D fitted
 * headline and one or two actions. Shared by the home page, pricing and developers so every page ends the same way.
 */
export function ClosingBand({
  id,
  eyebrow = "End of shift",
  label,
  lines,
  children,
  actions,
  compact = false,
}: {
  id: string;
  eyebrow?: string;
  label: string;
  lines: readonly (readonly [string, number])[];
  children?: ReactNode;
  actions: ReactNode;
  compact?: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useMagnetic(ref);
  return (
    <section ref={ref} aria-labelledby={id} className="close-night relative overflow-hidden border-t border-site-rule">
      <Facade />
      <div
        className={`relative mx-auto max-w-[1320px] px-6 md:px-10 ${
          compact ? "close-compact pb-24 pt-9 sm:pb-32 sm:pt-16 lg:pb-40 lg:pt-24" : "pb-28 pt-12 sm:pb-36 sm:pt-20 lg:pb-52 lg:pt-32"
        }`}
      >
        <p className="hud mb-5 flex items-center gap-3 text-[13px] tracking-[0.2em] text-[#c4a574] sm:mb-8">
          <span aria-hidden="true" className="inline-block h-[2px] w-8 bg-[#c4a574]" />
          {eyebrow}
        </p>
        <div className={compact ? "max-w-[760px]" : "max-w-[980px]"}>
          <FitType as="h2" id={id} label={label} lines={lines} bigFirst animate="view" />
        </div>
        <div className="mt-7 grid gap-5 border-t border-white/[0.08] pt-5 sm:mt-12 sm:gap-8 sm:pt-8 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-16">
          <div className="close-body max-w-[34rem] text-[16px] leading-relaxed text-site-mist sm:text-xl">{children}</div>
          <div className="close-actions flex flex-wrap gap-3">{actions}</div>
        </div>
      </div>
    </section>
  );
}

/** The building across the street at the end of the shift: its windows come on as the close scrolls in.
 *  Deterministic pattern (same on server and browser); reduced motion shows it lit and still. */
const FACADE_COLS = 26;
const FACADE_ROWS = 7;
const FACADE = Array.from({ length: FACADE_COLS * FACADE_ROWS }, (_, k) => {
  const h = Math.imul(k + 7, 2654435761) >>> 0;
  const lit = h % 100 < 34;
  const warm = (h >>> 8) % 5 !== 0;
  return { lit, warm, d: (h >>> 12) % 1600 };
});

export function Facade() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { margin: "0px 0px -10% 0px" });
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!prefersReducedMotion()) setArmed(true);
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`facade ${armed ? "is-armed" : ""} ${seen ? "is-on" : ""}`}
      style={{ "--cols": FACADE_COLS } as React.CSSProperties}
    >
      {FACADE.map((w, k) => (
        <span
          key={k}
          data-lit={w.lit || undefined}
          data-cool={(w.lit && !w.warm) || undefined}
          style={w.lit ? ({ "--d": `${w.d}ms` } as React.CSSProperties) : undefined}
        />
      ))}
    </div>
  );
}
