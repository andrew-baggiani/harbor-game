// Client AI risk assessment: answers in, a prioritized and tiered action plan out. Pure functions, no browser APIs,
// so the same code renders the page, the printout, the Markdown and the tests. Nothing here leaves the browser.

import { TOOLS, toolById, type Tool } from "./tools.ts";

export type Industry = "general" | "healthcare" | "legal" | "finance" | "defense";
export type Platform = "m365" | "google" | "both" | "other";
export type Tri = "yes" | "no" | "unsure";
export type Size = "1-10" | "11-50" | "51-250" | "250+";

export type Tooling = { p1: boolean; defender: boolean; purview: boolean; mdm: boolean; dns: boolean; proxy: boolean; browser: boolean };
export type Assessment = {
  msp: string;
  client: string;
  industry: Industry;
  platform: Platform;
  size: Size;
  /** Does the client already pay for a business AI plan staff can use? */
  approved: "business" | "none";
  /** Directory ids of tools in use or suspected. */
  tools: string[];
  tooling: Tooling;
  byod: Tri;
  notetakers: Tri;
  agents: Tri;
  payments: Tri;
};

export const DEFAULT_ASSESSMENT: Assessment = {
  msp: "",
  client: "",
  industry: "general",
  platform: "m365",
  size: "11-50",
  approved: "none",
  tools: ["chatgpt"],
  tooling: { p1: false, defender: false, purview: false, mdm: false, dns: false, proxy: false, browser: false },
  byod: "unsure",
  notetakers: "unsure",
  agents: "unsure",
  payments: "yes",
};

export const INDUSTRY_TEXT: Record<Industry, string> = {
  general: "General business",
  healthcare: "Healthcare (HIPAA)",
  legal: "Legal (privilege and confidentiality)",
  finance: "Financial, accounting or tax (GLBA / FTC Safeguards)",
  defense: "Defense supply chain (CMMC / CUI)",
};
export const PLATFORM_TEXT: Record<Platform, string> = { m365: "Microsoft 365", google: "Google Workspace", both: "Both", other: "Neither / other" };
export const TOOLING_TEXT: Record<keyof Tooling, string> = {
  p1: "Entra ID P1 or P2",
  defender: "Defender for Endpoint or Defender for Business, with Defender for Cloud Apps",
  purview: "Microsoft Purview DLP (E5, E5 Compliance or similar)",
  mdm: "Intune or another MDM for laptops and phones",
  dns: "DNS or web filtering with categories",
  proxy: "A TLS-inspecting proxy or SASE that can add request headers",
  browser: "Managed browser policies (Chrome Enterprise or Edge for Business)",
};

export type Tier = "basic" | "standard" | "advanced";
export const TIER_TEXT: Record<Tier, string> = { basic: "Basic", standard: "Standard", advanced: "Advanced" };
export const TIER_HINT: Record<Tier, string> = {
  basic: "Any client. Policy, settings and admin consoles they already have.",
  standard: "Needs common MSP tooling: Entra P1, Defender, MDM, DNS filtering, browser management.",
  advanced: "Needs E5-class licensing, a TLS-inspecting proxy, or dedicated AI security tooling.",
};
export type Phase = "now" | "next" | "later";
export const PHASE_TEXT: Record<Phase, string> = { now: "First two weeks", next: "Within 30 days", later: "Within 90 days" };

export type Action = { id: string; title: string; why: string; how: string[]; tier: Tier; phase: Phase; src: string[]; tools?: string[] };
export type Verdict = "approve" | "conditions" | "replace" | "block";
export const VERDICT_TEXT: Record<Verdict, string> = { approve: "Approve", conditions: "Approve with limits", replace: "Replace", block: "Block" };
export type ToolCall = { id: string; name: string; verdict: Verdict; note: string };
export type Plan = { level: "high" | "elevated" | "moderate"; reasons: string[]; actions: Action[]; calls: ToolCall[]; regulated: boolean };

const regulatedIndustry = (a: Assessment) => a.industry !== "general";
const usesMs = (a: Assessment) => a.platform === "m365" || a.platform === "both";
const usesGoogle = (a: Assessment) => a.platform === "google" || a.platform === "both";

/** What to do with each tool the client said is in use. */
export function judgeTool(t: Tool, a: Assessment): ToolCall {
  const health = a.industry === "healthcare";
  const base = { id: t.id, name: t.name };
  if (t.id === "copilot-personal") return { ...base, verdict: "replace", note: usesMs(a) ? "Move people to Copilot Chat on their work account." : "Move people to the approved business assistant." };
  if (t.id === "gemini-personal") return { ...base, verdict: "replace", note: usesGoogle(a) ? "Move people to Gemini on their Workspace account." : "Move people to the approved business assistant." };
  if (t.risk === "high" && t.business !== "yes") return { ...base, verdict: "block", note: "No business terms we could verify. Block on company devices and networks." };
  if (t.risk === "high") return { ...base, verdict: "block", note: "Block unless the client approves a specific, configured version." };
  if (t.business === "yes" && t.trains !== "no")
    return { ...base, verdict: "conditions", note: `Company business plan only, signed in with SSO${health && t.baa !== "yes" ? "; no patient data" : ""}.` };
  if (health && t.baa !== "yes") return { ...base, verdict: "conditions", note: "Approved, but no patient data unless the vendor signs a BAA covering it." };
  return { ...base, verdict: "approve", note: "Configure the admin settings in the directory entry." };
}

export function buildPlan(a: Assessment): Plan {
  const used = a.tools.map(toolById).filter((t): t is Tool => !!t);
  const has = (id: string) => a.tools.includes(id);
  const consumer = used.filter((t) => t.optOut);
  const T = a.tooling;
  const acts: Action[] = [];
  const add = (x: Action) => acts.push(x);
  const unsure = (x: Tri) => x !== "no";

  /* ---------------- Basic */
  add({
    id: "policy",
    title: "Adopt an AI acceptable use policy with an approved and blocked tool list",
    why: "It's the document that makes every other control enforceable, and staff need to know which tool is the right one.",
    how: ["Build it in the policy builder; this assessment carries over.", "Collect signed acknowledgments.", "Review it quarterly."],
    tier: "basic",
    phase: "now",
    src: [],
  });
  if (a.approved === "none")
    add({
      id: "approved",
      title: "Give staff one approved assistant on a business plan",
      why: "Banning AI without an alternative pushes people to personal accounts nobody can see.",
      how: [
        ...(usesMs(a) ? ["Microsoft 365: Copilot Chat on the work account runs under enterprise data protection and Microsoft's DPA."] : []),
        ...(usesGoogle(a) ? ["Google Workspace: turn on the Gemini app for work accounts (Admin console > Generative AI > Gemini app)."] : []),
        ...(a.platform === "other" ? ["Pick a business tier with SSO, such as ChatGPT Business or Claude Team, and check its terms in the directory."] : []),
      ],
      tier: "basic",
      phase: "now",
      src: [...(usesMs(a) ? ["ms-edp"] : []), ...(usesGoogle(a) ? ["gem-app"] : [])],
    });
  if (consumer.length)
    add({
      id: "optout",
      title: "Switch off training on personal accounts that are still in use",
      why: "Until everyone is moved, the personal accounts in use should at least not feed model training.",
      how: consumer.map((t) => `${t.name}: ${t.optOut!.text}${t.optOut!.path ? ` (${t.optOut!.path})` : ""}`),
      tier: "basic",
      phase: "now",
      src: consumer.map((t) => t.optOut!.src!).filter(Boolean),
      tools: consumer.map((t) => t.id),
    });
  add({
    id: "consent",
    title: "Stop staff from granting AI apps access to mail, files and calendars",
    why: "Notetakers, extensions and agents get in through a “connect your account” screen one person clicks.",
    how: [
      ...(usesMs(a) ? ["Entra admin center > Enterprise apps > Consent and permissions > User consent settings: verified publishers and low-impact permissions only, or no user consent plus the admin consent workflow."] : []),
      ...(usesGoogle(a) ? ["Admin console > Security > Access and data control > API controls: set unconfigured third-party apps to block or sign-in only."] : []),
      ...(a.platform === "other" ? ["Find the equivalent third-party app consent setting in the client's identity provider."] : []),
      "Review the apps already granted access and remove AI tools nobody approved.",
    ],
    tier: "basic",
    phase: "now",
    src: [...(usesMs(a) ? ["ms-consent"] : []), ...(usesGoogle(a) ? ["g-api-controls"] : [])],
  });
  if (unsure(a.payments))
    add({
      id: "payments",
      title: "Make payment and bank-detail changes deepfake-proof",
      why: "A cloned voice or a deepfake video call can sound and look like the owner. The FBI says AI-generated content is often hard to identify.",
      how: ["Any request to pay, change bank details or buy gift cards gets a call back on a number already on file.", "Two people approve new payees and bank changes.", "Agree a verification phrase for urgent requests from executives."],
      tier: "basic",
      phase: "now",
      src: ["ic3-voice", "fincen-deepfake", "arup"],
    });
  if (unsure(a.notetakers) || has("notetaker-bots"))
    add({
      id: "meetings",
      title: "Decide which AI notetaker is allowed and keep the rest out",
      why: "Bots join from one person's calendar and record everyone, including customers and outsiders.",
      how: [
        ...(usesMs(a) ? ["Teams admin center > Meetings > Meeting policies > Meeting join & lobby: keep “require approval” for detected bots, or block them."] : []),
        ...(usesGoogle(a) ? ["Google Meet: decide on Gemini note-taking under Apps > Google Workspace > Google Meet > Gemini settings."] : []),
        "Announce recording at the start of every call; recording-consent laws vary by state.",
      ],
      tier: "basic",
      phase: "now",
      src: [...(usesMs(a) ? ["teams-bots"] : []), ...(usesGoogle(a) ? ["meet-notes"] : [])],
      tools: ["notetaker-bots"],
    });
  const suite = used.filter((t) => t.category === "suite");
  if (suite.length)
    add({
      id: "builtins",
      title: "Review the AI already switched on inside their apps",
      why: "Some of it is on by default, including settings that let the vendor train on the client's data.",
      how: suite.map((t) => `${t.name}: ${t.admin[0]?.text ?? "check the admin settings."}${t.admin[0]?.path ? ` (${t.admin[0].path})` : ""}`),
      tier: "basic",
      phase: "next",
      src: suite.flatMap((t) => t.admin[0]?.src ?? []),
      tools: suite.map((t) => t.id),
    });
  if (usesMs(a) || usesGoogle(a))
    add({
      id: "oversharing",
      title: `Fix oversharing before ${usesMs(a) ? "Copilot" : "Gemini"} goes out broadly`,
      why: "The assistant can surface anything a user can already open. Old “everyone” links become one-prompt searches.",
      how: [
        ...(usesMs(a) ? ["Review SharePoint and OneDrive sharing; restrict or exclude high-risk sites; run site access reviews."] : []),
        ...(usesGoogle(a) ? ["Review Drive sharing and shared drives with broad access before turning Gemini on per service."] : []),
      ],
      tier: "basic",
      phase: "next",
      src: [...(usesMs(a) ? ["ms-security-copilot"] : []), ...(usesGoogle(a) ? ["gem-features"] : [])],
    });
  if (regulatedIndustry(a))
    add(regulatedAction(a));
  if (a.industry === "healthcare" && usesMs(a))
    add({
      id: "websearch",
      title: "Turn off Copilot web search for PHI work, or pair it with DLP",
      why: "Web search queries sent to Bing aren't covered by Microsoft's DPA or BAA.",
      how: ["Cloud Policy service: Allow web search in Copilot. Unconfigured means on."],
      tier: "basic",
      phase: "now",
      src: ["ms-edp", "ms-websearch"],
    });
  add({
    id: "incident",
    title: "Agree what happens when someone pastes client data into the wrong tool",
    why: "Fast, blame-free reporting is the difference between a deleted chat and a notification.",
    how: ["Name who to tell and how fast (within the hour).", "Keep the incident runbook where the help desk can find it.", "Say in writing that good-faith reports aren't punished."],
    tier: "basic",
    phase: "now",
    src: [],
  });
  add({
    id: "train",
    title: "Train everyone on safe AI use and AI-driven attacks",
    why: "Every control here fails open on a personal phone. Training is the layer that goes home with people.",
    how: ["Hand out the one-page staff rules.", "Run practice decisions, not slides: the paste, the cloned voice, the permission screen.", "Record completion for the client's evidence file."],
    tier: "basic",
    phase: "next",
    src: [],
  });

  /* ---------------- Standard */
  add({
    id: "discover",
    title: "See which AI tools people actually use",
    why: "The report turns a vague worry into a named list, and it's the baseline for everything you block or approve.",
    how: T.defender
      ? ["Defender portal > Cloud apps > Cloud discovery: filter Category to Generative AI and review the discovered apps."]
      : T.dns
        ? ["Report on your DNS filter's AI category for a week before blocking anything. In Cloudflare Gateway it's Technology > Artificial Intelligence."]
        : ["Without Defender or DNS filtering, start with a browser-based AI security tool in monitor mode, or ask staff in a no-blame survey."],
    tier: "standard",
    phase: "now",
    src: T.defender ? ["ms-genai-apps"] : T.dns ? ["cf-categories"] : [],
  });
  const blocked = used.filter((t) => judgeTool(t, a).verdict === "block");
  add({
    id: "block",
    title: "Block the tools that failed the review",
    why: "Approve first, then block: people need somewhere to go.",
    how: [
      ...(blocked.length ? [`Block: ${blocked.map((t) => t.name).join(", ")}.`] : ["Block high-risk apps such as foreign-hosted assistants with no business terms."]),
      T.defender ? "Tag them Unsanctioned in Defender for Cloud Apps; devices onboarded to Defender for Endpoint block them (or warn and educate)." : "Use DNS or web filtering, starting with warn where the tool supports it.",
    ],
    tier: "standard",
    phase: "next",
    src: T.defender ? ["ms-genai-apps"] : [],
    tools: blocked.map((t) => t.id),
  });
  add({
    id: "browser",
    title: "Set the browser's AI defaults and allow-list extensions",
    why: "Most AI use is in a tab, and extensions can read every page.",
    how: [
      "Chrome: ExtensionSettings with installation_mode blocked by default (*) and an allow list.",
      "Chrome: decide Gemini integrations (GeminiSettings) per org unit.",
      ...(usesMs(a) ? ["Edge: decide EdgeEntraCopilotPageContext (Copilot reading the page)."] : []),
      "AI browsers: not approved until the client decides. Gartner advised blocking them for now.",
    ],
    tier: "standard",
    phase: "next",
    src: ["chrome-ext", "chrome-gemini", ...(usesMs(a) ? ["edge-pagecontext"] : []), "gartner-browsers"],
    tools: ["extensions", "chrome-gemini", "ai-browsers"],
  });
  if (a.byod !== "no" || T.mdm)
    add({
      id: "devices",
      title: "Cover phones and personal devices",
      why: "AI keyboards, assistants and chat apps on a personal phone sit outside every tenant control.",
      how: [
        "Company devices: manage allowed apps; use your MDM's declarative settings for Apple Intelligence and External Intelligence.",
        "BYOD: app protection policies that keep work data in work apps and restrict copy and paste out.",
        ...(usesGoogle(a) ? ["Gemini mobile app: no admin switch, so block it through device management if needed."] : []),
      ],
      tier: "standard",
      phase: "next",
      src: ["apple-dep", ...(usesGoogle(a) ? ["gem-app"] : [])],
      tools: ["apple-intelligence", "mobile-assistants"],
    });
  if (usesMs(a) && (has("copilot-personal") || T.p1))
    add({
      id: "trv2",
      title: "Block personal Microsoft accounts in Copilot on managed devices",
      why: "Stops the quiet drift from the work Copilot to the personal one.",
      how: ["Entra tenant restrictions v2: a partner policy for the Microsoft accounts tenant that blocks the Copilot app IDs, enforced by Global Secure Access, a proxy header, or the Windows policy. Needs Entra ID P1 or P2."],
      tier: "standard",
      phase: "later",
      src: ["ms-trv2"],
      tools: ["copilot-personal"],
    });

  /* ---------------- Advanced */
  if (usesMs(a))
    add({
      id: "dlp",
      title: "Stop sensitive data being pasted into AI sites",
      why: "Policy says don't; DLP catches the moment someone does.",
      how: [
        "Purview: create a sensitive service domain group of AI sites, then an endpoint DLP rule for “Paste to supported browsers” set to audit, block with override, or block.",
        "Chrome and Firefox need the Purview extension (Windows); Edge works natively.",
        "Start in audit mode for a week, then move regulated data types to block.",
      ],
      tier: "advanced",
      phase: "later",
      src: ["ms-dlp-paste", "ms-purview-other"],
    });
  const enterpriseHeader = used.filter((t) => t.id === "chatgpt" || t.id === "claude");
  if (enterpriseHeader.length)
    add({
      id: "headers",
      title: "Allow only the company AI workspace on the corporate network",
      why: "Blocks personal accounts on the same site without blocking the site.",
      how: [
        ...(has("chatgpt") ? ["ChatGPT Enterprise: add ChatGPT-Allowed-Workspace-Id on chatgpt.com through a TLS-inspecting proxy."] : []),
        ...(has("claude") ? ["Claude Enterprise: add anthropic-allowed-org-ids for claude.ai, claude.com, anthropic.com and api.anthropic.com."] : []),
        T.proxy ? "Your proxy can do this; test with one group first." : "Needs a TLS-inspecting proxy or SASE, which this client doesn't have yet.",
      ],
      tier: "advanced",
      phase: "later",
      src: [...(has("chatgpt") ? ["oai-network"] : []), ...(has("claude") ? ["claude-tenant"] : [])],
      tools: enterpriseHeader.map((t) => t.id),
    });
  if (unsure(a.agents) || used.some((t) => t.category === "agents"))
    add({
      id: "agents",
      title: "Inventory agents and automations, and cut what they can do",
      why: "An agent that reads untrusted email and can also send mail can be talked into leaking data. OWASP's mitigations: least privilege and human approval.",
      how: [
        "List every agent, automation and connector with a named owner.",
        "Nothing that both reads untrusted content and can send, pay or delete; a person approves those actions.",
        ...(usesMs(a) ? ["Microsoft 365: Agent 365 inventories agents, and Defender and Intune can discover local agents such as OpenClaw (E7 or standalone license)."] : []),
      ],
      tier: usesMs(a) ? "advanced" : "standard",
      phase: "next",
      src: ["owasp-llm01", ...(usesMs(a) ? ["agent365-ga"] : [])],
      tools: ["local-agents", "automation-builders"],
    });

  /* ---------------- order: phase, then tier the client can actually do */
  const has_ = (t: Tier) => t === "basic" || (t === "standard" && (T.p1 || T.defender || T.mdm || T.dns || T.browser)) || (t === "advanced" && (T.purview || T.proxy));
  const pOrder: Phase[] = ["now", "next", "later"];
  const tOrder: Tier[] = ["basic", "standard", "advanced"];
  acts.sort((x, y) => pOrder.indexOf(x.phase) - pOrder.indexOf(y.phase) || Number(has_(y.tier)) - Number(has_(x.tier)) || tOrder.indexOf(x.tier) - tOrder.indexOf(y.tier));

  /* ---------------- headline */
  const reasons: string[] = [];
  if (consumer.length) reasons.push(`Tools that train on personal accounts by default are in use (${consumer.map((t) => t.name).join(", ")}).`);
  if (used.some((t) => t.risk === "high")) reasons.push("At least one high-risk tool is in use.");
  if (a.approved === "none") reasons.push("No approved business AI plan yet.");
  if (regulatedIndustry(a)) reasons.push(`Regulated data: ${INDUSTRY_TEXT[a.industry]}.`);
  if (a.byod === "yes") reasons.push("Staff use personal devices for work.");
  if (a.agents === "yes") reasons.push("Agents or automations connected to company accounts.");
  if (a.payments === "yes") reasons.push("Sends payments, so deepfake payment fraud applies.");
  const weight = reasons.length + (regulatedIndustry(a) && consumer.length ? 2 : 0);
  const level = weight >= 5 ? "high" : weight >= 3 ? "elevated" : "moderate";

  return { level, reasons, actions: acts, calls: used.map((t) => judgeTool(t, a)), regulated: regulatedIndustry(a) };
}

function regulatedAction(a: Assessment): Action {
  const base = { id: "regulated", tier: "basic" as Tier, phase: "now" as Phase };
  switch (a.industry) {
    case "healthcare":
      return {
        ...base,
        title: "Keep PHI only in AI tools covered by a signed BAA",
        why: "HHS treats a cloud provider handling ePHI as a business associate that needs a BAA, even if it only stores encrypted data.",
        how: ["List each AI tool that might touch PHI and confirm the BAA and the plan it covers.", "Check feature exclusions: some vendors exclude web search, beta features or connectors.", "Train staff: no PHI in any tool not on the list."],
        src: ["hhs-cloud", "ms-edp", "oai-hipaa", "claude-baa", "gem-privacy-hub"],
      };
    case "legal":
      return {
        ...base,
        title: "Protect client confidences in AI tools",
        why: "ABA Formal Opinion 512 says lawyers must understand how a tool uses data, and recommends informed client consent before putting client confidences into generative AI. Boilerplate engagement-letter consent isn't enough.",
        how: ["Approved tools only, on business terms that protect confidentiality.", "Have the firm's ethics counsel decide on client consent language.", "Check the firm's state bar guidance too."],
        src: ["aba-512"],
      };
    case "finance":
      return {
        ...base,
        title: "Treat AI tools as part of the Safeguards Rule program",
        why: "Non-bank financial institutions under the FTC Safeguards Rule must report events involving unencrypted information of 500 or more consumers within 30 days of discovery.",
        how: ["Add approved AI vendors to the service provider oversight list.", "No customer financial records in unapproved tools.", "Fold “pasted customer data into AI” into the incident response plan."],
        src: ["ftc-safeguards"],
      };
    case "defense":
      return {
        ...base,
        title: "Keep CUI out of AI tools that aren't authorized for it",
        why: "DFARS 7012 requires cloud providers handling covered defense information to meet FedRAMP Moderate-equivalent requirements, and cyber incidents go to DoD within 72 hours.",
        how: ["No CUI in any AI tool until the client's compliance lead confirms it meets 7012 requirements.", "For Microsoft clients, Microsoft 365 Copilot has been available in GCC High since December 2025.", "Add AI tools to the SSP's asset and data flow inventory."],
        src: ["dfars-7012", "ms-gcch"],
      };
    default:
      return { ...base, title: "", why: "", how: [], src: [] };
  }
}

/* ------------------------------------------------------------------ exports */

export const LEVEL_TEXT: Record<Plan["level"], string> = { high: "High priority", elevated: "Elevated priority", moderate: "Moderate priority" };

export function planToMarkdown(a: Assessment, p: Plan): string {
  const who = a.client.trim() || "Client";
  const out: string[] = [];
  out.push(`# AI risk action plan: ${who}`);
  out.push([a.msp.trim() ? `**Prepared by:** ${a.msp.trim()}` : "", `**Industry:** ${INDUSTRY_TEXT[a.industry]}`, `**Platform:** ${PLATFORM_TEXT[a.platform]}`, `**Priority:** ${LEVEL_TEXT[p.level]}`].filter(Boolean).join("  \n"));
  if (p.reasons.length) out.push(`## Why\n${p.reasons.map((r) => `- ${r}`).join("\n")}`);
  if (p.calls.length) out.push(`## Tools in use\n| Tool | Decision | Note |\n| --- | --- | --- |\n${p.calls.map((c) => `| ${c.name} | ${VERDICT_TEXT[c.verdict]} | ${c.note} |`).join("\n")}`);
  for (const ph of ["now", "next", "later"] as Phase[]) {
    const xs = p.actions.filter((x) => x.phase === ph);
    if (!xs.length) continue;
    out.push(`## ${PHASE_TEXT[ph]}`);
    for (const x of xs) out.push(`### ${x.title} (${TIER_TEXT[x.tier]})\n${x.why}\n\n${x.how.map((h) => `- [ ] ${h}`).join("\n")}`);
  }
  out.push("---\n*From the free AI security field guide at dryruncyber.com/ai-security. Background, not legal advice. Vendor settings change; confirm against current vendor documentation.*");
  return out.join("\n\n");
}

export function planToText(a: Assessment, p: Plan): string {
  return planToMarkdown(a, p)
    .replace(/^#+ /gm, "")
    .replace(/\*\*/g, "")
    .replace(/- \[ \] /g, "[ ] ");
}

/* ------------------------------------------------------------------ hand-off to the policy builder and the handout */

export const ASSESS_KEY = "drc-ai-assessment-v1";

/** Policy-builder industries are a different set (adds EU, no "general"). */
export function policyIndustries(a: Assessment): ("healthcare" | "defense" | "finance" | "legal")[] {
  return a.industry === "general" ? [] : [a.industry];
}
export function approvedPolicyIds(a: Assessment): string[] {
  const p = buildPlan(a);
  const ok = p.calls.filter((c) => c.verdict === "approve" || c.verdict === "conditions").map((c) => toolById(c.id)?.policyId).filter((x): x is string => !!x);
  if (a.approved === "none" && usesMs(a)) ok.push("copilot");
  if (a.approved === "none" && usesGoogle(a)) ok.push("gemini");
  return [...new Set(ok)];
}
export function blockedNames(a: Assessment): string[] {
  return buildPlan(a)
    .calls.filter((c) => c.verdict === "block" || c.verdict === "replace")
    .map((c) => c.name);
}

export function safeParse(json: string | null): Assessment | null {
  if (!json) return null;
  try {
    const x = JSON.parse(json) as Partial<Assessment>;
    if (!x || typeof x !== "object") return null;
    return {
      ...DEFAULT_ASSESSMENT,
      ...x,
      tools: Array.isArray(x.tools) ? x.tools.filter((id) => typeof id === "string" && !!toolById(id)) : DEFAULT_ASSESSMENT.tools,
      tooling: { ...DEFAULT_ASSESSMENT.tooling, ...(x.tooling ?? {}) },
    };
  } catch {
    return null;
  }
}

export const ALL_TOOL_IDS = TOOLS.map((t) => t.id);
