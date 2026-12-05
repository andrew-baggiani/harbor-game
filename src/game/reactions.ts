import { kickCamera, showCard, slotBusy, clockText, type CardAnchor } from "@/game/cards";
import { chime } from "@/game/audio";

/**
 * What happens the moment you make a call: a short stamp in the world where you made it ("GOOD CALL" in teal, "RISKY
 * CALL" in coral), a two-note chime and a small camera beat. It only lands once the app or conversation you decided in
 * has closed, so it never gives anything away before you choose, and it never sits on top of a title.
 *
 * Finds get the same treatment in teal: "FOUND · 2 OF 4".
 */

type Verdict = {
  ok: boolean;
  /** A mistake that will come back later in the shift: the stamp says so, without saying how. */
  echo: boolean;
  at: CardAnchor;
  minute: number | null;
  /** May the card land yet (no conversation, app or panel open)? */
  clear: () => boolean;
};

let batch: (Verdict & { timer: number; t0: number }) | null = null;

/**
 * Queue the verdict for a decision. Several outcomes handed over at once (an app can file two) make one stamp: good only
 * if every one of them was.
 */
export function verdict(v: Verdict) {
  if (typeof window === "undefined") return;
  if (batch) {
    window.clearTimeout(batch.timer);
    batch = { ...batch, ok: batch.ok && v.ok, echo: batch.echo || v.echo, at: v.at, clear: v.clear, minute: v.minute };
  } else batch = { ...v, timer: 0, t0: performance.now() };
  batch.timer = window.setTimeout(flush, 60);
}

function flush() {
  const v = batch;
  batch = null;
  if (!v) return;
  // The clock only runs while nothing is in the way (a follow-up conversation, a title still up): only a stamp that
  // could have landed and was held off by another reaction goes stale.
  let t0 = performance.now();
  const clear = () => {
    if (!v.clear() || slotBusy.main) {
      t0 = performance.now();
      return false;
    }
    return true;
  };
  showCard({
    kind: "verdict",
    tone: v.ok ? "teal" : "coral",
    stamp: true,
    kicker: v.minute === null ? "YOUR CALL" : `YOUR CALL · ${clockText(v.minute)}`,
    title: v.ok ? "GOOD CALL" : "RISKY CALL",
    sub: !v.ok && v.echo ? "THIS ONE MAY COME BACK" : undefined,
    at: v.at,
    hold: v.ok ? 1.5 : 2.1,
    ready: () => clear(),
    until: () => !v.clear(),
    // Six clear seconds without landing (another reaction held the slot): old news, drop it.
    stale: () => performance.now() - t0 > 6000,
    onShow: () => {
      chime(v.ok ? "good" : "risky");
      kickCamera(v.ok ? 0.8 : 1);
    },
  });
}

/** A find spotted: a teal stamp over it with the running count. */
export function foundCard(n: number, total: number, at: CardAnchor, isClear: () => boolean) {
  let t0 = performance.now();
  const clear = () => {
    if (!isClear() || slotBusy.main) {
      t0 = performance.now();
      return false;
    }
    return true;
  };
  showCard({
    kind: "find",
    tone: "teal",
    stamp: true,
    kicker: "SHARP EYE",
    title: `FOUND · ${n} OF ${total}`,
    sub: n === total ? "EVERY ONE TONIGHT" : undefined,
    at,
    size: 0.2,
    hold: 1.6,
    ready: () => clear(),
    until: () => !isClear(),
    stale: () => performance.now() - t0 > 6000,
    onShow: () => chime("find"),
  });
}
