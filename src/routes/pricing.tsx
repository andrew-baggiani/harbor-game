import { createFileRoute } from "@tanstack/react-router";
import { SiteFooter, SiteNav, SkipLink } from "@/site/SiteChrome";
import { FitType } from "@/site/FitType";
import { LeadForm } from "@/site/LeadForm";
import { useEffect, useId, useRef, useState } from "react";
import { useTween, usd } from "@/site/motion";
import { NO_SEAT_MINIMUM_LINE, QUOTE_FROM, TEAM_TIERS, packagePrice, teamTier } from "@/content/pricing";
import { PACKAGES, PHISHING_LINE, type PackageId } from "@/content/week/packages";
import { Arrow, btn } from "@/portal/ui";
import { ClosingBand } from "@/site/ClosingBand";
import { QrSticker } from "@/site/quest/QrSticker";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing · Dry Run Cyber" },
      {
        name: "description",
        content:
          "Security awareness training your team plays. $1.99 per learner per month, billed yearly, no 3-year term. A free 14-day team trial with founding pricing, and an MSP partner program.",
      },
      { name: "theme-color", content: "#101319" },
    ],
    links: [{ rel: "icon", href: "/favicon.ico", sizes: "any" }],
  }),
  component: Pricing,
});

const PLANS = [
  {
    name: "Teams",
    who: "For owners, HR and IT training their own company",
    price: "$1.49",
    was: "$1.99",
    badge: "Founding price, locked for 2 years",
    unit: "per learner, per month, billed yearly. Less per learner from 50 people",
    note: null,
    points: [
      "Every shift, plus a new one each month",
      "Training record per person, mapped to NIST, CIS, HIPAA and CMMC",
      "Reminders, due dates and progress for admins",
      "No 3-year term. Minimum 5 learners",
    ],
    cta: { label: "Start a free trial", href: "#trial" },
  },
  {
    name: "MSP partners",
    who: "For MSPs training their clients",
    price: "$1.25",
    unit: "per active learner, per month, billed monthly to you",
    was: null,
    badge: null,
    note: "25 free seats for your own team (NFR)",
    points: [
      "One portal for every client, with completion at a glance",
      "Only active learners count, never ex-employees",
      "You set your clients' price",
      "Records ready for insurers and audits",
    ],
    cta: { label: "Apply to partner", href: "/partners" },
  },
  {
    name: "500+ learners",
    who: "For larger companies and anyone paying by invoice",
    price: "Let's talk",
    unit: "volume pricing, invoice or purchase order",
    was: null,
    badge: null,
    note: null,
    points: [
      "Everything in Teams",
      "Invoice, PO and annual terms that fit your process",
      "A walkthrough for your security and HR leads",
    ],
    cta: { label: "Book a demo", href: "#demo" },
  },
] as const;

const FAQ = [
  [
    "How much of my team's time does it take?",
    "You choose: about 15 minutes a person a year (Short Shift), about 30 (Full Shift, our default), or 45 and up with a new shift every month (Night Week). Phishing and email fraud are covered in all three, and you can switch from your portal any time.",
  ],
  [
    "Why yearly?",
    "Security awareness is a year-round program, and insurers and auditors ask for a full year of training. Shifts release monthly, so there's always something new, and the record covers the whole year.",
  ],
  [
    "Is there a free trial?",
    "Yes: 14 days for up to 10 people on your team, with the full admin portal and records. No card needed to start. Buy from your portal whenever you're ready.",
  ],
  [
    "Do bigger teams pay less?",
    "Yes. The rate drops for the whole team at 50, 100 and 250 learners, and from 500 we put together a volume quote. Founding prices drop the same way.",
  ],
  ["Can I add people mid-year?", "Yes. New learners are prorated to your renewal date."],
  [
    "We work with an MSP. Can we buy through them?",
    "Yes, and that's often easiest. Ask your MSP about Dry Run Cyber, or tell us who they are and we'll reach out.",
  ],
  [
    "Can I buy it just for myself?",
    "Not yet. Dry Run Cyber is built for teams, with records for an employer. Email hello@dryruncyber.com and we'll tell you if that changes.",
  ],
] as const;

/**
 * "How much time can you spare?": the three training packages (src/content/week/packages.ts) behind one switch.
 * Phishing and email fraud are covered in every one. Short Shift has no price yet (SHORT_SHIFT_PRICE_PENDING).
 */
function ShiftLengths() {
  const id = useId();
  const [pick, setPick] = useState<PackageId>("full");
  const [more, setMore] = useState(false);
  const p = PACKAGES.find((x) => x.id === pick)!;
  const price = packagePrice(pick);
  return (
    <section aria-labelledby={`${id}-title`} id="shift-lengths" className="mx-auto mt-10 max-w-[1320px] scroll-mt-24 px-6 sm:mt-16 md:px-10">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:gap-14">
        <div>
          <h2 id={`${id}-title`} className="display section-head text-[28px] sm:text-[40px] lg:text-[46px]">
            How much time can you spare?
          </h2>
          <p className="mt-3 max-w-[30rem] text-[16px] leading-relaxed text-site-mist sm:text-lg">
            Pick the minutes a year each person gives the training. Same game, same records. Phishing and email fraud are in every package.
          </p>
          <div role="radiogroup" aria-label="Minutes per person per year" className="mt-6 inline-flex rounded-full border border-white/15 p-1">
            {PACKAGES.map((x) => (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={pick === x.id}
                data-package={x.id}
                onClick={() => setPick(x.id)}
                className={`rounded-full px-4 py-2 text-[15px] tabular-nums sm:px-6 ${pick === x.id ? "bg-site-violet font-semibold text-white" : "text-site-mist hover:bg-white/10"}`}
              >
                {x.minutesLabel} min
              </button>
            ))}
          </div>
          <p className="mt-5 text-[15px] font-semibold text-site-mint">{NO_SEAT_MINIMUM_LINE}</p>
          <YearStrip pick={pick} />
        </div>
        <div className="rounded-[22px] border border-white/[0.08] bg-[#121620] p-5 sm:p-8" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <p className="text-2xl font-bold" style={{ fontStretch: "112%" }}>
              {p.name}
            </p>
            <p className="hud text-[12.5px] tracking-[0.14em] text-site-dim">About {p.minutesLabel} minutes per person a year</p>
          </div>
          <p className="mt-1 text-site-dim">{p.audience}</p>
          <div className="mt-5">
            {price ? (
              <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="display text-[40px] !leading-none tabular-nums sm:text-[48px]">{usd(price.founding, true)}</span>
                <span className="text-[20px] font-semibold tabular-nums text-site-dim line-through decoration-site-dim decoration-2">
                  <span className="sr-only">was </span>
                  {usd(price.list, true)}
                </span>
                <span className="w-full text-[14px] text-site-mist">per learner, per month, billed yearly. Founding price. Less from 50 people.</span>
              </p>
            ) : (
              <p>
                <span className="display text-[34px] !leading-none sm:text-[40px]">Price coming soon</span>
                <span className="mt-2 block text-[14px] text-site-mist">Start a free trial today and switch packages any time from your portal.</span>
              </p>
            )}
          </div>
          <button type="button" className="pkg-more" aria-expanded={more} aria-controls={`${id}-includes`} onClick={() => setMore((m) => !m)}>
            What's in it
            <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4">
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <ul id={`${id}-includes`} data-open={more || undefined} className="pkg-includes mt-6 divide-y divide-site-rule border-t border-site-rule text-[15.5px] leading-relaxed text-site-mist">
            {p.includes.map((t) => (
              <li key={t} className="py-2.5">
                {t}
              </li>
            ))}
          </ul>
          <p className="mt-5 inline-flex rounded-full bg-site-mint/10 px-3 py-1 text-[14px] font-semibold text-site-mint ring-1 ring-site-mint/25" data-phishing="covered">
            {PHISHING_LINE}
          </p>
        </div>
      </div>
    </section>
  );
}

/** One person's year under each package: which months a required shift opens. Follows the packages module:
 *  Short Shift is Monday Express once; Full Shift is Monday, then Tuesday about six months later (FOLLOW_UP_DAYS);
 *  Night Week adds a new shift each month. */
const YEAR: Record<PackageId, { on: Record<number, string>; line: string }> = {
  short: { on: { 1: "Monday Express" }, line: "One short shift when someone joins: Monday Express." },
  full: { on: { 1: "Monday", 7: "Tuesday" }, line: "Monday when someone joins, then Tuesday about six months later." },
  week: {
    on: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [i + 1, i === 0 ? "Monday" : "New shift"])),
    line: "The whole week, with a new shift every month.",
  },
};

function YearStrip({ pick }: { pick: PackageId }) {
  const y = YEAR[pick];
  return (
    <figure className="year-strip mt-7 sm:mt-10" aria-label={`One person's year on this package. ${y.line}`}>
      <ol className="year-cells" aria-hidden="true">
        {Array.from({ length: 12 }, (_, i) => {
          const m = i + 1;
          const tag = y.on[m];
          return (
            <li key={m} data-on={tag ? "" : undefined} style={{ "--i": i } as React.CSSProperties}>
              <span className="year-bar" />
              <span className="year-m">{m}</span>
              {tag && (m === 1 || m === 7) && pick !== "week" ? <span className="year-tag">{tag}</span> : null}
            </li>
          );
        })}
      </ol>
      <figcaption className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 text-[14px] text-site-mist">
        <span>{y.line}</span>
        <span className="hud text-[11.5px] tracking-[0.16em] text-site-dim max-sm:hidden">Months after joining</span>
      </figcaption>
    </figure>
  );
}

const PRICING_CLOSE: [string, number][] = [
  ["Clock in", 6.0016],
  ["your team", 7.7116],
  ["tonight.", 6.1823],
];

/** What a team pays: the whole team moves to a lower rate at 50, 100 and 250 learners, and 500+ gets a quote. */
function TeamCalc() {
  const id = useId();
  const [n, setN] = useState(40);
  const quote = n >= QUOTE_FROM;
  const tier = teamTier(n);
  const founding = n * tier.founding * 12;
  const list = n * tier.list * 12;
  const base = n * TEAM_TIERS[0].list * 12;
  const shownFounding = useTween(founding, 400);
  const shownList = useTween(list, 400);
  const pct = ((n - 5) / (QUOTE_FROM - 5)) * 100;
  const [tiers, setTiers] = useState(false);
  return (
    <section aria-labelledby="calc-title" className="mx-auto mt-10 max-w-[1320px] px-6 sm:mt-16 md:px-10">
      <div className="calc tcalc grid gap-5 rounded-[22px] border border-white/[0.08] bg-[#121620] p-5 sm:gap-8 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-x-12 lg:gap-y-0 lg:p-10">
        <div className="calc-a">
          <h2 id="calc-title" className="text-[22px] font-bold sm:text-2xl" style={{ fontStretch: "112%" }}>
            What your team would pay
          </h2>
          <p className="mt-2 hidden text-site-mist sm:block">
            Teams plan, billed yearly. The bigger the team, the lower the rate for everyone on it.
          </p>
          <div className="mt-5 flex items-baseline justify-between gap-3 sm:mt-8">
            <label htmlFor={id} className="text-[15px] text-site-mist">
              People to train
            </label>
            <output
              htmlFor={id}
              className="text-xl font-bold tabular-nums"
              style={{ fontStretch: "112%" }}
            >
              {quote ? `${QUOTE_FROM}+` : n}
            </output>
          </div>
          <input
            id={id}
            type="range"
            min={5}
            max={QUOTE_FROM}
            step={5}
            value={n}
            onChange={(e) => setN(Number(e.target.value))}
            className="range mt-3 w-full"
            style={{ "--fill": `${pct}%` } as React.CSSProperties}
          />
        </div>
        <div className="calc-c">
          <button
            type="button"
            className="calc-more lg:hidden"
            aria-expanded={tiers}
            aria-controls={`${id}-tiers`}
            onClick={() => setTiers((t) => !t)}
          >
            See all team sizes
            <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4">
              <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <div id={`${id}-tiers`} className="calc-tiers" data-open={tiers ? "true" : undefined}>
          <table className="mt-6 w-full text-left text-[14px]">
            <caption className="sr-only">Teams price per learner per month, by team size</caption>
            <thead className="text-[12.5px] text-site-dim">
              <tr>
                <th className="pb-2 font-normal">Team size</th>
                <th className="pb-2 text-right font-normal">List</th>
                <th className="pb-2 text-right font-normal">Founding</th>
              </tr>
            </thead>
            <tbody>
              {TEAM_TIERS.map((t) => {
                const on = !quote && t === tier;
                return (
                  <tr
                    key={t.from}
                    className={`border-t border-white/[0.06] transition-colors ${on ? "bg-site-violet/[0.12]" : ""}`}
                    aria-current={on ? "true" : undefined}
                  >
                    <td
                      className={`py-2 pl-2 ${on ? "font-semibold text-site-paper" : "text-site-mist"}`}
                    >
                      {t.from}–{t.to} people
                    </td>
                    <td className="py-2 text-right tabular-nums text-site-mist">
                      {usd(t.list, true)}
                    </td>
                    <td
                      className={`py-2 pr-2 text-right tabular-nums ${on ? "font-semibold text-site-mint" : "text-site-mist"}`}
                    >
                      {usd(t.founding, true)}
                    </td>
                  </tr>
                );
              })}
              <tr
                className={`border-t border-white/[0.06] ${quote ? "bg-site-violet/[0.12]" : ""}`}
              >
                <td
                  className={`py-2 pl-2 ${quote ? "font-semibold text-site-paper" : "text-site-mist"}`}
                >
                  {QUOTE_FROM}+ people
                </td>
                <td colSpan={2} className="py-2 pr-2 text-right text-site-mist">
                  Volume quote
                </td>
              </tr>
            </tbody>
          </table>
          <p className="mt-3 text-[13px] text-site-dim">
            Per learner, per month. Minimum 5 learners. The whole team pays its tier's rate.
          </p>
          </div>
        </div>
        <div className="calc-b flex flex-col gap-5 self-start rounded-2xl sm:gap-8 bg-white/[0.02] p-5 ring-1 ring-white/[0.06] sm:p-6 lg:p-8">
          {quote ? (
            <div>
              <p className="text-[14px] text-site-dim">{QUOTE_FROM} people and up</p>
              <p className="display mt-1 text-[40px] !leading-none sm:text-[48px]">Let's talk</p>
              <p className="mt-3 max-w-[26rem] text-site-mist">
                Teams this size get a volume quote, with invoice or purchase-order billing and a
                walkthrough for your security and HR leads.
              </p>
            </div>
          ) : (
            <div>
              <p className="hud inline-flex items-center gap-2 text-[12.5px] tracking-[0.14em] text-[#d9bd8c]">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#d9bd8c]" />
                Founding price, locked for 2 years
              </p>
              <p className="mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="display text-[40px] !leading-none tabular-nums sm:text-[56px]">
                  {usd(Math.round(shownFounding))}
                </span>
                <span className="text-[22px] font-semibold tabular-nums text-site-dim line-through decoration-site-dim decoration-2">
                  <span className="sr-only">was </span>
                  {usd(Math.round(shownList))}
                </span>
              </p>
              <p className="mt-2 text-site-mist">
                a year for {n} people, {usd(tier.founding, true)} per person a month
              </p>
              <p className="mt-4 inline-flex rounded-full bg-site-mint/10 px-3 py-1 text-[14px] font-semibold tabular-nums text-site-mint ring-1 ring-site-mint/25">
                You save {usd(Math.round(shownList - shownFounding))} a year
              </p>
              {tier.from > TEAM_TIERS[0].from ? (
                <p className="mt-2 text-[14px] text-site-dim">
                  The volume rate alone saves {usd(Math.round(base - list))} a year at list
                </p>
              ) : null}
            </div>
          )}
          <div className="calc-ctas flex flex-wrap gap-3">
            {quote ? (
              <a href="#demo" className={`${btn.primary} !px-5 !py-3`}>
                Get a quote <Arrow size={16} />
              </a>
            ) : (
              <a href="#trial" className={`${btn.primary} !px-5 !py-3`}>
                Start a free trial <Arrow size={16} />
              </a>
            )}
            <a href={quote ? "#trial" : "#demo"} className={`${btn.ghost} !px-5 !py-3`}>
              {quote ? "Start a free trial" : "Book a demo"}
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

function Pricing() {
  return (
    <div className="site min-h-dvh overflow-x-clip">
      <SkipLink />
      <SiteNav />
      <main id="main">
        <section className="mx-auto grid max-w-[1320px] gap-12 px-6 pb-7 pt-7 sm:pb-14 sm:pt-20 md:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,25rem)] lg:items-end lg:gap-20">
          <div>
          <div className="max-w-[640px]">
            <FitType
              as="h1"
              id="pricing-title"
              label="Priced to be the easy yes."
              bigFirst
              lines={[
                ["Priced", 4.7841],
                ["to be the", 6.7383],
                ["easy yes.", 6.4695],
              ]}
            />
          </div>
          <p className="mt-4 max-w-[38rem] text-[16px] leading-relaxed text-site-mist sm:mt-6 sm:text-lg">
            Training your team actually finishes, for less than most of what they skip today. Per
            learner, billed yearly, with no 3-year lock-in.
          </p>
          </div>
          <Receipt />
        </section>

        <Plans />

        <ShiftLengths />

        <TeamCalc />

        <StartPanel />

        <section
          aria-labelledby="faq-title"
          className="mx-auto mt-8 max-w-[1320px] px-6 pb-10 sm:mt-20 sm:pb-20 md:px-10"
        >
          <div className="border-t border-site-rule pt-7 sm:pt-14">
            <h2
              id="faq-title"
              className="display section-head text-[28px] sm:text-[44px] lg:text-[52px]"
            >
              What buyers ask us.
            </h2>
            <Faq />
          </div>
        </section>

        <div className="relative">
          <ClosingBand
            id="pricing-close"
            label="Clock in your team tonight."
            lines={PRICING_CLOSE}
            compact
            actions={
              <>
                <a href="#trial" data-magnetic className={`${btn.primary} w-full justify-center !px-7 !py-3.5 text-base sm:w-auto sm:!py-4`}>
                  Start a free trial <Arrow size={17} />
                </a>
                <a href="/partners" data-magnetic className={`${btn.ghost} w-full justify-center !px-7 !py-3.5 text-base sm:w-auto sm:!py-4`}>
                  For MSPs
                </a>
              </>
            }
          >
            14 days for up to 10 people, with the admin portal and training records. No card to start.
          </ClosingBand>
          <QrSticker />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}

/** The three plans. Desktop: one row of three. Below lg: a swipeable rail of cards (scroll-snap, the next card
 *  peeking in, dots under it), with each plan's list folded behind "What's included". */
function Plans() {
  const rail = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    const on = () => {
      const card = el.firstElementChild as HTMLElement | null;
      if (!card) return;
      const step = card.offsetWidth + parseFloat(getComputedStyle(el).columnGap || "0");
      setAt(Math.max(0, Math.min(PLANS.length - 1, Math.round(el.scrollLeft / step))));
    };
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, []);
  const go = (i: number) => {
    const el = rail.current;
    const card = el?.children[i] as HTMLElement | undefined;
    if (!el || !card) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: card.offsetLeft - el.offsetLeft - parseFloat(getComputedStyle(el).scrollPaddingLeft || "0"), behavior: reduce ? "auto" : "smooth" });
  };
  return (
    <section aria-label="Plans" className="mx-auto max-w-[1320px] px-6 md:px-10">
      <div ref={rail} className="plans grid border-y border-site-rule lg:grid-cols-3">
        {PLANS.map((p, i) => (
          <div
            key={p.name}
            className={`plan relative flex flex-col py-9 lg:px-9 ${i > 0 ? "border-t border-site-rule lg:border-l lg:border-t-0" : "lg:pl-0"} ${i === 2 ? "lg:pr-0" : ""}`}
            data-on={at === i ? "true" : undefined}
          >
            {i === 0 ? (
              <span
                aria-hidden="true"
                className="plan-mark absolute -top-px left-0 h-[3px] w-24 bg-site-violet"
              />
            ) : null}
            <h2 className="text-xl font-semibold" data-no-glue>{p.name}</h2>
            <p className="plan-who mt-1 text-[15px] text-site-dim">{p.who}</p>
            {p.badge ? (
              <p className="plan-badge hud mt-6 inline-flex w-fit items-center gap-2 rounded-full bg-[#c4a574]/10 px-3 py-1 text-[12.5px] tracking-[0.14em] text-[#d9bd8c] ring-1 ring-[#c4a574]/35" data-no-glue>
                <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#d9bd8c]" />
                {p.badge}
              </p>
            ) : null}
            <p className={`plan-price flex items-baseline gap-3 ${p.badge ? "mt-3" : "mt-7"}`}>
              <span
                className={`display leading-none ${/\d/.test(p.price) ? "text-[56px] lg:text-[64px]" : "text-[44px] lg:text-[48px]"}`}
              >
                {p.price}
              </span>
              {p.was ? (
                <span className="text-[22px] font-semibold text-site-dim line-through decoration-site-dim decoration-2">
                  <span className="sr-only">was </span>
                  {p.was}
                </span>
              ) : null}
            </p>
            <p className="plan-unit mt-3 text-[15px] text-site-mist">{p.unit}</p>
            {p.note ? (
              <p className="mt-3 text-[15px] font-semibold text-site-mint">{p.note}</p>
            ) : null}
            <button
              type="button"
              className="plan-more lg:hidden"
              aria-expanded={!!open[p.name]}
              aria-controls={`plan-points-${i}`}
              onClick={() => setOpen((o) => ({ ...o, [p.name]: !o[p.name] }))}
            >
              What's included
              <svg viewBox="0 0 16 16" aria-hidden="true" className="h-4 w-4">
                <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <ul
              id={`plan-points-${i}`}
              className="plan-points mt-7 flex-1 divide-y divide-site-rule border-t border-site-rule text-[15.5px] leading-relaxed text-site-mist"
              data-open={open[p.name] ? "true" : undefined}
            >
              {p.points.map((t) => (
                <li key={t} className="py-2.5">
                  {t}
                </li>
              ))}
            </ul>
            <a
              href={p.cta.href}
              className={`${i === 0 ? btn.primary : btn.ghost} plan-cta mt-8 w-full !py-3.5`}
            >
              {p.cta.label}
              {i === 0 ? <Arrow size={16} /> : null}
            </a>
          </div>
        ))}
      </div>
      <div className="plan-dots lg:hidden" role="group" aria-label="Choose a plan">
        {PLANS.map((p, i) => (
          <button
            key={p.name}
            type="button"
            aria-label={`Show ${p.name}`}
            aria-current={at === i ? "true" : undefined}
            onClick={() => go(i)}
          >
            <span />
          </button>
        ))}
      </div>
    </section>
  );
}

/** Buyer questions: an accordion on phones and tablets, every answer open on desktop. */
function Faq() {
  const [open, setOpen] = useState<number | null>(null);
  // From md up every answer shows, so the questions stop acting as toggles.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return (
    <dl className="faq mt-6 border-b border-site-rule sm:mt-10">
      {FAQ.map(([q, a], i) => (
        <div
          key={q}
          className="grid gap-2 border-t border-site-rule py-6 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-10"
          data-open={open === i ? "true" : undefined}
        >
          <dt className="text-lg font-semibold">
            <button
              type="button"
              className="faq-q"
              aria-expanded={wide || open === i}
              aria-controls={`faq-a-${i}`}
              tabIndex={wide ? -1 : undefined}
              onClick={() => !wide && setOpen((o) => (o === i ? null : i))}
            >
              <span>{q}</span>
              <svg viewBox="0 0 16 16" aria-hidden="true" className="faq-chev h-4 w-4 shrink-0">
                <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          </dt>
          <dd id={`faq-a-${i}`} className="faq-a max-w-[38rem] text-[16px] leading-relaxed text-site-mist">
            {a}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What the Teams plan buys, as a slip from the night desk's printer. Every line is from the plan above. */
function Receipt() {
  return (
    <figure className="receipt" aria-label="What the Teams plan includes">
      <div className="receipt-paper">
        <p className="hud flex justify-between text-[12px] tracking-[0.18em] text-[#6b6455]">
          <span>Dry Run Cyber</span>
          <span>Teams</span>
        </p>
        <p className="mt-1 text-[12.5px] text-[#6b6455]">Per learner, per month, billed yearly</p>
        <ul className="receipt-lines">
          <li>Every shift, plus a new one each month</li>
          <li>Training record per person</li>
          <li>Reminders, due dates and progress</li>
          <li>No 3-year term</li>
        </ul>
        <dl className="receipt-total">
          <div>
            <dt>List</dt>
            <dd className="line-through decoration-[#9a9282]">$1.99</dd>
          </div>
          <div className="receipt-big">
            <dt>Founding</dt>
            <dd>$1.49</dd>
          </div>
        </dl>
        <p className="mt-3 text-center text-[12.5px] text-[#6b6455]">
          Locked for 2 years. Less from 50 people.
        </p>
      </div>
    </figure>
  );
}

const START_TABS = [
  {
    key: "trial",
    title: "Start your free trial.",
    body: "14 days for up to 10 people, with the admin portal and training records. No card to start. Buy from your portal when you're ready, at the founding price of $1.49 per learner, locked for two years.",
  },
  {
    key: "demo",
    title: "See it first.",
    body: "Twenty minutes: we play a shift together, then walk through the admin portal and a real training record.",
  },
] as const;

/** The trial and the demo in one place: two tabs that follow the #trial / #demo links from anywhere on the site. */
function StartPanel() {
  const uid = useId();
  const [tab, setTab] = useState<"trial" | "demo">("trial");
  useEffect(() => {
    const sync = () => {
      if (location.hash === "#demo") setTab("demo");
      else if (location.hash === "#trial" || location.hash === "#waitlist") setTab("trial");
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  return (
    <section
      id="trial"
      aria-label="Start a free trial or book a demo"
      className="mx-auto mt-12 max-w-[1320px] scroll-mt-20 px-6 sm:mt-20 sm:scroll-mt-24 md:px-10"
    >
      <span id="waitlist" className="block scroll-mt-24" aria-hidden="true" />
      <span id="demo" className="block scroll-mt-24" aria-hidden="true" />
      <div className="start-panel grid gap-5 sm:gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] lg:gap-14">
        <div>
          <div role="tablist" aria-label="How you'd like to start" className="start-tabs grid gap-2">
            {START_TABS.map((t) => (
              <button
                key={t.key}
                id={`${uid}-${t.key}-tab`}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                aria-controls={`${uid}-${t.key}`}
                tabIndex={tab === t.key ? 0 : -1}
                onClick={() => setTab(t.key)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
                    e.preventDefault();
                    const next = tab === "trial" ? "demo" : "trial";
                    setTab(next);
                    document.getElementById(`${uid}-${next}-tab`)?.focus();
                  }
                }}
                className="start-tab display section-head text-left text-[30px] sm:text-[40px] lg:text-[46px]"
              >
                {t.title}
              </button>
            ))}
          </div>
          {START_TABS.map((t) =>
            tab === t.key ? (
              <p key={t.key} className="mt-4 max-w-[30rem] text-[15px] leading-relaxed text-site-mist sm:mt-6 sm:text-lg">
                {t.body}
              </p>
            ) : null,
          )}
        </div>
        <div className="start-form">
          <div
            id={`${uid}-trial`}
            role="tabpanel"
            aria-labelledby={`${uid}-trial-tab`}
            hidden={tab !== "trial"}
          >
            <LeadForm
              kind="trial"
              roles={["Business owner", "HR or people ops", "IT or security", "Other"]}
            />
          </div>
          <div
            id={`${uid}-demo`}
            role="tabpanel"
            aria-labelledby={`${uid}-demo-tab`}
            hidden={tab !== "demo"}
          >
            <LeadForm
              kind="demo"
              roles={["Business owner", "HR or people ops", "IT or security", "MSP", "Other"]}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
