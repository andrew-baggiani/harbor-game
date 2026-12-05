import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { SiteFooter, SiteNav, SkipLink } from "@/site/SiteChrome";
import { FitType } from "@/site/FitType";
import { LeadForm } from "@/site/LeadForm";
import { MarginCalc } from "@/site/MarginCalc";
import { PortalPreview } from "@/site/PortalPreview";
import { Clue } from "@/site/quest/QuestHud";
import { Arrow, btn } from "@/portal/ui";

export const Route = createFileRoute("/partners")({
  head: () => ({
    meta: [
      { title: "MSP partner program · Dry Run Cyber" },
      {
        name: "description",
        content:
          "Resell security awareness training your clients actually finish. $1.25 per active learner per month, billed monthly, 25 free internal seats, one portal for every client.",
      },
      { name: "theme-color", content: "#101319" },
    ],
    links: [{ rel: "icon", href: "/favicon.ico", sizes: "any" }],
  }),
  component: Partners,
});

const TERMS = [
  [
    "$1.25",
    "per active learner, per month",
    "Billed monthly to you. Ex-employees and unused seats are never billed. Set your own client price.",
  ],
  [
    "25 seats",
    "free for your own team (NFR)",
    "Train your staff and demo it live to prospects, for as long as you're a partner.",
  ],
  [
    "1 portal",
    "for every client you manage",
    "Invite people, send reminders and export records per client, from one place.",
  ],
  [
    "Your program",
    "per client, or one default for all",
    "Pick what's required (AI shifts optional) and the pace: monthly, weekly, or a sprint before an audit. New hires enroll themselves on day one.",
  ],
] as const;

const PILOT = [
  "25 free seats for your own team, switched on today.",
  "Up to 3 client pilots, 25 learners each, free for 30 days. No card.",
  "$1.25 per active learner after that, locked for two years.",
  "You set your clients' price. Ex-employees are never billed.",
] as const;

const STEPS = [
  "Apply below with your work email. Founding partners get their portal right away, and client pilots switch on once we confirm you're an MSP, usually the same business day. Personal email addresses are reviewed by hand.",
  "Play Monday's shift with your team on your free seats. It takes about twenty minutes.",
  "Set your default program once, then add your first client. Their team gets an invite with their own company name in it, the schedule runs itself, and you get the record.",
] as const;

// When each step happens, in the pilot's own words: your team plays tonight, your first client next week.
const WHEN = ["Today", "Tonight", "Next week"] as const;

/** Founding spots left, live from the server. Hidden until it loads (and if it can't), so it never shows a guess. */
function Spots({ meter = false, className = "" }: { meter?: boolean; className?: string }) {
  const [s, setS] = useState<{ left: number; total: number } | null>(null);
  useEffect(() => {
    void fetch("/api/spots")
      .then((r) => r.json() as Promise<{ left: number | null; total: number }>)
      .then((d) => d.left !== null && setS({ left: d.left, total: d.total }))
      .catch(() => {});
  }, []);
  if (!s) return null;
  const taken = s.total - s.left;
  if (!meter)
    return (
      <p
        className={`inline-flex items-center gap-2.5 rounded-full border border-site-mint/25 bg-site-mint/[0.07] px-3.5 py-1.5 text-[14px] text-site-mint ${className}`}
      >
        <span className="live-dot" aria-hidden="true" />
        {s.left > 0
          ? `${s.left} of ${s.total} Founding Partner spots left`
          : "Founding Partner spots are full. Apply for the waitlist."}
      </p>
    );
  return (
    <div className={className}>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: s.total }, (_, i) => (
          <span
            key={i}
            className={`h-2.5 flex-1 rounded-sm ${i < taken ? "bg-site-violet" : "bg-white/[0.08]"}`}
          />
        ))}
      </div>
      <p className="mt-2.5 text-[14px] text-site-dim">
        {taken} taken · <span className="text-site-mint">{s.left} left</span>
      </p>
    </div>
  );
}

function ClientCard({
  tag,
  title,
  children,
}: {
  tag: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <article className="client-card flex w-[min(86%,24rem)] shrink-0 snap-start flex-col rounded-[20px] border border-white/[0.08] bg-[#121620] p-4 sm:p-6 lg:w-auto">
      <p className="font-game text-xs tracking-[0.2em] text-[#c4a574]">{tag.toUpperCase()}</p>
      <h3 className="mb-3 mt-1.5 text-xl font-bold sm:mb-4 sm:mt-2 sm:text-2xl" style={{ fontStretch: "112%" }}>
        {title}
      </h3>
      {children}
    </article>
  );
}

function Partners() {
  return (
    <div className="site min-h-dvh overflow-x-clip">
      <SkipLink />
      <SiteNav />
      <main id="main">
        <section className="mx-auto grid max-w-[1320px] gap-5 px-6 pb-8 pt-7 sm:gap-8 sm:pb-14 sm:pt-20 md:px-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,31rem)] lg:items-end lg:gap-16">
          <div className="max-w-[720px]">
            <FitType
              as="h1"
              id="partners-title"
              label="Training your clients finish. Margin you keep."
              lines={[
                ["Training your", 10.1903],
                ["clients finish.", 10.377],
                ["Margin you", 8.2573],
                ["keep.", 3.697],
              ]}
            />
          </div>
          <div className="lg:pb-2">
          <p className="max-w-[40rem] text-[16px] leading-relaxed text-site-mist sm:text-lg">
            Dry Run Cyber is security awareness training played as a first-person night shift. Your
            clients make real calls under pressure, wrong answers play out in the room, and you get
            the record insurers and auditors ask for.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5 sm:mt-8 sm:gap-3">
            <a
              href="#apply"
              className={`${btn.primary} btn-long w-full justify-center !px-6 !py-3.5 text-base sm:w-auto`}
            >
              Start a Founding Partner Pilot <Arrow size={17} />
            </a>
            <a
              href="#numbers"
              className={`${btn.ghost} w-full justify-center !px-6 !py-3.5 text-base sm:w-auto`}
            >
              Run your numbers
            </a>
          </div>
          <Spots className="mt-5 sm:mt-7" />
          </div>
        </section>

        <section aria-label="The partner portal" className="mx-auto max-w-[1320px] px-6 md:px-10">
          <PortalPreview
            className="mt-2"
            caption={false}
            note={
              <Clue id="sticky" label="A sticky note on the screen's edge" className="sticky-note">
                <span aria-hidden="true">
                  portal pw
                  <br />
                  Copperline!26
                </span>
              </Clue>
            }
          />
          <p className="mt-4 text-[13px] text-site-dim sm:mt-5 sm:text-sm">
            Your portal, with sample data: every client's readiness, live decisions, one-click
            reminders and evidence on demand.
          </p>
        </section>

        <section aria-label="Partner terms" className="mx-auto max-w-[1320px] px-6 md:px-10">
          <dl className="terms rail-sm mt-9 flex gap-3 sm:mt-16 sm:grid sm:grid-cols-2 xl:grid-cols-4">
            {TERMS.map(([big, small, body]) => (
              <div key={big} className="terms-cell">
                <dt>
                  <span className="display block text-[40px] leading-none sm:text-[44px] xl:text-[36px] 2xl:text-[40px]">{big}</span>
                  <span className="mt-2 block text-[14px] text-site-dim sm:text-[15px]">{small}</span>
                </dt>
                <dd className="mt-3 text-[15px] leading-relaxed text-site-mist sm:mt-4 sm:text-[16px]">{body}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section
          id="numbers"
          aria-labelledby="numbers-title"
          className="mx-auto mt-11 max-w-[1320px] sm:mt-20 scroll-mt-24 px-6 md:px-10"
        >
          <div className="border-t border-site-rule pt-8 sm:pt-12">
            <div className="grid gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:items-end lg:gap-12">
              <h2
                id="numbers-title"
                className="display section-head text-[29px] sm:text-[44px] lg:text-[52px]"
              >
                Run your numbers.
              </h2>
              <p className="max-w-[36rem] text-[16px] leading-relaxed text-site-mist sm:text-lg">
                Drag in your own book. You pay a flat {"$1.25"} per active learner; whatever you
                charge above that is yours, every month.
              </p>
            </div>
            <div className="mt-5 sm:mt-10">
              <MarginCalc />
            </div>
          </div>
        </section>

        <section aria-labelledby="get-title" className="mx-auto mt-11 max-w-[1320px] sm:mt-20 px-6 md:px-10">
          <div className="border-t border-site-rule pt-8 sm:pt-12">
            <h2
              id="get-title"
              className="display section-head max-w-[18ch] text-[29px] sm:text-[44px] lg:text-[52px]"
            >
              What your clients get.
            </h2>
            <div className="rules rail-lg -mx-6 mt-5 flex gap-3 px-6 sm:mt-10 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-5 lg:px-0">
              <ClientCard tag="The training" title="A night shift they finish">
                <div className="relative aspect-[16/10] overflow-hidden rounded-xl">
                  <img
                    src="/brand/game/office-sm.webp"
                    alt="The office floor at night in the game"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute bottom-2.5 left-3 font-game text-[11px] tracking-[0.2em] text-[#c4a574]">
                    TUESDAY, 21:04
                  </span>
                </div>
                <p className="mt-3 text-[15px] leading-relaxed text-site-mist sm:mt-4 sm:text-[15.5px]">
                  First person in a real office, or a quick click-through. Ten to twenty minutes,
                  and the mistakes play out in the room.
                </p>
              </ClientCard>
              <ClientCard tag="Your brand" title="Your name on every invite">
                <div className="rounded-xl bg-[#f6f5f2] p-4 text-[#1b1d24] shadow-[0_20px_60px_-30px_rgba(0,0,0,0.8)]">
                  <p className="text-[12.5px] text-[#6b6f7b]">
                    From: Copperline Networks via Dry Run Cyber
                  </p>
                  <p className="mt-1 text-[15px] font-bold">
                    You're invited to Dry Run Cyber by Copperline Networks
                  </p>
                  <p className="mt-2 text-[13.5px] leading-snug text-[#3d414c]">
                    Your first night shift is ready. About twenty minutes, no install.
                  </p>
                  <span className="mt-3 inline-block rounded-lg bg-[#1b1d24] px-3 py-1.5 text-[12.5px] font-semibold text-white">
                    Start your shift
                  </span>
                </div>
                <p className="mt-3 text-[15px] leading-relaxed text-site-mist sm:mt-4 sm:text-[15.5px]">
                  Invites go out under your name, and your logo is what their people see when they
                  sign in. We stay in the background.
                </p>
              </ClientCard>
              <ClientCard tag="The proof" title="A record for the audit">
                <dl className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 text-[13.5px]">
                  {[
                    ["Decision", "Called the CFO back before paying"],
                    ["Outcome", "Correct"],
                    ["NIST 800-53", "AT-2(3), AT-2(4)"],
                    ["HIPAA", "164.308(a)(5)(ii)(A)"],
                    ["CMMC L2", "AT.L2-3.2.1"],
                  ].map(([k, v]) => (
                    <div
                      key={k}
                      className="flex justify-between gap-3 border-b border-white/[0.05] py-1.5 last:border-0"
                    >
                      <dt className="text-site-dim">{k}</dt>
                      <dd
                        className={k === "Outcome" ? "font-semibold text-site-mint" : "text-right"}
                      >
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-[15px] leading-relaxed text-site-mist sm:mt-4 sm:text-[15.5px]">
                  Every decision is logged against NIST, CIS, HIPAA and CMMC controls, and you get a
                  monthly report across all your clients.{" "}
                  <a href="/sample-record" className="underline underline-offset-4">
                    See a sample record
                  </a>
                  .
                </p>
              </ClientCard>
            </div>
          </div>
        </section>

        <section
          aria-labelledby="pilot-title"
          className="mx-auto mt-11 max-w-[1320px] sm:mt-20 px-6 md:px-10"
        >
          <div className="grid gap-5 border-t border-site-rule pt-8 sm:gap-10 sm:pt-12 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2
                id="pilot-title"
                className="display section-head text-[29px] sm:text-[44px] lg:text-[52px]"
              >
                Founding Partner Pilot.
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-site-mist sm:mt-4 sm:text-lg">
                25 spots. Your team plays tonight. Your first client plays next week.
              </p>
              <Spots meter className="mt-4 sm:mt-6" />
            </div>
            <div>
              <ul className="grid gap-2.5 sm:gap-4">
                {PILOT.map((line) => (
                  <li
                    key={line}
                    className="border-b border-site-rule pb-2.5 text-[15.5px] leading-relaxed text-site-paper sm:pb-4 sm:text-[17px]"
                  >
                    {line}
                  </li>
                ))}
              </ul>
              <p className="mt-4 text-[15px] leading-relaxed text-site-mist sm:mt-6 sm:text-[16px]">
                Every decision a learner makes is recorded and mapped to the frameworks your clients
                get asked about: NIST, CIS, HIPAA and CMMC. Built to support their security
                awareness requirements, and fun enough that people finish it.
              </p>
              <a href="#apply" className={`${btn.primary} btn-long mt-5 w-full !px-6 !py-3.5 text-base sm:mt-8 sm:w-auto`}>
                Start a Founding Partner Pilot <Arrow size={17} />
              </a>
            </div>
          </div>
        </section>

        <section aria-labelledby="how-title" className="mx-auto mt-11 max-w-[1320px] sm:mt-20 px-6 md:px-10">
          <div className="border-t border-site-rule pt-8 sm:pt-12">
            <h2
              id="how-title"
              className="display section-head text-[29px] sm:text-[44px] lg:text-[52px]"
            >
              How it works.
            </h2>
            <ol className="p-steps mt-6 grid gap-6 sm:mt-12 sm:gap-10 lg:grid-cols-3 lg:gap-12">
              {STEPS.map((s, i) => (
                <li key={s} className="step text-[15px] leading-relaxed text-site-mist sm:text-[16px]">
                  <span className="step-dot" aria-hidden="true" />
                  <span className="hud block text-[13px] tracking-[0.18em] text-[#c4a574]">
                    {WHEN[i]}
                  </span>
                  <span className="mt-3 flex items-baseline gap-4">
                    <span className="display step-num text-[52px] !leading-none" aria-hidden="true">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="sr-only">Step {i + 1}. </span>
                  </span>
                  <span className="mt-4 block max-w-[24rem]">{s}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section
          id="apply"
          aria-labelledby="apply-title"
          className="mx-auto mt-11 max-w-[1320px] scroll-mt-20 px-6 pb-14 sm:mt-20 sm:scroll-mt-24 sm:pb-24 md:px-10"
        >
          <div className="grid gap-5 border-t border-site-rule pt-8 sm:gap-10 sm:pt-14 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2
                id="apply-title"
                className="display section-head text-[29px] sm:text-[44px] lg:text-[52px]"
              >
                Start your pilot.
              </h2>
              <p className="mt-3 text-[16px] leading-relaxed text-site-mist sm:mt-4 sm:text-lg">
                Takes two minutes. No card, no commitment, and nothing to pay until a client pilot
                converts.
              </p>
            </div>
            <div className="start-form">
              <LeadForm
                kind="partner"
                roles={["Owner or founder", "Sales or account management", "Technical lead", "Other"]}
              />
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
