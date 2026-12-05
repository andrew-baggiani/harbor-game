import { EMPTY_PLAYBOOK, readStored, resolvePlaybook, type Playbook } from "@/content/playbook";

// The signed-in learner's playbook, for the game, the courses and the week shifts. Loaded once before a shift mounts
// (PlaybookGate), so every in-world prop is drawn once, at load, with the final text: nothing redraws or recompiles
// mid-shift. Anonymous play, a failed fetch or an empty playbook all leave EMPTY_PLAYBOOK, and every caller falls
// back to the generic wording.

let current: Playbook = EMPTY_PLAYBOOK;
let loading: Promise<Playbook> | null = null;

export function playbook(): Playbook {
  return current;
}

/** QA and the portal's "try it" preview on this machine only: a playbook in localStorage stands in for the server's. */
const PREVIEW_KEY = "drc-playbook-preview";

function localPreview(): Playbook | null {
  if (typeof window === "undefined") return null;
  const host = window.location.hostname;
  if (host !== "localhost" && host !== "127.0.0.1") return null;
  try {
    const raw = window.localStorage.getItem(PREVIEW_KEY);
    if (!raw) return null;
    return resolvePlaybook({}, readStored(raw, "org"), {});
  } catch {
    return null;
  }
}

export function loadPlaybook(timeoutMs = 2500): Promise<Playbook> {
  if (typeof window === "undefined") return Promise.resolve(current);
  const preview = localPreview();
  if (preview) {
    current = preview;
    return Promise.resolve(current);
  }
  loading ??= Promise.race([
    fetch("/api/playbook", { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<{ playbook?: Playbook; afterHours?: boolean }>) : null))
      .then((body) => {
        if (body && body.afterHours === false) afterHours = false;
        if (body?.playbook && typeof body.playbook === "object") current = { ...EMPTY_PLAYBOOK, ...body.playbook, sources: { ...EMPTY_PLAYBOOK.sources, ...body.playbook.sources } };
        return current;
      })
      .catch(() => current),
    new Promise<Playbook>((done) => window.setTimeout(() => done(current), timeoutMs)),
  ]);
  return loading;
}

/** Test hook: set the playbook directly (before the world mounts). */
export function setPlaybookForTest(pb: Playbook) {
  current = pb;
}

/** The client's "After Hours" bonus switch (on unless an admin turned it off). Comes with the playbook, before a
 *  shift mounts. Anonymous play and a failed fetch leave it on. */
let afterHours = true;

export function afterHoursEnabled(): boolean {
  if (typeof window !== "undefined" && (window as unknown as { __afterHoursOff?: boolean }).__afterHoursOff) return false;
  return afterHours;
}
