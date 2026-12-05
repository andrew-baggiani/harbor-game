import { useEffect, useRef, useState } from "react";

/**
 * The hero's backdrop: the office tower at night, drawn live in WebGL (see tower-gl.ts). The server renders an empty
 * stage, so the headline and the reel paint first; the engine is fetched with a dynamic import once the page has
 * loaded and the browser is idle, and the canvas fades in over the CSS glow that was already there.
 *
 * Off for: no WebGL2, Save-Data. Reduced motion: one still frame, no story, no tilt. Phones and low-power machines:
 * fewer towers, lower resolution, no story tags.
 */
export function NightSky({ avoid }: { avoid: string }) {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const st = stage.current;
    const cv = canvas.current;
    const ov = tags.current;
    if (!st || !cv || !ov) return;
    const nav = navigator as Navigator & {
      connection?: { saveData?: boolean };
      deviceMemory?: number;
    };
    if (nav.connection?.saveData) return;
    // ?night=full|lite|still|off forces a mode, for QA on machines that would otherwise get the light version.
    const force = new URLSearchParams(window.location.search).get("night");
    if (force === "off") return;
    const still =
      force === "still" || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const lite =
      force === "lite" ||
      (force !== "full" &&
        (window.matchMedia("(max-width: 767px)").matches ||
          (nav.hardwareConcurrency ?? 8) <= 4 ||
          (nav.deviceMemory ?? 8) <= 4));
    let handle: { dispose(): void; setVisible(v: boolean): void } | null = null;
    let cancelled = false;
    let stopBoot = () => {};
    let io: IntersectionObserver | null = null;
    const hero = st.parentElement!;
    let heroTop = 0;
    let heroH = 1;
    const measure = () => {
      const r = hero.getBoundingClientRect();
      heroTop = r.top + window.scrollY;
      heroH = r.height;
    };

    const boot = async () => {
      if (cancelled) return;
      const mod = await import("./tower-gl");
      if (cancelled) return;
      measure();
      stopBoot = () => mod.cancelBoot();
      handle = await mod.startTower(cv, ov, {
        still,
        lite,
        noGuard: force === "full",
        avoid: () => [...document.querySelectorAll(avoid)].map((e) => e.getBoundingClientRect()),
        scroll: () => Math.max(0, Math.min(1, (window.scrollY - heroTop) / heroH)),
        onReady: () => !cancelled && setReady(true),
      });
      if (!handle) return;
      if (cancelled) {
        handle.dispose();
        return;
      }
      io = new IntersectionObserver(([e]) => handle?.setVisible(!!e?.isIntersecting), {
        rootMargin: "80px",
      });
      io.observe(st);
    };

    // After first paint and the load event, when the main thread is free: the 3D never competes with the headline.
    const idle = (fn: () => void) =>
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(fn, { timeout: 2500 })
        : setTimeout(fn, 600);
    const go = () => idle(() => void boot());
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    window.addEventListener("resize", measure, { passive: true });

    return () => {
      cancelled = true;
      stopBoot();
      window.removeEventListener("load", go);
      window.removeEventListener("resize", measure);
      io?.disconnect();
      handle?.dispose();
    };
  }, [avoid]);

  return (
    <div ref={stage} className={`tw-stage ${ready ? "is-ready" : ""}`} aria-hidden="true">
      <canvas ref={canvas} className="tw-canvas" />
      <div className="tw-scrim" />
      <div ref={tags} className="tw-tags" />
    </div>
  );
}
