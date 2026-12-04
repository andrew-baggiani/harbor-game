import { createFileRoute } from "@tanstack/react-router";
import { SiteFooter, SiteNav, SkipLink } from "@/site/SiteChrome";
import { FitType } from "@/site/FitType";
import { LeadForm } from "@/site/LeadForm";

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
  ["$1.25", "per active learner, per month", "Billed monthly to you. Ex-employees and unused seats are never billed. Set your own client price."],
  ["25 seats", "free for your own team (NFR)", "Train your staff and demo it live to prospects, for as long as you're a partner."],
  ["1 portal", "for every client you manage", "Invite people, send reminders and export records per client, from one place."],
  ["Your program", "per client, or one default for all", "Pick what's required (AI shifts optional) and the pace: monthly, weekly, or a sprint before an audit. New hires enroll themselves on day one."],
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

function Partners() {
  return (
    <div className="site min-h-dvh overflow-x-clip">
      <SkipLink />
      <SiteNav />
      <main id="main">
        <section className="mx-auto max-w-[1240px] px-6 pb-12 pt-14 sm:pt-20 md:px-10">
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
          <p className="mt-6 max-w-[40rem] text-lg leading-relaxed text-site-mist">
            Dry Run Cyber is security awareness training played as a first-person night shift. Your clients make real calls under pressure, wrong answers play
            out in the room, and you get the record insurers and auditors ask for.
          </p>
        </section>

        <section aria-label="Partner terms" className="mx-auto max-w-[1240px] px-6 md:px-10">
          <dl className="grid gap-10 border-t border-site-rule pt-12 sm:grid-cols-2 xl:grid-cols-4">
            {TERMS.map(([big, small, body]) => (
              <div key={big}>
                <dt>
                  <span className="display block text-[48px] leading-none">{big}</span>
                  <span className="mt-2 block text-[15px] text-site-dim">{small}</span>
                </dt>
                <dd className="mt-4 text-[16px] leading-relaxed text-site-mist">{body}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="pilot-title" className="mx-auto mt-20 max-w-[1240px] px-6 md:px-10">
          <div className="grid gap-10 border-t border-site-rule pt-12 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2 id="pilot-title" className="display section-head text-[34px] sm:text-[44px] lg:text-[52px]">
                Founding Partner Pilot.
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-site-mist">
                25 spots. Your team plays tonight. Your first client plays next week.
              </p>
            </div>
            <div>
              <ul className="grid gap-4">
                {PILOT.map((line) => (
                  <li key={line} className="border-b border-site-rule pb-4 text-[17px] leading-relaxed text-site-paper">
                    {line}
                  </li>
                ))}
              </ul>
              <p className="mt-6 text-[16px] leading-relaxed text-site-mist">
                Every decision a learner makes is recorded and mapped to the frameworks your clients get asked about: NIST, CIS, HIPAA and CMMC. Built
                to support their security awareness requirements, and fun enough that people finish it.
              </p>
              <a href="#apply" className="mt-8 inline-flex justify-center rounded-xl bg-site-violet px-5 py-3 font-semibold text-site-paper transition hover:bg-site-violet-hi">
                Start a Founding Partner Pilot
              </a>
            </div>
          </div>
        </section>

        <section aria-labelledby="how-title" className="mx-auto mt-20 max-w-[1240px] px-6 md:px-10">
          <div className="border-t border-site-rule pt-12">
            <h2 id="how-title" className="display section-head text-[34px] sm:text-[44px] lg:text-[52px]">
              How it works.
            </h2>
            <ol className="mt-8 grid gap-8 lg:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s} className="text-[16px] leading-relaxed text-site-mist">
                  <span className="display block text-[28px] text-site-paper">{i + 1}</span>
                  <span className="mt-2 block">{s}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="apply" aria-labelledby="apply-title" className="mx-auto mt-20 max-w-[1240px] scroll-mt-24 px-6 pb-24 md:px-10">
          <div className="grid gap-10 border-t border-site-rule pt-14 lg:grid-cols-[1fr_1.4fr]">
            <div>
              <h2 id="apply-title" className="display section-head text-[34px] sm:text-[44px] lg:text-[52px]">
                Start your pilot.
              </h2>
              <p className="mt-4 text-lg leading-relaxed text-site-mist">
                Takes two minutes. No card, no commitment, and nothing to pay until a client pilot converts.
              </p>
            </div>
            <LeadForm kind="partner" roles={["Owner or founder", "Sales or account management", "Technical lead", "Other"]} />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
