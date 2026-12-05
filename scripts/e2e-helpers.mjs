// Shared by the local end-to-end scripts (mcp-e2e, mcp-oauth-e2e): the sign-in and play rules they must follow.
import { createJiti } from "jiti";

/** Uses a sign-in link the way a browser does now: its GET only shows "Sign in as …?", the page's button POSTs. */
export async function useSignInLink(base, devLink) {
  const token = new URL(devLink).searchParams.get("token");
  const v = await fetch(`${base}/api/auth/verify`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: base },
    body: new URLSearchParams({ token }),
  });
  const cookie = v.headers.getSetCookie().find((c) => c.includes("drc_session=") && !/Max-Age=0/.test(c));
  return { cookie: cookie ? cookie.split(";")[0] : null, location: v.headers.get("location") };
}

// A completion only counts when its run holds a decision for every beat of the shift. The content is TypeScript
// with path aliases; jiti loads it the way Vite would.
const jiti = createJiti(import.meta.url, { alias: { "@": new URL("../src", import.meta.url).pathname } });
const { mondayScenarios } = await jiti.import("../src/game/scenarios.ts");
const { shiftById } = await jiti.import("../src/content/week/index.ts");
const { EXPRESS_SCENARIOS } = await jiti.import("../src/content/week/packages.ts");

/** One choice per required beat (the safe one, or the first), in order. */
export function choicesFor(shift) {
  const scenarios =
    shift === "monday"
      ? mondayScenarios
      : shift === "monday-express"
        ? mondayScenarios.filter((s) => EXPRESS_SCENARIOS.includes(s.id))
        : shiftById(shift).beats.map((b) => b.scenario);
  return scenarios.map((sc) => (sc.choices.find((c) => c.ok) ?? sc.choices[0]).id);
}

/** The wrangler command for the local scratch database (WRANGLER_BIN / WRANGLER_CONFIG override it). */
export function wranglerArgs(...rest) {
  const bin = process.env.WRANGLER_BIN ?? "npx";
  return [bin, [...(process.env.WRANGLER_BIN ? [] : ["wrangler"]), ...rest]];
}
