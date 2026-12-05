import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Copy, Plus, Search, ToastHost, btn, field, useToast } from "@/portal/ui";
import { FlagMark, KitPage, RiskBadge, copyText, readStored } from "@/site/guide/kit";
import { sourceById } from "@/site/guide/sources";
import { CATEGORY_LABEL, NO_FILTERS, RISK_HINT, RISK_LABEL, TOOLS, filterTools, toolById, type Category, type Filters, type Risk, type Step, type Tool } from "@/site/guide/tools";
import { ASSESS_KEY, DEFAULT_ASSESSMENT, safeParse } from "@/site/guide/assessment";

const TITLE = "AI tool directory for MSPs";
const DESC = `${TOOLS.length} AI tools and features your clients' staff use: does it train on data by default, what the business tier changes, BAA availability, admin controls and safe settings, with links to the vendor's own docs.`;

export const Route = createFileRoute("/ai-security/tools")({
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
      { rel: "canonical", href: "https://dryruncyber.com/ai-security/tools" },
    ],
  }),
  component: () => (
    <ToastHost>
      <Directory />
    </ToastHost>
  ),
});

const CATS = Object.keys(CATEGORY_LABEL) as Category[];

function Directory() {
  const [f, setF] = useState<Filters>(NO_FILTERS);
  const [sel, setSel] = useState<string>(TOOLS[0].id);
  const [sheet, setSheet] = useState(false);
  const list = useMemo(() => filterTools(TOOLS, f), [f]);
  const tool = toolById(sel) ?? TOOLS[0];

  // Deep links: /ai-security/tools#chatgpt opens that entry.
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (toolById(id)) {
        setSel(id);
        if (window.matchMedia("(max-width: 1023px)").matches) setSheet(true);
        else requestAnimationFrame(() => document.getElementById(`row-${id}`)?.scrollIntoView({ block: "center" }));
      }
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  const pick = (id: string) => {
    setSel(id);
    history.replaceState(null, "", `#${id}`);
    if (window.matchMedia("(max-width: 1023px)").matches) setSheet(true);
  };

  const counts = useMemo(() => ({ high: TOOLS.filter((t) => t.risk === "high").length, trains: TOOLS.filter((t) => t.trains === "yes" || t.trains === "choice").length, baa: TOOLS.filter((t) => t.baa === "yes").length }), []);
  const active = f.cats.length + Number(f.trains) + Number(f.business) + Number(f.baa) + Number(!!f.risk) + Number(!!f.q.trim());

  return (
    <KitPage
      current="/ai-security/tools"
      title="AI tool directory"
      fit={[["AI tool", 5.0703], ["directory", 7.4909]]}
      wide
      lede={
        <p>
          Your clients' staff will use tools you didn't pick. Here's what each one does with business data, what the business plan changes, and where the
          admin switch is. Every row links to the vendor's own documentation. Where we couldn't verify something, it says so.
        </p>
      }
      actions={
        <dl className="flex divide-x divide-white/[0.08] rounded-2xl bg-white/[0.02] py-3 ring-1 ring-inset ring-white/[0.08]">
          {[
            [TOOLS.length, "tools and features"],
            [counts.trains, "train on data by default"],
            [counts.baa, "offer a BAA"],
          ].map(([n, l]) => (
            <div key={l as string} className="flex-1 px-4 text-center sm:px-5">
              <dt className="sr-only">{l}</dt>
              <dd className="num text-2xl font-extrabold" style={{ fontStretch: "118%" }}>
                {n}
              </dd>
              <dd className="mt-0.5 text-[12.5px] leading-tight text-site-dim">{l}</dd>
            </div>
          ))}
        </dl>
      }
    >
      {/* ---------------------------------------------------------------- filters */}
      <section aria-label="Filter tools" className="no-print z-20 -mx-5 mt-5 border-y border-white/[0.06] bg-site-ink/92 px-5 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6 md:-mx-10 md:px-10 lg:sticky lg:top-[88px]">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center">
          <label className="relative block xl:w-[300px]">
            <span className="sr-only">Search tools</span>
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-site-dim">
              <Search size={17} />
            </span>
            <input className={`${field} !py-2 pl-10`} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Search: Copilot, notetaker, BAA…" />
          </label>
          <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5" role="group" aria-label="Category">
            {CATS.map((c) => {
              const on = f.cats.includes(c);
              return (
                <button key={c} type="button" aria-pressed={on} onClick={() => setF({ ...f, cats: on ? f.cats.filter((x) => x !== c) : [...f.cats, c] })} className={`min-h-[44px] shrink-0 rounded-full px-3 py-1.5 text-[13.5px] font-semibold ring-1 sm:min-h-0 ring-inset transition ${on ? "bg-site-violet/25 text-site-paper ring-site-violet/70" : "text-site-mist ring-white/12 hover:text-site-paper"}`}>
                  {CATEGORY_LABEL[c]}
                </button>
              );
            })}
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px]">
          <Toggle on={f.trains} set={(v) => setF({ ...f, trains: v })} label="Trains on data by default" />
          <Toggle on={f.business} set={(v) => setF({ ...f, business: v })} label="Business tier available" />
          <Toggle on={f.baa} set={(v) => setF({ ...f, baa: v })} label="BAA available" />
          <label className="flex items-center gap-2">
            <span className="text-site-mist">Risk</span>
            <select className={`${field} !w-auto !py-1.5 text-sm`} value={f.risk} onChange={(e) => setF({ ...f, risk: e.target.value as Risk | "" })}>
              <option value="">Any</option>
              {(Object.keys(RISK_LABEL) as Risk[]).map((r) => (
                <option key={r} value={r}>
                  {RISK_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <span className="ml-auto text-site-dim" aria-live="polite">
            {list.length} of {TOOLS.length}
            {active ? (
              <button type="button" className="ml-3 font-semibold text-site-violet-hi underline-offset-4 hover:underline" onClick={() => setF(NO_FILTERS)}>
                Clear
              </button>
            ) : null}
          </span>
        </div>
      </section>

      {/* ---------------------------------------------------------------- list + detail */}
      <div className="mt-6 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,470px)]">
        <div>
          <div className="hud hidden grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_7rem] gap-3 px-4 pb-2 text-[12px] text-site-dim md:grid">
            <span>Tool</span>
            <span>Trains by default</span>
            <span>Business tier</span>
            <span>BAA</span>
          </div>
          {list.length ? (
            <ul className="divide-y divide-white/[0.06] rounded-2xl ring-1 ring-inset ring-white/[0.08]">
              {list.map((t) => (
                <li key={t.id} id={`row-${t.id}`} className="scroll-mt-64">
                  <button type="button" onClick={() => pick(t.id)} aria-current={t.id === sel ? "true" : undefined} className="ledger-row grid w-full grid-cols-1 gap-1.5 px-3.5 py-3 text-left sm:gap-2 sm:px-4 sm:py-3.5 md:grid-cols-[minmax(0,1fr)_7.5rem_7.5rem_7rem] md:items-center md:gap-3">
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-[16px] font-bold leading-snug text-site-paper">{t.name}</span>
                        <RiskBadge risk={t.risk} size="sm" />
                      </span>
                      <span className="mt-0.5 block text-[13.5px] text-site-dim">
                        {t.vendor} · {CATEGORY_LABEL[t.category]}
                      </span>
                    </span>
                    <span className="flex flex-wrap gap-x-4 gap-y-1 md:contents">
                      <Cell label="Trains">
                        <FlagMark value={t.trains} good="no" />
                      </Cell>
                      <Cell label="Business">
                        <FlagMark value={t.business} good="yes" />
                      </Cell>
                      <Cell label="BAA">
                        <FlagMark value={t.baa} good="yes" />
                      </Cell>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="panel text-site-mist">
              Nothing matches. <button type="button" className="font-semibold text-site-violet-hi" onClick={() => setF(NO_FILTERS)}>Clear filters</button>
            </div>
          )}
          <Legend />
        </div>
        <aside aria-label="Tool details" className="sticky top-[236px] hidden max-h-[calc(100dvh-252px)] overflow-y-auto rounded-3xl lg:block xl:top-[196px] xl:max-h-[calc(100dvh-212px)]">
          <Detail key={tool.id} tool={tool} />
        </aside>
      </div>

      {sheet ? <MobileSheet tool={tool} onClose={() => setSheet(false)} /> : null}

      <section aria-labelledby="dir-src" className="mt-12 max-w-[60rem] sm:mt-20 border-t border-white/[0.06] pt-10">
        <h2 id="dir-src" className="text-xl font-bold">
          How we check
        </h2>
        <p className="mt-3 leading-relaxed text-site-mist">
          Each entry was checked against the vendor's own help center, terms or admin documentation in December 2026. Plans, defaults and admin menus
          change often, so the vendor page always wins. “Check terms” means we couldn't confirm it from an official source, not that the answer is bad.
          We aren't affiliated with any vendor listed, and this isn't legal advice.
        </p>
      </section>
    </KitPage>
  );
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-[12.5px] text-site-dim md:sr-only">{label}:</span>
      {children}
    </span>
  );
}

function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => set(!on)} className="inline-flex min-h-[44px] items-center gap-2 text-site-mist hover:text-site-paper sm:min-h-0">
      <span aria-hidden="true" className={`relative h-5 w-9 rounded-full transition ${on ? "bg-site-violet" : "bg-white/12"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-site-paper transition-all ${on ? "left-[18px]" : "left-0.5"}`} />
      </span>
      <span className={on ? "text-site-paper" : ""}>{label}</span>
    </button>
  );
}

function Legend() {
  return (
    <div className="mt-5 grid gap-3 text-[13.5px] text-site-mist sm:grid-cols-3">
      {(Object.keys(RISK_LABEL) as Risk[]).map((r) => (
        <div key={r} className="flex items-start gap-2">
          <RiskBadge risk={r} size="sm" />
          <span className="leading-snug">{RISK_HINT[r]}</span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ detail */

function Detail({ tool: t }: { tool: Tool }) {
  const toast = useToast();
  const docs = t.sources.map(sourceById).filter(Boolean);
  const addToAssessment = () => {
    const a = readStored(ASSESS_KEY, safeParse) ?? DEFAULT_ASSESSMENT;
    if (!a.tools.includes(t.id)) a.tools = [...a.tools, t.id];
    try {
      window.localStorage.setItem(ASSESS_KEY, JSON.stringify(a));
      toast(`Added ${t.name} to your assessment.`);
    } catch {
      toast("Couldn't save in this browser.", "err");
    }
  };
  return (
    <article className="fade-in fm-cover p-6 sm:p-7">
      <div className="flex flex-wrap items-center gap-2">
        <span className="hud text-[12px] text-site-dim">{CATEGORY_LABEL[t.category]}</span>
        <span className="fm-stamp hud !py-0.5 !text-[11px]">Reviewed {t.reviewed}</span>
      </div>
      <h2 className="mt-3 text-[26px] font-extrabold leading-tight" style={{ fontStretch: "112%" }}>
        {t.name}
      </h2>
      <p className="mt-1 text-sm text-site-dim">{t.vendor}</p>
      <div className="mt-4 flex items-start gap-3">
        <RiskBadge risk={t.risk} />
        <p className="text-[14.5px] leading-snug text-site-mist">{RISK_HINT[t.risk]}</p>
      </div>
      <p className="mt-5 text-[16.5px] leading-relaxed text-site-paper/90">{t.summary}</p>

      <dl className="mt-6 grid gap-px overflow-hidden rounded-2xl bg-white/[0.07] ring-1 ring-inset ring-white/[0.08]">
        <Fact label="Trains on chats or data by default">
          <FlagMark value={t.trains} good="no" />
          <span className="mt-1 block text-[14px] leading-snug text-site-mist">{t.trainsNote}</span>
        </Fact>
        <Fact label="Business tier">
          <FlagMark value={t.business} good="yes" />
        </Fact>
        <Fact label="HIPAA BAA">
          <FlagMark value={t.baa} good="yes" />
          <span className="mt-1 block text-[14px] leading-snug text-site-mist">{t.baaNote}</span>
        </Fact>
        <Fact label="Data location and terms">
          <span className="text-[14px] leading-snug text-site-paper/85">{t.jurisdiction}</span>
        </Fact>
      </dl>

      {t.optOut ? (
        <Block title="Turn training off on a personal account">
          <StepLine s={t.optOut} />
        </Block>
      ) : null}
      {t.businessChanges.length ? (
        <Block title="What the business tier changes">
          {t.businessChanges.map((s, i) => (
            <StepLine key={i} s={s} />
          ))}
        </Block>
      ) : null}
      <Block title="Admin controls">
        {t.admin.map((s, i) => (
          <StepLine key={i} s={s} />
        ))}
      </Block>
      <Block title="Safe settings checklist">
        <ul className="space-y-1.5">
          {t.safe.map((s) => (
            <li key={s} className="flex gap-2.5 text-[15px] leading-snug text-site-paper/90">
              <span aria-hidden="true" className="mt-[3px] grid h-4 w-4 shrink-0 place-items-center rounded border border-site-mint/50 text-[10px] text-site-mint">
                ✓
              </span>
              {s}
            </li>
          ))}
        </ul>
      </Block>
      {docs.length ? (
        <Block title="Official sources">
          <ul className="space-y-1.5 text-[14px]">
            {docs.map((d) => (
              <li key={d!.id}>
                <a href={d!.url} target="_blank" rel="noopener noreferrer" className="text-site-paper underline decoration-white/20 underline-offset-4 hover:decoration-site-violet-hi">
                  {d!.title}
                </a>{" "}
                <span className="text-site-dim">· {d!.publisher}</span>
              </li>
            ))}
          </ul>
        </Block>
      ) : (
        <p className="mt-6 text-[14px] text-site-dim">No official page we could verify yet. Check current vendor terms.</p>
      )}
      <div className="mt-6 flex flex-wrap gap-2 border-t border-white/[0.07] pt-5">
        <button type="button" className={`${btn.ghost} !py-2 text-sm`} onClick={addToAssessment}>
          <Plus size={15} /> Add to assessment
        </button>
        <button
          type="button"
          className={`${btn.ghost} !py-2 text-sm`}
          onClick={async () => {
            const ok = await copyText([`${t.name}: safe settings`, ...t.safe.map((s) => `[ ] ${s}`), "", ...t.admin.map((a) => `- ${a.text}${a.path ? ` (${a.path})` : ""}`)].join("\n"));
            toast(ok ? "Checklist copied." : "Copy isn't available here.", ok ? "ok" : "err");
          }}
        >
          <Copy size={15} /> Copy checklist
        </button>
      </div>
    </article>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="bg-[#121620] px-4 py-3">
      <dt className="hud text-[11.5px] text-site-dim">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}
function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h3 className="hud text-[12.5px] fm-gold">{title}</h3>
      <div className="fm-rule mt-1.5" />
      <div className="mt-3 space-y-3">{children}</div>
    </section>
  );
}
function StepLine({ s }: { s: Step }) {
  const src = s.src ? sourceById(s.src) : undefined;
  return (
    <p className="text-[15px] leading-relaxed text-site-paper/90">
      {s.text}
      {s.path ? (
        <span className="mt-1 block">
          <span className="inline-flex flex-wrap items-center gap-x-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[13px] font-semibold text-site-paper">
            {s.path.split(" > ").map((p, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                {i ? <span className="text-site-dim">›</span> : null}
                {p}
              </span>
            ))}
          </span>
        </span>
      ) : null}
      {src ? (
        <a href={src.url} target="_blank" rel="noopener noreferrer" className="ml-1.5 whitespace-nowrap text-[12.5px] font-semibold text-site-violet-hi hover:underline" aria-label={`Source: ${src.title}`}>
          Doc ↗
        </a>
      ) : null}
    </p>
  );
}

function MobileSheet({ tool, onClose }: { tool: Tool; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 lg:hidden">
      <button type="button" aria-label="Close" className="sheet-scrim absolute inset-0 bg-black/65" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={tool.name} className="sheet absolute inset-x-0 bottom-0 max-h-[90dvh] overflow-y-auto rounded-t-3xl bg-[#121620]">
        <div className="sticky top-0 z-10 flex justify-between bg-[#121620]/95 px-5 py-3 backdrop-blur">
          <span className="mx-auto h-1 w-10 rounded-full bg-white/20" aria-hidden="true" />
        </div>
        <button type="button" onClick={onClose} className="absolute right-3 top-2 z-20 grid h-10 w-10 place-items-center rounded-lg text-site-paper hover:bg-white/[0.06]" aria-label="Close details">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <Detail tool={tool} />
      </div>
    </div>
  );
}

