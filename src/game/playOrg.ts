// Which org the learner is training for right now, when they belong to more than one. Set from the portal's learner
// view; the game sends it with every decision so the record is filed under that org (the server checks it's theirs).
const KEY = "drc_play_org";

export function playOrg(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function setPlayOrg(orgId: string | null) {
  try {
    if (orgId) window.localStorage.setItem(KEY, orgId);
    else window.localStorage.removeItem(KEY);
  } catch {
    /* storage off: the server falls back to the person's only org */
  }
}
