// AI security field manual, chapters 8–14.
import { Arrow, btn } from "@/portal/ui";
import { Callout, Chapter, Checklist, Cite, H3, Path, Step, Steps, Table, Tabs } from "@/site/guide/ui";
import { FlagMark } from "@/site/guide/kit";
import { Anchor } from "@/site/guide/chapters-a";
import { TOOLS } from "@/site/guide/tools";
import { STAGES } from "@/site/guide/runbook";

/* =================================================================== 8 platform playbooks */

export function Platforms() {
  return (
    <Chapter id="platforms" n={8} title="Platform playbooks" lede="What to switch on first in each admin console, in order. Pick the platform your client uses.">
      <p>
        One rule applies everywhere: <strong>the consumer and entry tiers aren't the business product.</strong> Data terms, admin controls, audit logs and
        BAAs live on business and enterprise plans, so the first job is getting the client onto the right tier.
      </p>
      <Tabs
        tabs={[
          { id: "copilot", label: "Microsoft Copilot", body: <CopilotPlaybook /> },
          { id: "chatgpt", label: "ChatGPT", body: <ChatGptPlaybook /> },
          { id: "claude", label: "Claude", body: <ClaudePlaybook /> },
          { id: "gemini", label: "Gemini", body: <GeminiPlaybook /> },
          { id: "grok", label: "Grok", body: <GrokPlaybook /> },
        ]}
      />
    </Chapter>
  );
}

function CopilotPlaybook() {
  return (
    <div className="prose-guide">
      <p>
        <strong>The account decides the terms.</strong> Copilot and Copilot Chat used by organizations are covered by Microsoft's DPA and Product Terms,
        and prompts, responses and Graph data aren't used to train foundation models.
        <Cite ids="ms-edp" /> A personal Microsoft account gets the consumer app, with its own training settings.
        <Cite ids="ms-copilot-privacy" />
      </p>
      <Steps>
        <Step>
          <strong>Fix oversharing first.</strong> Copilot answers from whatever each user can already reach, so review SharePoint and OneDrive access,
          restrict or exclude high-risk sites, and run site access reviews before licensing.
          <Cite ids="ms-security-copilot" />
        </Step>
        <Step>
          <strong>Decide on web search.</strong> The <em>Allow web search in Copilot</em> policy lives in the Cloud Policy service; unconfigured means on.
          <Cite ids="ms-websearch" /> Web queries sent to Bing aren't covered by the DPA or BAA.
          <Cite ids="ms-edp" />
        </Step>
        <Step>
          <strong>Turn on Purview for AI.</strong> DSPM for AI shows AI interactions that touched sensitive data, and DLP can restrict what Copilot
          processes.
          <Cite ids="ms-purview-ai" />
        </Step>
        <Step>
          <strong>Govern agents.</strong> Agent 365 is the inventory and control plane for agents, including local ones discovered through Defender and
          Intune.
          <Cite ids="agent365-ga" />
        </Step>
        <Step>
          <strong>Use the right role.</strong> AI Administrator, not Global Administrator, for day-to-day settings.
          <Cite ids="ms-ai-role" />
        </Step>
      </Steps>
      <Callout tone="note" title="Copilot Chat is already there">
        <p>
          Copilot Chat on a work account runs under enterprise data protection.
          <Cite ids="ms-edp" /> For unlicensed staff it's usually the best approved assistant to point at, instead of a consumer chatbot.
        </p>
      </Callout>
    </div>
  );
}

function ChatGptPlaybook() {
  return (
    <div className="prose-guide">
      <p>
        <strong>Business vs Enterprise decides a lot.</strong> Business supports SAML or OIDC SSO once a domain is verified, but has no SCIM; provisioning
        is manual.
        <Cite ids="oai-sso-business" /> Neither trains on workspace data by default.
        <Cite ids="oai-enterprise-privacy" /> Only specific offerings are HIPAA-eligible.
        <Cite ids="oai-hipaa" />
      </p>
      <Steps>
        <Step>
          <strong>Verify the domain and turn on SSO.</strong> SSO setup is disabled until at least one domain is verified.
          <Cite ids="oai-sso-business" />
        </Step>
        <Step>
          <strong>Sort out existing personal accounts before inviting.</strong> Invite a small test group first.
          <Cite ids="oai-onboard" />
        </Step>
        <Step>
          <strong>Decide on Atlas and agent mode.</strong> Atlas is on by default for Business workspaces; one toggle controls agent mode in both
          ChatGPT and Atlas.
          <Cite ids="oai-atlas" />
        </Step>
        <Step>
          <strong>Enterprise: logging and network pinning.</strong> Wire the Compliance API into the SIEM
          <Cite ids="oai-quickstart" />, and add the workspace header on the proxy so personal workspaces are blocked.
          <Cite ids="oai-network" />
        </Step>
      </Steps>
    </div>
  );
}

function ClaudePlaybook() {
  return (
    <div className="prose-guide">
      <p>
        <strong>Team covers the basics.</strong> SSO, domain capture, just-in-time provisioning and role-based permissions.
        <Cite ids="claude-team" /> Enterprise adds SCIM, audit logs, a Compliance API and custom data retention.
        <Cite ids="claude-ent-plan" /> The 2025 consumer training change doesn't apply to either.
        <Cite ids="anthropic-consumer" />
      </p>
      <Steps>
        <Step>
          <strong>SSO and domain capture</strong>, so new sign-ups on the client's domain land in the company organization.
          <Cite ids="claude-team" />
        </Step>
        <Step>
          <strong>Enterprise: retention and audit.</strong> Set custom retention and export audit logs or use the Compliance API.
          <Cite ids="claude-ent-plan" />
        </Step>
        <Step>
          <strong>Enterprise: pin the network.</strong> The anthropic-allowed-org-ids header blocks personal accounts and other organizations.
          <Cite ids="claude-tenant" />
        </Step>
        <Step>
          <strong>Healthcare:</strong> the Primary Owner turns on HIPAA under <Path>Data and privacy</Path> and accepts the BAA. Cowork in the cloud, beta
          features and data sent to external connectors aren't covered.
          <Cite ids="claude-baa" />
        </Step>
      </Steps>
    </div>
  );
}

function GeminiPlaybook() {
  return (
    <div className="prose-guide">
      <p>
        On Workspace, customer data isn't used to train models without permission, and content isn't human reviewed.
        <Cite ids="gem-privacy-hub" /> Like Copilot, Gemini reaches what the user can already open, so Drive sharing comes first.
      </p>
      <Steps>
        <Step>
          <strong>Turn the Gemini app on for work accounts</strong> under <Path>Generative AI &gt; Gemini app &gt; Service status</Path>. It needs the
          Gemini Settings administrator privilege.
          <Cite ids="gem-app" />
        </Step>
        <Step>
          <strong>Decide per service.</strong> Gemini can be on or off for individual Workspace services.
          <Cite ids="gem-features" />
        </Step>
        <Step>
          <strong>Limit Workspace Intelligence sources</strong> that feed Gemini's background knowledge of the organization.
          <Cite ids="gem-wsi" />
        </Step>
        <Step>
          <strong>Set history.</strong> Off, or auto-delete after 3, 18 or 36 months; 18 is the default.
          <Cite ids="gem-app" />
        </Step>
        <Step>
          <strong>Healthcare:</strong> Gemini can support HIPAA workloads under Google's BAA; Gemini Notebook and Gemini in Chrome aren't covered.
          <Cite ids="gem-privacy-hub" />
        </Step>
      </Steps>
      <Callout tone="gotcha">
        <p>
          There's no admin control specific to the Gemini mobile app. Google's answer is to block it through device management.
          <Cite ids="gem-app" />
        </p>
      </Callout>
    </div>
  );
}

function GrokPlaybook() {
  return (
    <div className="prose-guide">
      <p>
        xAI launched Grok Business and Enterprise on December 30, 2025, and says it doesn't train on business data. Admins manage users, access and usage
        in the xAI console; Enterprise adds custom SSO, SCIM and an optional Vault with customer-managed keys.
        <Cite ids="grok-business" />
      </p>
      <Steps>
        <Step>Put the team on a client-owned admin account in the xAI console.<Cite ids="grok-business" /></Step>
        <Step>On Enterprise, connect SSO and SCIM.<Cite ids="grok-business" /></Step>
        <Step>
          For anyone still on a personal account: turn off <em>Improve the model</em> (app: <Path>Settings &gt; Data Controls</Path>; grok.com:{" "}
          <Path>Settings &gt; Data</Path>).
          <Cite ids="xai-faq" />
        </Step>
      </Steps>
      <Callout tone="gotcha">
        <p>We couldn't find a published BAA offer for Grok. Check current terms with xAI before any regulated data.</p>
      </Callout>
    </div>
  );
}

/* =================================================================== 9 data */

export function DataControls() {
  return (
    <Chapter id="data" n={9} title="Data controls: oversharing and DLP" lede="Admin consoles control the tool. Data controls follow the data: what an assistant can read, and what a person can paste into one.">
      <H3>What the assistant can read</H3>
      <p>
        Copilot and Gemini only retrieve what the user can already access. So years of “anyone in the company” links and stale shared drives become one
        prompt away. Review sharing before broad rollout, starting with HR, finance and leadership sites.
        <Cite ids="ms-security-copilot" />
      </p>
      <H3>What people paste</H3>
      <p>On Microsoft clients with Purview endpoint DLP:</p>
      <Steps>
        <Step>
          Create a sensitive service domain group of AI sites under <Path>Settings &gt; Data Loss Prevention &gt; Endpoint settings</Path>.
          <Cite ids="ms-dlp-paste" />
        </Step>
        <Step>
          Add a device rule for <em>Paste to supported browsers</em>, set to audit, block with override, or block.
          <Cite ids="ms-dlp-paste" />
        </Step>
        <Step>
          Start in audit for a week; then block regulated data types. Edge works natively; Chrome and Firefox need the Purview extension on Windows.
          <Cite ids="ms-dlp-paste" />
        </Step>
      </Steps>
      <Callout tone="gotcha">
        <p>
          Sensitivity labels don't apply to interactions with third-party AI sites; you get detection, audit and DLP, not label enforcement.
          <Cite ids="ms-purview-other" /> Unmanaged devices, Macs outside Purview and non-browser apps stay gaps, which is why the browser and network
          layers exist.
        </p>
      </Callout>
      <Checklist
        title="Data controls"
        items={[
          { id: "d-assess", text: "Review SharePoint or Drive oversharing and fix the top ten sites before AI licenses go out." },
          { id: "d-labels", text: "Publish at least three sensitivity labels (Public, Internal, Confidential) and label the obvious libraries." },
          { id: "d-dspm", text: "Turn on DSPM for AI and review the first week of AI interactions with the client." },
          { id: "d-paste", text: "Add an endpoint DLP rule for pasting sensitive data into AI sites, in audit mode first." },
        ]}
      />
    </Chapter>
  );
}

/* =================================================================== 10 shadow AI */

export function ShadowAi() {
  return (
    <Chapter id="shadow-ai" n={10} title="Find the shadow AI" lede="Whatever you approve, people will try the next tool. See it first, then decide; the discovery report is also the best sales document you'll have.">
      <H3>With Microsoft's stack</H3>
      <Steps>
        <Step>
          <Path>Defender portal &gt; Cloud apps &gt; Cloud discovery</Path>: set the Category filter to Generative AI.
          <Cite ids="ms-genai-apps" />
        </Step>
        <Step>
          Tag unapproved apps <strong>Unsanctioned</strong>. On devices onboarded to Defender for Endpoint they're blocked, or you can warn and educate
          instead.
          <Cite ids="ms-genai-apps" />
        </Step>
      </Steps>
      <H3>Without it</H3>
      <p>
        DNS filtering by category gets you most of the way for any client. In Cloudflare Gateway, AI tools sit under Technology &gt; Artificial
        Intelligence.
        <Cite ids="cf-categories" /> Report for a week, share the list with the owner, then block the tools that failed review and leave the approved ones
        open.
      </p>
      <H3>Purpose-built AI security for MSPs</H3>
      <Table
        head={["", "What it is", "Best fit"]}
        rows={[
          ["DefensX", <>Browser security with AI governance: restricts unapproved LLMs and filters sensitive data before it's pasted.<Cite ids="dx-interview" /></>, "Channel-first, multi-client browser layer for SMBs."],
          ["Prompt Security (SentinelOne)", <>GenAI security platform acquired by SentinelOne.<Cite ids="ps-s1" /></>, "MSPs already on SentinelOne."],
          ["Zenity", <>Security and governance for AI agents across Copilot, Copilot Studio, ChatGPT Enterprise and others.<Cite ids="zen-saas" /></>, "Clients building their own agents."],
        ]}
        caption="Named for orientation, not endorsement. We aren't affiliated with any of them."
      />
      <Callout tone="do" title="Monitor before you block">
        <p>A week of discovery turns a vague worry into a list with names on it, and blocking without an approved alternative only moves people to their phones.</p>
      </Callout>
    </Chapter>
  );
}

/* =================================================================== 11 regulated */

export function Regulated() {
  const baa = TOOLS.filter((t) => t.category === "chat" || ["zoom-ai", "notetaker-bots", "chrome-gemini", "notion-ai"].includes(t.id));
  return (
    <Chapter id="regulated" n={11} title="Regulated clients" lede="Healthcare, legal, defense and financial clients don't get an AI exception. Background for IT providers, not legal advice; the client's counsel decides.">
      <H3 id="hipaa">Healthcare (HIPAA)</H3>
      <p>
        HHS treats a cloud provider that creates, receives, maintains or transmits ePHI as a business associate that needs a BAA, even if it only stores
        encrypted data without the key.
        <Cite ids="hhs-cloud" /> So the question for every AI tool is: is there a signed BAA, and does it cover this plan and this feature?
      </p>
      <Table
        head={["Tool", "BAA", "What it covers"]}
        rows={baa.map((t) => [
          <a key="n" href={`/ai-security/tools#${t.id}`}>
            {t.name}
          </a>,
          <FlagMark key="b" value={t.baa} good="yes" />,
          <span key="c" className="text-[14.5px]">
            {t.baaNote}
            {t.sources[0] ? <Cite ids={t.sources.find((s) => /hipaa|baa|edp|privacy-hub|otter/.test(s)) ?? t.sources[0]} /> : null}
          </span>,
        ])}
        caption="Confirm the BAA, the plan and the feature list with the vendor before any PHI goes in."
      />
      <p>
        If PHI does go into an uncovered tool, HHS presumes an impermissible disclosure is a breach unless a four-factor risk assessment shows a low
        probability of compromise.
        <Cite ids="hhs-breach" /> The <a href="/ai-security/incident">incident runbook</a> walks through it.
      </p>
      <H3 id="legal">Legal</H3>
      <p>
        ABA Formal Opinion 512 (July 2024) says lawyers must understand how a generative AI tool uses data, recommends informed client consent before
        putting client confidences into one, and says boilerplate engagement-letter consent isn't adequate.
        <Cite ids="aba-512" /> For law firm clients, that means approved business tools with confidentiality terms, and a firm decision on consent; state
        bars add their own guidance.
      </p>
      <H3 id="cmmc">Defense supply chain (CMMC and CUI)</H3>
      <p>
        DFARS 252.204-7012 requires cloud providers that handle covered defense information to meet security requirements equivalent to FedRAMP Moderate,
        and cyber incidents to be reported to DoD within 72 hours.
        <Cite ids="dfars-7012" /> No CUI goes into an AI tool until the client's compliance lead confirms it meets that bar. For Microsoft clients,
        Microsoft 365 Copilot has been available in GCC High since December 2025.
        <Cite ids="ms-gcch" />
      </p>
      <H3 id="glba">Financial (GLBA and the FTC Safeguards Rule)</H3>
      <p>
        Non-bank financial institutions under the FTC Safeguards Rule must notify the FTC as soon as possible, and no later than 30 days after discovering an event involving unencrypted information of 500 or more consumers.
        <Cite ids="ftc-safeguards" /> Treat approved AI vendors as service providers in the Safeguards program, and keep customer financial records out of
        everything else.
      </p>
      <Callout tone="note" title="Not legal advice">
        <p>This chapter is background so you can ask the right questions. Notification duties and consent requirements are for the client and their counsel.</p>
      </Callout>
    </Chapter>
  );
}

/* =================================================================== 12 incidents */

export function Incidents() {
  return (
    <Chapter id="incidents" n={12} title="When someone pastes client data into an AI tool" lede="It will happen. What matters is that the person reports it in the first hour, and that the help desk knows what to do next.">
      <ol className="not-prose my-8 grid gap-px overflow-hidden rounded-3xl bg-white/[0.07] ring-1 ring-inset ring-white/[0.08] sm:grid-cols-2 lg:grid-cols-3">
        {STAGES.map((s, i) => (
          <li key={s.id} className="bg-site-ink p-5">
            <p className="flex items-baseline gap-3">
              <span className="fm-num text-[34px]" aria-hidden="true">
                {i + 1}
              </span>
              <span className="hud fm-gold text-[12px]">{s.when}</span>
            </p>
            <p className="mt-2 text-[16.5px] font-bold leading-snug text-site-paper">{s.title}</p>
            <p className="mt-1 text-[14.5px] leading-snug text-site-mist">{s.goal}</p>
          </li>
        ))}
      </ol>
      <p className="not-prose">
        <a href="/ai-security/incident" className={`${btn.primary} !px-5 !py-3`}>
          Open the incident runbook <Arrow size={16} />
        </a>
      </p>
    </Chapter>
  );
}

/* =================================================================== 13 people */

export function People() {
  return (
    <Chapter id="people" n={13} title="Train the people" lede="Every control above fails open if someone pastes the customer list into a personal chatbot on their phone. Training is the layer that travels with the person.">
      <p>AI changes awareness training in three directions at once:</p>
      <ul>
        <li>
          <strong>Using AI safely:</strong> which account, which data, why a confident answer can be wrong, and what to report.
        </li>
        <li>
          <strong>Recognizing AI-powered attacks:</strong> phishing with perfect grammar, cloned voices asking for wire transfers, deepfake video calls.
          <Cite ids="ic3-voice" />
        </li>
        <li>
          <strong>Trusting AI that acts:</strong> assistants read email and documents that can carry hidden instructions; a single crafted email once got
          Microsoft 365 Copilot to leak data, since patched.
          <Cite ids="echoleak" /> Fake job candidates use deepfake video to get hired for the access.
          <Cite ids="fbi-deepfake-hire" />
        </li>
      </ul>
      <p>
        Most training covers the second list and stops. Slide decks don't change behavior under pressure either. People need to practice the decision:
        the urgent request, the convincing voice, the “just this once” paste, the permission screen, where getting it wrong costs nothing.
      </p>
      <div className="aurora my-10 px-6 py-8 sm:px-9">
        <p className="text-sm font-semibold text-site-mint">From the people who wrote this guide</p>
        <p className="mt-2 text-2xl font-extrabold leading-snug" style={{ fontStretch: "112%" }}>
          Train them on AI the way they'll meet it: at their desk, tonight.
        </p>
        <p className="mt-3 max-w-[36rem] leading-relaxed text-site-mist">
          Dry Run Cyber's AI shift puts each person in front of it: Copilot surfacing a salary file, an email that gives the assistant orders, an AI draft
          with an invented refund policy, a notetaker that wants their mailbox, a fake AI extension and a deepfake job candidate. Every decision is
          recorded against NIST, CIS, HIPAA and CMMC controls, alongside a full week of security awareness shifts, built for MSPs to resell.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href="/week/ai" className={btn.primary}>
            See the AI shift <Arrow size={16} />
          </a>
          <a href="/sample-record" className={btn.ghost}>
            See a sample record
          </a>
        </div>
      </div>
    </Chapter>
  );
}

/* =================================================================== 14 rollout */

export function Rollout() {
  return (
    <Chapter id="rollout" n={14} title="A 30/60/90 plan for each client" lede="Use this as the statement of work. Each phase ends with something the client can see.">
      <Anchor id="your-plan" />
      <Checklist
        title="Days 1–30: see it and agree it"
        items={[
          { id: "r1-assess", text: <>Run the <a href="/ai-security/assessment">client risk assessment</a> and a week of shadow-AI discovery.</> },
          { id: "r1-policy", text: <>Build the policy with approved and blocked tools in the <a href="/ai-security/policy-builder">policy builder</a>.</> },
          { id: "r1-access", text: "Get named, least-privilege admin access to each AI platform, documented in the SOW." },
          { id: "r1-baa", text: "For regulated clients, confirm the BAA or equivalent terms before any regulated data goes in." },
          { id: "r1-pay", text: "Put the payment call-back rule in writing." },
        ]}
      />
      <Checklist
        title="Days 31–60: configure it"
        items={[
          { id: "r2-sso", text: "Verify domains and connect SSO (and SCIM where available) for the approved platform." },
          { id: "r2-consent", text: "Restrict OAuth consent; review existing app grants." },
          { id: "r2-oversharing", text: "Fix oversharing in SharePoint or Drive before turning on Copilot or Gemini broadly." },
          { id: "r2-settings", text: <>Set training, retention, web search, connectors and bot settings from each <a href="/ai-security/tools">directory entry</a>.</> },
          { id: "r2-sign", text: "Collect signed policy acknowledgments and hand out the staff rules." },
        ]}
      />
      <Checklist
        title="Days 61–90: enforce and train"
        items={[
          { id: "r3-block", text: "Move DLP and shadow-AI rules from monitor to warn or block for regulated data and unapproved tools." },
          { id: "r3-agents", text: "Inventory agents and connectors; approve each with an owner or remove it." },
          { id: "r3-train", text: "Train everyone on safe AI use, AI that acts and AI-driven social engineering, and keep the records." },
          { id: "r3-review", text: "Book a quarterly review: new tools, new defaults, policy changes." },
        ]}
      />
    </Chapter>
  );
}
