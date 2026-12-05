import { useEffect, useRef, useState } from "react";
import { Clue } from "@/site/quest/QuestHud";
import { prefersReducedMotion } from "@/site/motion";

/** Where the badge sits in the still (percent of the frame), so the hidden button lines up without WebGL. */
const STILL_BADGE = { x: 68.5, y: 77 };

/** Phones, data saver, few cores or little memory: keep the still. */
function lowPower(): boolean {
  // ?desk=3d forces the live scene (for checking it on a slow machine).
  if (new URLSearchParams(location.search).get("desk") === "3d") return false;
  const n = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  if (n.connection?.saveData) return true;
  if ((n.hardwareConcurrency ?? 8) <= 4) return true;
  if ((n.deviceMemory ?? 8) <= 2) return true;
  return window.matchMedia("(pointer: coarse)").matches && window.innerWidth < 900;
}

/**
 * Floor 14 after hours, as a small 3D vignette (Kenney Furniture Kit, CC0). The page always ships the WebP still;
 * the WebGL scene is fetched after first paint once the section nears the screen, and only for full-motion,
 * capable devices. The badge on the desk is one of the hidden red flags.
 */
export function NightDesk({ className = "" }: { className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);
  const [pos, setPos] = useState(STILL_BADGE);
  // The still is 4:3 and covers the frame; a wider frame (phones) crops its top and bottom.
  const [ar, setAr] = useState(4 / 3);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const on = () => setAr(el.clientWidth / Math.max(1, el.clientHeight));
    on();
    const ro = new ResizeObserver(on);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // object-position keeps 70% of the crop off the top (see .night-desk-still), so the desk stays in frame.
  const k = Math.max(1, 0.75 * ar);
  const still = { x: STILL_BADGE.x, y: ((STILL_BADGE.y / 100) * k - 0.7 * (k - 1)) * 100 };
  const at = live ? pos : still;

  useEffect(() => {
    const el = host.current;
    if (!el || prefersReducedMotion() || lowPower() || !("IntersectionObserver" in window)) return;
    let handle: { dispose: () => void } | null = null;
    let gone = false;
    let raf = 0;
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting) return;
        io.disconnect();
        void import("@/site/desk/night-desk-gl")
          .then((m) =>
            m.mountNightDesk(el, {
              onBadge: (x, y) => {
                cancelAnimationFrame(raf);
                raf = requestAnimationFrame(() => setPos({ x, y }));
              },
              onReady: () => setLive(true),
            }),
          )
          .then((h) => {
            if (gone) h.dispose();
            else handle = h;
          })
          .catch(() => {
            /* no WebGL: the still stays */
          });
      },
      { rootMargin: "300px 0px" },
    );
    io.observe(el);
    return () => {
      gone = true;
      io.disconnect();
      cancelAnimationFrame(raf);
      handle?.dispose();
    };
  }, []);

  return (
    <figure className={`night-desk ${className}`}>
      <div ref={host} className={`night-desk-frame ${live ? "is-live" : ""}`}>
        <img
          src="/assets/site/desk/night-desk.webp"
          alt="A desk on floor 14 after hours: a lamp on, an unlocked screen showing an inbox, and the city through the window."
          width={960}
          height={720}
          loading="lazy"
          decoding="async"
          className="night-desk-still"
        />
        <Clue
          id="badge"
          label="An access badge on the desk"
          className="night-desk-badge"
          style={{ left: `${at.x}%`, top: `${at.y}%` }}
        >
          <span aria-hidden="true" />
        </Clue>
        <span className="night-desk-stamp hud" aria-hidden="true">
          Floor 14 · 11:47 PM
        </span>
      </div>
      <figcaption className="mt-3 text-[13.5px] leading-relaxed text-site-dim max-sm:sr-only sm:text-[14px]">
        Floor 14 after hours. In the game, a desk like this is one of Monday's decisions.
      </figcaption>
    </figure>
  );
}
