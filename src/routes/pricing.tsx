import { createFileRoute } from "@tanstack/react-router";
import { SiteFooter, SiteNav, SkipLink } from "@/site/SiteChrome";
import { FitType } from "@/site/FitType";
import { LeadForm } from "@/site/LeadForm";
import { useId, useState } from "react";
import { useTween, usd } from "@/site/motion";
import { Arrow, btn } from "@/portal/ui";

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
    price: "$1.99",
    unit: "per learner, per month, billed yearly",
    note: "Founding price for teams that start now: $1.49, locked for 2 years",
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
    "Why yearly?",
    "Security awareness is a year-round program, and insurers and auditors ask for a full year of training. Shifts release monthly, so there's always something new, and the record covers the whole year.",
  ],
  [
    "Is there a free trial?",
    "Yes: 14 days for up to 10 people on your team, with the full admin portal and records. No card needed to start. Buy from your portal whenever you're ready.",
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

/** What a team pays: learners × $1.99 a month, billed yearly, next to the founding price. */
function TeamCalc() {
  const id = useId();
  const [n, setN] = useState(40);
  const list = n * 1.99 * 12;
  const founding = n * 1.49 * 12;
  const shownFounding = useTween(founding, 400);
  const shownList = useTween(list, 400);
  const pct = ((n - 5) / (500 - 5)) * 100;
  return (
    <section aria-labelledby="calc-title" className="mx-auto mt-16 max-w-[1240px] px-6 md:px-10">
      <div className="calc grid gap-8 rounded-[22px] border border-white/[0.08] bg-[#121620] p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12 lg:p-10">
        <div>
          <h2 id="calc-title" className="text-2xl font-bold" style={{ fontStretch: "112%" }}>
            What your team would pay
          </h2>
          <p className="mt-2 text-site-mist">Teams plan, billed yearly. Drag to your headcount.</p>
          <div className="mt-8 flex items-baseline justify-between gap-3">
            <label htmlFor={id} className="text-[15px] text-site-mist">
              People to train
            </label>
            <output
              htmlFor={id}
              className="text-xl font-bold tabular-nums"
              style={{ fontStretch: "112%" }}
            >
              {n}
            </output>
          </div>
          <input
            id={id}
            type="range"
            min={5}
            max={500}
            step={5}
            value={n}
            onChange={(e) => setN(Number(e.target.value))}
            className="range mt-3 w-full"
            style={{ "--fill": `${pct}%` } as React.CSSProperties}
          />
          <p className="mt-4 text-[13.5px] text-site-dim">
            Minimum 5 learners. Over 500, or paying by invoice? We'll put together volume pricing.
          </p>
        </div>
        <div className="flex flex-col justify-between gap-6 rounded-2xl bg-white/[0.02] p-5 ring-1 ring-white/[0.06] sm:p-6">
          <div>
            <p className="text-[14px] text-site-dim">Founding price, locked for 2 years</p>
            <p className="display mt-1 text-[44px] !leading-none tabular-nums text-site-mint sm:text-[52px]">
              {usd(Math.round(shownFounding))}
            </p>
            <p className="mt-2 text-site-mist">
              a year, about {usd(n * 1.49, true)} a month ·{" "}
              <span className="line-through decoration-site-dim">{usd(Math.round(shownList))}</span>{" "}
              at list
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <a href="#trial" className={`${btn.primary} !px-5 !py-3`}>
              Start a free trial <Arrow size={16} />
            </a>
            <a href="#demo" className={`${btn.ghost} !px-5 !py-3`}>
              Book a demo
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
        <section className="mx-auto max-w-[1240px] px-6 pb-10 pt-14 sm:pt-20 md:px-10">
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
          <p className="mt-6 max-w-[38rem] text-lg leading-relaxed text-site-mist">
            Training your team actually finishes, for less than most of what they skip today. Per
            learner, billed yearly, with no 3-year lock-in.
          </p>
        </section>

        <section aria-label="Plans" className="mx-auto max-w-[1240px] px-6 md:px-10">
          <div className="grid border-y border-site-rule lg:grid-cols-3">
            {PLANS.map((p, i) => (
              <div
                key={p.name}
                className={`relative flex flex-col py-9 lg:px-9 ${i > 0 ? "border-t border-site-rule lg:border-l lg:border-t-0" : "lg:pl-0"} ${i === 2 ? "lg:pr-0" : ""}`}
              >
                {i === 0 ? (
                  <span
                    aria-hidden="true"
                    className="absolute -top-px left-0 h-[3px] w-24 bg-site-violet"
                  />
                ) : null}
                <h2 className="text-xl font-semibold">{p.name}</h2>
                <p className="mt-1 text-[15px] text-site-dim">{p.who}</p>
                <p className="mt-7">
                  <span
                    className={`display leading-none ${/\d/.test(p.price) ? "text-[56px] lg:text-[64px]" : "text-[44px] lg:text-[48px]"}`}
                  >
                    {p.price}
                  </span>
                </p>
                <p className="mt-3 text-[15px] text-site-mist">{p.unit}</p>
                {p.note ? (
                  <p className="mt-3 text-[15px] font-semibold text-site-mint">{p.note}</p>
                ) : null}
                <ul className="mt-7 flex-1 divide-y divide-site-rule border-t border-site-rule text-[15.5px] leading-relaxed text-site-mist">
                  {p.points.map((t) => (
                    <li key={t} className="py-2.5">
                      {t}
                    </li>
                  ))}
                </ul>
                <a
                  href={p.cta.href}
                  className={`mt-8 inline-flex justify-center rounded-xl px-5 py-3 font-semibold transition ${
                    i === 0
                      ? "bg-site-violet text-site-paper hover:bg-site-violet-hi"
                      : "border border-site-rule hover:border-white/40"
                  }`}
                >
                  {p.cta.label}
                </a>
              </div>
            ))}
          </div>
        </section>

        <TeamCalc />

        <section
          id="trial"
          aria-labelledby="trial-title"
          className="mx-auto mt-20 max-w-[1240px] scroll-mt-24 px-6 md:px-10"
        >
          <span id="waitlist" className="block scroll-mt-24" aria-hidden="true" />
          <div className="grid gap-10 border-t border-site-rule pt-14 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2
                id="trial-title"
                className="display section-head text-[34px] sm:text-[44px] lg:text-[52px]"
              >
                Start your free trial.
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-site-mist">
                14 days for up to 10 people, with the admin portal and training records. No card to
                start. Buy from your portal when you're ready, at the founding price of $1.49 per
                learner, locked for two years.
              </p>
            </div>
            <LeadForm
              kind="trial"
              roles={["Business owner", "HR or people ops", "IT or security", "Other"]}
            />
          </div>
        </section>

        <section
          id="demo"
          aria-labelledby="demo-title"
          className="mx-auto mt-20 max-w-[1240px] scroll-mt-24 px-6 md:px-10"
        >
          <div className="grid gap-10 border-t border-site-rule pt-14 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2
                id="demo-title"
                className="display section-head text-[34px] sm:text-[44px] lg:text-[52px]"
              >
                See it first.
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-site-mist">
                Twenty minutes: we play a shift together, then walk through the admin portal and a
                real training record.
              </p>
            </div>
            <LeadForm
              kind="demo"
              roles={["Business owner", "HR or people ops", "IT or security", "MSP", "Other"]}
            />
          </div>
        </section>

        <section
          aria-labelledby="faq-title"
          className="mx-auto mt-20 max-w-[1240px] px-6 pb-24 md:px-10"
        >
          <div className="border-t border-site-rule pt-14">
            <h2
              id="faq-title"
              className="display section-head text-[34px] sm:text-[44px] lg:text-[52px]"
            >
              What buyers ask us.
            </h2>
            <dl className="mt-10 border-b border-site-rule">
              {FAQ.map(([q, a]) => (
                <div
                  key={q}
                  className="grid gap-2 border-t border-site-rule py-6 md:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] md:gap-10"
                >
                  <dt className="text-lg font-semibold">{q}</dt>
                  <dd className="max-w-[38rem] text-[16px] leading-relaxed text-site-mist">{a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
