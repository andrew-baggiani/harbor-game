import { FitType } from "@/site/FitType";
// Shared pieces for the AI security field manual: risk and tier marks, the sub-page frame, the kit rail,
// browser-only storage, and export helpers. Everything stays in the browser.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Arrow, Back } from "@/portal/ui";
import { SiteFooter, SiteNav, SkipLink } from "@/site/SiteChrome";
import { REVIEWED } from "@/site/guide/sources";
import type { Flag, Risk } from "@/site/guide/tools";
import { FLAG_TEXT, RISK_LABEL } from "@/site/guide/tools";
import type { Tier } from "@/site/guide/assessment";
import { TIER_TEXT } from "@/site/guide/assessment";

/* ------------------------------------------------------------------ marks (shape + text, never color alone) */

const RISK_STYLE: Record<Risk, { cls: string; glyph: ReactNode }> = {
  high: {
    cls: "bg-[#ff5a5f]/[0.13] text-[#ff8a8d] ring-[#ff5a5f]/40",
    glyph: <path d="M6 1.2 11 10.4H1z" />,
  },
  care: {
    cls: "bg-[#ffb547]/[0.12] text-[#ffc970] ring-[#ffb547]/40",
    glyph: <path d="M6 .8 11.2 6 6 11.2.8 6z" />,
  },
  managed: {
    cls: "bg-site-mint/[0.1] text-site-mint ring-site-mint/35",
    glyph: <circle cx="6" cy="6" r="4.6" />,
  },
};

export function RiskBadge({ risk, size = "md", label }: { risk: Risk; size?: "sm" | "md"; label?: string }) {
  const s = RISK_STYLE[risk];
  return (
    <span className={`hud inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md ring-1 ring-inset ${s.cls} ${size === "sm" ? "px-1.5 py-0.5 text-[11.5px]" : "px-2 py-1 text-[12.5px]"}`}>
      <svg viewBox="0 0 12 12" width={size === "sm" ? 9 : 10} height={size === "sm" ? 9 : 10} fill="currentColor" aria-hidden="true">
        {s.glyph}
      </svg>
      {label ?? RISK_LABEL[risk]}
    </span>
  );
}

/** A yes / no / user-decides / check-terms cell. `good` says which answer is the safe one for this column. */
export function FlagMark({ value, good }: { value: Flag; good: "yes" | "no" }) {
  const ok = value === good;
  const bad = (value === "yes" || value === "no" || value === "choice") && !ok;
  const cls = ok ? "text-site-mint" : bad ? "text-[#ffc970]" : "text-site-dim";
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[13.5px] font-semibold ${cls}`}>
      <span aria-hidden="true" className="font-mono text-[12px]">
        {ok ? "✓" : bad ? "!" : "?"}
      </span>
      {FLAG_TEXT[value]}
    </span>
  );
}

/** Clearance bars: Basic one bar, Standard two, Advanced three. */
export function TierChip({ tier }: { tier: Tier }) {
  const n = tier === "basic" ? 1 : tier === "standard" ? 2 : 3;
  return (
    <span className="hud inline-flex shrink-0 items-center gap-1.5 rounded-md bg-white/[0.05] px-2 py-1 text-[12px] text-site-paper/85 ring-1 ring-inset ring-white/10" title={`${TIER_TEXT[tier]} tier`}>
      <span aria-hidden="true" className="flex items-end gap-[2px]">
        {[1, 2, 3].map((i) => (
          <span key={i} className={`w-[3px] rounded-sm ${i <= n ? "bg-[#e3c48e]" : "bg-white/15"}`} style={{ height: 4 + i * 3 }} />
        ))}
      </span>
      {TIER_TEXT[tier]}
    </span>
  );
}

export function Stamp({ children = `Last reviewed ${REVIEWED}` }: { children?: ReactNode }) {
  return <span className="fm-stamp hud">{children}</span>;
}

/* ------------------------------------------------------------------ the kit: the guide's working tools */

export const KIT = [
  { href: "/ai-security/tools", code: "DIR", label: "Tool directory", hint: "What each AI tool does with data, and where the admin switch is." },
  { href: "/ai-security/assessment", code: "RA", label: "Client risk assessment", hint: "Ten questions to a prioritized plan, branded with your name." },
  { href: "/ai-security/policy-builder", code: "AUP", label: "Policy builder", hint: "Acceptable use policy plus approved and blocked tools." },
  { href: "/ai-security/incident", code: "IR", label: "Incident runbook", hint: "“Someone pasted client data into an AI tool.” Step by step." },
  { href: "/ai-security/handout", code: "1PG", label: "Staff handout", hint: "A printable one-page set of AI rules for each client." },
] as const;

/** Frame for the guide's sub-pages: site nav, a breadcrumb back to the manual, the kit switcher, footer. */
export function KitPage({ current, title, fit, lede, children, wide = false, actions }: { current: string; title: string; fit?: readonly (readonly [string, number])[]; lede: ReactNode; children: ReactNode; wide?: boolean; actions?: ReactNode }) {
  return (
    <div className="site min-h-dvh overflow-x-clip">
      <SkipLink />
      <div className="no-print">
        <SiteNav />
      </div>
      <main id="main" className="mx-auto max-w-[1320px] px-5 pb-14 pt-3 sm:px-6 sm:pb-28 sm:pt-6 md:px-10 lg:pt-10">
        <div className="no-print">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 sm:gap-3">
            <a href="/ai-security" className={`btn inline-flex items-center gap-1.5 rounded-lg max-sm:min-h-[44px] px-2.5 py-1.5 text-sm font-semibold text-site-mist transition hover:bg-white/[0.06] hover:text-site-paper -ml-2`}>
              <Back size={16} /> AI security field manual
            </a>
            <KitSwitch current={current} />
          </div>
          <header className={`mt-3 flex flex-wrap items-end justify-between gap-4 sm:mt-6 sm:gap-6 ${wide ? "" : "max-w-[60rem]"}`}>
            <div className="w-full min-w-0 max-w-[46rem]">
              <div className="flex flex-wrap items-center gap-2.5">
                <Stamp />
                <span className="hud text-[12.5px] text-site-dim">Free · No sign-up · Stays in your browser</span>
              </div>
              {fit ? (
                <div className="mt-4 max-w-[560px] sm:mt-5">
                  <FitType as="h1" id="kit-title" label={title} lines={fit} />
                </div>
              ) : (
                <h1 className="display mt-3 text-[clamp(1.9rem,5vw,3.6rem)] sm:mt-4">{title}</h1>
              )}
              <div className="mt-3 text-[16px] leading-relaxed text-site-mist sm:mt-4 sm:text-lg">{lede}</div>
            </div>
            {actions}
          </header>
        </div>
        {children}
      </main>
      <div className="no-print">
        <SiteFooter />
      </div>
    </div>
  );
}

function KitSwitch({ current }: { current: string }) {
  return (
    <nav aria-label="Field manual tools" className="-mx-1 flex max-w-full gap-1 overflow-x-auto px-1 pb-1">
      {KIT.map((k) => {
        const on = k.href === current;
        return (
          <a
            key={k.href}
            href={k.href}
            aria-current={on ? "page" : undefined}
            className={`hud inline-flex shrink-0 items-center rounded-lg max-sm:min-h-[44px] px-2.5 py-1.5 text-[12.5px] transition ${on ? "bg-site-violet/20 text-site-paper ring-1 ring-inset ring-site-violet/50" : "text-site-mist hover:bg-white/[0.05] hover:text-site-paper"}`}
          >
            <span className="mr-1.5 text-[#e3c48e]">{k.code}</span>
            {k.label}
          </a>
        );
      })}
    </nav>
  );
}

/** The kit as a manifest list: used on the guide's front page and at the end of chapters. */
export function KitRail({ compact = false }: { compact?: boolean }) {
  return (
    <ol className={`kit-rail ${compact ? "kit-rail--compact" : ""}`}>
      {KIT.map((k, i) => (
        <li key={k.href}>
          <a href={k.href} className="kit-row group">
            <span className="kit-code hud">{k.code}</span>
            <span className="min-w-0 flex-1">
              <span className={`block font-bold text-site-paper ${compact ? "text-[14.5px]" : "text-[16.5px]"}`} style={{ fontStretch: "108%" }}>
                {k.label}
              </span>
              {!compact ? <span className="mt-0.5 block text-[14.5px] leading-snug text-site-mist">{k.hint}</span> : null}
            </span>
            {!compact ? <span className="num hidden text-sm text-site-dim sm:block">0{i + 1}</span> : null}
            <Arrow size={compact ? 15 : 17} />
          </a>
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ browser-only state */

/** State mirrored to localStorage. Renders the default on the server and first client pass (no hydration mismatch), then loads. */
export function useStored<T>(key: string, initial: T, parse: (raw: string | null) => T | null = defaultParse) {
  const [v, setV] = useState<T>(initial);
  const loaded = useRef(false);
  const first = useRef(true);
  useEffect(() => {
    try {
      const got = parse(window.localStorage.getItem(key));
      if (got !== null) setV(got);
    } catch {
      /* private mode or bad data: keep the default */
    }
    loaded.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useEffect(() => {
    if (!loaded.current) return;
    // Don't save untouched defaults on first visit; only what the person changes.
    if (first.current) {
      first.current = false;
      return;
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(v));
    } catch {
      /* storage full or blocked: the session copy is enough */
    }
  }, [key, v]);
  return [v, setV] as const;
}
function defaultParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  return JSON.parse(raw) as T;
}
export function readStored<T>(key: string, parse: (raw: string | null) => T | null): T | null {
  try {
    return parse(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ exports */

export function download(text: string, name: string, type = "text/markdown") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
/** Print only the element marked .print-doc (see styles.css), then restore the page. */
export function printDoc() {
  document.body.dataset.print = "1";
  const clear = () => {
    delete document.body.dataset.print;
    window.removeEventListener("afterprint", clear);
  };
  window.addEventListener("afterprint", clear);
  window.print();
}
export const slug = (s: string, fallback: string) => (s.trim() || fallback).replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();

/* ------------------------------------------------------------------ small form bits in the site's voice */

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map(([k, l]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          onClick={() => onChange(k)}
          className={`rounded-xl px-3.5 py-2 text-[14.5px] max-sm:min-h-[44px] font-semibold ring-1 ring-inset transition ${value === k ? "bg-site-violet/20 text-site-paper ring-site-violet/70" : "text-site-mist ring-white/10 hover:text-site-paper hover:ring-white/25"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function Box({ checked, onChange, children }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl px-2 py-2 transition max-sm:min-h-[44px] max-sm:py-2.5 hover:bg-white/[0.03]">
      <input type="checkbox" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span
        aria-hidden="true"
        className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md ring-1 ring-inset transition peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-site-mint ${checked ? "bg-site-mint text-site-ink ring-site-mint" : "ring-white/25"}`}
      >
        {checked ? (
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        ) : null}
      </span>
      <span className="text-[15.5px] leading-snug text-site-paper/90">{children}</span>
    </label>
  );
}
