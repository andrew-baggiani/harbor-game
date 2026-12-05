// "Someone pasted client data into an AI tool": the incident runbook. Steps cite sources in sources.ts.
// Plain data so the page, the printout and the Markdown export all read from one place.

export type RStep = { id: string; text: string; detail?: string; src?: string[] };
export type Stage = { id: string; when: string; title: string; goal: string; steps: RStep[] };

export const STAGES: Stage[] = [
  {
    id: "contain",
    when: "First hour",
    title: "Contain and get the facts",
    goal: "Keep the person talking and stop the data from spreading further.",
    steps: [
      { id: "thank", text: "Thank the person for reporting. Say clearly that a good-faith report won't be held against them.", detail: "People who get punished for reporting stop reporting. The next one you never hear about." },
      { id: "facts", text: "Write down the facts in the incident log below: who, which tool, which account, when, what kind of data, and how it got in.", detail: "Describe the data (for example “a spreadsheet with 40 patient names and dates of birth”). Don't paste it again anywhere, including into this page." },
      { id: "account", text: "Find out which account: a personal account, a free plan, or the company's business workspace.", detail: "This decides almost everything that follows: business plans run under the client's contract; personal accounts run under the vendor's consumer terms." },
      { id: "shared", text: "Check whether it went further: a share link, a shared project or custom assistant, a team space, or a connected app." },
      { id: "secrets", text: "If passwords, API keys or tokens were in it, rotate them now. Don't wait for the rest of the assessment." },
    ],
  },
  {
    id: "remove",
    when: "First hour",
    title: "Remove what you can, and know what you can't",
    goal: "Delete the copies you control, and record what the vendor's terms say happens to the rest.",
    steps: [
      { id: "delete", text: "Have the person delete the conversation and any uploaded files, and delete any share links. Screenshot the deletion for the record." },
      { id: "memory", text: "Clear anything the tool saved about them from the conversation, such as memory or saved instructions, if the tool has that feature." },
      { id: "optout", text: "On a personal account, turn off model training now. Check the tool's entry in the directory for the exact setting.", detail: "Opting out generally covers future data. Perplexity, for example, says its opt-out applies only to data collected after the change.", src: ["pplx-data"] },
      {
        id: "retention",
        text: "Record what the vendor keeps after deletion.",
        detail:
          "Examples from vendor docs: OpenAI says deleted conversations on Business and Enterprise are removed within 30 days unless it's legally required to keep them. Google says Gemini chats reviewed by humans are kept for up to three years even if deleted. DeepSeek takes training opt-out requests by email.",
        src: ["oai-enterprise-privacy", "gem-consumer", "deepseek-pp"],
      },
      { id: "revoke", text: "If it came in through a “connect your account” grant (a notetaker, extension or agent), revoke the app's access and sign the user out of its sessions.", detail: "Entra: Enterprise apps; Google Workspace: Security > API controls. Then tighten consent so it can't be re-granted without an admin.", src: ["ms-consent", "g-api-controls"] },
      { id: "logs", text: "If it happened in a business workspace, pull the admin record: audit logs, the Compliance API or Purview's AI activity.", src: ["claude-ent-plan", "ms-purview-ai"] },
    ],
  },
  {
    id: "assess",
    when: "Same day",
    title: "Decide how serious it is",
    goal: "Classify the data and check which rules apply. Bring in counsel early when regulated data is involved.",
    steps: [
      { id: "class", text: "Classify the data using the client's policy levels: public, internal, confidential, regulated." },
      { id: "terms", text: "Note which terms covered it: the client's business agreement (vendor as processor, no training) or the vendor's consumer terms." },
      { id: "regs", text: "If regulated data was involved, work through the matching checks below with the client and their counsel. These are background for IT providers, not legal advice." },
      { id: "decide", text: "Record the decision and who made it: no further action, internal follow-up, or counsel engaged for notification." },
    ],
  },
  {
    id: "notify",
    when: "Within 24 hours",
    title: "Tell the right people",
    goal: "The client decides on notifications; the MSP makes sure nobody is missing information.",
    steps: [
      { id: "owner", text: "Brief the client's owner or executive sponsor in writing, with the facts and what's been done." },
      { id: "counsel", text: "If regulated or contract-protected data was involved, the client involves their counsel before anyone contacts regulators or affected people." },
      { id: "insurer", text: "Check the client's cyber insurance notice requirements; many policies set their own deadlines. Check the policy wording." },
      { id: "vendor", text: "If the client wants the vendor to delete data beyond the user's own deletion, contact the vendor's privacy team in writing and keep the reply." },
    ],
  },
  {
    id: "fix",
    when: "Within a week",
    title: "Fix why it happened",
    goal: "Most of these happen because the approved tool didn't exist, didn't work, or nobody knew about it.",
    steps: [
      { id: "why", text: "Ask why the person used that tool. Was there an approved one that could do the job, and did they know?" },
      { id: "approve", text: "If there wasn't, approve one on a business plan. If there was, fix whatever pushed them away from it." },
      { id: "block", text: "Block or restrict the tool if it's on the client's blocked list, using the directory entry's admin controls." },
      { id: "refresh", text: "Give the team a short, blame-free refresher, and update the staff handout if the rules changed." },
    ],
  },
  {
    id: "close",
    when: "Close out",
    title: "Record and close",
    goal: "A complete record is the client's evidence that the program works.",
    steps: [
      { id: "log", text: "Export the incident log below and file it with the client's security records." },
      { id: "review", text: "Add the lesson to the next quarterly AI policy review." },
    ],
  },
];

export type RegKey = "hipaa" | "glba" | "cui" | "legal" | "state";
export const REG_NOTES: { id: RegKey; label: string; text: string; src: string[] }[] = [
  {
    id: "hipaa",
    label: "Patient health information (HIPAA)",
    text: "HHS presumes an impermissible use or disclosure of PHI is a breach unless a risk assessment shows a low probability that it was compromised. The assessment looks at least at: the nature and extent of the PHI, who received it, whether it was actually acquired or viewed, and how far the risk was mitigated. Individual notices are due without unreasonable delay and no later than 60 days after discovery. A tool covered by a signed BAA changes the picture; a personal account doesn't have one.",
    src: ["hhs-breach", "hhs-cloud"],
  },
  {
    id: "glba",
    label: "Customer financial information (FTC Safeguards Rule)",
    text: "Non-bank financial institutions covered by the FTC Safeguards Rule must notify the FTC as soon as possible, and no later than 30 days after discovery, of an event involving unencrypted information of at least 500 consumers.",
    src: ["ftc-safeguards"],
  },
  {
    id: "cui",
    label: "Covered defense information or CUI (DFARS 7012)",
    text: "Contractors under DFARS 252.204-7012 must rapidly report cyber incidents to DoD at dibnet.dod.mil, which the clause defines as within 72 hours of discovery. Whether a given paste counts is a call for the client's compliance lead and counsel.",
    src: ["dfars-7012"],
  },
  {
    id: "legal",
    label: "Client confidences at a law firm",
    text: "ABA Formal Opinion 512 says lawyers must understand how a generative AI tool uses data and recommends informed client consent before using client confidences in one. The firm's ethics counsel decides what this incident means for the client relationship.",
    src: ["aba-512"],
  },
  {
    id: "state",
    label: "Personal information of residents (state breach laws)",
    text: "State breach-notification laws vary in what counts as personal information and in their deadlines. The client's counsel decides whether any apply.",
    src: [],
  },
];

export type Log = { who: string; tool: string; account: string; when: string; data: string; how: string; shared: string; actions: string; decision: string; notes: string };
export const EMPTY_LOG: Log = { who: "", tool: "", account: "", when: "", data: "", how: "", shared: "", actions: "", decision: "", notes: "" };
export const LOG_LABEL: Record<keyof Log, string> = {
  who: "Reported by",
  tool: "AI tool",
  account: "Account (personal, free, business workspace)",
  when: "When it happened and when it was reported",
  data: "What kind of data (describe it, don't paste it)",
  how: "How it got in (typed, pasted, uploaded, connected app, meeting)",
  shared: "Shared further? (links, projects, team spaces)",
  actions: "Actions taken",
  decision: "Decision and who made it",
  notes: "Notes",
};

export function runbookMarkdown(log: Log, done: Record<string, boolean>, regs: RegKey[], client: string): string {
  const out: string[] = [`# AI data exposure incident${client.trim() ? `: ${client.trim()}` : ""}`];
  out.push("## Incident log");
  out.push((Object.keys(LOG_LABEL) as (keyof Log)[]).map((k) => `**${LOG_LABEL[k]}:** ${log[k].trim() || "—"}`).join("  \n"));
  for (const s of STAGES) {
    out.push(`## ${s.when}: ${s.title}`);
    out.push(s.steps.map((x) => `- [${done[`${s.id}.${x.id}`] ? "x" : " "}] ${x.text}`).join("\n"));
  }
  const notes = REG_NOTES.filter((r) => regs.includes(r.id));
  if (notes.length) out.push(`## Regulated data checks\n${notes.map((r) => `- **${r.label}.** ${r.text}`).join("\n")}`);
  out.push("---\n*From the AI incident runbook at dryruncyber.com/ai-security/incident. Background for IT providers, not legal advice.*");
  return out.join("\n\n");
}
