import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Arrow, Copy, Download, ToastHost, btn, field, useToast } from "@/portal/ui";
import { Box, KitPage, RiskBadge, Seg, TierChip, copyText, download, printDoc, slug, useStored } from "@/site/guide/kit";
import { REVIEWED, sourceById } from "@/site/guide/sources";
import { CATEGORY_LABEL, TOOLS, type Category } from "@/site/guide/tools";
import {
  ASSESS_KEY,
  DEFAULT_ASSESSMENT,
  INDUSTRY_TEXT,
  LEVEL_TEXT,
  PHASE_TEXT,
  PLATFORM_TEXT,
  TIER_HINT,
  TOOLING_TEXT,
  VERDICT_TEXT,
  buildPlan,
  planToMarkdown,
  planToText,
  safeParse,
  type Assessment,
  type Industry,
  type Phase,
  type Plan,
  type Platform,
  type Size,
  type Tier,
  type Tooling,
  type Tri,
  type Verdict,
} from "@/site/guide/assessment";

const TITLE = "Client AI risk assessment for MSPs";
const DESC = "Answer ten questions about a client and get a prioritized, tiered AI security plan you can print, copy or carry into an AI acceptable use policy. Free, branded with your MSP's name, and nothing leaves your browser.";

export const Route = createFileRoute("/ai-security/assessment")({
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
      { rel: "canonical", href: "https://dryruncyber.com/ai-security/assessment" },
    ],
  }),
  component: () => (
    <ToastHost>
      <AssessmentPage />
    </ToastHost>
  ),
});

function AssessmentPage() {
  const [a, setA] = useStored<Assessment>(ASSESS_KEY, DEFAULT_ASSESSMENT, safeParse);
  const plan = useMemo(() => buildPlan(a), [a]);
  const toast = useToast();
  const set = <K extends keyof Assessment>(k: K, v: Assessment[K]) => setA((x) => ({ ...x, [k]: v }));
  const base = `${slug(a.client, "client")}-ai-plan`;

  return (
    <KitPage
      current="/ai-security/assessment"
      title="Client AI risk assessment"
      fit={[["Client AI", 6.1981], ["risk assessment", 12.1827]]}
      wide
      lede={
        <p>
          Ten questions about one client. Out comes a prioritized plan, split into what any client can do today and what needs more tooling, with the
          tool decisions to carry into their policy. Your answers stay in this browser.
        </p>
      }
    >
      <div className="mt-6 grid items-start gap-6 sm:mt-10 sm:gap-10 lg:grid-cols-[minmax(0,430px)_minmax(0,1fr)] xl:gap-14">
        <form className="no-print space-y-5" onSubmit={(e) => e.preventDefault()} aria-label="Assessment questions">
          <Q n={1} title="Who's it for">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <L label="Your MSP">
                <input className={field} value={a.msp} onChange={(e) => set("msp", e.target.value)} placeholder="Copperline Networks" />
              </L>
              <L label="Client">
                <input className={field} value={a.client} onChange={(e) => set("client", e.target.value)} placeholder="Kittredge Freight" />
              </L>
            </div>
            <p className="text-[13px] text-site-dim">Only used on the printout. Nothing is sent anywhere.</p>
          </Q>
          <Q n={2} title="Industry">
            <Seg<Industry> label="Industry" value={a.industry} onChange={(v) => set("industry", v)} options={(Object.keys(INDUSTRY_TEXT) as Industry[]).map((k) => [k, INDUSTRY_TEXT[k].split(" (")[0]])} />
          </Q>
          <Q n={3} title="Productivity platform">
            <Seg<Platform> label="Platform" value={a.platform} onChange={(v) => set("platform", v)} options={(Object.keys(PLATFORM_TEXT) as Platform[]).map((k) => [k, PLATFORM_TEXT[k]])} />
          </Q>
          <Q n={4} title="Headcount">
            <Seg<Size> label="Headcount" value={a.size} onChange={(v) => set("size", v)} options={(["1-10", "11-50", "51-250", "250+"] as Size[]).map((k) => [k, k])} />
          </Q>
          <Q n={5} title="Does the client already pay for a business AI plan staff can use?">
            <Seg label="Approved plan" value={a.approved} onChange={(v) => set("approved", v)} options={[["business", "Yes"], ["none", "No, or not sure"]]} />
          </Q>
          <Q n={6} title="AI in use, or that you suspect" hint="Tick anything you've seen or would bet on. Personal and work versions are separate.">
            <ToolPicker value={a.tools} onChange={(v) => set("tools", v)} />
          </Q>
          <Q n={7} title="What the client already has">
            <div className="grid gap-0.5">
              {(Object.keys(TOOLING_TEXT) as (keyof Tooling)[]).map((k) => (
                <Box key={k} checked={a.tooling[k]} onChange={(v) => set("tooling", { ...a.tooling, [k]: v })}>
                  {TOOLING_TEXT[k]}
                </Box>
              ))}
            </div>
          </Q>
          <Q n={8} title="A few yes-or-no questions">
            <TriQ label="Staff use personal phones or laptops for work" value={a.byod} onChange={(v) => set("byod", v)} />
            <TriQ label="AI notetakers join their meetings" value={a.notetakers} onChange={(v) => set("notetakers", v)} />
            <TriQ label="Someone has connected AI to mail, files or business apps, or built automations" value={a.agents} onChange={(v) => set("agents", v)} />
            <TriQ label="They send payments, wires or change vendor bank details" value={a.payments} onChange={(v) => set("payments", v)} />
          </Q>
          <div className="flex justify-between px-1">
            <button type="button" className={btn.quiet} onClick={() => setA(DEFAULT_ASSESSMENT)}>
              Start over
            </button>
            <a href="#plan" className={`${btn.quiet} lg:hidden`}>
              Jump to the plan ↓
            </a>
          </div>
        </form>

        <div id="plan" className="scroll-mt-28 space-y-5">
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" className={`${btn.primary} !py-2`} onClick={printDoc}>
              <Download size={16} /> Print or save PDF
            </button>
            <button
              type="button"
              className={`${btn.ghost} !py-2`}
              onClick={async () => {
                const ok = await copyText(planToText(a, plan));
                toast(ok ? "Plan copied as text." : "Copy isn't available here.", ok ? "ok" : "err");
              }}
            >
              <Copy size={15} /> Copy
            </button>
            <button type="button" className={`${btn.ghost} !py-2`} onClick={() => download(planToMarkdown(a, plan), `${base}.md`)}>
              Markdown
            </button>
            <a href="/ai-security/policy-builder?from=assessment" className={`${btn.ghost} !py-2`}>
              Build the policy <Arrow size={15} />
            </a>
            <a href="/ai-security/handout" className={`${btn.quiet} !py-2`}>
              Staff handout
            </a>
          </div>
          <PlanDoc a={a} plan={plan} />
        </div>
      </div>
    </KitPage>
  );
}

/* ------------------------------------------------------------------ form bits */

function Q({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="panel space-y-3 !p-5">
      <legend className="sr-only">{title}</legend>
      <p className="flex items-start gap-3 text-[16.5px] font-bold leading-snug">
        <span className="num fm-gold mt-0.5 w-6 shrink-0 text-[14px]">{String(n).padStart(2, "0")}</span>
        {title}
      </p>
      {hint ? <p className="-mt-1 pl-9 text-[13.5px] text-site-dim">{hint}</p> : null}
      <div className="pl-0 sm:pl-9">{children}</div>
    </fieldset>
  );
}
function L({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
    </label>
  );
}
function TriQ({ label, value, onChange }: { label: string; value: Tri; onChange: (v: Tri) => void }) {
  return (
    <div className="border-b border-white/[0.06] py-3 last:border-b-0">
      <p className="mb-2 text-[15px] leading-snug text-site-paper/90">{label}</p>
      <Seg<Tri> label={label} value={value} onChange={onChange} options={[["yes", "Yes"], ["no", "No"], ["unsure", "Not sure"]]} />
    </div>
  );
}

function ToolPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const cats = Object.keys(CATEGORY_LABEL) as Category[];
  const [open, setOpen] = useState<Category | "">("chat");
  return (
    <div className="space-y-1.5">
      {cats.map((c) => {
        const ts = TOOLS.filter((t) => t.category === c);
        const n = ts.filter((t) => value.includes(t.id)).length;
        return (
          <div key={c} className="rounded-xl ring-1 ring-inset ring-white/[0.08]">
            <button type="button" aria-expanded={open === c} onClick={() => setOpen(open === c ? "" : c)} className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-[15px] font-semibold">
              {CATEGORY_LABEL[c]}
              <span className="flex items-center gap-2 text-sm text-site-dim">
                {n ? <span className="num rounded-md bg-site-violet/20 px-1.5 text-site-paper">{n}</span> : null}
                <span aria-hidden="true">{open === c ? "−" : "+"}</span>
              </span>
            </button>
            {open === c ? (
              <div className="border-t border-white/[0.06] p-1.5">
                {ts.map((t) => (
                  <Box key={t.id} checked={value.includes(t.id)} onChange={(v) => onChange(v ? [...value, t.id] : value.filter((x) => x !== t.id))}>
                    <span className="flex flex-wrap items-center gap-2">
                      {t.name}
                      {t.risk === "high" ? <RiskBadge risk="high" size="sm" /> : null}
                    </span>
                  </Box>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ the plan document */

const VERDICT_STYLE: Record<Verdict, [string, string]> = {
  approve: ["✓", "text-site-mint ring-site-mint/35 bg-site-mint/[0.08]"],
  conditions: ["◐", "text-[#ffc970] ring-[#ffb547]/40 bg-[#ffb547]/[0.08]"],
  replace: ["⇄", "text-site-violet-hi ring-site-violet/45 bg-site-violet/[0.1]"],
  block: ["⊘", "text-[#ff8a8d] ring-[#ff5a5f]/40 bg-[#ff5a5f]/[0.1]"],
};
const LEVEL_RISK = { high: "high", elevated: "care", moderate: "managed" } as const;

function PlanDoc({ a, plan }: { a: Assessment; plan: Plan }) {
  // The date only exists in the browser, so the server and first render agree.
  const [today, setToday] = useState("");
  useEffect(() => setToday(new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })), []);
  const [done, setDone] = useState<Record<string, boolean>>({});
  // Phones fold each action to its title and why; the steps and sources open on tap (print shows everything).
  const [unfold, setUnfold] = useState<Record<string, boolean>>({});
  const tiersInUse = [...new Set(plan.actions.map((x) => x.tier))] as Tier[];
  return (
    <article aria-label="Action plan" className="print-doc fm-cover p-4 sm:p-9">
      <header className="print-keep">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="hud text-[12.5px] fm-gold">AI risk action plan{a.msp.trim() ? ` · Prepared by ${a.msp.trim()}` : ""}</span>
          <span className="hud text-[12px] text-site-dim">{today}</span>
        </div>
        <h2 className="mt-3 text-[clamp(1.7rem,3.2vw,2.4rem)] font-extrabold leading-[1.05]" style={{ fontStretch: "118%" }}>
          {a.client.trim() || "Your client"}
        </h2>
        <p className="mt-2 text-[15px] text-site-mist">
          {INDUSTRY_TEXT[a.industry]} · {PLATFORM_TEXT[a.platform]} · {a.size} people
        </p>
        <div className="mt-5 flex flex-wrap items-start gap-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-inset ring-white/[0.07]">
          <RiskBadge risk={LEVEL_RISK[plan.level]} label={plan.level === "high" ? "High" : plan.level === "elevated" ? "Elevated" : "Moderate"} />
          <div className="min-w-0 flex-1">
            <p className="font-bold">{LEVEL_TEXT[plan.level]}</p>
            <ul className="mt-1.5 space-y-1 text-[14.5px] leading-snug text-site-mist">
              {plan.reasons.length ? plan.reasons.map((r) => <li key={r}>{r}</li>) : <li>No major gaps from these answers. Keep the policy and training current.</li>}
            </ul>
            <p className="mt-2 text-[12.5px] text-site-dim">A rough priority from your answers, not a measurement.</p>
          </div>
        </div>
      </header>

      {plan.calls.length ? (
        <section className="print-keep mt-8">
          <H>Tool decisions</H>
          <ul className="mt-3 divide-y divide-white/[0.06] rounded-2xl ring-1 ring-inset ring-white/[0.08]">
            {plan.calls.map((c) => {
              const [g, cls] = VERDICT_STYLE[c.verdict];
              return (
                <li key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <span className={`hud inline-flex w-fit shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[12px] ring-1 ring-inset sm:w-[11.5rem] ${cls}`}>
                    <span aria-hidden="true">{g}</span>
                    {VERDICT_TEXT[c.verdict]}
                  </span>
                  <span className="min-w-0 flex-1">
                    <a href={`/ai-security/tools#${c.id}`} className="font-semibold text-site-paper hover:underline">
                      {c.name}
                    </a>
                    <span className="block text-[14px] leading-snug text-site-mist">{c.note}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {(["now", "next", "later"] as Phase[]).map((ph) => {
        const xs = plan.actions.filter((x) => x.phase === ph);
        if (!xs.length) return null;
        return (
          <section key={ph} className="mt-9">
            <H>{PHASE_TEXT[ph]}</H>
            <ol className="mt-3 space-y-3">
              {xs.map((x) => (
                <li key={x.id} className="print-keep rounded-2xl bg-white/[0.025] p-4 ring-1 ring-inset ring-white/[0.07] sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <h3 className="min-w-0 flex-1 text-[17px] font-bold leading-snug">{x.title}</h3>
                    <TierChip tier={x.tier} />
                  </div>
                  <p className="mt-1.5 text-[14.5px] leading-relaxed text-site-mist">{x.why}</p>
                  <button
                    type="button"
                    className="act-more no-print md:hidden"
                    aria-expanded={!!unfold[x.id]}
                    aria-controls={`act-${x.id}`}
                    onClick={() => setUnfold((u) => ({ ...u, [x.id]: !u[x.id] }))}
                  >
                    {x.how.length} {x.how.length === 1 ? "step" : "steps"}
                    {x.how.some((_, i) => done[`${x.id}-${i}`]) ? ` · ${x.how.filter((_, i) => done[`${x.id}-${i}`]).length} done` : ""}
                    <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4">
                      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                  <div id={`act-${x.id}`} className="act-body" data-open={unfold[x.id] ? "true" : undefined}>
                  <ul className="mt-3 space-y-1.5">
                    {x.how.map((h, i) => {
                      const k = `${x.id}-${i}`;
                      return (
                        <li key={k}>
                          <label className="flex cursor-pointer gap-2.5 text-[14.5px] leading-snug text-site-paper/90">
                            <input type="checkbox" className="mt-[3px] h-4 w-4 shrink-0 accent-[#19f5a5]" checked={!!done[k]} onChange={(e) => setDone({ ...done, [k]: e.target.checked })} />
                            <span className={done[k] ? "text-site-dim line-through" : ""}>{h}</span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  {x.src.length ? (
                    <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px]">
                      {x.src.map((id) => {
                        const s = sourceById(id);
                        return s ? (
                          <a key={id} href={s.url} target="_blank" rel="noopener noreferrer" className="font-semibold text-site-violet-hi hover:underline">
                            {s.publisher}: {s.title} ↗
                          </a>
                        ) : null;
                      })}
                    </p>
                  ) : null}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        );
      })}

      <section className="print-keep mt-9 grid gap-3 border-t border-white/[0.07] pt-6 sm:grid-cols-3">
        {tiersInUse.map((t) => (
          <div key={t} className="text-[13.5px] leading-snug text-site-mist">
            <TierChip tier={t} />
            <p className="mt-2">{TIER_HINT[t]}</p>
          </div>
        ))}
      </section>
      <p className="mt-6 text-[12.5px] leading-relaxed text-site-dim">
        Vendor settings checked {REVIEWED}; confirm against current vendor documentation before relying on them. Background for IT providers, not legal
        advice. From the free AI security field guide at dryruncyber.com/ai-security.
      </p>
    </article>
  );
}
function H({ children }: { children: ReactNode }) {
  return (
    <div>
      <h3 className="hud text-[13px] fm-gold">{children}</h3>
      <div className="fm-rule mt-1.5" />
    </div>
  );
}

