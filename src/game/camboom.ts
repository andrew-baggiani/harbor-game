/**
 * The follow camera's distance from the player ("boom"), kept steady while walking.
 *
 * Every frame the caller measures two limits from the head toward where the camera wants to be:
 * - `soft`: where it should settle when something is in the way (the obstacle minus a comfortable margin),
 * - `hard`: the furthest it may ever be this frame (the obstacle minus a small margin), so it never ends up inside a wall.
 * With nothing in the way, pass `want` for both.
 *
 * The boom pulls in quickly toward `soft`, waits a moment after the last pull before letting out, then lets out
 * slowly. A flicker in the measurement (a ray grazing a corner, floating-point noise) sits inside the hold, so it
 * doesn't turn into the camera zooming in and out as you walk. Once back out, it follows `want` exactly (looking up or
 * down changes it a little). All rates are frame-rate independent.
 */
export type Boom = { dist: number; hold: number; init: boolean; tracking: boolean };

export function makeBoom(dist = 0): Boom {
  return { dist, hold: 0, init: false, tracking: true };
}

const PULL_IN = 14; // 1/s: about 70 ms to close most of the gap
const LET_OUT = 2.4; // 1/s: about half a second to recover most of the way
const HOLD = 0.4; // s to wait after the last pull-in before letting out
const SETTLE = 0.004; // m: this close to where it wants to be counts as there

export function stepBoom(b: Boom, want: number, soft: number, hard: number, dt: number, snap = false): number {
  const target = Math.min(want, soft);
  const limit = Math.min(want, Math.max(hard, 0));
  const blocked = soft < want - 1e-3;
  if (snap || !b.init || !Number.isFinite(b.dist)) {
    b.dist = target;
    b.hold = 0;
    b.init = true;
    b.tracking = !blocked;
  } else if (blocked && target < b.dist - 0.005) {
    // Something came between the player and the camera: close in, and don't let out again straight away.
    b.dist += (target - b.dist) * (1 - Math.exp(-PULL_IN * dt));
    b.hold = HOLD;
    b.tracking = false;
  } else if (b.tracking) {
    // Out where it wants to be: stay there exactly.
    b.dist = target;
  } else {
    b.hold = Math.max(0, b.hold - dt);
    if (b.hold <= 0) {
      if (target > b.dist) b.dist += (target - b.dist) * (1 - Math.exp(-LET_OUT * dt));
      else b.dist += (target - b.dist) * (1 - Math.exp(-PULL_IN * dt));
      if (Math.abs(target - b.dist) < SETTLE && !blocked) b.tracking = true;
    }
  }
  // Never through a wall, whatever the smoothing says.
  if (b.dist > limit) b.dist = limit;
  return b.dist;
}
