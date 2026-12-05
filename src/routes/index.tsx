import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ChatWidget } from "@/site/ChatWidget";
import { FitType } from "@/site/FitType";
import { PortalPreview } from "@/site/PortalPreview";
import { ShiftScrubber } from "@/site/ShiftScrubber";
import { ConsequenceChain } from "@/site/ConsequenceChain";
import { NightSky } from "@/site/night/NightSky";
import { Reticle, useMagnetic } from "@/site/night/Reticle";
import { CountUp, prefersReducedMotion, useInView } from "@/site/motion";

import { SiteFooter, SiteNav, SkipLink } from "@/site/SiteChrome";
import { AGENTS_ENTRY, AI_ENTRY, WEEK } from "@/game/week";
import { minutesFor, weekMinutes } from "@/content/week/order";
import phishing from "@/content/scenarios/mon-02-phishing.json";
import { Arrow, Check, Pill, btn } from "@/portal/ui";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Dry Run Cyber: rehearse the attack before it's real" },
      {
        name: "description",
        content:
          "Employees work one night shift and meet phishing, fake IT calls, tailgaters and wire fraud as they happen. Every decision is recorded against NIST, CIS, HIPAA and CMMC controls.",
      },
      { name: "theme-color", content: "#101319" },
      { property: "og:title", content: "Dry Run Cyber: rehearse the attack before it's real" },
      {
        property: "og:description",
        content:
          "First-person security awareness training your team actually plays. A week of night shifts, role tracks and monthly reminders, every decision mapped to compliance controls.",
      },
      { property: "og:image", content: "https://dryruncyber.com/og.jpg" },
      { property: "og:url", content: "https://dryruncyber.com/" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "apple-touch-icon", href: "/brand/apple-touch-icon.png" },
    ],
  }),
  component: Landing,
});

function Landing() {
  const phone = usePhone();
  return (
    <div className="site min-h-dvh overflow-x-clip">
      <SkipLink />
      <SiteNav />
      <main id="main">
        <Hero phone={phone} />
        <Definition />
        <TryOne />
        <Cast />
        <TwoWays />
        <Night />
        <Later />
        <Evidence />
        <Founder />
        <HowItWorks />
        <ForMsps />
        <Close />
      </main>
      <SiteFooter />
      <ChatWidget />
    </div>
  );
}

/* ---------------------------------------------------------------- hero: the game, first person */

function usePhone() {
  const [phone, setPhone] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const on = () => setPhone(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return phone;
}

function Hero({ phone }: { phone: boolean | null }) {
  const ref = useRef<HTMLElement>(null);
  useMagnetic(ref);
  return (
    <section ref={ref} aria-labelledby="hero-title" className="hero-glow hero-night relative">
      <NightSky avoid=".tw-avoid" />
      <Reticle zone={ref} />
      <div className="relative mx-auto grid max-w-[1320px] items-center gap-5 px-6 pb-10 pt-3 sm:gap-8 sm:pb-24 sm:pt-8 md:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)] lg:items-start lg:gap-x-14 lg:gap-y-9 lg:pb-28 lg:pt-12">
        <p className="tw-avoid hud-chip justify-self-start text-[13px] sm:text-[15px] lg:col-span-2">
          <kbd>New</kbd>
          First-person security training
        </p>
        <div className="tw-avoid">
          <FitHeadline />
          <p className="mt-4 max-w-[32rem] text-[16px] leading-relaxed text-site-mist sm:mt-7 sm:text-lg">
            <span className="sm:hidden">
              A game your team actually plays, with every decision recorded against the controls
              you're audited on.
            </span>
            <span className="hidden sm:inline">
              A game your team actually plays, not a video they mute in another tab. A week of night
              shifts built on real attacks, playable in 3D or as a quick click-through, with every
              decision recorded against the controls you're audited on.
            </span>
          </p>
          <div className="-mx-6 mt-6 sm:hidden">
            <HeroFigure mode="tap" active={phone === true} bleed />
          </div>
          <div className="mt-5 grid grid-cols-1 gap-2.5 sm:mt-8 sm:flex sm:flex-wrap sm:items-center sm:gap-4">
            <a
              href="/pricing#trial"
              data-magnetic
              className={`${btn.primary} w-full justify-center !px-6 !py-3 text-base sm:w-auto sm:!py-3.5`}
            >
              Start free trial <Arrow size={17} />
            </a>
            <a
              href="#night"
              data-magnetic
              className={`${btn.ghost} w-full justify-center !px-6 !py-3 text-base sm:w-auto sm:!py-3.5`}
            >
              See what's in a shift
            </a>
          </div>
          <p className="mt-3 text-[15px] text-site-mist sm:mt-4">
            Run IT for other businesses?{" "}
            <a
              href="/partners"
              className="text-site-paper underline decoration-white/25 underline-offset-4 transition hover:decoration-white/70"
            >
              See the partner program
            </a>
          </p>
          <a
            href="#evidence-title"
            className="group mt-6 block max-w-[34rem] sm:mt-8"
            aria-label="Mapped frameworks: see a sample record"
          >
            <span className="text-[13px] text-site-dim transition group-hover:text-site-paper">
              Every decision maps to the controls you're audited on
            </span>
            <span className="mt-2.5 flex flex-wrap gap-2">
              {["NIST 800-53", "NIST 800-171", "CMMC L2", "HIPAA", "CIS v8.1", "NIST CSF 2.0"].map(
                (f) => (
                  <Pill key={f} tone="dim">
                    {f}
                  </Pill>
                ),
              )}
            </span>
          </a>
        </div>
        <div className="tw-avoid hidden sm:block">
          <HeroFigure mode="auto" active={phone === false} />
        </div>
      </div>
    </section>
  );
}

/** The headline as one solid block: every line is sized from its measured width (Archivo, 800, width 125)
 *  so all four end on the same edge at any screen size. Ratios are line width at font-size 1; see --w. */
const HEAD_LINES: [string, number][] = [
  ["Rehearse", 7.082],
  ["the attack", 7.9436],
  ["before it\u2019s", 7.8611],
  ["real.", 3.7311],
];
const CLOSE_LINES: [string, number][] = [
  ["Run it", 4.2908],
  ["before it", 6.7291],
  ["runs you.", 6.9931],
];

function FitHeadline() {
  return (
    <FitType
      as="h1"
      id="hero-title"
      label="Rehearse the attack before it's real."
      lines={HEAD_LINES}
    />
  );
}

/** Real frames from the game: a slow cross-fade with a drift, each with the moment it shows. Images only, so the
 *  hero is light on a phone; the game itself is a click away for anyone on a team. */
const REEL = [
  {
    src: "/brand/game/office",
    label: "Tuesday, 21:04",
    line: "Floor 14. Accounts is at your desk, and the guy at the next desk wants to tell you about his kayak.",
  },
  {
    src: "/brand/game/invoice",
    label: "Accounts payable",
    line: "The vendor's bank details changed last night. The invoice is due today. What do you do?",
  },
  {
    src: "/brand/game/copilot",
    label: "AI at work",
    line: "You asked Copilot for last year's team budget. It answered with everyone's salary.",
  },
];

function HeroFigure({
  bleed = false,
}: {
  active?: boolean;
  mode?: "auto" | "tap";
  bleed?: boolean;
}) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setAt((i) => (i + 1) % REEL.length), 5200);
    return () => window.clearInterval(id);
  }, []);
  const now = REEL[at]!;
  return (
    <figure>
      <div
        className={bleed ? "" : "brackets lock-in"}
        style={
          (bleed
            ? { "--arm": "26px", "--stroke": "4px", "--inset": "10px" }
            : {
                "--arm": "clamp(22px, 4vw, 48px)",
                "--stroke": "clamp(4px, 0.8vw, 8px)",
                "--inset": "clamp(-20px, -2vw, -10px)",
              }) as React.CSSProperties
        }
      >
        <div
          className={`relative overflow-hidden bg-site-ink-2 ${
            bleed
              ? "aspect-[16/10] border-y border-site-violet/30"
              : "aspect-[16/10] rounded-[18px] ring-1 ring-site-violet/40 shadow-[0_40px_120px_-30px_rgba(139,44,245,0.55)]"
          }`}
        >
          {REEL.map((r, i) => (
            <picture key={r.src}>
              <source media="(max-width: 900px)" srcSet={`${r.src}-sm.webp`} />
              <img
                src={`${r.src}.webp`}
                alt={i === at ? r.line : ""}
                aria-hidden={i !== at}
                loading={i === 0 ? "eager" : "lazy"}
                className={`reel-frame absolute inset-0 h-full w-full object-cover ${i === at ? "is-on" : ""}`}
              />
            </picture>
          ))}
          <div aria-hidden="true" className="reel-grade pointer-events-none absolute inset-0" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 pb-3.5 pt-12 sm:px-6 sm:pb-5">
            <p key={now.label} className="reel-caption">
              <span className="font-game text-[11px] tracking-[0.2em] text-[#c4a574] sm:text-xs">
                {now.label.toUpperCase()}
              </span>
              <span className="mt-1 block max-w-[46ch] text-[14px] leading-snug text-site-paper sm:text-[15.5px]">
                {now.line}
              </span>
            </p>
            <span className="mt-3 flex gap-1.5" aria-hidden="true">
              {REEL.map((r, i) => (
                <span
                  key={r.src}
                  className="relative h-1 w-9 overflow-hidden rounded-full bg-white/25"
                >
                  <span
                    key={i === at ? `on-${at}` : "off"}
                    className={`reel-tick absolute inset-y-0 left-0 bg-[#c4a574] ${i === at ? "is-on" : i < at ? "w-full" : "w-0"}`}
                  />
                </span>
              ))}
            </span>
          </div>
        </div>
      </div>
      <figcaption className={`text-sm text-site-dim ${bleed ? "mt-3 px-6" : "mt-6"}`}>
        Straight from the game: the real floor, the real cast and the real screens.
      </figcaption>
    </figure>
  );
}

/* ---------------------------------------------------------------- the cast: who you play and who you meet */

const PLAYERS = [
  { id: "priya", name: "Priya", line: "Late twenties. Notices everything." },
  { id: "marcus", name: "Marcus", line: "Mid forties. Hard to rattle." },
  { id: "jen", name: "Jen", line: "Mid fifties. Seen every trick twice." },
  { id: "danny", name: "Danny", line: "Early twenties. First real job." },
];
const CAST = [
  { id: "courier", name: "The courier", line: "Hands full. Needs the door." },
  { id: "night-desk", name: "Night desk", line: "Knows every badge in the building." },
  { id: "maya", name: "Maya, Accounts", line: "Always one invoice from the weekend." },
  { id: "next-desk", name: "The next desk", line: "Has a story about his kayak." },
  { id: "admin", name: "IT", line: "The real one. Probably." },
  { id: "contractor", name: "The contractor", line: "Temporary badge, reasonable request." },
  { id: "last-day", name: "Last day", line: "Taking a few things home." },
  { id: "at-home", name: "At home", line: "The weekend has scams too." },
];

function Cast() {
  return (
    <section
      aria-labelledby="cast-title"
      className="cast-stage relative overflow-hidden border-t border-white/[0.06]"
    >
      <div className="mx-auto max-w-[1320px] px-6 py-11 sm:py-28 md:px-10">
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-end">
          <h2
            id="cast-title"
            className="display section-head text-[29px] sm:text-[46px] lg:text-[58px]"
          >
            Pick who you are.
            <br />
            Meet who you'll doubt.
          </h2>
          <p className="max-w-[34rem] text-[16px] leading-relaxed text-site-mist sm:text-[17px]">
            Every learner chooses who they play. Then the same people turn up night after night:
            some need your help, some need your badge, and one of them is lying.
            <span className="hidden sm:inline"> Hover to say hello.</span>
          </p>
        </div>
        <ul className="rail-sm -mx-6 mt-6 flex gap-3 px-6 sm:mx-0 sm:mt-12 sm:grid sm:grid-cols-4 sm:gap-5 sm:px-0">
          {PLAYERS.map((p) => (
            <li
              key={p.id}
              className="cast-card group relative w-[9.5rem] shrink-0 snap-start overflow-hidden rounded-2xl border border-white/10 sm:w-auto bg-gradient-to-b from-site-violet/[0.14] to-white/[0.02]"
            >
              <img
                src={`/brand/cast/${p.id}.webp`}
                alt={`${p.name}, a playable character`}
                loading="lazy"
                className="cast-figure mx-auto h-44 w-auto pt-4 sm:h-80 sm:pt-5"
              />
              <div className="px-3.5 pb-3.5 pt-2 sm:px-5 sm:pb-5">
                <p className="font-game text-[11px] tracking-[0.2em] text-[#c4a574]">PLAYABLE</p>
                <p className="mt-0.5 text-lg font-bold" style={{ fontStretch: "112%" }} data-no-glue>
                  {p.name}
                </p>
                <p className="text-[13.5px] leading-snug text-site-dim sm:text-[14px]">{p.line}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-7 font-game text-xs tracking-[0.22em] text-site-dim sm:mt-14">THE NIGHT SHIFT</p>
        <ul className="cast-strip rail-sm -mx-6 mt-3 flex snap-x gap-3 overflow-x-auto px-6 pb-3 sm:mx-0 sm:mt-4 sm:grid sm:px-0 sm:grid-cols-8 sm:overflow-visible">
          {CAST.map((c) => (
            <li
              key={c.id}
              className="cast-card group w-32 shrink-0 snap-start rounded-xl border border-white/[0.07] bg-white/[0.025] sm:w-auto"
            >
              <img
                src={`/brand/cast/${c.id}.webp`}
                alt=""
                loading="lazy"
                className="cast-figure mx-auto h-32 w-auto pt-3 sm:h-44"
              />
              <div className="px-3 pb-3 pt-1.5">
                <p className="text-[14px] font-semibold leading-tight">{c.name}</p>
                <p className="mt-0.5 text-[12.5px] leading-snug text-site-dim">{c.line}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- two ways to take it */

function TwoWays() {
  return (
    <section aria-labelledby="ways-title" className="border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1320px] px-6 py-11 sm:py-28 md:px-10">
        <h2
          id="ways-title"
          className="display section-head max-w-[18ch] text-[29px] sm:text-[46px] lg:text-[58px]"
        >
          Play it. Or click through it.
        </h2>
        <p className="mt-4 max-w-[40rem] text-[16px] leading-relaxed text-site-mist sm:mt-5 sm:text-[17px]">
          Not everyone wants to walk around a 3D office, and nobody should fail training for it.
          Every shift comes both ways: the same decisions on the same screens, and learners can
          switch at any point without losing their place. Both count the same on the record.
        </p>
        <div className="rail-md -mx-6 mt-6 flex gap-3 px-6 sm:mt-12 md:mx-0 md:grid md:grid-cols-2 md:gap-5 md:px-0">
          {[
            {
              img: "/brand/game/office-sm.webp",
              tag: "THE GAME",
              title: "Walk the floor",
              body: "First person, over the shoulder. Follow the gold beam to each decision, poke around for hidden slip-ups, and watch your calls come back later in the night.",
              time: "About 10 to 20 minutes a shift",
            },
            {
              img: "/brand/game/clickthrough.webp",
              tag: "THE CLICK-THROUGH",
              title: "Just the decisions",
              body: "One screen after another: the email, the call, the Copilot answer, then the choice. No walking, no controls to learn, the same record at the end.",
              time: "About 6 to 12 minutes a shift",
            },
          ].map((w) => (
            <article
              key={w.tag}
              className="w-[84%] max-w-[24rem] shrink-0 snap-start overflow-hidden rounded-2xl border border-white/10 bg-site-ink-2 md:w-auto md:max-w-none"
            >
              <div className="aspect-[16/10] overflow-hidden border-b border-white/10 bg-[#0b0d12]">
                <img
                  src={w.img}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="p-4 sm:p-7">
                <p className="font-game text-xs tracking-[0.2em] text-[#c4a574]">{w.tag}</p>
                <h3 className="mt-1 text-xl font-bold sm:mt-2 sm:text-2xl" style={{ fontStretch: "112%" }}>
                  {w.title}
                </h3>
                <p className="mt-2 text-[15px] text-site-mist sm:text-base">{w.body}</p>
                <p className="mt-3 text-[14px] text-site-dim sm:mt-4">{w.time}</p>
              </div>
            </article>
          ))}
        </div>
        <dl className="ways-stats mt-7 grid gap-3 border-t border-white/[0.08] pt-5 sm:mt-12 sm:grid-cols-3 sm:gap-6 sm:pt-8">
          <div>
            <dt className="text-[14px] text-site-dim">The whole week, in the game</dt>
            <dd className="mt-0.5 text-[22px] font-bold sm:mt-1 sm:text-3xl" style={{ fontStretch: "112%" }}>
              About <CountUp to={Math.round(weekMinutes() / 5) * 5} /> minutes
            </dd>
          </div>
          <div>
            <dt className="text-[14px] text-site-dim">Or as a click-through</dt>
            <dd className="mt-0.5 text-[22px] font-bold sm:mt-1 sm:text-3xl" style={{ fontStretch: "112%" }}>
              About <CountUp to={Math.round(weekMinutes("course") / 5) * 5} /> minutes
            </dd>
          </div>
          <div>
            <dt className="text-[14px] text-site-dim">Spread over a year, one shift a month</dt>
            <dd className="mt-0.5 text-[22px] font-bold sm:mt-1 sm:text-3xl" style={{ fontStretch: "112%" }}>
              <CountUp to={10} ms={700} /> to <CountUp to={15} ms={900} /> minutes a month
            </dd>
          </div>
        </dl>
        <p className="mt-4 max-w-[44rem] text-[13.5px] text-site-dim sm:mt-6 sm:text-[14px]">
          Shifts open in order, one at a time, so nobody gets a two-hour assignment on day one.
          That's in line with how most programs run: short annual courses plus a few minutes a
          month.
        </p>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- try one: a real one-decision dry run */

type Pick = null | "report" | "click" | "reply";

const OUTCOME: Record<Exclude<Pick, null>, { good: boolean; title: string; body: string }> = {
  report: {
    good: true,
    title: "Good call.",
    body: "Elena is in the board meeting and never sent it. A call to a number you already trust is the one check an email can't fake.",
  },
  click: {
    good: false,
    title: "That money is gone.",
    body: "The new account belongs to the attacker, and a cleared wire is hard to pull back. Here it cost nothing. That's the point.",
  },
  reply: {
    good: false,
    title: "Your reply went to them.",
    body: "The address is one word off your company's. They'll gladly confirm it's real, and now they know you're ready to pay.",
  },
};

const FLAGS = [
  { id: "from", text: "The sender's domain is hollisgrant-co.com, not hollisgrant.com." },
  { id: "clock", text: "Pay today, and a reason you can't call to check." },
  { id: "acct", text: "New bank details arriving by email. That's the whole fraud." },
];

function TryOne() {
  const [pick, setPick] = useState<Pick>(null);
  const [peek, setPeek] = useState(false);
  // The pressure the game puts on it: the payment run closes at 5:00, and the clock runs while you read.
  const clockRef = useRef<HTMLParagraphElement>(null);
  const onScreen = useInView(clockRef, { once: false, margin: "0px" });
  const [left, setLeft] = useState(8 * 60);
  useEffect(() => {
    if (pick || !onScreen || prefersReducedMotion()) return;
    const id = window.setInterval(() => setLeft((l) => Math.max(0, l - 1)), 1000);
    return () => window.clearInterval(id);
  }, [pick, onScreen]);
  const out = pick ? OUTCOME[pick] : null;
  const flagged = pick !== null;

  return (
    <section aria-labelledby="try-title" className="border-t border-white/[0.06]">
      <div className="mx-auto grid max-w-[1320px] items-start gap-6 px-6 py-11 sm:gap-14 sm:py-24 md:px-10 lg:grid-cols-[1fr_minmax(0,500px)] lg:gap-16 lg:py-28 xl:gap-24">
        <div className="lg:sticky lg:top-28">
          <h2
            id="try-title"
            className="display section-head text-[29px] sm:text-[46px] lg:text-[58px]"
          >
            Try one decision.
          </h2>
          <p className="mt-4 max-w-[30rem] text-[16px] leading-relaxed text-site-mist sm:mt-6 sm:text-lg">
            In the game this lands on your desk while finance is waiting on you and the clock says
            4:52. Here it's just the email. What do you do?
          </p>
          <div
            className={`try-clock mt-5 sm:mt-10 lg:mt-16 ${pick ? "is-stopped" : left < 120 ? "is-late" : ""}`}
          >
            <p className="hud text-[13px] tracking-[0.2em]">
              {pick ? "Clock stopped" : "Payment run closes in"}
            </p>
            <p className="try-clock-n display tabular-nums" aria-hidden={!pick ? "true" : undefined}>
              {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
            </p>
          </div>
        </div>
        <div className="relative">
          <p
            ref={clockRef}
            className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[14px] text-site-mist sm:mb-6 sm:text-[15px]"
          >
            <span>
              {pick ? "Here's what was hiding in it." : "Landed in your inbox at 4:52 PM."}
            </span>

          </p>
          <div
            className="brackets"
            style={
              {
                "--arm": "clamp(28px, 6vw, 44px)",
                "--stroke": "clamp(5px, 1.2vw, 8px)",
                "--inset": "clamp(-22px, -3vw, -12px)",
                "--c": out
                  ? out.good
                    ? "var(--color-site-mint)"
                    : "var(--color-site-alarm)"
                  : "var(--color-site-violet)",
              } as React.CSSProperties
            }
          >
            <article aria-label="Practice email" className="try-mail panel !p-0 overflow-hidden text-[14.5px] sm:text-[15px]">
              <div className="border-b border-white/[0.06] px-5 py-4">
                <p className="font-semibold">Supplier bank change: please pay today</p>
                <p className="mt-1.5 text-site-mist">
                  Elena Park, CFO{" "}
                  <span className="flag brackets inline-block" data-on={flagged}>
                    <button
                      type="button"
                      onMouseEnter={() => setPeek(true)}
                      onMouseLeave={() => setPeek(false)}
                      onFocus={() => setPeek(true)}
                      onBlur={() => setPeek(false)}
                      className="text-left text-site-mist underline decoration-dotted decoration-white/25 underline-offset-4"
                    >
                      &lt;elena.park@hollisgrant-co.com&gt;
                    </button>
                  </span>
                </p>
                <p className="mt-0.5 text-site-dim">To: you@hollisgrant.com</p>
              </div>
              <div className="space-y-3 px-5 py-5 leading-relaxed text-site-mist">
                <p>
                  Quick one before I walk into the board meeting. Tollbrook Freight moved banks.
                </p>
                <p>
                  Please update their details and release{" "}
                  <span
                    className="flag brackets inline-block font-semibold text-site-paper"
                    data-on={flagged}
                  >
                    today's $48,200 payment
                  </span>{" "}
                  to the account below.{" "}
                  <span className="flag brackets inline-block" data-on={flagged}>
                    I'm in meetings all afternoon, so don't call
                  </span>
                  . Just reply when it's done.
                </p>
                <div className="flag brackets block" data-on={flagged}>
                  <div className="rounded-xl border border-white/10 bg-black/25 px-4 py-3 text-[14px]">
                    <p className="text-site-dim">New account</p>
                    <p className="num mt-0.5 font-semibold text-site-paper">
                      Tollbrook Freight · account ending 7731
                    </p>
                  </div>
                </div>
                <p className="pt-1 text-site-dim">Elena</p>
              </div>
              <div className="flex min-h-9 items-center border-t border-white/[0.06] px-5 py-2 text-[13px] text-site-dim">
                {peek || flagged ? (
                  <span>
                    Replies go to <span className="text-site-alarm">hollisgrant-co.com</span>, not
                    your company's domain.
                  </span>
                ) : (
                  <span>Check who a reply actually goes to before you send one.</span>
                )}
              </div>
            </article>
          </div>

          <div className="mt-6 min-h-[164px] sm:mt-10" aria-live="polite">
            {!out ? (
              <div
                role="group"
                aria-label="What do you do?"
                className="grid gap-2.5 sm:max-w-[24rem]"
              >
                <DemoButton onClick={() => setPick("report")}>
                  Call Elena on the number you already have
                </DemoButton>
                <DemoButton onClick={() => setPick("click")}>Update the details and pay</DemoButton>
                <DemoButton onClick={() => setPick("reply")}>
                  Reply to check it's really her
                </DemoButton>
              </div>
            ) : (
              <div>
                <div className="flex items-start gap-4">
                  {out.good && (
                    <svg
                      viewBox="0 0 300 260"
                      className="mt-1 h-9 w-10 shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        className="check-draw"
                        d="M28 190 L66 226 L282 14"
                        fill="none"
                        stroke="var(--color-site-mint)"
                        strokeWidth="34"
                        strokeLinejoin="miter"
                      />
                    </svg>
                  )}
                  <div>
                    <p className="text-xl font-bold" style={{ fontStretch: "112%" }}>
                      {out.title}
                    </p>
                    <p className="mt-1.5 max-w-[30rem] leading-relaxed text-site-mist">
                      {out.body}
                    </p>
                  </div>
                </div>
                <ul className="mt-5 space-y-1.5 text-[15px] text-site-mist">
                  {FLAGS.map((f) => (
                    <li key={f.id} className="flex gap-3">
                      <span
                        aria-hidden="true"
                        className="mt-[9px] h-[2px] w-3 shrink-0 bg-site-alarm"
                      />
                      {f.text}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => setPick(null)}
                  className={`${btn.ghost} mt-6 !py-2 text-[15px]`}
                >
                  Run it again
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function DemoButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[48px] rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left text-[15px] font-semibold text-site-paper transition hover:border-site-violet hover:bg-site-violet/10"
    >
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- the night */

const BEATS: [string, string][] = [
  ["The door", "Someone with full hands needs it held. They don't have a badge on."],
  ["The inbox", "A password reset that looks exactly like the real one."],
  ["The call", "IT is on the line and needs the code that just hit your phone."],
  ["The drive", "A USB stick by the elevator, labeled with this quarter's bonuses."],
  ["The wire", "The CFO, in a hurry, with new bank details for a supplier. Today."],
  ["The update", "A pop-up that wants a restart in the middle of a deadline."],
  ["The push", "A sign-in approval you didn't start. Then another. Then another."],
  ["The send", "Autocomplete offers the wrong Mark, and he's outside the company."],
  ["The desk", "End of shift. What's left out, and who walks past it."],
];

function Night() {
  return (
    <section id="night" aria-labelledby="night-title" className="border-t border-site-rule">
      <div className="mx-auto grid max-w-[1320px] gap-6 px-6 py-11 sm:gap-12 sm:py-24 md:px-10 lg:gap-16 lg:py-28">
        <div className="grid gap-3 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-end lg:gap-16">
          <h2
            id="night-title"
            className="display section-head text-[29px] sm:text-[46px] lg:text-[58px]"
          >
            Monday night. Nine decisions.
          </h2>
          <p className="max-w-[26rem] text-[16px] leading-relaxed text-site-mist sm:text-lg">
            No slides and no quiz at the end. People walk the floor, open the apps, take the calls,
            and decide. About twenty minutes a night.
          </p>
        </div>
        <ShiftScrubber beats={BEATS} label="Monday's nine decisions" />
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- consequences */

const LATER = [
  {
    now: "You plug in the drive to see whose it is.",
    gap: "75 seconds later",
    later:
      "The printer by the hot desks wakes up on its own and starts spitting out garbage. Then IT calls about strange traffic from your floor.",
  },
  {
    now: "You send the manifest to the Mark that autocomplete picked. Wrong Mark.",
    gap: "60 seconds later",
    later:
      "A stranger calls the desk. He doesn't work for you, and he's holding a file full of your customers' names and addresses.",
  },
  {
    now: "You hold the door for the courier.",
    gap: "End of shift",
    later: "There's a parcel on a desk that wasn't there before.",
  },
  {
    now: 'On Monday you read a sign-in code to "IT" over the phone.',
    gap: "Friday",
    later:
      "Every screen on the floor says your files are unavailable, unless you called it in earlier in the week.",
  },
];

function Later() {
  return (
    <section aria-labelledby="later-title" className="later-glow relative">
      <div className="mx-auto max-w-[1320px] px-6 py-11 sm:py-24 md:px-10 lg:py-28">
        <h2
          id="later-title"
          className="display section-head max-w-[18ch] text-[29px] sm:text-[46px] lg:text-[58px]"
        >
          Mistakes don't end the scene. They come back.
        </h2>
        <p className="mt-4 max-w-[36rem] text-[16px] leading-relaxed text-site-mist sm:mt-6 sm:text-lg">
          Nobody gets a red X and a lecture. The night carries on, and what you did shows up later,
          the way it would at work.
        </p>
        <div className="mt-6 sm:mt-10 lg:mt-14">
          <ConsequenceChain items={LATER} />
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- evidence */

const FRAMEWORK: Record<string, string> = {
  "NIST_800-53r5": "NIST SP 800-53 Rev. 5",
  "NIST_800-171r2": "NIST SP 800-171 Rev. 2",
  CMMC_L2: "CMMC Level 2",
  HIPAA: "HIPAA Security Rule",
  "CIS_v8.1": "CIS Controls v8.1",
  "CSF_2.0": "NIST CSF 2.0",
};

function Evidence() {
  const controls = Object.entries((phishing as { controls: Record<string, string[]> }).controls);
  return (
    <section
      aria-labelledby="evidence-title"
      className="mx-auto max-w-[1320px] px-6 py-11 sm:py-24 md:px-10 lg:py-28"
    >
      <div className="grid gap-9 sm:gap-14 lg:grid-cols-[1fr_minmax(0,620px)] lg:gap-20">
        <div>
          <h2
            id="evidence-title"
            className="display section-head text-[29px] sm:text-[46px] lg:text-[58px]"
          >
            Every decision is evidence.
          </h2>
          <p className="mt-4 max-w-[30rem] text-[16px] leading-relaxed text-site-mist sm:mt-6 sm:text-lg">
            The record shows what each person actually did, when, and which requirement it covers.
            It reads like an audit artifact, not a completion certificate.
          </p>
          <div className="mt-5 flex flex-wrap gap-3 sm:mt-8">
            <a href="/sample-record" className={btn.primary}>
              See a sample record <Arrow size={16} />
            </a>
            <a href="/coverage" className={btn.ghost}>
              Control coverage
            </a>
          </div>
          <p className="mt-4 max-w-[30rem] text-[14px] leading-relaxed text-site-dim sm:mt-6 sm:text-[15px]">
            Records hold work email, choices and scores, nothing else, and only your admins, and
            your MSP if you have one, can see them.{" "}
            <a
              href="/privacy"
              className="text-site-paper underline decoration-white/25 underline-offset-4"
            >
              Privacy
            </a>
          </p>
        </div>
        <figure>
          <div
            className="brackets panel !p-5 sm:!p-8"
            style={
              { "--arm": "30px", "--stroke": "6px", "--inset": "-14px" } as React.CSSProperties
            }
          >
            <dl className="grid grid-cols-[5.5rem_1fr] gap-x-4 gap-y-2.5 text-[14.5px] sm:grid-cols-[7.5rem_1fr] sm:gap-x-6 sm:gap-y-3 sm:text-[15px]">
              <dt className="text-site-dim">Decision</dt>
              <dd>Reported the password-reset email as phishing</dd>
              <dt className="text-site-dim">Outcome</dt>
              <dd>
                <Pill tone="mint" dot>
                  Correct
                </Pill>
              </dd>
              <dt className="text-site-dim">Scenario</dt>
              <dd>Monday, the inbox</dd>
            </dl>
            <div className="mt-5 border-t border-site-rule pt-5 sm:mt-6 sm:pt-6">
              <p className="text-[15px] text-site-dim">Maps to</p>
              <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[14px] sm:block sm:space-y-2 sm:text-[15px]">
                {controls.map(([fw, ids]) => (
                  <li key={fw} className="grid grid-cols-1 gap-x-6 sm:grid-cols-[13rem_1fr]">
                    <span className="text-[13px] text-site-mist sm:text-[15px]">{FRAMEWORK[fw] ?? fw}</span>
                    <span className="tabular-nums">{ids.join(", ")}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <figcaption className="mt-6 text-[13px] text-site-dim sm:mt-8 sm:text-sm">
            One line from a training record. Control mappings are the ones shipped with the Monday
            shift.
          </figcaption>
        </figure>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- how it works: what counts, what doesn't, controls */

function HowItWorks() {
  const keys: [string, string][] = [
    ["W A S D", "Walk. Arrow keys work too."],
    ["Drag", "Look around."],
    ["Space", "Talk, look or poke."],
    ["Phone", "Left thumb walks, drag the right side to look."],
  ];
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="border-t border-site-rule">
      <div className="mx-auto max-w-[1320px] px-6 py-11 sm:py-24 md:px-10 lg:py-28">
        <h2
          id="how-title"
          className="display section-head max-w-[20ch] text-[29px] sm:text-[46px] lg:text-[58px]"
        >
          What counts, and what's just for fun.
        </h2>
        <p className="mt-4 max-w-[36rem] text-[16px] leading-relaxed text-site-mist sm:mt-6 sm:text-lg">
          Every shift opens with a short briefing so people know the rules before they start. Here
          is the same thing for the admins who assign it.
        </p>
        <div className="rules rail-lg -mx-6 mt-6 flex gap-3 px-6 sm:mt-12 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-6 lg:px-0">
          <div className="rules-card rules-gold">
            <p className="hud text-[12.5px] tracking-[0.18em] text-[#e8c48a]">Under the gold light</p>
            <h3 className="mt-2 text-xl font-semibold text-site-paper">Scored and recorded</h3>
            <ul className="mt-4 space-y-3 text-[15.5px] leading-relaxed text-site-mist">
              <li>
                The decisions under the gold light. Each one is a real situation with a right call.
              </li>
              <li>
                Every choice, its outcome, the time, and the controls it maps to, in each person's
                training record.
              </li>
              <li>
                Finish the night and the shift counts as complete. The click-through version ends
                with a short knowledge check instead.
              </li>
              <li>
                Wrong answers play out in the room instead of ending the shift. People can replay
                any shift.
              </li>
            </ul>
          </div>
          <div className="rules-card rules-dark">
            <p className="hud text-[12.5px] tracking-[0.18em] text-site-dim">Just for fun</p>
            <h3 className="mt-2 text-xl font-semibold text-site-paper">Optional, never scored</h3>
            <ul className="mt-4 space-y-3 text-[15.5px] leading-relaxed text-site-mist">
              <li>
                Things to poke in every room: printers, plants, the coffee machine. None of it
                touches the score or completion.
              </li>
              <li>
                A few hidden security slip-ups per shift. Spotting one earns a Sharp eye bonus.
                Missing them costs nothing.
              </li>
              <li>
                Time is split into on the decisions and exploring, and both show in the portal.
                Someone curious never looks slower than someone who rushed.
              </li>
            </ul>
          </div>
          <div className="rules-card">
            <p className="hud text-[12.5px] tracking-[0.18em] text-site-dim">On the floor</p>
            <h3 className="mt-2 text-xl font-semibold text-site-paper">Controls</h3>
            <div className="mt-5 flex items-center gap-5" aria-hidden="true">
              <div className="grid grid-cols-3 gap-1.5">
                <span />
                <span className="keycap">W</span>
                <span />
                <span className="keycap">A</span>
                <span className="keycap">S</span>
                <span className="keycap">D</span>
              </div>
              <span className="keycap self-end !min-w-[6.5rem]">Space</span>
            </div>
            <dl className="mt-6 grid grid-cols-[4.5rem_1fr] gap-x-4 gap-y-3 text-[15.5px]">
              {keys.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="hud pt-0.5 text-[13px] tracking-[0.12em] text-site-paper">{k}</dt>
                  <dd className="text-site-mist">{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-4 text-[15px] text-site-dim">
              Music can be turned off in the briefing. Runs in any modern browser, no install.
            </p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap gap-3 sm:mt-12">
          <a href="/sample-record" className={btn.primary}>
            See a sample record <Arrow size={16} />
          </a>
          <a href="/pricing#trial" className={btn.ghost}>
            Start a free trial
          </a>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- MSPs + the week */

function ForMsps() {
  return (
    <section id="msps" aria-labelledby="msps-title" className="border-t border-site-rule">
      <div className="mx-auto max-w-[1320px] px-6 py-11 sm:py-24 md:px-10 lg:py-28">
        <h2
          id="msps-title"
          className="display section-head max-w-[20ch] text-[29px] sm:text-[46px] lg:text-[58px]"
        >
          Built for MSPs to resell.
        </h2>
        <div className="mt-6 border-b border-site-rule sm:mt-12">
          <Point title="The whole week ships today">
            Five night shifts, two weekend games, two AI shifts and three role tracks, with a record
            for every person that you can hand an auditor.
          </Point>
          <Point title="Training clients finish">
            A short night shift people want to see the end of, instead of a video they leave running
            in another tab.
          </Point>
          <Point title="Proof for the audit">
            Each decision maps to NIST, CIS, HIPAA and CMMC controls, so the report answers the
            question auditors actually ask.
          </Point>
          <Point title="A portal for every client">
            Readiness across all your clients, one-click reminders, and evidence exports in one
            place.
          </Point>
        </div>

        <PortalPreview className="mt-8 sm:mt-16" />
        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 sm:mt-8">
          <a href="/partners#numbers" className={`${btn.primary} !px-6 !py-3`}>
            See what you'd keep <Arrow size={16} />
          </a>
          <p className="text-[15px] text-site-mist">
            $1.25 per active learner to you. You set your clients' price.
          </p>
        </div>

        <h3 className="display section-head mt-11 text-[26px] sm:mt-24 sm:text-[30px] lg:text-[40px]">The whole week.</h3>
        <p className="mt-3 max-w-[40rem] text-[16px] leading-relaxed text-site-mist sm:text-lg">
          Five night shifts, two short weekend games, two AI shifts for everyone, and role tracks
          for admins, finance and the help desk. Shifts open in order, one at a time, and a
          one-minute reminder each month keeps it warm in between.
        </p>
        <ol className="week-rail rail-sm -mx-6 mt-5 flex gap-3 px-6 sm:mx-0 sm:mt-8 sm:block sm:border-b sm:border-site-rule sm:px-0">
          {[
            ...WEEK.map((w) => ({
              day: w.day,
              title: w.title,
              note: `${w.topics.replaceAll(" · ", ", ")}.`,
              href: w.href,
              tone: "text-site-mint",
              min: minutesFor(w.href === "/play" ? "monday" : w.href.split("/").at(-1)!),
            })),
            {
              day: AI_ENTRY.day,
              title: AI_ENTRY.title,
              note: "Using AI at work without leaking data, trusting an answer it made up, or handing an app your mailbox. Plus the deepfakes.",
              href: AI_ENTRY.href,
              tone: "text-site-mint",
              min: minutesFor(AI_ENTRY.id),
            },
            {
              day: AGENTS_ENTRY.day,
              title: AGENTS_ENTRY.title,
              note: "ChatGPT, Copilot, Claude, Gemini and Grok, when the AI logs in, sends, installs and clicks for you. And when attackers get it to.",
              href: AGENTS_ENTRY.href,
              tone: "text-site-mint",
              min: minutesFor(AGENTS_ENTRY.id),
            },
            {
              day: "Role tracks",
              title: "Admins, finance, help desk",
              note: "Extra depth for the people attackers target first. Assigned per person in the portal.",
              href: "/week",
              tone: "text-site-violet-hi",
              min: 10,
            },
          ].map((r) => (
            <li key={r.href + r.title} className="w-[15.5rem] shrink-0 snap-start rounded-2xl border border-site-rule bg-white/[0.02] sm:w-auto sm:rounded-none sm:border-x-0 sm:border-b-0 sm:bg-transparent">
              <a
                href={r.href}
                className="group grid h-full content-start gap-1.5 p-4 transition-colors sm:h-auto sm:px-0 sm:py-5 hover:bg-white/[0.02] md:grid-cols-[9rem_minmax(0,0.9fr)_minmax(0,1.4fr)_1.5rem] md:items-baseline md:gap-8 md:py-6"
              >
                <span className={`text-sm font-bold ${r.tone}`}>
                  {r.day} <span className="ml-1 font-normal text-site-dim">{r.min} min</span>
                </span>
                <span className="display text-[20px] !leading-tight md:text-[22px]">{r.title}</span>
                <span className="text-[15px] leading-relaxed text-site-dim">{r.note}</span>
                <span
                  aria-hidden="true"
                  className="hidden text-site-dim transition group-hover:translate-x-1 group-hover:text-site-paper md:block"
                >
                  <Arrow size={18} />
                </span>
              </a>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Point({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5 border-t border-site-rule py-4 sm:gap-3 sm:py-7 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] md:gap-10 md:py-9">
      <p className="display text-[19px] !leading-[1.05] sm:text-[24px] md:text-[30px]">{title}</p>
      <p className="max-w-[34rem] text-[15px] leading-relaxed text-site-mist sm:text-[17px] md:pt-1">{children}</p>
    </div>
  );
}

/* ---------------------------------------------------------------- the name, and who built it */

function Definition() {
  return (
    <section aria-labelledby="def-title" className="border-t border-site-rule">
      <div className="mx-auto grid max-w-[1320px] gap-4 px-6 py-10 sm:gap-6 sm:py-20 md:px-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14 lg:py-24">
        <div>
          <h2 id="def-title" className="display text-[40px] sm:text-[60px] lg:text-[72px]">
            dry run
          </h2>
          <p className="mt-1 text-[16px] text-site-mist sm:mt-3 sm:text-[17px]">
            <span>/drī rən/</span>
            <span className="ml-3 italic" style={{ color: "#c4a574" }}>
              noun
            </span>
          </p>
        </div>
        <ol className="space-y-4 text-[16px] leading-relaxed text-site-mist sm:space-y-6 sm:text-[19px] lg:pt-4">
          <li className="grid grid-cols-[1.75rem_minmax(0,1fr)]">
            <span className="hud" style={{ color: "#c4a574" }}>1</span>
            <span>
              <span className="text-site-paper">
                A full rehearsal of an operation under real conditions, without live rounds.
              </span>{" "}
              Every step is run the way it will be run for real, so the mistakes show up while
              they're still free.
            </span>
          </li>
          <li className="grid grid-cols-[1.75rem_minmax(0,1fr)]">
            <span className="hud" style={{ color: "#c4a574" }}>2</span>
            <span>
              <span className="text-site-paper">Security training built the same way.</span> Your
              team works the night the attack comes in, makes the call, and lives with what happens
              next. The mistakes get made here, so they don't get made out there.
            </span>
          </li>
        </ol>
      </div>
    </section>
  );
}

const FOUNDER_CREDS = [
  "U.S. Marine Corps veteran",
  "Certified Ethical Hacker (CEH)",
  "MSSP experience",
  "Healthcare cyber risk analysis",
  "Years working alongside MSP owners",
];

function Founder() {
  return (
    <section aria-labelledby="founder-title" className="border-t border-site-rule">
      <div className="mx-auto max-w-[1320px] px-6 py-11 sm:py-24 md:px-10 lg:py-28">
        <h2
          id="founder-title"
          className="display section-head max-w-[18ch] text-[29px] sm:text-[46px] lg:text-[58px]"
        >
          Built by someone who's been on both sides of the wire.
        </h2>
        <div className="mt-5 grid gap-6 sm:mt-10 sm:gap-10 lg:mt-14 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:items-start lg:gap-20">
          <div className="max-w-[38rem] space-y-3 text-[16px] leading-relaxed text-site-mist sm:space-y-5 sm:text-[18px]">
            <p>
              Dry Run Cyber was founded by a U.S. Marine Corps veteran who served in intelligence
              and later earned the Certified Ethical Hacker credential.
            </p>
            <p>
              Before building it, he worked inside an MSSP, ran cyber risk analyses for large
              healthcare organizations, and spent years working with the MSP owners who protect
              small businesses.
            </p>
          </div>
          <figure className="dossier">
            <figcaption className="dossier-head">
              <span className="hud">File</span>
              <span className="hud text-site-dim">Founder</span>
            </figcaption>
            <ul>
              {FOUNDER_CREDS.map((c, k) => (
                <li key={c} className="dossier-row">
                  <span className="hud text-[12.5px] text-site-dim" aria-hidden="true">
                    {String(k + 1).padStart(2, "0")}
                  </span>
                  <span data-no-glue>{c}</span>
                  <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" aria-hidden="true">
                    <path d="M2.5 8.5l3.5 3.5 7.5-8" fill="none" stroke="#c4a574" strokeWidth="2" />
                  </svg>
                </li>
              ))}
            </ul>
          </figure>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------------------------------------- close + footer */

function Close() {
  const ref = useRef<HTMLElement>(null);
  useMagnetic(ref);
  return (
    <section
      ref={ref}
      aria-labelledby="close-title"
      className="close-night relative overflow-hidden border-t border-site-rule"
    >
      <Facade />
      <div className="relative mx-auto max-w-[1320px] px-6 pb-28 pt-12 sm:pb-36 sm:pt-20 md:px-10 lg:pb-52 lg:pt-32">
        <p className="hud mb-5 flex items-center gap-3 text-[13px] sm:mb-8 tracking-[0.2em] text-[#c4a574]">
          <span aria-hidden="true" className="inline-block h-[2px] w-8 bg-[#c4a574]" />
          End of shift
        </p>
        <div className="max-w-[980px]">
          <FitType
            as="h2"
            id="close-title"
            label="Run it before it runs you."
            lines={CLOSE_LINES}
            bigFirst
            animate="view"
          />
        </div>
        <div className="mt-7 grid gap-5 border-t border-white/[0.08] pt-5 sm:mt-12 sm:gap-8 sm:pt-8 lg:mt-16 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-16">
          <p className="max-w-[34rem] text-[16px] leading-relaxed text-site-mist sm:text-xl">
            The whole week is ready now. Apply for partner access, or start your own team on a free
            14-day trial at the founding price.
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href="/partners"
              data-magnetic
              className={`${btn.primary} w-full justify-center !px-7 !py-3.5 text-base sm:w-auto sm:!py-4`}
            >
              Apply for partner access <Arrow size={17} />
            </a>
            <a
              href="/pricing#trial"
              data-magnetic
              className={`${btn.ghost} w-full justify-center !px-7 !py-3.5 text-base sm:w-auto sm:!py-4`}
            >
              Start a free trial
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The building across the street at the end of the shift: its windows come on as the close scrolls in.
 *  Deterministic pattern (same on server and browser); reduced motion shows it lit and still. */
const FACADE_COLS = 26;
const FACADE_ROWS = 7;
const FACADE = Array.from({ length: FACADE_COLS * FACADE_ROWS }, (_, k) => {
  const h = Math.imul(k + 7, 2654435761) >>> 0;
  const lit = h % 100 < 34;
  const warm = (h >>> 8) % 5 !== 0;
  return { lit, warm, d: (h >>> 12) % 1600 };
});

function Facade() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { margin: "0px 0px -10% 0px" });
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!prefersReducedMotion()) setArmed(true);
  }, []);
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`facade ${armed ? "is-armed" : ""} ${seen ? "is-on" : ""}`}
      style={{ "--cols": FACADE_COLS } as React.CSSProperties}
    >
      {FACADE.map((w, k) => (
        <span
          key={k}
          data-lit={w.lit || undefined}
          data-cool={(w.lit && !w.warm) || undefined}
          style={w.lit ? ({ "--d": `${w.d}ms` } as React.CSSProperties) : undefined}
        />
      ))}
    </div>
  );
}
