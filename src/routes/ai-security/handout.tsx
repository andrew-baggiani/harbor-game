import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Download, Plus, ToastHost, btn, field, useToast } from "@/portal/ui";
import { KitPage, readStored, useStored } from "@/site/guide/kit";
import { ASSESS_KEY, buildPlan, safeParse } from "@/site/guide/assessment";
import { toolById } from "@/site/guide/tools";

const TITLE = "Printable AI rules for staff: one-page handout";
const DESC = "A one-page, printable set of AI rules for employees: which AI tools to use, which never to use, what never goes in, how to spot a deepfake payment request, and who to tell. Branded with the company and MSP name. Free.";

export const Route = createFileRoute("/ai-security/handout")({
  head: () => ({
    meta: [
      { title: `${TITLE} · Dry Run Cyber` },
      { name: "description", content: DESC },
      { name: "theme-color", content: "#101319" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:image", content: "https://dryruncyber.com/og-ai-security.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "canonical", href: "https://dryruncyber.com/ai-security/handout" },
    ],
  }),
  component: () => (
    <ToastHost>
      <Handout />
    </ToastHost>
  ),
});

type H = { company: string; msp: string; contact: string; use: string[]; avoid: string[] };
const START: H = { company: "", msp: "", contact: "", use: ["Microsoft Copilot Chat, signed in with your work account"], avoid: ["Personal AI accounts for work, even with your work email", "AI browser extensions you installed yourself"] };
const parse = (raw: string | null): H | null => {
  if (!raw) return null;
  const x = JSON.parse(raw) as Partial<H>;
  return { ...START, ...x, use: Array.isArray(x.use) ? x.use : START.use, avoid: Array.isArray(x.avoid) ? x.avoid : START.avoid };
};

function Handout() {
  const [h, setH] = useStored<H>("drc-ai-handout-v1", START, parse);
  const [canImport, setCanImport] = useState(false);
  const toast = useToast();
  useEffect(() => setCanImport(!!readStored(ASSESS_KEY, safeParse)), []);

  const importAssessment = () => {
    const a = readStored(ASSESS_KEY, safeParse);
    if (!a) return;
    const plan = buildPlan(a);
    const use = plan.calls.filter((c) => c.verdict === "approve" || c.verdict === "conditions").map((c) => `${toolById(c.id)?.name ?? c.name}${c.verdict === "conditions" ? ", company account only" : ""}`);
    if (a.approved === "none" && (a.platform === "m365" || a.platform === "both")) use.unshift("Microsoft Copilot Chat, signed in with your work account");
    if (a.approved === "none" && (a.platform === "google" || a.platform === "both")) use.unshift("Gemini, signed in with your work Google account");
    const avoid = ["Personal AI accounts for work, even with your work email", ...plan.calls.filter((c) => c.verdict === "block" || c.verdict === "replace").map((c) => c.name)];
    setH({ ...h, company: a.client || h.company, msp: a.msp || h.msp, use: [...new Set(use)], avoid: [...new Set(avoid)] });
    toast("Filled from your assessment.");
  };

  return (
    <KitPage
      current="/ai-security/handout"
      title="AI rules for staff"
      fit={[["AI rules", 5.8317], ["for staff", 6.9764]]}
      lede={<p>Fill in the client's approved and blocked tools, print it, and put it on every desk and in the onboarding pack. It fits on one letter or A4 page.</p>}
    >
      <div className="mt-6 grid items-start gap-6 sm:mt-10 sm:gap-10 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <form className="no-print space-y-4" onSubmit={(e) => e.preventDefault()} aria-label="Handout details">
          {canImport ? (
            <button type="button" className={`${btn.ghost} w-full !py-2.5`} onClick={importAssessment}>
              Fill from my assessment
            </button>
          ) : null}
          <div className="panel space-y-3 !p-5">
            <F label="Company">
              <input className={field} value={h.company} onChange={(e) => setH({ ...h, company: e.target.value })} placeholder="Kittredge Freight" />
            </F>
            <F label="Prepared by (your MSP)">
              <input className={field} value={h.msp} onChange={(e) => setH({ ...h, msp: e.target.value })} placeholder="Copperline Networks" />
            </F>
            <F label="Report mistakes to">
              <input className={field} value={h.contact} onChange={(e) => setH({ ...h, contact: e.target.value })} placeholder="the help desk, 555-0100" />
            </F>
          </div>
          <ListEdit title="Use these AI tools" items={h.use} onChange={(use) => setH({ ...h, use })} placeholder="e.g. ChatGPT Business, company workspace" />
          <ListEdit title="Never use these" items={h.avoid} onChange={(avoid) => setH({ ...h, avoid })} placeholder="e.g. DeepSeek" />
          <button type="button" className={`${btn.primary} w-full !py-3`} onClick={printSheet}>
            <Download size={16} /> Print or save PDF
          </button>
          <button type="button" className={btn.quiet} onClick={() => setH(START)}>
            Start over
          </button>
        </form>

        <Sheet h={h} />
      </div>
    </KitPage>
  );
}

function printSheet() {
  document.body.dataset.print = "1";
  document.body.dataset.printSheet = "1";
  const clear = () => {
    delete document.body.dataset.print;
    delete document.body.dataset.printSheet;
    window.removeEventListener("afterprint", clear);
  };
  window.addEventListener("afterprint", clear);
  window.print();
}

function F({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}

function ListEdit({ title, items, onChange, placeholder }: { title: string; items: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    if (draft.trim()) onChange([...items, draft.trim()]);
    setDraft("");
  };
  return (
    <div className="panel space-y-2.5 !p-5">
      <p className="font-bold">{title}</p>
      <ul className="space-y-1.5">
        {items.map((x, i) => (
          <li key={i} className="flex items-start gap-2 rounded-lg bg-white/[0.03] px-3 py-1.5 text-[14.5px]">
            <span className="flex-1">{x}</span>
            <button type="button" aria-label={`Remove ${x}`} onClick={() => onChange(items.filter((_, j) => j !== i))} className="text-site-dim hover:text-site-paper">
              ×
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input
          aria-label={`Add to ${title}`}
          className={`${field} !py-2 text-sm`}
          value={draft}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className={`${btn.ghost} !px-3 !py-2`} onClick={add} aria-label="Add">
          <Plus size={16} />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ the sheet itself (screen and print) */

function Sheet({ h }: { h: H }) {
  const company = h.company.trim() || "Your company";
  const contact = h.contact.trim() || "IT or your manager";
  return (
    <article aria-label="Handout preview" className="print-doc handout mx-auto w-full max-w-[820px] overflow-hidden rounded-2xl bg-[#fbfaf7] text-[#16181d] shadow-[0_40px_80px_-30px_rgba(0,0,0,.85)]">
      <header className="handout-band bg-[#101319] px-7 py-6 text-[#fafafc] sm:px-9">
        <p className="font-[family-name:var(--font-game)] text-[12.5px] uppercase tracking-[0.14em] text-[#e3c48e]">{company} · Staff rules</p>
        <h2 className="mt-1.5 text-[clamp(1.6rem,4vw,2.3rem)] font-extrabold leading-[1.02]" style={{ fontFamily: "var(--font-site)", fontStretch: "118%" }}>
          Using AI at work
        </h2>
        <p className="mt-2 text-[14.5px] text-[#c9ccd6]">AI is allowed here. These rules keep our customers' information, and yours, where it belongs.</p>
      </header>
      <div className="grid gap-x-8 gap-y-6 px-7 py-7 text-[14.5px] leading-snug sm:grid-cols-2 sm:px-9">
        <Col tone="go" title="Use these">
          {h.use.length ? h.use.map((x) => <li key={x}>{x}</li>) : <li>Ask IT before using any AI tool.</li>}
          <li>Always signed in with your work account.</li>
        </Col>
        <Col tone="stop" title="Not these">
          {h.avoid.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </Col>
        <Col tone="stop" title="Never put into any AI tool">
          <li>Passwords, codes, keys or anything that unlocks an account.</li>
          <li>Customer, patient or client details, unless the tool above is approved for them.</li>
          <li>Anything you wouldn't email to someone outside the company.</li>
        </Col>
        <Col tone="go" title="Always">
          <li>Share only what the task needs. Remove names when you can.</li>
          <li>Check AI output before it reaches a customer. You own what you send.</li>
          <li>Ask IT before connecting AI to your email, files or calendar.</li>
          <li>Tell everyone on the call when an AI notetaker is recording.</li>
        </Col>
        <div className="handout-alert rounded-xl border-2 border-[#101319] p-4 sm:col-span-2">
          <p className="font-[family-name:var(--font-game)] text-[13px] font-bold uppercase tracking-[0.12em]">Spot the fake</p>
          <p className="mt-1.5">
            Voices and video can be faked. If anyone, even the boss, asks you to pay, change bank details or buy gift cards, <strong>hang up and call
            them back on a number you already have.</strong> Two people approve any new payee or bank change.
          </p>
        </div>
        <div className="sm:col-span-2">
          <p className="font-[family-name:var(--font-game)] text-[13px] font-bold uppercase tracking-[0.12em]">Made a mistake?</p>
          <p className="mt-1.5 text-[16px]">
            Tell <strong>{contact}</strong> within the hour. Pasted something into the wrong tool, clicked “allow” on an app, or not sure? Reporting in good
            faith is never punished.
          </p>
        </div>
      </div>
      <footer className="flex flex-wrap justify-between gap-2 border-t border-black/10 px-7 py-3 text-[11.5px] text-[#666] sm:px-9">
        <span>{h.msp.trim() ? `Prepared by ${h.msp.trim()}` : " "}</span>
        <span>Template: dryruncyber.com/ai-security</span>
      </footer>
    </article>
  );
}

function Col({ tone, title, children }: { tone: "go" | "stop"; title: string; children: ReactNode }) {
  return (
    <section>
      <p className="flex items-center gap-2 font-[family-name:var(--font-game)] text-[13px] font-bold uppercase tracking-[0.12em]">
        <span aria-hidden="true" className={`grid h-5 w-5 place-items-center rounded text-[12px] text-white ${tone === "go" ? "keep-go bg-[#0d7a52]" : "keep-stop bg-[#b3261e]"}`}>
          {tone === "go" ? "✓" : "✕"}
        </span>
        {title}
      </p>
      <ul className="mt-2 list-disc space-y-1 pl-5 marker:text-[#999]">{children}</ul>
    </section>
  );
}
