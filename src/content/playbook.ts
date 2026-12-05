// "Your playbook": a client's own security procedures, practiced inside the game.
//
// The MSP sets defaults once (partner level); each client overrides only what differs (org level). The two are merged
// at read time. Everything here is pure (no imports), so the server, the portal, the game and the unit tests share it.
//
// Rules the rest of the code relies on:
// - Every value is plain text, already sanitized (control and bidi characters stripped, length capped). It is drawn
//   as text only: React text nodes, canvas fillText, CSV cells. Never HTML. URLs are shown, never linked in the world.
// - Personalization changes wording and props, never what's right: lines here only say *how* this company does the
//   safe thing the scenario already scores as correct.
// - A blank field means "no line": callers fall back to the generic wording, so an empty playbook changes nothing.

export type PhishMethod = "button" | "forward" | "call";

/** What can be stored at either level. Every field optional. */
export type PlaybookFields = {
  /** Org only. Display name, e.g. "Pinecrest Credit Union". */
  companyName?: string;
  /** Org only. An uploaded image as a data URL (PNG, JPEG or WebP). Nothing is scraped. */
  logo?: string;
  helpdeskName?: string;
  helpdeskPhone?: string;
  helpdeskEmail?: string;
  /** https only; shown as text. */
  helpdeskPortal?: string;
  phishMethod?: PhishMethod | "";
  /** Where phish is forwarded, when phishMethod is "forward". Falls back to helpdeskEmail. */
  phishAddress?: string;
  /** How payment or bank-detail changes are verified, in the company's words. */
  paymentRule?: string;
  /** The visitor / badge rule. */
  visitorRule?: string;
  afterHoursName?: string;
  afterHoursPhone?: string;
};

export type PlaybookKey = keyof PlaybookFields;

export const PLAYBOOK_KEYS: PlaybookKey[] = [
  "companyName",
  "logo",
  "helpdeskName",
  "helpdeskPhone",
  "helpdeskEmail",
  "helpdeskPortal",
  "phishMethod",
  "phishAddress",
  "paymentRule",
  "visitorRule",
  "afterHoursName",
  "afterHoursPhone",
];

/** Fields only a client has: an MSP's default can't be its clients' company name or logo. */
export const ORG_ONLY: PlaybookKey[] = ["companyName", "logo"];

export const LIMITS: Record<Exclude<PlaybookKey, "logo" | "phishMethod">, number> = {
  companyName: 60,
  helpdeskName: 40,
  helpdeskPhone: 24,
  helpdeskEmail: 80,
  helpdeskPortal: 120,
  phishAddress: 80,
  paymentRule: 160,
  visitorRule: 120,
  afterHoursName: 40,
  afterHoursPhone: 24,
};

export const MAX_LOGO = 200_000; // characters of data URL (about 150 KB of image)
const LOGO_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

export const LABELS: Record<PlaybookKey, string> = {
  companyName: "Company name",
  logo: "Logo",
  helpdeskName: "Helpdesk name",
  helpdeskPhone: "Helpdesk phone",
  helpdeskEmail: "Helpdesk email",
  helpdeskPortal: "Helpdesk portal",
  phishMethod: "How to report a phish",
  phishAddress: "Forward phish to",
  paymentRule: "Payment and bank-detail changes",
  visitorRule: "Visitors and badges",
  afterHoursName: "After-hours contact",
  afterHoursPhone: "After-hours phone",
};

export class PlaybookError extends Error {
  field: PlaybookKey;
  constructor(field: PlaybookKey, message: string) {
    super(message);
    this.field = field;
  }
}

/* ------------------------------------------------------------------ sanitizing */

/** Plain text, one line: control characters, bidi overrides and zero-width marks out, angle brackets out,
 *  whitespace collapsed, capped. */
export function cleanText(v: unknown, max: number): string {
  if (typeof v !== "string") return "";
  return v
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/[​-‏‪-‮⁠-⁩﻿]/g, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}

const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}$/;
/** Digits with the usual separators, an optional leading +, an optional extension. Or a bare extension ("ext 4100"). */
const PHONE_RE = /^(\+?[0-9(][0-9 ().-]{1,19}[0-9)]( ?(x|ext\.?) ?[0-9]{1,6})?|(ext\.? ?)[0-9]{2,6})$/i;

export function validEmail(s: string): boolean {
  return s.length <= 80 && EMAIL_RE.test(s);
}

export function validPhone(s: string): boolean {
  if (!PHONE_RE.test(s)) return false;
  const digits = s.replace(/\D/g, "").length;
  return digits >= 3 && digits <= 18;
}

/** An https URL with a real host and no credentials, normalized. Null when it isn't one. */
export function cleanUrl(s: string): string | null {
  let raw = s.trim();
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(u.hostname)) return null;
  const out = `${u.hostname}${u.pathname === "/" ? "" : u.pathname}${u.search}`;
  const href = `https://${out}`;
  return href.length <= LIMITS.helpdeskPortal ? href : null;
}

/**
 * Cleans what a form sent. Keys that are absent stay absent (at org level that means "inherit"); a key sent as ""
 * is kept as "" (a deliberate blank). Throws PlaybookError on the first value that's present but invalid, so the
 * portal can point at the field. Unknown keys are dropped.
 */
export function sanitizePlaybook(input: unknown, level: "partner" | "org"): PlaybookFields {
  const src = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const out: PlaybookFields = {};
  for (const key of PLAYBOOK_KEYS) {
    if (!(key in src) || src[key] === undefined || src[key] === null) continue;
    if (level === "partner" && ORG_ONLY.includes(key)) continue;
    const raw = src[key];
    if (key === "logo") {
      const s = typeof raw === "string" ? raw.trim() : "";
      if (s && (!LOGO_RE.test(s) || s.length > MAX_LOGO)) throw new PlaybookError(key, "Logo must be a PNG, JPEG or WebP under 150 KB.");
      out.logo = s;
      continue;
    }
    if (key === "phishMethod") {
      const s = typeof raw === "string" ? raw.trim() : "";
      if (s && s !== "button" && s !== "forward" && s !== "call") throw new PlaybookError(key, "Pick the Report button, forwarding, or calling the helpdesk.");
      out.phishMethod = s as PhishMethod | "";
      continue;
    }
    const s = cleanText(raw, LIMITS[key]);
    if (s && (key === "helpdeskEmail" || key === "phishAddress") && !validEmail(s)) throw new PlaybookError(key, `${LABELS[key]}: enter an email address, like security@pinecrest.example.`);
    if (s && (key === "helpdeskPhone" || key === "afterHoursPhone") && !validPhone(s)) throw new PlaybookError(key, `${LABELS[key]}: enter a phone number, like 555-0142 or +1 555 0142 ext 12.`);
    if (key === "helpdeskPortal" && s) {
      const url = cleanUrl(s);
      if (!url) throw new PlaybookError(key, "Helpdesk portal: enter an https web address, like https://help.copperline.example.");
      out.helpdeskPortal = url;
      continue;
    }
    out[key] = s;
  }
  return out;
}

/** Reads a stored record leniently: anything that wouldn't pass today's rules is dropped instead of thrown. */
export function readStored(raw: unknown, level: "partner" | "org"): PlaybookFields {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  const src = obj && typeof obj === "object" ? (obj as Record<string, unknown>) : {};
  const out: PlaybookFields = {};
  for (const key of PLAYBOOK_KEYS) {
    if (!(key in src)) continue;
    try {
      Object.assign(out, sanitizePlaybook({ [key]: src[key] }, level));
    } catch {
      /* skip the bad field */
    }
  }
  return out;
}

/* ------------------------------------------------------------------ merging */

export type Source = "org" | "partner" | "derived" | null;

/** The merged playbook the game and the evidence read. Strings are "" when nobody set them. */
export type Playbook = {
  companyName: string;
  logo: string;
  helpdeskName: string;
  helpdeskPhone: string;
  helpdeskEmail: string;
  helpdeskPortal: string;
  phishMethod: PhishMethod | "";
  phishAddress: string;
  paymentRule: string;
  visitorRule: string;
  afterHoursName: string;
  afterHoursPhone: string;
  /** Where each value came from: the client's override, the MSP's default, or derived (the org's own name). */
  sources: Record<PlaybookKey, Source>;
};

export const EMPTY_PLAYBOOK: Playbook = resolvePlaybook({}, {}, {});

/**
 * Org overrides win, then the MSP's defaults, then what can be derived (the company name from the org record). At
 * org level a key that is present, even as "", overrides; an absent key inherits.
 */
export function resolvePlaybook(partner: PlaybookFields | null | undefined, org: PlaybookFields | null | undefined, derived: { companyName?: string | null }): Playbook {
  const p = partner ?? {};
  const o = org ?? {};
  const sources = {} as Record<PlaybookKey, Source>;
  const values = {} as Record<PlaybookKey, string>;
  for (const key of PLAYBOOK_KEYS) {
    let v = "";
    let src: Source = null;
    if (key in o && o[key] !== undefined) {
      v = String(o[key] ?? "");
      src = "org";
    } else if (!ORG_ONLY.includes(key) && key in p && p[key] !== undefined) {
      v = String(p[key] ?? "");
      src = "partner";
    }
    if (!v && key === "companyName" && !(key in o)) {
      const d = cleanText(derived.companyName ?? "", LIMITS.companyName);
      if (d) {
        v = d;
        src = "derived";
      }
    }
    values[key] = v;
    sources[key] = v ? src : src === "org" ? "org" : null;
  }
  return { ...(values as Omit<Playbook, "sources" | "phishMethod">), phishMethod: values.phishMethod as PhishMethod | "", sources };
}

/** True when the playbook says anything a learner would practice (a company name alone doesn't count). */
export function hasProcedures(pb: Playbook): boolean {
  return !!(pb.helpdeskName || pb.helpdeskPhone || pb.helpdeskEmail || pb.phishMethod || pb.paymentRule || pb.visitorRule || pb.afterHoursPhone);
}

/* ------------------------------------------------------------------ wording */

/** "Copperline Helpdesk at 555-0142", "Copperline Helpdesk", "the helpdesk at 555-0142", or "". */
export function helpdeskPhrase(pb: Playbook): string {
  if (pb.helpdeskName && pb.helpdeskPhone) return `${pb.helpdeskName} at ${pb.helpdeskPhone}`;
  if (pb.helpdeskName) return pb.helpdeskEmail ? `${pb.helpdeskName} (${pb.helpdeskEmail})` : pb.helpdeskName;
  if (pb.helpdeskPhone) return `the helpdesk at ${pb.helpdeskPhone}`;
  if (pb.helpdeskEmail) return `the helpdesk at ${pb.helpdeskEmail}`;
  return "";
}

/** Who to call, short, for a chip or a sticker: "Copperline Helpdesk · 555-0142". */
export function helpdeskShort(pb: Playbook): string {
  return [pb.helpdeskName, pb.helpdeskPhone].filter(Boolean).join(" · ");
}

/** The address phish goes to when the method is forwarding. */
export function forwardAddress(pb: Playbook): string {
  return pb.phishAddress || pb.helpdeskEmail;
}

/** How this company reports a phish, as a verb phrase, or "" when the playbook doesn't say (or can't be followed). */
export function reportPhrase(pb: Playbook): string {
  if (pb.phishMethod === "button") return "use the Report button in Outlook or Gmail";
  if (pb.phishMethod === "forward" && forwardAddress(pb)) return `forward it to ${forwardAddress(pb)}`;
  if (pb.phishMethod === "call" && (pb.helpdeskPhone || pb.helpdeskName)) return `call ${helpdeskPhrase(pb)}`;
  return "";
}

/** The label on the in-game inbox's report control. Generic when the playbook doesn't say. */
export function reportControl(pb: Playbook, generic: string): { label: string; title: string; done: string } {
  if (pb.phishMethod === "forward" && forwardAddress(pb))
    return {
      label: `Forward to ${forwardAddress(pb)}`,
      title: `Your company's way to report a phish: forward it to ${forwardAddress(pb)}.`,
      done: `Forwarded to ${forwardAddress(pb)}. Security has it, and everyone who got this mail is now warned.`,
    };
  if (pb.phishMethod === "call" && (pb.helpdeskPhone || pb.helpdeskName))
    return {
      label: `Report: call ${helpdeskShort(pb) || "the helpdesk"}`,
      title: `Your company's way to report a phish: call ${helpdeskPhrase(pb)}.`,
      done: `You called ${helpdeskPhrase(pb)} and reported it. Everyone who got this mail is now warned.`,
    };
  if (pb.phishMethod === "button")
    return {
      label: "Report phishing",
      title: "Your company's way to report a phish: the Report button in Outlook or Gmail.",
      done: "Reported with the Report button. Security has it, and everyone who got this mail is now warned.",
    };
  return { label: generic, title: generic, done: "Reported to Security. Everyone who got this mail is now warned." };
}

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const lowerFirst = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);

/** The decisions a playbook speaks to. */
export type PlaybookTopic = "phish" | "payment" | "visitor" | "mfa" | "usb" | "it";

/** Which scenarios (Monday, the week, the tracks) each topic covers. Scenario ids are the content's own. */
export const TOPIC_OF: Record<string, PlaybookTopic> = {
  "MON-01-tailgate": "visitor",
  "MON-02-phishing": "phish",
  "MON-03-vishing-mfa": "mfa",
  "MON-04-usb": "usb",
  "MON-05-wire": "payment",
  "MON-06-updates": "it",
  "MON-07-signin": "mfa",
  "MON-08-misdirect": "it",
  "TUE-01-invoice": "payment",
  "TUE-02-contractor": "visitor",
  "TUE-04-badge": "visitor",
  "THU-02-laptop": "it",
  "THU-03-voice": "payment",
  "FRI-02-report": "phish",
  "FRI-03-hour": "it",
  "AI-02-inject": "phish",
  "AG-02-copilot-addin": "phish",
  "ADM-01-pushstorm": "mfa",
  "FIN-01-payroll": "payment",
  "FIN-02-giftcards": "payment",
  "FIN-03-vendormaster": "payment",
};

/** Monday's choice ids and the scenario they belong to (for the voiced debriefs, keyed by choice). */
export const MONDAY_TOPIC_BY_PREFIX: Record<string, string> = {
  door: "MON-01-tailgate",
  mail: "MON-02-phishing",
  phone: "MON-03-vishing-mfa",
  usb: "MON-04-usb",
  wire: "MON-05-wire",
  updates: "MON-06-updates",
  signin: "MON-07-signin",
  misdirect: "MON-08-misdirect",
};

/**
 * One line on the right move *at this company*, for a topic, or "" when the playbook doesn't cover it (the caller then
 * shows only the generic debrief). Never contradicts the scenario's right answer: it names the company's own channel
 * for the same safe action.
 */
export function topicLine(pb: Playbook, topic: PlaybookTopic): string {
  const at = pb.companyName || "your company";
  const desk = helpdeskPhrase(pb);
  const after = pb.afterHoursPhone ? ` After hours: ${[pb.afterHoursName, pb.afterHoursPhone].filter(Boolean).join(" at ")}.` : "";
  switch (topic) {
    case "phish": {
      const how = reportPhrase(pb);
      if (!how) return "";
      const call = pb.phishMethod !== "call" && desk ? `, and call ${desk} if you clicked anything` : "";
      return `The right move at ${at}: ${how}${call}.`;
    }
    case "payment":
      return pb.paymentRule ? `At ${at}, payment and bank-detail changes are verified like this: ${sentence(lowerFirst(pb.paymentRule))}` : "";
    case "visitor":
      if (!pb.visitorRule) return "";
      return `The rule at ${at}: ${sentence(lowerFirst(pb.visitorRule))}${desk ? ` Not sure about someone? Call ${desk}.` : ""}`;
    case "mfa":
      return desk ? `At ${at}: never approve a prompt or read out a code you didn't start. Deny it, then call ${desk}.${after}` : "";
    case "usb":
      return desk ? `At ${at}: never plug it in. Hand it to ${desk}.` : "";
    case "it":
      return desk ? `At ${at}, report it to ${desk}${pb.helpdeskPortal ? ` or log it at ${pb.helpdeskPortal}` : ""}.${after}` : "";
  }
}

/** The line for a scenario id, or "". */
export function scenarioLine(pb: Playbook, scenarioId: string): string {
  const topic = TOPIC_OF[scenarioId];
  return topic ? topicLine(pb, topic) : "";
}

/** The line for a Monday choice id ("mail-report" → the phishing line), or "". */
export function mondayChoiceLine(pb: Playbook, choiceId: string): string {
  const scenario = MONDAY_TOPIC_BY_PREFIX[choiceId.split("-")[0] ?? ""];
  return scenario ? scenarioLine(pb, scenario) : "";
}

/** Short rows for the learner's "Your company's rules" card, the portal summary and the evidence pack. */
export function summaryRows(pb: Playbook): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  const desk = [pb.helpdeskName, pb.helpdeskPhone, pb.helpdeskEmail].filter(Boolean).join(" · ");
  if (desk) rows.push({ label: "Who to report to", value: desk });
  if (pb.helpdeskPortal) rows.push({ label: "Helpdesk portal", value: pb.helpdeskPortal });
  const how = reportPhrase(pb);
  if (how) rows.push({ label: "Suspicious email", value: sentence(how[0].toUpperCase() + how.slice(1)) });
  if (pb.paymentRule) rows.push({ label: "Payment or bank-detail changes", value: sentence(pb.paymentRule) });
  if (pb.visitorRule) rows.push({ label: "Visitors and badges", value: sentence(pb.visitorRule) });
  if (pb.afterHoursPhone || pb.afterHoursName) rows.push({ label: "After hours", value: [pb.afterHoursName, pb.afterHoursPhone].filter(Boolean).join(" · ") });
  return rows;
}

/** The evidence statement, or "" when the playbook had no procedures in it. */
export function practicedStatement(pb: Playbook): string {
  if (!hasProcedures(pb)) return "";
  return `Staff practiced ${pb.companyName || "the company"}'s own reporting procedure.`;
}

/** What the playbook covers, for a client summary: topic ids with a line. */
export function coveredTopics(pb: Playbook): PlaybookTopic[] {
  return (["phish", "payment", "visitor", "mfa", "usb", "it"] as PlaybookTopic[]).filter((t) => !!topicLine(pb, t));
}

/** Sample values for previews and tests. Fictional names, 555-01xx numbers and .example domains only. */
export const SAMPLE_PLAYBOOK: PlaybookFields = {
  companyName: "Pinecrest Credit Union",
  helpdeskName: "Copperline Helpdesk",
  helpdeskPhone: "555-0142",
  helpdeskEmail: "help@copperline.example",
  helpdeskPortal: "https://help.copperline.example",
  phishMethod: "forward",
  phishAddress: "security@pinecrest.example",
  paymentRule: "Call the vendor on the number already on file, then get a second approval",
  visitorRule: "Everyone signs in at the front desk",
  afterHoursName: "Copperline on-call",
  afterHoursPhone: "555-0199",
};
