import { NoWidows } from "@/site/NoWidows";
import { FloorIndicator } from "@/site/night/FloorIndicator";
import { useEffect, useState } from "react";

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
      <header className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-6 py-3.5 md:px-10 md:py-5">
        <div className="flex shrink-0 items-center gap-3 sm:gap-5">
          <a href="/" aria-label="Dry Run Cyber home" className="shrink-0">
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
          {LINKS.map((l, i) => (
            <a
              key={l.href}
              href={l.href}
              className={`hidden hover:text-site-paper ${i === 0 ? "lg:inline" : "md:inline"}`}
            >
              {l.label}
            </a>
          ))}
          <a href="/login" className="hidden hover:text-site-paper sm:inline">
            Sign in
          </a>
          <a
            href="/pricing#trial"
            className="hud rounded-xl border border-site-violet/70 px-3 py-1.5 text-[15px] text-site-paper transition hover:border-site-violet-hi hover:bg-site-violet/15 sm:px-4 sm:py-2"
          >
            Start free trial
          </a>
          <button
            type="button"
            onClick={() => setMenu((m) => !m)}
            aria-expanded={menu}
            aria-controls="site-menu"
            aria-label={menu ? "Close menu" : "Open menu"}
            className="-mr-1.5 grid h-10 w-10 place-items-center rounded-lg text-site-paper hover:bg-white/[0.06] md:hidden"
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
          className="border-t border-white/[0.06] px-6 pb-5 pt-2 md:hidden"
        >
          <ul className="grid text-[17px]">
            {[...LINKS, { href: "/login", label: "Sign in" }].map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  onClick={() => setMenu(false)}
                  className="block border-b border-white/[0.05] py-3.5 text-site-paper"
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
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
    ],
  ],
];

export function SiteFooter() {
  return (
    <>
      <NoWidows />

      <footer className="border-t border-white/[0.06]">
        <div className="mx-auto grid max-w-[1320px] gap-10 px-6 pb-10 pt-14 md:px-10 lg:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,0.6fr))] lg:gap-12 lg:pt-20">
          <div>
            <a href="/" aria-label="Dry Run Cyber home" className="inline-flex">
              <img
                src="/brand/logo-horizontal.svg"
                alt=""
                className="h-9 w-auto"
              />
            </a>
            <p className="mt-4 max-w-[22rem] text-[15px] leading-relaxed text-site-mist">
              Security awareness training played as a night shift, with a record your clients can
              hand an auditor.
            </p>
            <a
              href="mailto:hello@dryruncyber.com"
              className="mt-4 inline-block text-[15px] text-site-paper underline decoration-white/20 underline-offset-4 hover:decoration-white/60"
            >
              hello@dryruncyber.com
            </a>
          </div>
          {FOOTER.map(([title, links]) => (
            <nav key={title} aria-label={title}>
              <p className="text-[13px] font-semibold text-site-paper">{title}</p>
              <ul className="mt-3.5 space-y-2.5 text-[14.5px]">
                {links.map(([label, href]) => (
                  <li key={href}>
                    <a
                      href={href}
                      className="text-site-dim transition-colors hover:text-site-paper"
                    >
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div aria-hidden="true" className="foot-mark mx-auto max-w-[1320px] px-6 md:px-10">
          <span>Dry Run</span>
        </div>
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-3 border-t border-white/[0.05] px-6 pb-24 pt-6 text-[13px] text-site-dim sm:pb-8 md:px-10">
          <span>© {new Date().getFullYear()} Dry Run Cyber LLC</span>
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
