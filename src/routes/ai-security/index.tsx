import { FitType } from "@/site/FitType";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, type RefObject } from "react";
import { Arrow, btn } from "@/portal/ui";
import { ChatWidget } from "@/site/ChatWidget";
import { SiteFooter, SiteNav, SkipLink } from "@/site/SiteChrome";
import { FoldToggle, SourceList, SourcesProvider, useChecks, useFold } from "@/site/guide/ui";
import { REVIEWED, SOURCES } from "@/site/guide/sources";
import { CATEGORY_LABEL, TOOLS } from "@/site/guide/tools";
import { KIT, KitRail, Stamp } from "@/site/guide/kit";
import { BuiltIn, ControlStack, Edges, Identity, Landscape, Threats, WhyNow } from "@/site/guide/chapters-a";
import { DataControls, Incidents, People, Platforms, Regulated, Rollout, ShadowAi } from "@/site/guide/chapters-b";

const TITLE = "The MSP field manual for AI security";
const DESC = `A free, vendor-neutral playbook for MSPs and the small businesses they serve: what ${TOOLS.length} AI tools do with business data, what you can control when you can't pick the tool, threats from AI, regulated clients, plus a tool directory, client risk assessment, policy builder, incident runbook and staff handout.`;

export const Route = createFileRoute("/ai-security/")({
  head: () => ({
    meta: [
      { title: `${TITLE} · Dry Run Cyber` },
      { name: "description", content: DESC },
      { name: "theme-color", content: "#101319" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "article" },
      { property: "og:url", content: "https://dryruncyber.com/ai-security" },
      { property: "og:image", content: "https://dryruncyber.com/og-ai-security.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "canonical", href: "https://dryruncyber.com/ai-security" },
    ],
  }),
  component: Guide,
});

const CHAPTERS = [
  ["why-now", "Why this is your problem now"],
  ["control", "What you control"],
  ["landscape", "The assistants"],
  ["built-in", "AI inside their apps"],
  ["edges", "Notetakers, browsers, agents"],
  ["threats", "Threats from AI"],
  ["identity", "Accounts and consent"],
  ["platforms", "Platform playbooks"],
  ["data", "Data controls"],
  ["shadow-ai", "Find the shadow AI"],
  ["regulated", "Regulated clients"],
  ["incidents", "When it goes wrong"],
  ["people", "Train the people"],
  ["rollout", "30/60/90 plan"],
] as const;

function Guide() {
  const active = useActiveChapter();
  const { checks } = useChecks();
  const done = Object.values(checks).filter(Boolean).length;
  const bar = useRef<HTMLDivElement>(null);
  useScrollProgress(bar);
  const idx = Math.max(0, CHAPTERS.findIndex(([id]) => id === active));
  return (
    <div className="site min-h-dvh overflow-x-clip">
      <div ref={bar} className="fm-progress" style={{ transform: "scaleX(0)" }} aria-hidden="true" />
      <SkipLink />
      <SiteNav />
      <SourcesProvider sources={SOURCES}>
        <header className="hero-glow relative">
          <div className="relative mx-auto grid max-w-[1320px] gap-6 px-6 pb-9 pt-6 sm:gap-10 sm:pb-14 sm:pt-10 md:px-10 lg:grid-cols-[minmax(0,1fr)_420px] lg:items-end lg:gap-14 lg:pb-20 lg:pt-16">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <Stamp />
                <span className="hud text-[13px] text-site-dim">Free · Vendor-neutral · No sign-up</span>
              </div>
              <div className="mt-4 max-w-[640px] sm:mt-6">
                <FitType
                  as="h1"
                  id="guide-title"
                  label={TITLE}
                  lines={[
                    ["The MSP", 5.74],
                    ["field manual", 9.4923],
                    ["for AI security", 11.0491],
                  ]}
                />
              </div>
              <p className="mt-4 max-w-[44rem] text-[16px] leading-relaxed text-site-mist sm:mt-6 sm:text-[clamp(1.1rem,1.6vw,1.3rem)]">
                Your clients' staff will use AI you didn't pick. This is the practical playbook for what an MSP can still control: the tools and what they
                do with data, the switches in each console, the threats AI brings, and the extra rules for regulated clients. With working tools, not just
                advice.
              </p>
              <div className="mt-5 flex flex-wrap gap-2.5 sm:mt-8 sm:gap-3">
                <a href="/ai-security/assessment" className={`${btn.primary} !px-6 !py-3.5 text-base`}>
                  Assess a client <Arrow size={17} />
                </a>
                <a href="/ai-security/tools" className={`${btn.ghost} !px-6 !py-3.5 text-base`}>
                  Open the tool directory
                </a>
                <a href="#why-now" className={`${btn.quiet} !px-4 !py-3.5 text-base`}>
                  Start reading
                </a>
              </div>
            </div>
            <aside aria-label="About this manual" className="fm-cover p-5 sm:p-7">
              <p className="hud text-[12.5px] fm-gold">Dry Run Cyber · Field manual AI-SEC</p>
              <p className="mt-2 text-[22px] font-extrabold leading-tight" style={{ fontStretch: "115%" }}>
                Securing AI when you can't pick the tool
              </p>
              <div className="fm-rule mt-4" />
              <dl className="fm-spec mt-4">
                <dt>Revision</dt>
                <dd>{REVIEWED}</dd>
                <dt>Coverage</dt>
                <dd>
                  {TOOLS.length} AI tools across {Object.keys(CATEGORY_LABEL).length} categories
                </dd>
                <dt>Chapters</dt>
                <dd>{CHAPTERS.length}, about 40 minutes</dd>
                <dt>Sources</dt>
                <dd>{SOURCES.length}, mostly vendor and regulator pages</dd>
                <dt>Your data</dt>
                <dd>Never leaves your browser</dd>
              </dl>
            </aside>
          </div>
        </header>

        <section aria-labelledby="kit-h" className="mx-auto max-w-[1320px] px-6 pb-10 sm:pb-16 md:px-10">
          <div className="grid gap-6 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-16">
            <div>
              <h2 id="kit-h" className="hud text-[14px] fm-gold">
                The kit
              </h2>
              <p className="mt-2 text-[15px] leading-relaxed text-site-mist">
                {KIT.length} working tools that share answers: the assessment fills the policy builder and the handout.
              </p>
            </div>
            <KitRail />
          </div>
        </section>

        <MobileChapterBar active={active} idx={idx} />

        <div className="mx-auto grid max-w-[1320px] gap-6 px-6 pb-14 sm:gap-12 sm:pb-28 md:px-10 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-16">
          <nav aria-label="Chapters" className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-6">
              <p className="hud text-[12.5px] text-site-dim">In this manual</p>
              <ol className="mt-3 space-y-0.5 border-l border-white/[0.08]">
                {CHAPTERS.map(([id, label], i) => (
                  <li key={id}>
                    <a
                      href={`#${id}`}
                      aria-current={active === id ? "true" : undefined}
                      className="toc-link relative -ml-px flex gap-2.5 border-l border-transparent py-1.5 pl-4 text-[14.5px] text-site-mist transition before:absolute before:-left-px before:top-1/2 before:h-4 before:w-0.5 before:-translate-y-1/2 before:rounded hover:text-site-paper"
                    >
                      <span className={`num w-5 ${active === id ? "fm-gold" : "text-site-dim"}`}>{String(i + 1).padStart(2, "0")}</span>
                      {label}
                    </a>
                  </li>
                ))}
              </ol>
              <div className="panel mt-8 !p-4">
                <p className="text-sm font-semibold">Your checklists</p>
                <p className="mt-1 text-sm text-site-dim">{done ? `${done} items done in this browser.` : "Tick items as you go. They stay in this browser."}</p>
                <KitRail compact />
              </div>
            </div>
          </nav>

          <main id="main" className="min-w-0 max-w-[780px] space-y-0 md:space-y-16">
            <WhyNow />
            <ControlStack />
            <Landscape />
            <BuiltIn />
            <Edges />
            <Threats />
            <Identity />
            <Platforms />
            <DataControls />
            <ShadowAi />
            <Regulated />
            <Incidents />
            <People />
            <Rollout />
            <SourcesSection>
              <h2 id="sources-h" className="text-2xl font-bold">
                Sources
              </h2>
              <p className="mt-3 text-site-mist">
                Checked {REVIEWED} against vendor help centers, terms and admin docs, regulators and standards bodies; press only where it reports an event.
                Admin consoles change monthly; when a click path has moved, the source page wins. Background for IT providers, not legal advice. We aren't
                affiliated with any vendor named here.
              </p>
              <div className="chap-body mt-6" id="sources-body">
                <SourceList />
              </div>
            </SourcesSection>
          </main>
        </div>
      </SourcesProvider>
      <SiteFooter />
      <ChatWidget />
    </div>
  );
}

/** Phones and tablets: a slim bar under the site nav with the current chapter and a contents drop-down. */
function MobileChapterBar({ active, idx }: { active: string; idx: number }) {
  const [open, setOpen] = useState(false);
  const label = CHAPTERS[idx]?.[1] ?? "";
  return (
    <div className="sticky top-[64px] z-20 border-y border-white/[0.06] bg-site-ink/92 backdrop-blur-xl md:top-[76px] lg:hidden">
      <button type="button" aria-expanded={open} aria-controls="m-toc" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 px-6 py-2.5 text-left md:px-10">
        <span className="num fm-gold text-[13px]">{String(idx + 1).padStart(2, "0")}</span>
        <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold">{label}</span>
        <span className="hud text-[12px] text-site-dim">{open ? "Close" : "Contents"}</span>
      </button>
      {open ? (
        <ol id="m-toc" className="max-h-[60dvh] overflow-y-auto border-t border-white/[0.06] px-6 pb-3 md:px-10">
          {CHAPTERS.map(([id, l], i) => (
            <li key={id}>
              <a href={`#${id}`} onClick={() => setOpen(false)} className={`flex gap-3 border-b border-white/[0.05] py-3 text-[15.5px] ${active === id ? "text-site-paper" : "text-site-mist"}`}>
                <span className="num fm-gold w-6">{String(i + 1).padStart(2, "0")}</span>
                {l}
              </a>
            </li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}

function useActiveChapter() {
  const [active, setActive] = useState<string>(CHAPTERS[0][0]);
  useEffect(() => {
    const els = CHAPTERS.map(([id]) => document.getElementById(id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (vis) setActive(vis.target.id);
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return active;
}

/** Thin reading-progress line; written straight to the DOM so scrolling never re-renders the page. */
function useScrollProgress(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const h = document.documentElement;
        const p = h.scrollHeight > h.clientHeight ? h.scrollTop / (h.scrollHeight - h.clientHeight) : 0;
        if (ref.current) ref.current.style.transform = `scaleX(${Math.min(1, Math.max(0, p))})`;
      });
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", on);
    };
  }, [ref]);
}

/** The sources list: folded on phones like the chapters, and opened by any footnote link into it. */
function SourcesSection({ children }: { children: React.ReactNode }) {
  const { ref, open, setOpen, shown } = useFold();
  return (
    <section ref={ref} aria-labelledby="sources-h" data-open={open ? "true" : undefined} className="chap border-t border-white/[0.06] pt-14">
      {children}
      <FoldToggle id="sources-body" open={open} shown={shown} onToggle={() => setOpen((o) => !o)} label="sources" />
    </section>
  );
}
