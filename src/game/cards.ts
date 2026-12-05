/**
 * World-space titles ("cards"): short pieces of typography that appear in the scene at a meaningful moment and track
 * with it as the camera moves. Plain module, no React: the sim, the store and the shift runners queue cards here, and
 * <WorldType /> (worldtype.tsx) inside the canvas plays them.
 *
 * Two slots play at once at most: "main" (shift open/close and beat titles) and "callout" (a past mistake coming back).
 * A newer card in a slot waits for the current one to leave.
 */

export type CardKind = "open" | "beat" | "fallout" | "close" | "verdict" | "find";

/** Accent of a card: gold (titles), coral (a mistake coming back, a risky call), teal (a good call, a find). */
export type CardTone = "gold" | "coral" | "teal";

/** Where a card stands: a point in the world, or a spot in front of the camera given in screen terms (NDC, -1..1). */
export type CardAnchor =
  { x: number; y: number; z: number } | { screenX: number; screenY: number; depth: number };

export type Card = {
  kind: CardKind;
  /** Small, letter-spaced line above the title (the clock, "75 SECONDS LATER"). */
  kicker: string;
  /** The title itself. Keep it short: two to four words. */
  title: string;
  /** Optional quiet line under the rule. */
  sub?: string;
  at: CardAnchor;
  /** Title cap height in metres. Defaults scale with distance so the card reads at a similar size on screen. */
  size?: number;
  /** Seconds fully shown before it leaves. Infinity holds until `until` says otherwise. */
  hold?: number;
  /** Polled every frame while the card is up: true sends it off early (a conversation opened, the report closed). */
  until?: () => boolean;
  /** Polled while the card waits in the queue: false keeps it waiting (no card lands mid-conversation). */
  ready?: () => boolean;
  /** Polled while the card waits: true drops it (the moment it was about has passed). */
  stale?: () => boolean;
  /** Accent colour. Defaults: coral in the callout slot, gold in the main slot. */
  tone?: CardTone;
  /** Lands like a rubber stamp (a quick punch in, no slow rise): for the call you just made and a find. */
  stamp?: boolean;
  /** Called once, the moment the card starts to show (a chime, a camera beat). */
  onShow?: () => void;
};

export type Slot = "main" | "callout";

// Reactions to what you just did (a verdict, a find, a mistake coming back) share the callout slot, so they never
// stack on top of a beat title and only ever one plays at a time.
export const slotOf = (card: Card): Slot =>
  card.kind === "fallout" || card.kind === "verdict" || card.kind === "find" ? "callout" : "main";

const queues: Record<Slot, Card[]> = { main: [], callout: [] };
let clearAt = 0;

export function showCard(card: Card) {
  const q = queues[slotOf(card)];
  // A beat title that is already waiting is stale once a newer beat title arrives.
  if (card.kind === "beat") {
    for (let i = q.length - 1; i >= 0; i--) if (q[i].kind === "beat") q.splice(i, 1);
  }
  // Only the latest reaction to your own call is worth showing: an older verdict still waiting is dropped.
  if (card.kind === "verdict" || card.kind === "find") {
    for (let i = q.length - 1; i >= 0; i--) if (q[i].kind === card.kind) q.splice(i, 1);
  }
  q.push(card);
}

/** When a camera "beat" was last asked for (a call just made): <WorldType /> narrows the lens a touch and eases back. */
export const kick = { at: -1e9, strength: 0 };
export function kickCamera(strength = 1) {
  kick.at = performance.now();
  kick.strength = strength;
}

/** Next card for a slot, if one is ready to play. */
export function takeCard(slot: Slot): Card | null {
  const q = queues[slot];
  for (let i = q.length - 1; i >= 0; i--) if (q[i].stale?.()) q.splice(i, 1);
  const i = q.findIndex((c) => !c.ready || c.ready());
  if (i < 0) return null;
  return q.splice(i, 1)[0];
}

/** Whether a slot has a card up right now (set by <WorldType />). */
export const slotBusy: Record<Slot, boolean> = { main: false, callout: false };

/** Drop everything queued and ask the slots to clear (a new run). */
export function clearCards() {
  queues.main.length = 0;
  queues.callout.length = 0;
  clearAt = performance.now();
}

export function clearedSince(t: number) {
  return clearAt > t;
}

/** Game minutes after midnight as HH:MM. */
export function clockText(minute: number) {
  return `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(Math.floor(minute) % 60).padStart(2, "0")}`;
}
