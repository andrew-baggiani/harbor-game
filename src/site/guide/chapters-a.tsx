// AI security field manual, chapters 1–7. Every vendor claim carries a <Cite> to an official source in sources.ts.
import { useState, type ReactNode } from "react";
import { Arrow, btn } from "@/portal/ui";
import { Callout, Chapter, Checklist, Cite, H3, Path, Table } from "@/site/guide/ui";
import { FlagMark, RiskBadge, Seg, TierChip } from "@/site/guide/kit";
import { TOOLS, type Tool } from "@/site/guide/tools";
import type { Tier } from "@/site/guide/assessment";

/** Old anchors from the first edition, kept so existing links still land somewhere sensible. */
export const Anchor = ({ id }: { id: string }) => <span id={id} className="block scroll-mt-28" aria-hidden="true" />;

const DirLink = ({ id, children }: { id: string; children: ReactNode }) => <a href={`/ai-security/tools#${id}`}>{children}</a>;

/* =================================================================== 1 */

export function WhyNow() {
  return (
    <Chapter
      id="why-now"
      n={1}
      title="Why this is your problem now"
      lede="Your clients already use AI. The only question is whether it runs through accounts you manage, or through personal logins that nobody can see, audit or switch off."
    >
      <p>
        Every MSP gets some version of the same ticket: <em>“Can we turn on Copilot?”</em> or <em>“Is it OK if I use ChatGPT for this?”</em> Behind it is a
        messier reality. Staff paste client emails, contracts, spreadsheets and patient notes into whichever assistant is open in the next tab, often on a
        free personal account. That data leaves the tenant you're paid to protect, under terms your client never signed.
      </p>
      <p>
        And you can't pick the tool. It's the AI button in WhatsApp, the notetaker a sales rep invited, the browser extension, the keyboard on a personal
        phone, the coding agent a contractor runs. So this guide doesn't start with “which AI should we buy”. It starts with what an MSP can actually
        control when the tool isn't yours to choose.
      </p>
      <ul>
        <li>
          <strong>Personal accounts play by consumer rules.</strong> ChatGPT trains on conversations unless the user turns it off
          <Cite ids="oai-data-controls" />; Gemini has human reviewers read a subset of chats and keeps those for up to three years
          <Cite ids="gem-consumer" />; DeepSeek stores personal data in China.
          <Cite ids="deepseek-pp" />
        </li>
        <li>
          <strong>AI is inside the tools you already manage.</strong> Copilot can surface anything a user can already reach in Microsoft 365
          <Cite ids="ms-security-copilot" />, and in HubSpot the setting that lets the vendor train on the account's customer data is on by default.
          <Cite ids="hubspot-ai" />
        </li>
        <li>
          <strong>AI is also aimed at your clients.</strong> Cloned voices and deepfake video calls ask for payments; the FBI says AI-generated content is
          often hard to identify.
          <Cite ids="ic3-voice" />
        </li>
      </ul>
      <Callout tone="note" title="The opportunity">
        <p>
          Most small businesses will never configure this themselves, and almost nobody is walking MSPs through it. An MSP that shows up with an
          assessment, a policy, configured consoles and training is solving the problem the owner is worried about but can't name. That's a project, a
          recurring service and a reason to talk to every client this quarter.
        </p>
      </Callout>
    </Chapter>
  );
}

/* =================================================================== 2 the control stack */

type Item = { t: Tier; text: ReactNode };
type Layer = { id: string; name: string; what: string; items: Item[] };

const LAYERS: Layer[] = [
  {
    id: "policy",
    name: "Policy and the approved list",
    what: "What's allowed, with which data, in which tools. Everything else enforces this.",
    items: [
      { t: "basic", text: <>An acceptable use policy that names approved <em>and</em> blocked tools, with signed acknowledgments. The <a href="/ai-security/policy-builder">policy builder</a> does it in minutes.</> },
      { t: "basic", text: <>One approved assistant on a business plan, so staff have somewhere to go. On Microsoft 365, Copilot Chat on the work account runs under Microsoft's DPA.<Cite ids="ms-edp" /></> },
      { t: "standard", text: <>Per-tool data limits: which tools may hold confidential or regulated data, tied to the BAA or contract that covers it.</> },
    ],
  },
  {
    id: "identity",
    name: "Identity, accounts and consent",
    what: "Work AI on managed accounts, and nobody grants an AI app access to mail or files on their own.",
    items: [
      { t: "basic", text: <>Restrict user consent to verified publishers and low-impact permissions, or turn it off and use the admin consent workflow: <Path>Entra admin center &gt; Enterprise apps &gt; Consent and permissions &gt; User consent settings</Path>.<Cite ids="ms-consent" /></> },
      { t: "basic", text: <>Google Workspace: set unconfigured third-party apps to block or sign-in only under <Path>Security &gt; Access and data control &gt; API controls</Path>.<Cite ids="g-api-controls" /></> },
      { t: "basic", text: <>SSO on the approved tool. ChatGPT Business supports SAML once a domain is verified<Cite ids="oai-sso-business" />; Claude Team includes SSO and domain capture.<Cite ids="claude-team" /></> },
      { t: "standard", text: <>Tenant restrictions v2 can block personal Microsoft account sign-ins to Copilot on managed devices and networks (Entra ID P1 or P2).<Cite ids="ms-trv2" /></> },
      { t: "advanced", text: <>Workspace-pinning headers through a TLS-inspecting proxy: ChatGPT-Allowed-Workspace-Id for ChatGPT Enterprise<Cite ids="oai-network" /> and anthropic-allowed-org-ids for Claude Enterprise.<Cite ids="claude-tenant" /> Personal accounts stop working on the corporate network.</> },
    ],
  },
  {
    id: "settings",
    name: "Admin settings in each app",
    what: "Every platform has switches for training, retention, web search, connectors and bots. Most are set to the vendor's preference until you change them.",
    items: [
      { t: "basic", text: <>Teams: detected external bots wait in the lobby by default; you can block them under <Path>Meetings &gt; Meeting policies &gt; Meeting join &amp; lobby</Path>.<Cite ids="teams-bots" /></> },
      { t: "basic", text: <>Copilot web search is on if you don't configure it.<Cite ids="ms-websearch" /> HubSpot's AI Model Training is on by default.<Cite ids="hubspot-ai" /> Gemini app history keeps 18 months by default.<Cite ids="gem-app" /></> },
      { t: "basic", text: <>The <a href="/ai-security/tools">tool directory</a> lists the switch and its path for each tool.</> },
    ],
  },
  {
    id: "data",
    name: "Data: oversharing and DLP",
    what: "Fix what the assistant can read, and catch what people paste.",
    items: [
      { t: "basic", text: <>Fix SharePoint, OneDrive and Drive oversharing before Copilot or Gemini goes out broadly.<Cite ids="ms-security-copilot" /></> },
      { t: "advanced", text: <>Purview endpoint DLP: audit, warn or block pasting sensitive data into a group of AI sites.<Cite ids="ms-dlp-paste" /> DSPM for AI shows AI activity that touched sensitive data.<Cite ids="ms-purview-ai" /></> },
    ],
  },
  {
    id: "browser",
    name: "Browser and endpoint",
    what: "Most AI use happens in a tab, an extension or an app on the device.",
    items: [
      { t: "standard", text: <>Default-deny extensions with Chrome's ExtensionSettings policy and allow a short list.<Cite ids="chrome-ext" /></> },
      { t: "standard", text: <>Decide Gemini in Chrome (GeminiSettings)<Cite ids="chrome-gemini" /> and Copilot page access in Edge (EdgeEntraCopilotPageContext).<Cite ids="edge-pagecontext" /></> },
      { t: "standard", text: <>MDM for phones: Apple moved Apple Intelligence controls to declarative configurations<Cite ids="apple-dep" />; Google says to block the Gemini mobile app through device management.<Cite ids="gem-app" /></> },
    ],
  },
  {
    id: "network",
    name: "Network and discovery",
    what: "See the shadow AI, then block what failed review.",
    items: [
      { t: "standard", text: <>DNS filtering by category: in Cloudflare Gateway it's Technology &gt; Artificial Intelligence.<Cite ids="cf-categories" /> Report for a week before you block.</> },
      { t: "standard", text: <>Defender for Cloud Apps: filter discovered apps to Generative AI and tag the unapproved ones Unsanctioned; devices onboarded to Defender for Endpoint block them.<Cite ids="ms-genai-apps" /></> },
      { t: "advanced", text: <>Dedicated AI security tools for in-prompt redaction and multi-tenant views (chapter 10).</> },
    ],
  },
  {
    id: "people",
    name: "People and response",
    what: "The layer that goes home with them, onto the personal phone.",
    items: [
      { t: "basic", text: <>Training that practices the decisions, a <a href="/ai-security/handout">one-page staff handout</a>, and a call-back rule for payments.</> },
      { t: "basic", text: <>An <a href="/ai-security/incident">incident runbook</a> for “I pasted client data into the wrong tool”, with blame-free reporting.</> },
    ],
  },
];

const TIER_ORDER: Tier[] = ["basic", "standard", "advanced"];

export function ControlStack() {
  const [upTo, setUpTo] = useState<Tier>("advanced");
  const max = TIER_ORDER.indexOf(upTo);
  return (
    <Chapter
      id="control"
      n={2}
      title="What you control when you can't pick the tool"
      lede="No single product secures AI use. You stack seven layers, each with something every client can do today and more for clients with better tooling."
    >
      <Anchor id="model" />
      <Anchor id="policy" />
      <p>
        Tier each control by what it needs. <strong>Basic</strong> works for any client with the admin consoles they already have.{" "}
        <strong>Standard</strong> needs common MSP tooling: Entra ID P1, Defender, MDM, DNS filtering, managed browsers. <strong>Advanced</strong> needs
        E5-class licensing, a TLS-inspecting proxy, or dedicated AI security tools.
      </p>
      <div className="not-prose my-8">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[15px] text-site-mist">Show controls for a client with:</span>
          <Seg<Tier>
            label="Tier"
            value={upTo}
            onChange={setUpTo}
            options={[
              ["basic", "Basic only"],
              ["standard", "Up to Standard"],
              ["advanced", "Everything"],
            ]}
          />
        </div>
        <ol className="mt-6 space-y-3">
          {LAYERS.map((l, i) => {
            const items = l.items.filter((x) => TIER_ORDER.indexOf(x.t) <= max);
            return (
              <li key={l.id} id={`layer-${l.id}`} className="stack-layer fm-cover grid gap-4 p-5 sm:grid-cols-[12.5rem_minmax(0,1fr)] sm:p-6">
                <div>
                  <span className="fm-num text-[40px]" aria-hidden="true">
                    {i + 1}
                  </span>
                  <p className="mt-1 text-[17px] font-bold leading-snug text-site-paper">{l.name}</p>
                  <p className="mt-1 text-[14px] leading-snug text-site-mist">{l.what}</p>
                </div>
                <ul className="space-y-3">
                  {items.length ? (
                    items.map((x, k) => (
                      <li key={k} className="flex flex-col gap-1.5 text-[15.5px] leading-relaxed text-site-paper/90 sm:flex-row sm:gap-3">
                        <span className="sm:w-[7.2rem] sm:shrink-0 sm:pt-0.5">
                          <TierChip tier={x.t} />
                        </span>
                        <span className="min-w-0">{x.text}</span>
                      </li>
                    ))
                  ) : (
                    <li className="text-[15px] text-site-dim">Nothing at this tier. Raise the tier to see options.</li>
                  )}
                </ul>
              </li>
            );
          })}
        </ol>
      </div>
      <p>
        The order matters. A DLP rule doesn't help if staff use a personal account it never sees. Admin settings don't help if nobody agreed what the
        business allows. Training doesn't stick if the approved tool is worse than the free one. Work top to bottom, and expect to go round again: the
        consoles change every month.
      </p>
      <Callout tone="do" title="Get the tiered plan for one client">
        <p>
          The <a href="/ai-security/assessment">client risk assessment</a> asks ten questions, including what tooling the client already has, and turns
          this stack into a prioritized plan with the tool decisions to carry into their policy.
        </p>
      </Callout>
      <H3 id="your-house">Start with your own house</H3>
      <p>
        An MSP holds the keys to dozens of tenants, so your technicians' AI use is the highest-risk use in the room: error logs with tenant IDs and keys,
        tickets with client staff names, firewall configs pasted in “just to summarize”. Fix it at home first, and the client conversation becomes “here's
        exactly what we did for ourselves.”
      </p>
      <p>
        Don't manage AI settings from a Global Administrator account. Microsoft's guidance is that AI Administrator, Agent ID Administrator and Security
        Administrator together cover AI management without Global Administrator.
        <Cite ids="ms-ai-role" /> Through GDAP, use Microsoft's least-privileged-role-by-task list.
        <Cite ids="ms-gdap-tasks" />
      </p>
      <Checklist
        title="Your own house"
        items={[
          { id: "h-policy", text: "Adopt an AI usage policy for your own staff (the builder has a “My MSP” template)." },
          { id: "h-accounts", text: "Move technicians onto one managed AI workspace with SSO; ban personal accounts for client work." },
          { id: "h-redact", text: "Write a redaction rule for tickets and logs: no tenant IDs, keys, client names or IPs in prompts." },
          { id: "h-tools", text: "List the AI features inside your own PSA, RMM and documentation tools, and what data each sends out." },
          { id: "h-roles", text: "Use AI Administrator (not Global Administrator) through GDAP for client AI work." },
        ]}
      />
    </Chapter>
  );
}

/* =================================================================== 3 landscape */

function ToolRows({ tools, cols }: { tools: Tool[]; cols: ("trains" | "optout" | "business" | "baa" | "switch")[] }) {
  const head: Record<(typeof cols)[number], string> = { trains: "Trains by default?", optout: "Turn it off", business: "Business tier", baa: "BAA", switch: "Where the admin switch is" };
  return (
    <Table
      head={["Tool", ...cols.map((c) => head[c])]}
      rows={tools.map((t) => [
        <span key="n" className="flex flex-col gap-1.5">
          <a href={`/ai-security/tools#${t.id}`} className="text-site-paper underline decoration-white/20 underline-offset-4 hover:decoration-site-violet-hi">
            {t.name}
          </a>
          <RiskBadge risk={t.risk} size="sm" />
        </span>,
        ...cols.map((c) => {
          if (c === "trains") return <FlagMark key={c} value={t.trains} good="no" />;
          if (c === "business") return <FlagMark key={c} value={t.business} good="yes" />;
          if (c === "baa") return <FlagMark key={c} value={t.baa} good="yes" />;
          if (c === "optout")
            return t.optOut ? (
              <span key={c} className="text-[14px]">
                {t.optOut.text}
                {t.optOut.path ? <span className="mt-1 block text-site-mist">{t.optOut.path}</span> : null}
                {t.optOut.src ? <Cite ids={t.optOut.src} /> : null}
              </span>
            ) : (
              <span key={c} className="text-[14px] text-site-dim">
                Not applicable
              </span>
            );
          const a = t.admin.find((x) => x.path) ?? t.admin[0];
          return (
            <span key={c} className="text-[14px]">
              {a?.path ?? a?.text ?? "Check current terms"}
              {a?.src ? <Cite ids={a.src} /> : null}
            </span>
          );
        }),
      ])}
    />
  );
}

export function Landscape() {
  const chat = TOOLS.filter((t) => t.category === "chat");
  return (
    <Chapter
      id="landscape"
      n={3}
      title="The assistants, and what they do with data"
      lede="The same brand can be safe or risky depending on one thing: which account the person signed in with."
    >
      <p>
        Every major assistant has a consumer version and a business version, and the terms are different. Business plans generally keep data out of
        training and give an admin console; personal plans often train by default and answer only to the individual. Your first job is to get each
        client onto the business version of whatever they use, and to switch training off on the personal accounts that will linger.
      </p>
      <ToolRows tools={chat} cols={["trains", "optout", "business", "baa"]} />
      <p>
        Tap any row for the full entry: what the business tier changes, the admin controls, a safe-settings checklist and the vendor's own pages. The{" "}
        <a href="/ai-security/tools">directory</a> covers {TOOLS.length} tools and features across chat, built-in AI, meetings, browsers, devices,
        creative tools, coding and agents.
      </p>
      <Callout tone="gotcha" title="“Business” in the name isn't enough">
        <p>
          ChatGPT Business isn't on OpenAI's list of HIPAA-eligible products; that's ChatGPT for Healthcare, Enterprise with Regulated Workspace and the API
          with Modified Retention.
          <Cite ids="oai-hipaa" /> Claude Enterprise has no BAA coverage until the Primary Owner turns on the HIPAA-ready configuration.
          <Cite ids="claude-baa" /> Check the plan, not the brand.
        </p>
      </Callout>
      <H3>Foreign-hosted and unfamiliar apps</H3>
      <p>
        DeepSeek's privacy policy says it collects, processes and stores personal data in the People's Republic of China, and lists training its models
        as a purpose.
        <Cite ids="deepseek-pp" /> Apply the same three questions to every unfamiliar assistant: who operates it, where the data is stored, and whether it
        trains on inputs. If you can't answer all three from the vendor's own documents, no company data goes in. In the directory, those apps are marked{" "}
        <DirLink id="deepseek">high risk</DirLink> and the plan recommends blocking them.
      </p>
    </Chapter>
  );
}

/* =================================================================== 4 built-in */

export function BuiltIn() {
  const suite = TOOLS.filter((t) => ["m365-copilot", "gemini-workspace", "zoom-ai", "slack-ai", "notion-ai", "hubspot", "salesforce", "grammarly", "canva", "adobe"].includes(t.id));
  return (
    <Chapter
      id="built-in"
      n={4}
      title="AI already inside their apps"
      lede="The AI nobody installed: it arrived in an update to software the client already pays for. Some of it is on by default."
    >
      <p>
        These features run under the client's existing contract with that vendor, which is usually better than a personal chatbot. But “under contract”
        isn't the same as “configured”. Two examples from vendor docs: HubSpot's setting that lets it train its models on the account's customer data is
        on by default, and only a Super Admin can change it.
        <Cite ids="hubspot-ai" /> Gemini in Chrome is allowed by default on managed browsers unless you change the generative AI default, and Google's BAA
        doesn't cover it.
        <Cite ids="chrome-gemini,gem-privacy-hub" />
      </p>
      <ToolRows tools={suite} cols={["trains", "switch", "baa"]} />
      <Callout tone="do" title="A 20-minute review per client">
        <p>
          Open each app's admin console, find its AI settings, and write down three things: what's on, what data it can reach, and whether the vendor may
          train on it. That list goes into the policy, and the decisions go into the client's change log.
        </p>
      </Callout>
    </Chapter>
  );
}

/* =================================================================== 5 edges */

export function Edges() {
  return (
    <Chapter
      id="edges"
      n={5}
      title="Notetakers, browsers, phones, code and agents"
      lede="The AI that doesn't look like a chatbot. Each one has a different way in and a different switch."
    >
      <Anchor id="agents" />
      <H3 id="notetakers">AI notetakers: the bot that joins the call</H3>
      <p>
        One person connects a notetaker to their calendar, and from then on a bot joins their meetings and records everyone, including customers who
        never agreed to it. The fix has two parts: stop the grant, and control the meeting.
      </p>
      <ul>
        <li>
          In Teams, detected external bots wait in the lobby for approval by default; you can set <em>Block all detected bots</em> in the meeting policy.
          <Cite ids="teams-bots" />
        </li>
        <li>
          Restrict OAuth consent so a notetaker can't be granted calendar and mailbox access without an admin.
          <Cite ids="ms-consent,g-api-controls" />
        </li>
        <li>
          Approve one notetaker, ideally the one built into the platform. In Google Meet, Gemini note-taking is an admin setting per org unit.
          <Cite ids="meet-notes" />
        </li>
      </ul>
      <H3 id="browsers">AI browsers, sidebars and extensions</H3>
      <p>
        AI browsers put an agent inside a logged-in browser. Gartner advised organizations to block them for now, citing defaults that favor experience
        over security and the risk of indirect prompt injection.
        <Cite ids="gartner-browsers" /> OpenAI calls prompt injection an open challenge for agent security
        <Cite ids="oai-atlas-pi" />, says not to use Atlas with regulated, confidential or production data, and turns Atlas on by default for ChatGPT
        Business workspaces.
        <Cite ids="oai-atlas" /> Extensions are quieter and just as risky: default-deny them on managed browsers.
        <Cite ids="chrome-ext" />
      </p>
      <H3 id="phones">Phones and keyboards</H3>
      <p>
        AI in keyboards, OS assistants and the chat apps people already use sits outside every tenant you manage. On company devices, MDM handles it:
        Apple moved its Apple Intelligence and external intelligence controls to declarative configurations.
        <Cite ids="apple-dep" /> On personal devices, use app protection policies to keep work data in work apps, and make it part of training. There's no
        admin control specific to the Gemini mobile app; Google's answer is device management.
        <Cite ids="gem-app" />
      </p>
      <H3 id="code">Coding assistants and coding agents</H3>
      <p>
        Since April 24, 2026, GitHub Copilot Free, Pro and Pro+ interaction data is used for training unless the user opts out; Business and Enterprise
        aren't affected.
        <Cite ids="gh-training" /> Anyone writing code for clients, including your own techs, should be on a business seat. Coding agents go further: they
        run commands with the developer's access, so keep production credentials out of their environment and approve anything that touches client
        systems. OpenAI says its BAA doesn't apply to running the Codex local client on customer machines.
        <Cite ids="oai-hipaa" />
      </p>
      <H3 id="agents-access">Agents with account access</H3>
      <p>
        Autonomous agents now run on PCs with someone's mail, files and browser sessions. Microsoft's Agent 365 (generally available May 1, 2026) inventories
        agents, and Defender and Intune can discover local agents, starting with OpenClaw, with Intune able to block common ways it runs.
        <Cite ids="agent365-ga" /> Agent 365 is included in Microsoft 365 E7 or sold standalone.
        <Cite ids="agent365-ga" /> Whatever the platform, OWASP's mitigations for prompt injection are the rule: least privilege, and a person approves
        high-risk actions.
        <Cite ids="owasp-llm01" />
      </p>
      <H3 id="local">Local and open models</H3>
      <p>
        A model running on the device doesn't send prompts to a vendor by itself, which can make it the most private option. But there's no admin
        console, no audit log and no vendor contract, and the app wrapped around the model may still phone home. Treat model runners like any other
        software: an approved list, application control, and a check of what the app sends out.
      </p>
      <p className="not-prose mt-6">
        <a href="/ai-security/tools" className={`${btn.ghost} !py-2.5`}>
          See every entry in the directory <Arrow size={16} />
        </a>
      </p>
    </Chapter>
  );
}

/* =================================================================== 6 threats */

const THREATS: { name: string; looks: ReactNode; control: ReactNode }[] = [
  {
    name: "Deepfake voice and video for payment fraud",
    looks: (
      <>
        A call or video meeting with a convincing copy of the owner or CFO asking for an urgent payment. In 2024 an Arup employee joined a video call with
        deepfaked colleagues and transferred about US$25 million.
        <Cite ids="arup" /> FinCEN has warned financial institutions about deepfake schemes.
        <Cite ids="fincen-deepfake" />
      </>
    ),
    control: (
      <>
        Process, not detection: call back on a number already on file, two people approve new payees and bank changes, and agree a verification phrase.
        The FBI recommends verifying identity independently and using a secret word or phrase.
        <Cite ids="ic3-voice" />
      </>
    ),
  },
  {
    name: "AI-written phishing",
    looks: <>Messages with perfect grammar, the right tone and real context. The FBI notes AI-generated content is often hard to identify.<Cite ids="ic3-voice" /></>,
    control: <>Stop teaching “look for typos”. Teach the request: unusual urgency, a new payment path, a login link, a move to another channel. Keep MFA and the call-back rule.</>,
  },
  {
    name: "Prompt injection through documents, email and web pages",
    looks: (
      <>
        Hidden instructions inside content an assistant reads. OWASP calls it indirect prompt injection when it arrives from websites or files.
        <Cite ids="owasp-llm01" /> Researchers showed a single crafted email could get Microsoft 365 Copilot to leak data, since patched.
        <Cite ids="echoleak" />
      </>
    ),
    control: <>Least privilege and human approval for anything that sends, deletes, shares or pays.<Cite ids="owasp-llm01" /> No agent that both reads untrusted input and can send externally.</>,
  },
  {
    name: "Data leakage through uploads",
    looks: <>A spreadsheet or contract uploaded to a personal account, where it may be used for training, read by reviewers or kept for years. Google keeps human-reviewed Gemini chats for up to three years.<Cite ids="gem-consumer" /></>,
    control: <>An approved business tool people actually like, training switched off on personal accounts, DLP on paste and upload where licensed<Cite ids="ms-dlp-paste" />, and fast, blame-free reporting.</>,
  },
  {
    name: "Shadow AI",
    looks: <>Tools nobody approved, found only when something goes wrong.</>,
    control: <>Discovery first: Defender for Cloud Apps' Generative AI category<Cite ids="ms-genai-apps" /> or your DNS filter's AI category.<Cite ids="cf-categories" /> Then approve, restrict or block.</>,
  },
  {
    name: "“Connect your account” grants",
    looks: <>A notetaker, extension or agent asks for access to mail, files or calendar, and one click gives it standing access.</>,
    control: <>Restrict user consent<Cite ids="ms-consent" /> or third-party app access<Cite ids="g-api-controls" />, review existing grants, and route requests through the admin consent workflow.</>,
  },
  {
    name: "Fake candidates and insiders",
    looks: <>Deepfake video used in remote job interviews to get hired into roles with access.<Cite ids="fbi-deepfake-hire" /></>,
    control: <>Verify identity in person or through a trusted process before granting access, and watch new hires' access like any other privileged change.</>,
  },
];

export function Threats() {
  return (
    <Chapter id="threats" n={6} title="Threats that come from AI" lede="AI isn't only a data-handling question. It's also aimed at your clients. Each threat below has a control that doesn't depend on spotting the fake.">
      <div className="not-prose my-8 divide-y divide-white/[0.07] rounded-3xl ring-1 ring-inset ring-white/[0.08]">
        {THREATS.map((t, i) => (
          <section key={t.name} className="grid gap-4 p-5 sm:p-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-8">
            <div>
              <p className="flex items-baseline gap-3">
                <span className="num fm-gold text-[13px]">T{String(i + 1).padStart(2, "0")}</span>
                <span className="text-[18px] font-bold leading-snug text-site-paper">{t.name}</span>
              </p>
              <p className="mt-2 text-[15.5px] leading-relaxed text-site-paper/85">{t.looks}</p>
            </div>
            <div className="rounded-2xl bg-site-mint/[0.05] p-4 ring-1 ring-inset ring-site-mint/20">
              <p className="hud text-[12px] text-site-mint">The control</p>
              <p className="mt-1.5 text-[15.5px] leading-relaxed text-site-paper/90">{t.control}</p>
            </div>
          </section>
        ))}
      </div>
    </Chapter>
  );
}

/* =================================================================== 7 identity */

export function Identity() {
  return (
    <Chapter
      id="identity"
      n={7}
      title="Accounts, admin access and consent"
      lede="Most AI risk is an identity problem: the wrong account, an admin seat nobody owns, or a permission someone clicked through."
    >
      <Anchor id="access" />
      <H3>Get admin access the right way</H3>
      <p>
        The client owns the AI workspace and the billing relationship; you get a named, least-privilege admin seat, written into your agreement. On
        Microsoft 365 that's GDAP with task-based roles.
        <Cite ids="ms-gdap-tasks" /> Other AI platforms have no partner-delegation model, so the client's owner invites your named account and the MSA
        says what you may change and that you'll hand access back on exit.
      </p>
      <H3>Personal accounts on the work email</H3>
      <p>
        Verifying the client's domain in ChatGPT doesn't automatically pull staff out of their personal accounts; users with a matching email who aren't
        provisioned in the workspace can keep using personal ChatGPT.
        <Cite ids="oai-identity" /> Inviting them is what triggers migration of an existing personal account, so check who already has one first.
        <Cite ids="oai-onboard" /> On Claude, domain capture sends new sign-ups on the client's domain into the company organization.
        <Cite ids="claude-team" />
      </p>
      <H3>Stop the drift to personal accounts</H3>
      <Table
        head={["Platform", "Control", "Needs"]}
        rows={[
          [
            "Microsoft Copilot",
            <>
              Tenant restrictions v2: a policy for the Microsoft accounts tenant blocking the Copilot app IDs, enforced by Global Secure Access, a proxy
              header or a Windows policy. The mobile app ID is shared with Office and OneDrive.
              <Cite ids="ms-trv2" />
            </>,
            <>Entra ID P1 or P2<Cite ids="ms-trv2" /></>,
          ],
          ["ChatGPT", <>Proxy adds ChatGPT-Allowed-Workspace-Id on chatgpt.com; other workspaces, including personal, are blocked.<Cite ids="oai-network" /></>, <>ChatGPT Enterprise, TLS inspection<Cite ids="oai-network" /></>],
          ["Claude", <>Proxy adds anthropic-allowed-org-ids on Claude and API domains; unlisted organizations get a 403.<Cite ids="claude-tenant" /></>, <>Enterprise or Console orgs, TLS inspection<Cite ids="claude-tenant" /></>],
          ["Everything else", "DNS or web filtering by category, plus policy and training.", "DNS filter"],
        ]}
      />
      <H3>OAuth consent: the side door</H3>
      <p>
        By default, Entra lets all users consent to applications for permissions that don't need an admin. Microsoft recommends allowing user consent only
        for apps from verified publishers, and the admin consent workflow lets people request the rest.
        <Cite ids="ms-consent" /> In Google Workspace, API controls can block unconfigured third-party apps or limit them to sign-in only.
        <Cite ids="g-api-controls" />
      </p>
      <Checklist
        title="Identity and consent"
        items={[
          { id: "i-consent", text: "Restrict user consent and turn on the admin consent workflow (or the Google equivalent)." },
          { id: "i-review", text: "Review existing app grants and remove AI apps nobody approved." },
          { id: "i-sso", text: "SSO on every approved AI tool, with MFA from the client's identity provider." },
          { id: "i-msa", text: "Where licensed, block personal Microsoft accounts in Copilot with tenant restrictions v2." },
          { id: "i-owner", text: "Client-owned AI workspaces, with your named admin seat written into the agreement." },
        ]}
      />
    </Chapter>
  );
}
