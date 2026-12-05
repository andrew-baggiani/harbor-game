import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { clearCards, clockText, showCard, slotBusy } from "@/game/cards";
import { hasFallout } from "@/game/fallout";
import { focusActive } from "@/game/focus";
import { DESK, DOOR, LAPTOP, MAYA, OFFICE_Y, PRINTER, USB } from "@/game/layout";
import { insideTower } from "@/game/sim";
import { useHarbor, world } from "@/game/state";
import { scoreOf, type Beat } from "@/game/story";
import { WorldType, type Tag } from "@/game/worldtype";

/**
 * Monday's world-space typography: the shift's opening title on the tower, a title as you walk up to each decision,
 * consequence callouts (queued from state.ts), name tags, and "SHIFT FILED" over the waterfront at the end.
 */

type BeatTitle = {
  title: string;
  sub: string;
  floor: "ground" | "f14";
  at: { x: number; y: number; z: number };
  /** Horizontal distance at which the title resolves. */
  r: number;
};

const G = 0;
const F = OFFICE_Y;

// The misdirect and sign-in beats open on their own the moment they start, at the desk you're already sitting at, so
// they get no title (it would land on top of the screen you're reading).
const TITLES: Partial<Record<Beat, BeatTitle>> = {
  door: {
    title: "THE DOOR",
    sub: "SOMEONE WANTS IN BEHIND YOU",
    floor: "ground",
    at: { x: DOOR.x + 1.9, y: G + 2.4, z: DOOR.z + 0.9 },
    // You start 4.3 m from here, right under the opening title: the door's own title waits until you walk up to it.
    r: 3.4,
  },
  desk: {
    title: "THE MAIL",
    sub: "ONE NEW MESSAGE",
    floor: "f14",
    at: { x: DESK.x, y: F + 2.05, z: DESK.z },
    r: 9,
  },
  phone: {
    title: "THE CALL",
    sub: "YOUR DESK PHONE IS RINGING",
    floor: "f14",
    at: { x: DESK.x, y: F + 2.05, z: DESK.z },
    r: 9,
  },
  usb: {
    title: "THE USB DROP",
    sub: "LEFT ON THE BREAK COUNTER",
    floor: "f14",
    at: { x: USB.x, y: F + 2.0, z: USB.z },
    r: 8,
  },
  updates: {
    title: "THE LOANER",
    sub: "HOT DESK 14-08",
    floor: "f14",
    at: { x: LAPTOP.x, y: F + 1.95, z: LAPTOP.z },
    r: 7,
  },
  maya: {
    title: "THE WIRE",
    sub: "MAYA RUIZ · FINANCE",
    floor: "f14",
    at: { x: MAYA.x, y: F + 2.45, z: MAYA.z },
    r: 9,
  },
  cleandesk: {
    title: "THE PRINTOUTS",
    sub: "BEFORE YOU GO",
    floor: "f14",
    at: { x: PRINTER.x, y: F + 2.1, z: PRINTER.z },
    r: 9,
  },
};

const onFloor = (floor: "ground" | "f14") => (floor === "ground" ? world.py < 2 : world.py > 10);
const blocked = () => {
  const s = useHarbor.getState();
  return !!s.talk || focusActive() || s.paused || s.boot || !!s.report;
};
const riding = () => world.ride !== "idle" && world.ride !== "board";

let shown = new Set<string>();
/** Beat titles wait for the opening title to finish. */
let beatsFrom = 0;
/** When a card was last up in either slot: the next beat title leaves a breath after it, so titles never queue nose to
 *  tail (the opening title used to hand straight over to THE DOOR). */
let lastBusy = 0;
const BREATH = 1800;

function resetRun() {
  shown = new Set();
  beatsFrom = 0;
  lastBusy = 0;
  clearCards();
}

export function MondayType() {
  useEffect(() => {
    resetRun();
    // A new run (the first, or "Play Monday again") and the end of the night.
    return useHarbor.subscribe((s, prev) => {
      if (s.beat === "tower" && prev.beat !== "tower") resetRun();
      if (!s.boot && prev.boot && (s.beat === "tower" || s.beat === "door") && !s.flags.door)
        openTitle();
      if (s.report && !prev.report) closeTitle();
    });
  }, []);

  useFrame(() => {
    const s = useHarbor.getState();
    const now = performance.now();
    if (slotBusy.main || slotBusy.callout) lastBusy = now;
    if (blocked() || riding() || world.fade > 0.1 || now < beatsFrom) return;
    // One card at a time in a place: a consequence or a verdict that is up finishes (and breathes) before the next title.
    if (slotBusy.callout || now - lastBusy < BREATH) return;
    // The door beat only becomes "door" once you're talking to the courier; walking up to it is still "tower".
    const key: Beat = s.beat === "tower" ? "door" : s.beat;
    const def = TITLES[key];
    if (!def || shown.has(key)) return;
    if (key === "door" && s.flags.door) return;
    if (!onFloor(def.floor)) return;
    if (Math.hypot(world.px - def.at.x, world.pz - def.at.z) > def.r) return;
    shown.add(key);
    const beat = s.beat;
    const gone = () => useHarbor.getState().beat !== beat || blocked();
    // The courier you let in comes back at the end of the night: the clean-desk title becomes the consequence.
    if (beat === "cleandesk" && hasFallout("courier_in")) {
      showCard({
        kind: "fallout",
        kicker: `LATER THAT NIGHT · ${clockText(world.minutes)}`,
        title: "BECAUSE YOU HELD THE DOOR",
        sub: "SOMETHING ON 14 ISN'T WHERE IT WAS",
        at: def.at,
        hold: 4.4,
        until: gone,
        stale: gone,
      });
      return;
    }
    showCard({
      kind: "beat",
      kicker: clockText(world.minutes),
      title: def.title,
      sub: def.sub,
      at: def.at,
      hold: 3.8,
      until: gone,
      stale: gone,
    });
  });

  const tags = useMemo<Tag[]>(
    () => [
      {
        id: "courier",
        name: "Courier",
        role: "Delivery",
        at: () => {
          const s = useHarbor.getState();
          if (
            (s.beat !== "tower" && s.beat !== "door") ||
            s.flags.door ||
            !world.guyVisible ||
            world.py > 2
          )
            return null;
          return { x: world.guyX, y: 2.02, z: world.guyZ };
        },
      },
      {
        id: "june",
        name: "June Park",
        role: "Reception",
        at: () =>
          world.py < 2 && insideTower(world.px, world.pz) ? { x: -4.4, y: 1.78, z: -8.35 } : null,
      },
      {
        id: "maya",
        name: "Maya Ruiz",
        role: "Finance",
        at: () =>
          useHarbor.getState().beat === "maya" && world.py > 10
            ? { x: MAYA.x, y: F + 1.74, z: MAYA.z }
            : null,
      },
    ],
    [],
  );

  return <WorldType tags={tags} hideTags={() => blocked() || riding() || slotBusy.main} />;
}

function openTitle() {
  const t0 = performance.now();
  const wide = typeof window !== "undefined" && window.innerWidth >= 768;
  beatsFrom = t0 + 6500;
  showCard({
    kind: "open",
    kicker: `MONDAY · ${clockText(world.minutes)}`,
    title: "HARBOR TOWER",
    sub: "FIRST NIGHT · FLOOR 14",
    // In front of the lobby glass, left of the doors: the opening shot frames it beside you, clear of the courier.
    // On a phone held upright that spot is out of frame, so it stands in front of the door glass, below the Harbor sign.
    at: wide
      ? { x: DOOR.x - 3.0, y: 1.55, z: DOOR.z + 1.7 }
      : { x: DOOR.x, y: 1.95, z: DOOR.z + 1.5 },
    size: wide ? 0.3 : 0.24,
    hold: 3.6,
    ready: () => performance.now() - t0 > 900 && world.fade < 0.2,
    until: () => {
      const s = useHarbor.getState();
      return !!s.talk || s.paused || s.boot || focusActive() || world.py > 2;
    },
  });
}

function closeTitle() {
  const t0 = performance.now();
  const s = useHarbor.getState();
  const scored = scoreOf(s.flags);
  const wide = typeof window !== "undefined" && window.innerWidth >= 768;
  showCard({
    kind: "close",
    kicker: `MONDAY · ${clockText(world.minutes)}`,
    title: "SHIFT FILED",
    sub: scored.title.toUpperCase(),
    // In the dark above the lobby canopy, in the part of the screen the report doesn't cover (right on desktop, top on
    // phones). The end shot sits about 14 m from the glass, so the card stands well in front of it (closer than that,
    // or the facade cuts through the letters).
    at: wide ? { x: DOOR.x + 2.6, y: 4.7, z: DOOR.z + 6.5 } : { screenX: 0, screenY: 0.62, depth: 8 },
    size: wide ? 0.34 : 0.42,
    hold: Infinity,
    ready: () => performance.now() - t0 > 700,
    until: () => !useHarbor.getState().report,
  });
}
