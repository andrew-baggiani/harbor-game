// Who the learner plays: four people, picked on the first night and changeable from the pause menu. Only the look
// changes; names in the story, voices and choices stay the same. Generated characters (see src/game/genchar.tsx).

export type PlayerId = "priya" | "marcus" | "jen" | "danny";

export type PlayerDef = { id: PlayerId; name: string; line: string; url: string; height: number };

export const PLAYERS: PlayerDef[] = [
  { id: "priya", name: "Priya", line: "Late twenties. Notices everything.", url: "/assets/models/cast/player-priya.glb", height: 1.65 },
  { id: "marcus", name: "Marcus", line: "Mid forties. Unhurried, hard to rattle.", url: "/assets/models/cast/player-marcus.glb", height: 1.83 },
  { id: "jen", name: "Jen", line: "Mid fifties. Has seen every trick twice.", url: "/assets/models/cast/player-jen.glb", height: 1.68 },
  { id: "danny", name: "Danny", line: "Early twenties. First real job.", url: "/assets/models/cast/player-danny.glb", height: 1.75 },
];

const KEY = "drc-player";

export function readPlayer(): PlayerDef | null {
  try {
    const id = window.localStorage.getItem(KEY);
    return PLAYERS.find((p) => p.id === id) ?? null;
  } catch {
    return null;
  }
}

export function savePlayer(id: PlayerId) {
  try {
    window.localStorage.setItem(KEY, id);
  } catch {
    /* a session without storage just asks again next time */
  }
  window.dispatchEvent(new Event("drc-player"));
}
