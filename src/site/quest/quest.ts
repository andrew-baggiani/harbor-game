/**
 * The bonus quest: five security red flags hidden across the public pages. Finding one shows a short note and a
 * small progress chip; finding all five shows a closing card. Progress lives in localStorage (best effort: private
 * windows and blocked storage just forget). No prices, discounts or claims hang off it.
 */
import { useEffect, useState } from "react";

export type ClueId = "lookalike" | "badge" | "sticky" | "qr" | "urlkey";

export const CLUES: Record<ClueId, { title: string; where: string; note: string }> = {
  lookalike: {
    title: "A lookalike domain",
    where: "Home, the practice email",
    note: "hollisgrant-co.com isn't hollisgrant.com. Anyone can register a lookalike, and replies would go straight to them.",
  },
  badge: {
    title: "A badge left on a desk",
    where: "Home, the night desk",
    note: "An unattended badge opens the same doors for anyone who picks it up. It goes with you, or in a drawer that locks.",
  },
  sticky: {
    title: "A password on a sticky note",
    where: "For MSPs, the partner portal",
    note: "A password stuck to a screen is readable by every cleaner, visitor and camera that passes. Use a password manager.",
  },
  qr: {
    title: "A QR sticker on a parking sign",
    where: "Pricing, out on the street",
    note: "Stickers pasted over real codes are a common trick: the scan opens a lookalike payment page that takes the card.",
  },
  urlkey: {
    title: "An API key in a URL",
    where: "Developers, the request log",
    note: "Keys in a query string end up in logs, browser history and proxies. Ours are refused there: send them in the header.",
  },
};

export const CLUE_ORDER: ClueId[] = ["lookalike", "badge", "sticky", "qr", "urlkey"];

const KEY = "drc-quest-v1";
const EVENT = "drc-quest";

export type QuestState = { found: ClueId[]; last: ClueId | null; done: boolean; dismissed: boolean };

function read(): { found: ClueId[]; dismissed: boolean } {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { found: [], dismissed: false };
    const v = JSON.parse(raw) as { found?: unknown; dismissed?: unknown };
    const found = Array.isArray(v.found) ? (v.found.filter((x) => typeof x === "string" && x in CLUES) as ClueId[]) : [];
    return { found: [...new Set(found)], dismissed: v.dismissed === true };
  } catch {
    return { found: [], dismissed: false };
  }
}

let memory: { found: ClueId[]; dismissed: boolean } | null = null;
let last: ClueId | null = null;

function current() {
  if (!memory) memory = read();
  return memory;
}

function write(next: { found: ClueId[]; dismissed: boolean }) {
  memory = next;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage blocked: keep it for this page view */
  }
  window.dispatchEvent(new Event(EVENT));
}

export function findClue(id: ClueId) {
  const s = current();
  last = id;
  if (s.found.includes(id)) {
    window.dispatchEvent(new Event(EVENT));
    return;
  }
  write({ ...s, found: [...s.found, id] });
}

export function resetQuest() {
  last = null;
  write({ found: [], dismissed: false });
}

export function dismissQuest() {
  write({ ...current(), dismissed: true });
}

export function clearLast() {
  last = null;
  window.dispatchEvent(new Event(EVENT));
}

const EMPTY: QuestState = { found: [], last: null, done: false, dismissed: false };

/** Quest progress. The first render is always empty (same on server and browser); the stored state lands after. */
export function useQuest(): QuestState {
  const [s, setS] = useState<QuestState>(EMPTY);
  useEffect(() => {
    const sync = () => {
      const c = current();
      setS({ found: c.found, last, done: c.found.length >= CLUE_ORDER.length, dismissed: c.dismissed });
    };
    sync();
    const onStorage = (e: StorageEvent) => {
      if (e.key === KEY) {
        memory = null;
        sync();
      }
    };
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return s;
}
