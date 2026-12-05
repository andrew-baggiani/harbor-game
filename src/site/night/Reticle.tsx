import { useEffect, useRef, type RefObject } from "react";

/**
 * The logo's brackets as a pointer companion, in the hero only: a small bracket pair trails the cursor and, over a
 * link or button, locks onto it the way the game frames what you can act on. The real cursor stays; this is an
 * accent, not a replacement. Fine pointers only, never with reduced motion. Decorative (aria-hidden).
 */
export function Reticle({ zone }: { zone: RefObject<HTMLElement | null> }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const z = zone.current;
    if (!el || !z) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let inside = false;
    let lock: HTMLElement | null = null;
    // current and target box (x, y, w, h), eased each frame
    const cur = { x: 0, y: 0, w: 28, h: 28 };
    const tgt = { x: 0, y: 0, w: 28, h: 28 };
    let px = 0;
    let py = 0;
    const step = () => {
      raf = 0;
      if (lock) {
        const r = lock.getBoundingClientRect();
        tgt.x = r.left - 8;
        tgt.y = r.top - 8;
        tgt.w = r.width + 16;
        tgt.h = r.height + 16;
      } else {
        tgt.x = px - 14;
        tgt.y = py - 14;
        tgt.w = 28;
        tgt.h = 28;
      }
      const k = lock ? 0.28 : 0.22;
      let moving = false;
      for (const key of ["x", "y", "w", "h"] as const) {
        const d = tgt[key] - cur[key];
        cur[key] += d * k;
        if (Math.abs(d) > 0.2) moving = true;
      }
      el.style.transform = `translate3d(${cur.x.toFixed(1)}px, ${cur.y.toFixed(1)}px, 0)`;
      el.style.width = `${cur.w.toFixed(1)}px`;
      el.style.height = `${cur.h.toFixed(1)}px`;
      if (moving) raf = requestAnimationFrame(step);
    };
    const kick = () => {
      if (!raf) raf = requestAnimationFrame(step);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      px = e.clientX;
      py = e.clientY;
      if (!inside) {
        inside = true;
        cur.x = px - 14;
        cur.y = py - 14;
        el.classList.add("is-on");
      }
      const t = (e.target as Element | null)?.closest<HTMLElement>("a, button");
      const next = t && z.contains(t) ? t : null;
      if (next !== lock) {
        lock = next;
        el.classList.toggle("is-locked", !!lock);
      }
      kick();
    };
    const leave = () => {
      inside = false;
      lock = null;
      el.classList.remove("is-on", "is-locked");
    };
    const scroll = () => inside && kick();
    z.addEventListener("pointermove", move, { passive: true });
    z.addEventListener("pointerleave", leave);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      z.removeEventListener("pointermove", move);
      z.removeEventListener("pointerleave", leave);
      window.removeEventListener("scroll", scroll);
    };
  }, [zone]);
  return <div ref={ref} className="reticle" aria-hidden="true" />;
}

/**
 * Buttons marked data-magnetic lean a few pixels toward a nearby pointer and settle back when it leaves. Transform
 * only (no layout), fine pointers only, off with reduced motion. Keyboard focus is unaffected.
 */
export function useMagnetic(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const z = root.current;
    if (!z) return;
    if (!window.matchMedia("(pointer: fine)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const els = [...z.querySelectorAll<HTMLElement>("[data-magnetic]")];
    if (!els.length) return;
    let raf = 0;
    let mx = -9999;
    let my = -9999;
    const state = els.map(() => ({ x: 0, y: 0 }));
    const step = () => {
      raf = 0;
      let moving = false;
      els.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2 - state[i]!.x;
        const cy = r.top + r.height / 2 - state[i]!.y;
        const dx = mx - cx;
        const dy = my - cy;
        const reach = Math.max(r.width, r.height) * 0.9 + 40;
        const d = Math.hypot(dx, dy);
        const pull = d < reach ? (1 - d / reach) ** 1.5 : 0;
        const tx = dx * 0.22 * pull;
        const ty = dy * 0.32 * pull;
        const s = state[i]!;
        s.x += (tx - s.x) * 0.2;
        s.y += (ty - s.y) * 0.2;
        if (Math.abs(tx - s.x) > 0.05 || Math.abs(ty - s.y) > 0.05) moving = true;
        el.style.translate = `${s.x.toFixed(2)}px ${s.y.toFixed(2)}px`;
      });
      if (moving) raf = requestAnimationFrame(step);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      mx = e.clientX;
      my = e.clientY;
      if (!raf) raf = requestAnimationFrame(step);
    };
    const leave = () => {
      mx = my = -9999;
      if (!raf) raf = requestAnimationFrame(step);
    };
    z.addEventListener("pointermove", move, { passive: true });
    z.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(raf);
      z.removeEventListener("pointermove", move);
      z.removeEventListener("pointerleave", leave);
      els.forEach((el) => (el.style.translate = ""));
    };
  }, [root]);
}
