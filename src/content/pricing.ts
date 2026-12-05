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
