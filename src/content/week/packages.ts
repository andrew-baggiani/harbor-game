/**
 * Training packages ("shift lengths"): how much time a year a buyer gives the training. Same platform, same
 * per-learner model, same decisions, answers, scoring and control mappings. A package only chooses which shifts
 * are required and when they open.
 *
 * - Short Shift (~15 min a year): Monday Express, a cut of Monday's own beats, plus the training record.
 * - Full Shift (~30 min a year, the default for new self-serve teams): the full Monday, and one follow-up shift
 *   (Tuesday, the vendor) about six months later.
 * - Night Week (45 to 60+ min a year, or monthly): today's whole program. Existing customers stay here.
 *
 * Add-ons for any package: a ~10 minute new-hire shift, auto-assigned to people enrolled after it's switched on,
 * and a monthly two-minute drill (one decision a month, recorded).
 *
 * Phishing and email fraud are covered in every package (an owner requirement): see PHISHING below and the tests.
 *
 * Kept free of `@/` imports so `node --test` can load it directly.
 */

export type PackageId = "short" | "full" | "week";

/** Shift ids added by the packages. Monday Express is a cut of Monday; the new-hire shift is a cut of the week. */
export const EXPRESS_ID = "monday-express";
export const NEWHIRE_ID = "newhire";
/** Two-minute drills are recorded as decisions under this shift id. Never a completion. */
export const DRILL_ID = "drill";

/** Full Shift's follow-up: Tuesday has the supplier bank-change email (TUE-01) and the vendor beats. */
export const FOLLOW_UP = "tuesday";
/** How long after someone joins the follow-up shift opens. */
export const FOLLOW_UP_DAYS = 182;
/** The new-hire shift is due this many days after someone joins. */
export const NEWHIRE_DAYS = 7;

/**
 * Monday Express: five of Monday's nine beats, in Monday's own order, so the 3D walk and the click-through play
 * them exactly as Monday does. Beat names are Monday's story beats (src/game/story.ts); ids are the scenarios.
 *
 *   door   MON-01-tailgate   the courier at the door (tailgating)
 *   mail   MON-02-phishing   the inbox: a lookalike-sender email asking for payment (BEC by email)
 *   signin MON-07-signin     the sign-in push you didn't start (MFA fatigue)
 *   usb    MON-04-usb        the USB stick on the break counter
 *   maya   MON-05-wire       the CFO wire that "has to go out now" (executive payment fraud)
 *
 * Left out: the misdirected manifest, the IT caller, the loaner laptop and the clean desk. Their consequences
 * that land on a beat in the cut still land (the stick's printer and IT call, a phished password showing up as the
 * sign-in push). The one whose payoff isn't in the cut (holding the door pays off at the clean desk) is dropped.
 */
export const EXPRESS_BEATS = ["door", "mail", "signin", "usb", "maya"] as const;
export const EXPRESS_SCENARIOS = [
  "MON-01-tailgate",
  "MON-02-phishing",
  "MON-07-signin",
  "MON-04-usb",
  "MON-05-wire",
] as const;
/** Where Monday's story goes next after each beat in the cut (Monday's own `next`, with the skipped beats removed). */
export const EXPRESS_NEXT: Record<string, string> = {
  door: "lobby",
  mail: "signin",
  signin: "usb",
  usb: "maya",
  maya: "down",
};
/**
 * Variants pinned in the cut. The inbox shows one phish a run; in Monday Express it's always the lookalike CFO
 * asking for payment (gift cards), so every Short Shift learner gets a lookalike-sender email that is also a
 * payment request. Full Monday keeps rotating between it and the credential phish.
 */
export const EXPRESS_VARIANTS: Record<string, number> = { "MON-02-phishing": 0 };
/** The click-through keeps its own short check: one question per beat in the cut, drawn from Monday's pool. */
export const EXPRESS_CHECK_SKILLS = [
  "physical-social-engineering",
  "phishing",
  "login-monitoring",
  "removable-media",
  "payment-fraud",
] as const;

/**
 * The new-hire shift: four existing week beats a new starter needs in their first week, played in the week's
 * own engine. ~10 minutes. Same scenarios, answers and scoring as Tuesday, Wednesday and Friday.
 */
export const NEWHIRE_SCENARIOS = [
  "TUE-03-shadow",
  "WED-03-ai",
  "FRI-02-report",
  "TUE-04-badge",
] as const;

/** One existing decision a month for the two-minute drill (month 1 = January). Email and payment fraud lead. */
export const DRILL_SCENARIOS = [
  "TUE-01-invoice",
  "FIN-01-payroll",
  "THU-03-voice",
  "AG-02-copilot-addin",
  "SAT-01-delivery",
  "SAT-02-reuse",
  "FIN-02-giftcards",
  "WED-01-link",
  "AI-02-inject",
  "TUE-02-contractor",
  "FRI-02-report",
  "WED-03-ai",
] as const;

export function drillScenarioFor(month: number): string {
  return DRILL_SCENARIOS[(((Math.round(month) - 1) % 12) + 12) % 12]!;
}

/** Does a decision on this scenario belong to this shift? Lets a cut record under its own shift id. */
export function scenarioInShift(shift: string, scenarioId: string): boolean {
  if (shift === EXPRESS_ID) return (EXPRESS_SCENARIOS as readonly string[]).includes(scenarioId);
  if (shift === NEWHIRE_ID) return (NEWHIRE_SCENARIOS as readonly string[]).includes(scenarioId);
  if (shift === DRILL_ID) return (DRILL_SCENARIOS as readonly string[]).includes(scenarioId);
  return false;
}

/* ------------------------------------------------------------------ phishing and email fraud */

export type PhishKind = "email-lure" | "payment-email" | "payment-request";
/**
 * The phishing and email-fraud decisions each package requires. "email-lure": a lookalike-sender or credential
 * phish. "payment-email": a payment or bank-change request by email (BEC). "payment-request": executive payment
 * fraud by text or in person. Every package must have an email-lure and a payment-email (tested).
 */
export type PhishItem = { scenario: string; shift: string; kinds: PhishKind[]; label: string };

const MON_INBOX_EXPRESS: PhishItem = {
  scenario: "MON-02-phishing",
  shift: EXPRESS_ID,
  kinds: ["email-lure", "payment-email"],
  label: 'Lookalike-sender email from the "CFO" asking for payment in gift cards (BEC)',
};
const MON_WIRE_EXPRESS: PhishItem = {
  scenario: "MON-05-wire",
  shift: EXPRESS_ID,
  kinds: ["payment-request"],
  label: 'CFO wire request that "has to go out now"',
};
const MON_INBOX: PhishItem = {
  scenario: "MON-02-phishing",
  shift: "monday",
  kinds: ["email-lure", "payment-email"],
  label: 'Inbox phish: a lookalike "CFO" asking for payment, or a credential phish',
};
const MON_WIRE: PhishItem = { ...MON_WIRE_EXPRESS, shift: "monday" };
const MON_MISDIRECT: PhishItem = {
  scenario: "MON-08-misdirect",
  shift: "monday",
  kinds: ["email-lure"],
  label: "Autocomplete sends customer data to a lookalike address",
};
const TUE_INVOICE: PhishItem = {
  scenario: "TUE-01-invoice",
  shift: "tuesday",
  kinds: ["payment-email"],
  label: "Supplier bank-change email from a lookalike address",
};
const THU_VOICE: PhishItem = {
  scenario: "THU-03-voice",
  shift: "thursday",
  kinds: ["payment-request"],
  label: "Deepfake voice asking for a payment",
};

/* ------------------------------------------------------------------ the packages */

export type PackageDef = {
  id: PackageId;
  name: string;
  /** "15", "30", "45+": the pricing switch label. */
  minutesLabel: string;
  /** Rough minutes per person per year in the 3D game (the click-through runs about 60% of this). */
  minutes: number;
  /** Who it's for, in a line. */
  audience: string;
  includes: string[];
  /** Phishing decisions every learner on this package makes. */
  phishing: PhishItem[];
};

export const PHISHING_LINE = "Phishing and email fraud: covered";

export const PACKAGES: PackageDef[] = [
  {
    id: "short",
    name: "Short Shift",
    minutesLabel: "15",
    minutes: 15,
    audience: "Tiny offices, insurance checkboxes, managers and executives.",
    includes: [
      "Monday Express: five decisions from Monday night, about 15 minutes",
      "Phishing and email fraud: a lookalike-sender email asking for payment, and a CFO wire",
      "Tailgating, a sign-in push you didn't start, and a found USB stick",
      "Training record and evidence pack, mapped to NIST, CIS, HIPAA and CMMC",
    ],
    phishing: [MON_INBOX_EXPRESS, MON_WIRE_EXPRESS],
  },
  {
    id: "full",
    name: "Full Shift",
    minutesLabel: "30",
    minutes: 32,
    audience: "Most small offices. The default for new teams.",
    includes: [
      "The full Monday shift: nine decisions, about 20 minutes",
      "One follow-up shift later in the year: Tuesday, the vendor (about 12 minutes)",
      "Phishing and email fraud: the inbox phish, a CFO wire and a supplier bank-change email",
      "Training record and evidence pack, mapped to NIST, CIS, HIPAA and CMMC",
    ],
    phishing: [MON_INBOX, MON_WIRE, TUE_INVOICE],
  },
  {
    id: "week",
    name: "Night Week",
    minutesLabel: "45+",
    minutes: 45,
    audience: "Regulated teams and anyone who wants training all year.",
    includes: [
      "The whole week: Monday to Friday, the weekend, AI at work, and AI agents when you want them",
      "A new shift every month, or a sprint before an audit",
      "Phishing and email fraud: the inbox phish, misdirected email, CFO wire, supplier bank change and deepfake voice",
      "Framework-mapped evidence per decision. Industry packs later",
    ],
    phishing: [MON_INBOX, MON_MISDIRECT, MON_WIRE, TUE_INVOICE, THU_VOICE],
  },
];

export const DEFAULT_PACKAGE: PackageId = "week";
/** New self-serve teams start here. Existing customers and MSP defaults stay on Night Week. */
export const NEW_TEAM_PACKAGE: PackageId = "full";

export function isPackage(v: unknown): v is PackageId {
  return v === "short" || v === "full" || v === "week";
}

export function packageDef(id: PackageId | null | undefined): PackageDef {
  return PACKAGES.find((p) => p.id === id) ?? PACKAGES.find((p) => p.id === DEFAULT_PACKAGE)!;
}

/** The phishing kinds a package covers; every package must cover an email lure and a payment email. */
export function phishingKinds(id: PackageId): Set<PhishKind> {
  return new Set(packageDef(id).phishing.flatMap((p) => p.kinds));
}

export const EXTRAS = [
  {
    id: "newHire" as const,
    label: "New-hire shift",
    minutes: 10,
    note: "About 10 minutes, assigned automatically to everyone enrolled after you switch it on: shadow IT, AI tools, reporting, and a lost badge.",
  },
  {
    id: "drills" as const,
    label: "Two-minute drills",
    minutes: 2,
    note: 'One decision a month, like "Try one decision" on our home page. Recorded on each person\'s training record. Not required for completion.',
  },
];
export type ExtraId = (typeof EXTRAS)[number]["id"];
