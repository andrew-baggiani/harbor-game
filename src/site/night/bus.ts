// One shared, spring-damped "where is the viewer looking" signal for the hero. The 3D type and the WebGL tower both
// read it, so the whole hero moves as one piece. Browser-only; nothing here runs during SSR.
//
// Inputs, in order of preference: a fine pointer (mouse/trackpad) anywhere over the page; device orientation where the
// browser gives it without a permission prompt (Android Chrome; never iOS, which would prompt); otherwise a slow idle
// drift so a phone still feels alive. Reduced motion: nothing starts and every value stays 0.

type Listener = (s: Readonly<BusState>) => void;

export type BusState = {
  /** -1..1, spring-damped pointer/tilt position. +x = right, +y = down. */
  x: number;
  y: number;
  /** Raw 0..1 position of the pointer in the viewport (for light/sheen). */
  px: number;
  py: number;
  /** Scroll velocity in px/frame, damped. */
  v: number;
  /** True while anything is still moving (springs unsettled). */
  live: boolean;
};

const state: BusState = { x: 0, y: 0, px: 0.5, py: 0.35, v: 0, live: false };
const listeners = new Set<Listener>();
let started = false;
let raf = 0;
let tx = 0;
let ty = 0;
let vx = 0;
let vy = 0;
let lastScroll = 0;
let scrollV = 0;
let mode: "pointer" | "tilt" | "idle" = "idle";
let lastInput = 0;

function tick(now: number) {
  raf = 0;
  // Idle drift: a slow figure-eight when nothing has steered for a while (phones without a gyro, or a still mouse).
  if (mode === "idle" || now - lastInput > 4000) {
    const t = now / 1000;
    tx = Math.sin(t * 0.21) * 0.35;
    ty = Math.sin(t * 0.17 + 1.3) * 0.18;
  }
  // Critically-ish damped spring (stiffness 70, damping 14) on a fixed 1/60 step.
  const k = 70;
  const c = 14;
  const dt = 1 / 60;
  vx += ((tx - state.x) * k - vx * c) * dt;
  vy += ((ty - state.y) * k - vy * c) * dt;
  state.x += vx * dt;
  state.y += vy * dt;
  const y = window.scrollY;
  scrollV = scrollV * 0.85 + (y - lastScroll) * 0.15;
  lastScroll = y;
  state.v = scrollV;
  state.live = true;
  for (const l of listeners) l(state);
  // Keep running while anyone listens; the drift means it's never fully settled, and listeners pause themselves
  // when offscreen. With the tab hidden, rAF stops on its own.
  if (listeners.size) raf = requestAnimationFrame(tick);
}

function kick() {
  if (!raf && listeners.size) raf = requestAnimationFrame(tick);
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  lastScroll = window.scrollY;
  const fine = window.matchMedia("(pointer: fine)").matches;
  if (fine) {
    window.addEventListener(
      "pointermove",
      (e) => {
        if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
        mode = "pointer";
        lastInput = performance.now();
        state.px = e.clientX / window.innerWidth;
        state.py = e.clientY / window.innerHeight;
        tx = state.px * 2 - 1;
        ty = state.py * 2 - 1;
        kick();
      },
      { passive: true },
    );
  } else {
    // Only where orientation arrives without asking. iOS exposes requestPermission(); calling it would prompt, so we
    // treat its presence as "not available" and stay on the idle drift.
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: unknown } })
      .DeviceOrientationEvent;
    if (DOE && typeof DOE.requestPermission !== "function") {
      let base: [number, number] | null = null;
      window.addEventListener(
        "deviceorientation",
        (e) => {
          if (e.beta == null || e.gamma == null) return;
          if (!base) base = [e.beta, e.gamma];
          mode = "tilt";
          lastInput = performance.now();
          tx = Math.max(-1, Math.min(1, (e.gamma - base[1]) / 25));
          ty = Math.max(-1, Math.min(1, (e.beta - base[0]) / 25));
          state.px = (tx + 1) / 2;
          state.py = (ty + 1) / 2;
          kick();
        },
        { passive: true },
      );
    }
  }
}

/** Subscribe to the bus. Returns an unsubscribe. Does nothing (and never calls back) with reduced motion. */
export function subscribe(l: Listener): () => void {
  if (typeof window === "undefined") return () => {};
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return () => {};
  start();
  listeners.add(l);
  kick();
  return () => {
    listeners.delete(l);
    if (!listeners.size && raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
}

export function snapshot(): Readonly<BusState> {
  return state;
}
