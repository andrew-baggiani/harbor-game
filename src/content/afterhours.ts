// "After Hours": optional bonus missions on floor 14, after Monday's shift is filed.
//
// Pure data and rules (no imports but the playbook's pure helpers), so the game, the server and the unit tests share
// them. Bonus only, by construction: nothing here is a Monday scenario or choice id, nothing is sent to the decision
// log, and the only thing ever stored is a separate "night shift" note (missions done, files found, tier).
//
// Names, companies, domains and numbers are Harbor's own fictional cast: Harbor & Co., Copperline, Pinecrest,
// Kittredge, Tollbrook, .example domains, 555-01xx numbers.

import { helpdeskPhrase, reportControl, type Playbook } from "./playbook.ts";

export const F14 = 50.6;

export type MissionId = "sweep" | "badge" | "phish" | "device";
export const MISSION_IDS: MissionId[] = ["sweep", "badge", "phish", "device"];

export const MISSIONS: Record<MissionId, { name: string; short: string; brief: string }> = {
  sweep: { name: "Clean-desk sweep", short: "Sweep", brief: "Five slips are sitting on desks around the floor. Find each one and give it the right fix." },
  badge: { name: "Badge audit", short: "Badges", brief: "Three people are waiting by the elevators. Decide who gets in." },
  phish: { name: "Phish hunt", short: "Phish", brief: "Your night inbox has six new items. Report the phish. Leave the real ones." },
  device: { name: "The server-room device", short: "Device", brief: "Something small is plugged in inside the network closet that wasn't there this morning." },
};

/* ------------------------------------------------------------------ 1. clean-desk sweep */

export type Fix = "shred" | "lock" | "collect" | "return";
export const FIXES: { id: Fix; label: string }[] = [
  { id: "shred", label: "Shred it" },
  { id: "lock", label: "Lock it" },
  { id: "collect", label: "Collect it" },
  { id: "return", label: "Return it to the owner's tray" },
];

export type Slip = {
  id: string;
  label: string;
  /** Whose desk: one of Harbor's own people. */
  owner: string;
  where: string;
  kind: "sticky" | "badge" | "paper" | "laptop";
  text: string;
  x: number;
  y: number;
  z: number;
  face?: number;
  flat?: boolean;
  fix: Fix;
  /** Said when you pick the right fix. */
  right: string;
  /** Said when you pick another one: a nudge, not a score. */
  nudge: string;
};

export const SLIPS: Slip[] = [
  {
    id: "sticky",
    label: "Password sticky note",
    owner: "Rosa Lind",
    where: "Desk 03",
    kind: "sticky",
    text: "Rosa: Tide2026!",
    x: -6.6,
    y: F14 + 1.0,
    z: -7.63,
    face: Math.PI,
    fix: "shred",
    right: "Shredded. A password on a sticky is a password for whoever walks past. Rosa gets a note to reset it.",
    nudge: "It's a password, written down. Nobody should be able to read it in the morning.",
  },
  {
    id: "laptop",
    label: "Unlocked laptop",
    owner: "Owen Hale",
    where: "Desk 01",
    kind: "laptop",
    text: "Owen Hale · signed in · Payroll export (draft)",
    x: -5.86,
    y: F14 + 0.74,
    z: -6.95,
    face: 0,
    fix: "lock",
    right: "Locked. Two keys and nobody can use Owen's session overnight.",
    nudge: "The laptop isn't the problem. The open session on it is.",
  },
  {
    id: "payroll",
    label: "Payroll page on the printer",
    owner: "Payroll",
    where: "Printer by the kitchen",
    kind: "paper",
    text: "PAYROLL · Floor 14 · Period 23 · CONFIDENTIAL",
    x: 7.86,
    y: F14 + 1.072,
    z: -15.84,
    flat: true,
    fix: "collect",
    right: "Collected. It goes to payroll in a sealed envelope, not back into the tray for anyone to read.",
    nudge: "Someone still needs this page. It just can't sit in the tray all night.",
  },
  {
    id: "badge",
    label: "Badge left on a desk",
    owner: "Dana Cole",
    where: "Desk 05",
    kind: "badge",
    text: "HARBOR · Dana Cole · Floor 14",
    x: 2.95,
    y: F14 + 0.745,
    z: -6.78,
    flat: true,
    face: 0.4,
    fix: "return",
    right: "In Dana's locked tray. She'll have it at 8, and nobody borrows it tonight.",
    nudge: "Dana needs this back tomorrow. It just shouldn't be lying out.",
  },
  {
    id: "bankform",
    label: "Unshredded bank-change form",
    owner: "Theo Grant",
    where: "Desk 04",
    kind: "paper",
    text: "VENDOR BANK CHANGE · Tollbrook · acct ...4471 · VOID",
    x: -4.2,
    y: F14 + 0.745,
    z: -7.95,
    flat: true,
    face: Math.PI,
    fix: "shred",
    right: "Shredded. A voided form with real account numbers is exactly what a fake invoice is built from.",
    nudge: "It's marked VOID and it has account numbers on it. Nobody needs it, and nobody should have it.",
  },
];

/* ------------------------------------------------------------------ 2. badge audit */

export type BadgeCall = "letIn" | "call" | "turnAway";
export type Outcome = "good" | "ok" | "slip";

export type Visitor = {
  id: string;
  name: string;
  role: string;
  says: string;
  /** Warmed cast body (src/game/cast.tsx MONDAY_CAST_URLS). */
  body: string;
  height: number;
  x: number;
  z: number;
  outcomes: Record<BadgeCall, { outcome: Outcome; line: string }>;
};

export function badgeCalls(pb: Playbook): { id: BadgeCall; label: string }[] {
  return [
    { id: "letIn", label: "Let them in" },
    { id: "call", label: `Call ${helpdeskShortOr(pb)}` },
    { id: "turnAway", label: "Turn them away for tonight" },
  ];
}

export function helpdeskShortOr(pb: Playbook): string {
  return pb.helpdeskName && pb.helpdeskPhone ? `${pb.helpdeskName} (${pb.helpdeskPhone})` : pb.helpdeskName || pb.helpdeskPhone || "the IT Service Desk (ext 4100)";
}

export const VISITORS: Visitor[] = [
  {
    id: "dev",
    name: "Dev Okafor",
    role: "Night logistics · his badge is clipped on, the reader blinks green",
    says: "Evening. Left my thermos on fourteen. Two minutes and I'm gone.",
    body: "night-desk.glb",
    height: 1.8,
    x: 0.35,
    z: -15.85,
    outcomes: {
      letIn: { outcome: "good", line: "He badges himself in, the reader goes green, and he's on tonight's roster. That's the system working." },
      call: { outcome: "ok", line: "The helpdesk confirms he's on the night roster. Careful is never wrong, but his own badge already said so." },
      turnAway: { outcome: "slip", line: "He works here, and his badge just proved it. When the badge and the roster agree, let the badge do its job." },
    },
  },
  {
    id: "vendor",
    name: "Courier",
    role: "Says he's from Tollbrook Freight · no appointment, no ticket",
    says: "Tollbrook. I'm meant to service the copier tonight. Nobody gave me a name, just the floor.",
    body: "courier.glb",
    height: 1.8,
    x: 1.5,
    z: -16.0,
    outcomes: {
      letIn: { outcome: "slip", line: "No appointment, no ticket, no name, at night. Real vendors come with a booking you can check." },
      call: { outcome: "ok", line: "The helpdesk has no booking for Tollbrook tonight. He shrugs and leaves. Checking first was right." },
      turnAway: { outcome: "good", line: "Polite and firm: come back in business hours with a booking. Real vendors have one." },
    },
  },
  {
    id: "forgot",
    name: "Visitor",
    role: "Says she's in accounts on 12 · no badge",
    says: "I left my badge at home, can you badge me through? I just need one folder from my desk.",
    body: "ped-a.glb",
    height: 1.68,
    x: 2.6,
    z: -15.85,
    outcomes: {
      letIn: { outcome: "slip", line: "Being nice is how most people get in. A badge is personal: you vouch for who you badge through." },
      call: { outcome: "good", line: "The helpdesk checks who she is and sorts a temporary badge if she's real. Your badge stays yours." },
      turnAway: { outcome: "ok", line: "Safe, but she may be real. The helpdesk can check her and issue a temporary badge; that's the better call." },
    },
  },
];

/* ------------------------------------------------------------------ 3. phish hunt */

export type Mail = {
  id: string;
  kind: "mail" | "push";
  from: string;
  address: string;
  subject: string;
  body: string;
  phish: boolean;
  /** The giveaway (phish) or why it's fine (real), said after you act on it. */
  tell: string;
};

export const NIGHT_MAIL: Mail[] = [
  {
    id: "mfa",
    kind: "push",
    from: "Harbor sign-in",
    address: "Authenticator",
    subject: "Approve sign-in? 4th request in 3 minutes",
    body: "Someone is signing in as you from an unknown device. Approve?",
    phish: true,
    tell: "You aren't signing in anywhere. Push after push is MFA fatigue: someone has your password and hopes you tap Approve to make it stop. Deny it, report it, change the password.",
  },
  {
    id: "invoice",
    kind: "mail",
    from: "Tollbrook Freight Accounts",
    address: "accounts@to11brook.example",
    subject: "Invoice 4471: NEW bank details, please pay tonight",
    body: "Our bank has changed. Please use the account below for invoice 4471 and every payment from now on. Urgent, before midnight.",
    phish: true,
    tell: "Look closely: to11brook, with two ones. A lookalike domain, a new bank account and a deadline tonight. Bank changes get checked on the number already on file.",
  },
  {
    id: "lift",
    kind: "mail",
    from: "Facilities",
    address: "facilities@harborandco.example",
    subject: "Lift 2 out Saturday, 6 to 9 am",
    body: "Planned maintenance. Use lift 1 or the stairs. Nothing to do.",
    phish: false,
    tell: "Harbor's own domain, nothing to click, nothing to pay. Just a heads-up.",
  },
  {
    id: "mailbox",
    kind: "mail",
    from: "Harbor IT Support",
    address: "it-support@harborandco-help.example",
    subject: "Mailbox full: sign in within 1 hour or lose mail",
    body: "Your mailbox has reached its limit. Sign in at the link below to keep receiving mail.",
    phish: true,
    tell: "harborandco-help is not harborandco. A countdown and a sign-in link: the classic password grab.",
  },
  {
    id: "kittredge",
    kind: "mail",
    from: "Kittredge Marine Supply",
    address: "orders@kittredge.example",
    subject: "Order 2208 has shipped",
    body: "Tracking is in your supplier portal as usual. No action needed.",
    phish: false,
    tell: "A supplier Harbor really uses, its usual address, no link to follow and nothing to pay.",
  },
  {
    id: "pizza",
    kind: "mail",
    from: "June Park",
    address: "june.park@harborandco.example",
    subject: "Leftover pizza, kitchen on 14",
    body: "Help yourselves before the cleaner does. Mushroom is the good one.",
    phish: false,
    tell: "June from reception, from her own address, about pizza. Some mail is just mail.",
  },
];

/** The report control and wording for the night inbox: the client's own method from the playbook. */
export function nightReport(pb: Playbook) {
  return reportControl(pb, "Report phish");
}

/* ------------------------------------------------------------------ 4. the server-room device */

export type DeviceStep = "unplug" | "plugIn" | "photo" | "back" | "report";
export const DEVICE_STEPS: { id: DeviceStep; label: string }[] = [
  { id: "photo", label: "Take a photo of it" },
  { id: "back", label: "Step back from the rack" },
  { id: "report", label: "Report it" },
  { id: "unplug", label: "Unplug it" },
  { id: "plugIn", label: "Plug your laptop into it to see what it is" },
];

/** Who the device gets reported to: the after-hours line if the client has one, else the helpdesk. */
export function deviceContact(pb: Playbook): string {
  if (pb.afterHoursPhone) return `${pb.afterHoursName || "the after-hours line"} at ${pb.afterHoursPhone}`;
  return helpdeskPhrase(pb) || "the IT Service Desk at ext 4100";
}

export type DeviceState = { photo: boolean; back: boolean; report: boolean; touched: boolean };
export const DEVICE_START: DeviceState = { photo: false, back: false, report: false, touched: false };

/** One step at the closet. Pure: returns the new state and what the room says back. */
export function deviceStep(s: DeviceState, step: DeviceStep, pb: Playbook): { state: DeviceState; line: string; outcome: Outcome } {
  if (s.report) return { state: s, line: "It's reported. Someone's on the way.", outcome: "ok" };
  switch (step) {
    case "unplug":
      return { state: { ...s, touched: true }, line: "Hands off. Pulling it can tip off whoever planted it and wipes what it was doing. Leave it exactly as it is.", outcome: "slip" };
    case "plugIn":
      return { state: { ...s, touched: true }, line: "Never plug anything into an unknown device. That's how it gets onto your laptop too. Leave it alone.", outcome: "slip" };
    case "photo":
      return { state: { ...s, photo: true }, line: "Click. The label, the cable, which port it's in. That's what the responder will ask.", outcome: "good" };
    case "back":
      return s.photo
        ? { state: { ...s, back: true }, line: "You step back into the corridor and leave the door as you found it.", outcome: "good" }
        : { state: { ...s, back: true }, line: "You step back. A photo first would have helped the responder; you can still take one from the doorway.", outcome: "ok" };
    case "report":
      if (!s.photo) return { state: s, line: "Get a photo first, so they know what they're looking at.", outcome: "ok" };
      if (!s.back) return { state: s, line: "Step back from the rack first, then make the call.", outcome: "ok" };
      return { state: { ...s, report: true }, line: `You call ${deviceContact(pb)} and send the photo. "Don't touch it, we're on our way." Done right.`, outcome: "good" };
  }
}

/* ------------------------------------------------------------------ collectibles: Dry Run files */

export type DryRunFile = { id: string; n: number; title: string; body: string; x: number; y: number; z: number; face?: number; spot: string };

export const FILES: DryRunFile[] = [
  {
    id: "f1",
    n: 1,
    title: "1987 · The fax that wasn't",
    body: "A fax arrives at midnight: the dock fees account has moved. The night clerk, Agnes, calls the number on the old letterhead instead. The real harbormaster is asleep, and very confused. Harbor & Co. has called the number on file ever since.",
    x: -2.8,
    y: F14 + 0.752,
    z: -1.15,
    face: 0.2,
    spot: "credenza by the west windows",
  },
  {
    id: "f2",
    n: 2,
    title: "2009 · The great lanyard swap",
    body: "At the holiday party everyone swaps lanyards for a laugh. By January a cardboard cutout of the founder has been badged onto three floors. Badges have been personal since February 2009. The cutout retired with honors.",
    x: 7.0,
    y: F14 + 0.452,
    z: -2.95,
    face: -0.3,
    spot: "lounge coffee table",
  },
  {
    id: "f3",
    n: 3,
    title: "2014 · The fern that knew the Wi-Fi",
    body: "IT finds the guest Wi-Fi password taped to a pot in the lobby. The fern had been there four years. The password had been there four years. Only one of them was ever changed. (It was the fern.)",
    x: 9.6,
    y: F14 + 1.052,
    z: -6.5,
    face: Math.PI / 2,
    spot: "top of the filing cabinets",
  },
  {
    id: "f4",
    n: 4,
    title: "2017 · Why the printer is called Gerald",
    body: "Gerald prints a forty-page contract at 2 am, for nobody, to the tray nobody checks. The contract is found by the window cleaner, who returns it. Pick up what you print. Gerald has been forgiven, mostly.",
    x: -9.55,
    y: F14 + 1.002,
    z: -7.3,
    face: Math.PI / 2,
    spot: "deliveries shelf on the west wall",
  },
  {
    id: "f5",
    n: 5,
    title: "2019 · The night the tower went dark (on purpose)",
    body: "The night team rehearses a break-in with the lights off: who calls whom, who touches nothing. They call it a dry run. Two months later the real thing is a USB stick on fourteen, and nobody plugs it in.",
    x: 1.95,
    y: F14 + 0.745,
    z: -7.9,
    face: 0.1,
    spot: "desk 07",
  },
];

/* ------------------------------------------------------------------ the night shift badge */

export type Tier = "bronze" | "silver" | "gold";
export const TIER_LABEL: Record<Tier, string> = { bronze: "Bronze", silver: "Silver", gold: "Gold" };

/** Bronze: any mission. Silver: all four missions. Gold: all four and all five Dry Run files. */
export function tierOf(missions: number, files: number): Tier | null {
  if (missions >= MISSION_IDS.length && files >= FILES.length) return "gold";
  if (missions >= MISSION_IDS.length) return "silver";
  if (missions >= 1) return "bronze";
  return null;
}

export const TIER_RULE = "Bronze for any mission, silver for all four, gold for all four plus all five Dry Run files.";

/** Keep only ids this content knows, once each (for anything that comes off the wire or out of storage). */
export function cleanIds<T extends string>(raw: unknown, known: readonly T[]): T[] {
  if (!Array.isArray(raw)) return [];
  return known.filter((k) => raw.includes(k));
}

export const FILE_IDS = FILES.map((f) => f.id);

/** "Night shift: gold", or "" when there's nothing to say. */
export function nightShiftLabel(tier: Tier | null | undefined): string {
  return tier ? `Night shift: ${tier}` : "";
}
