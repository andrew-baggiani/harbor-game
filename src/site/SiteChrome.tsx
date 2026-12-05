import { NoWidows } from "@/site/NoWidows";
import { FloorIndicator } from "@/site/night/FloorIndicator";
import { useEffect, useState } from "react";
import { QuestHud } from "@/site/quest/QuestHud";

export const CONTACT = "mailto:hello@dryruncyber.com?subject=Dry%20Run%20Cyber%20access";

const LINKS = [
  { href: "/#how-it-works", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
  { href: "/partners", label: "For MSPs" },
  { href: "/ai-security", label: "AI security guide" },
];

/** Sticky site header shared by the public pages. Phones get a menu button for the links that don't fit. */
export function SiteNav() {
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenu(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);
  return (
    <div
      className={`sticky top-0 z-30 transition-colors duration-300 ${
        scrolled || menu
          ? "border-b border-white/[0.06] bg-site-ink/90 backdrop-blur-xl"
          : "border-b border-transparent"
      }`}
    >
      <header className="mx-auto flex max-w-[1320px] items-center justify-between gap-3 px-5 py-2.5 sm:gap-4 sm:px-6 sm:py-3.5 md:px-10 md:py-5">
        <div className="flex shrink-0 items-center gap-3 sm:gap-5">
          <a href="/" aria-label="Dry Run Cyber home" className="inline-flex min-h-[44px] shrink-0 items-center">
            <img
              src="/brand/logo-horizontal.svg"
              alt="Dry Run Cyber"
              className="h-8 w-auto sm:h-10 md:h-12"
            />
          </a>
          <FloorIndicator />
        </div>
        <nav
          aria-label="Primary"
          className="flex items-center gap-3 whitespace-nowrap text-[15px] text-site-mist sm:gap-7"
        >
          {LINKS.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="hidden hover:text-site-paper lg:inline"
            >
              {l.label}
            </a>
          ))}
          <a href="/login" className="hidden hover:text-site-paper sm:inline">
            Sign in
          </a>
          <a
            href="/pricing#trial"
            className="hud inline-flex min-h-[44px] items-center rounded-xl border border-site-violet/70 px-3 text-[15px] text-site-paper transition hover:border-site-violet-hi hover:bg-site-violet/15 sm:min-h-0 sm:px-4 sm:py-2"
          >
            Start free trial
          </a>
          <button
            type="button"
            onClick={() => setMenu((m) => !m)}
            aria-expanded={menu}
            aria-controls="site-menu"
            aria-label={menu ? "Close menu" : "Open menu"}
            className="-mr-2 grid h-11 w-11 place-items-center rounded-lg text-site-paper hover:bg-white/[0.06] lg:hidden"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-6 w-6"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              {menu ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
            </svg>
          </button>
        </nav>
      </header>
      {menu && (
        <nav
          id="site-menu"
          aria-label="Menu"
          className="site-menu absolute inset-x-0 top-full h-[calc(100dvh-64px)] overflow-y-auto border-t border-white/[0.06] bg-site-ink px-5 pb-6 pt-1 lg:hidden"
        >
          <ul className="grid text-[17px]">
            {[...LINKS, { href: "/login", label: "Sign in" }].map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  onClick={() => setMenu(false)}
                  className="flex min-h-[52px] items-center justify-between border-b border-white/[0.05] text-site-paper"
                >
                  {l.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

const FOOTER: [string, [string, string][]][] = [
  [
    "The training",
    [
      ["How it works", "/#night"],
      ["The whole week", "/week"],
      ["Sample record", "/sample-record"],
      ["Control coverage", "/coverage"],
    ],
  ],
  [
    "For MSPs",
    [
      ["Partner program", "/partners"],
      ["Pricing", "/pricing"],
      ["Partner sign in", "/login"],
    ],
  ],
  [
    "Resources",
    [
      ["AI security guide", "/ai-security"],
      ["Developers and API", "/developers"],
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
      ["Credits", "/credits"],
    ],
  ],
];

export function SiteFooter() {
  return (
    <>
      <NoWidows />
      <QuestHud />

      <footer className="border-t border-white/[0.06]">
        <div className="site-foot mx-auto grid max-w-[1320px] grid-cols-2 gap-x-6 gap-y-6 px-6 pb-6 pt-9 sm:grid-cols-3 sm:gap-10 sm:pb-10 sm:pt-14 md:px-10 lg:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,0.6fr))] lg:gap-12 lg:pt-20">
          <div className="col-span-2 sm:col-span-3 lg:col-span-1">
            <a href="/" aria-label="Dry Run Cyber home" className="inline-flex">
              <img
                src="/brand/logo-horizontal.svg"
                alt=""
                className="h-9 w-auto"
              />
            </a>
            <p className="mt-3 max-w-[22rem] text-[14.5px] leading-relaxed text-site-mist sm:mt-4 sm:text-[15px]">
              Security awareness training played as a night shift, with a record your clients can
              hand an auditor.
            </p>
            <a
              href="mailto:hello@dryruncyber.com"
              className="mt-1 inline-flex min-h-[44px] items-center text-[15px] text-site-paper underline sm:mt-4 sm:min-h-0 decoration-white/20 underline-offset-4 hover:decoration-white/60"
            >
              hello@dryruncyber.com
            </a>
          </div>
          {FOOTER.map(([title, links], gi) => (
            <nav key={title} aria-label={title} className={gi === 2 ? "col-span-2 sm:col-span-1" : undefined}>
              <p className="text-[13px] font-semibold text-site-paper">{title}</p>
              <ul className={`mt-1.5 text-[14.5px] sm:mt-3.5 sm:block sm:space-y-2.5 ${gi === 2 ? "grid grid-cols-2 gap-x-6" : ""}`}>
                {links.map(([label, href]) => (
                  <li key={href}>
                    <a
                      href={href}
                      className="flex min-h-[40px] items-center text-site-dim transition-colors hover:text-site-paper sm:inline sm:min-h-0"
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div aria-hidden="true" className="foot-mark mx-auto hidden max-w-[1320px] px-6 sm:block md:px-10">
          <span>Dry Run</span>
        </div>
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-white/[0.05] px-6 pb-24 pt-5 text-[13px] sm:gap-3 sm:pt-6 text-site-dim sm:pb-8 md:px-10">
          <span>© {new Date().getFullYear()} Dry Run Cyber LLC</span>
          <span className="hidden md:inline" title="Look closely at the screens, desks and samples.">
            Five security red flags are hidden on this site.
          </span>
          <span>Made for MSPs and the people they protect.</span>
        </div>
      </footer>
    </>
  );
}

export function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-site-paper focus:px-3 focus:py-2 focus:text-site-ink"
    >
      Skip to content
    </a>
  );
}
