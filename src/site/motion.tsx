// Small, purposeful motion for the marketing site: numbers that count when they come into view, and a hook to know
// when something is on screen. Everything here settles instantly for people who ask for reduced motion.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** True once the element has been on screen (or immediately where there's no IntersectionObserver). */
export function useInView<T extends Element>(
  ref: RefObject<T | null>,
  { once = true, margin = "0px 0px -15% 0px" } = {},
): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setSeen(true);
          if (once) io.disconnect();
        } else if (!once) setSeen(false);
      },
      { rootMargin: margin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, once, margin]);
  return seen;
}

/**
 * Eases a number toward `to` whenever `to` changes. The first render is the real value (same on server and browser);
 * with reduced motion, or while `start` is false, it jumps straight there.
 */
export function useTween(to: number, ms = 900, start = true): number {
  const [v, setV] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    if (!start || prefersReducedMotion()) {
      setV(to);
      from.current = to;
      return;
    }
    const a = from.current;
    if (a === to) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      const next = a + (to - a) * (1 - Math.pow(1 - p, 3));
      setV(next);
      from.current = next;
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, ms, start]);
  return v;
}

/**
 * A number that counts up the first time it scrolls into view. The server renders the real value (so it reads right
 * without JavaScript and for search engines); in the browser it resets to zero before paint and counts up once seen.
 */
export function CountUp({
  to,
  format = (n) => String(Math.round(n)),
  ms = 1100,
}: {
  to: number;
  format?: (n: number) => string;
  ms?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref);
  const [v, setV] = useState(to);
  const armed = useRef(false);
  useIsoLayoutEffect(() => {
    if (prefersReducedMotion()) return;
    armed.current = true;
    setV(0);
  }, []);
  useEffect(() => {
    if (!seen || !armed.current) return;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / ms);
      setV(to * (1 - Math.pow(1 - p, 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [seen, to, ms]);
  return (
    <span ref={ref} className="tabular-nums">
      {/* Screen readers get the final value, never the moving one. */}
      <span aria-hidden="true">{format(v)}</span>
      <span className="sr-only">{format(to)}</span>
    </span>
  );
}

export const usd = (n: number, cents = false) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
