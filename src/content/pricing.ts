// Teams pricing tiers, shared by the pricing page, the portal, the chat assistant and the server.
// Kept free of server imports so the browser can use it.

export const MINIMUM_LEARNERS = 5;

/**
 * Founding price eligibility closes at this moment (UTC): waitlist and trial sign-ups confirmed by email before it
 * are flagged for the founding price (src/server/founders.ts). The owner can still flag someone by hand after it.
 * Set by the business; change the date here to open or close the offer.
 */
export const FOUNDING_CUTOFF = Date.parse("2027-06-30T23:59:59Z");
/** Waitlist and trial sign-ups made before email confirmation existed keep the founding price they were promised. */
export const LEGACY_FOUNDER_BEFORE = Date.parse("2026-12-06T00:00:00Z");
export const QUOTE_FROM = 500;

/**
 * Teams volume pricing (per learner per month, billed yearly). The whole team pays its tier's rate (volume, not
 * graduated). Direct prices never go under the MSP partner rate, so buying direct never undercuts a partner.
 * These must match the tiered prices in Stripe (lookup keys teams_yearly and teams_founders_yearly).
 */
export const TEAM_TIERS = [
  { from: 5, to: 49, list: 1.99, founding: 1.49 },
  { from: 50, to: 99, list: 1.79, founding: 1.45 },
  { from: 100, to: 249, list: 1.59, founding: 1.39 },
  { from: 250, to: 499, list: 1.45, founding: 1.35 },
] as const;

export function teamTier(learners: number) {
  const n = Math.max(MINIMUM_LEARNERS, Math.floor(learners));
  return TEAM_TIERS.find((t) => n <= t.to) ?? TEAM_TIERS[TEAM_TIERS.length - 1]!;
}

/**
 * Prices per training package (src/content/week/packages.ts). Full Shift and Night Week are the Teams plan above,
 * at the same tiers: nothing new in Stripe.
 *
 * SHORT_SHIFT_PRICE_PENDING: placeholder until the owner sets the Short Shift price. While both values are null the
 * pricing page shows "Price coming soon" and nothing is sold at a Short Shift price. Setting a price here does NOT
 * create it in Stripe: that needs a new price (and lookup key) there first.
 */
export const SHORT_SHIFT_PRICE_PENDING: { founding: number | null; list: number | null } = { founding: null, list: null };

export const NO_SEAT_MINIMUM_LINE = `No 25-seat minimum. Teams from ${MINIMUM_LEARNERS} people.`;

export type PackagePrice = { founding: number; list: number } | null;

/** What a package costs per learner per month at the entry tier, or null while it isn't priced yet. */
export function packagePrice(pkg: "short" | "full" | "week"): PackagePrice {
  if (pkg === "short") {
    const p = SHORT_SHIFT_PRICE_PENDING;
    return p.founding !== null && p.list !== null ? { founding: p.founding, list: p.list } : null;
  }
  return { founding: TEAM_TIERS[0].founding, list: TEAM_TIERS[0].list };
}
