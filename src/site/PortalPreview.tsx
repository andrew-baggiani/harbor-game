// The partner portal, shown with sample data, and alive: the readiness ring fills when it scrolls into view and the
// activity feed keeps landing new decisions while it's on screen. Static for people who ask for reduced motion.
import { useEffect, useRef, useState } from "react";
import { Avatar, Gauge, LiveDot, MiniRing, Pill } from "@/portal/ui";
import { prefersReducedMotion, useInView, useTween } from "@/site/motion";

type Client = {
  name: string;
  done: number;
  of: number;
  tone: "amber" | "violet" | "alarm" | "mint";
  label: string;
};
const CLIENTS: Client[] = [
  { name: "Pinecrest Credit Union", done: 9, of: 13, tone: "amber", label: "Due in 2 days" },
  { name: "Kittredge Freight", done: 3, of: 5, tone: "violet", label: "In progress" },
  { name: "Summit Orthopedics", done: 1, of: 4, tone: "alarm", label: "Overdue" },
];
const START_DONE = 14;
const TOTAL = 28;

type Ev = { id: number; who: string; what: string; org: string; at: number; finished?: boolean };
// Seed entries are stored as "how long ago", so server and browser render the same text.
const POOL: Omit<Ev, "id" | "at">[] = [
  { who: "Quinn F.", what: "made the right call on the USB drop", org: "Pinecrest Credit Union" },
  { who: "Jamal D.", what: "finished Monday", org: "Summit Orthopedics", finished: true },
  { who: "Maria O.", what: "reported the phishing email", org: "Kittredge Freight" },
  { who: "Dev P.", what: "called the CFO back before paying", org: "Pinecrest Credit Union" },
  { who: "Ana R.", what: "refused the MFA push she didn't start", org: "Kittredge Freight" },
  { who: "Luis M.", what: "finished Monday", org: "Pinecrest Credit Union", finished: true },
  { who: "Kim S.", what: "kept the courier at the door", org: "Summit Orthopedics" },
  { who: "Tom B.", what: "caught the wrong Mark before sending", org: "Kittredge Freight" },
  { who: "Priya K.", what: "finished Monday", org: "Kittredge Freight", finished: true },
];
const SEED: Ev[] = [
  { id: -1, ...POOL[0]!, at: -60_000 },
  { id: -2, ...POOL[1]!, at: -9 * 60_000 },
  { id: -3, ...POOL[2]!, at: -25 * 60_000 },
];

/** A negative `at` is a fixed age in ms (seed rows); otherwise it's a timestamp. */
const since = (at: number, now: number) => {
  const s = Math.max(0, Math.round((at < 0 ? -at : now - at) / 1000));
  return s < 45
    ? "just now"
    : s < 3600
      ? `${Math.max(1, Math.round(s / 60))} min ago`
      : `${Math.round(s / 3600)} hr ago`;
};

export function PortalPreview({
  partner = "Copperline Networks",
  caption = true,
  className = "mt-16",
  note,
}: {
  partner?: string;
  caption?: boolean;
  className?: string;
  /** Something stuck to the screen's edge (the partners page's hidden red flag). */
  note?: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { once: false, margin: "0px" });
  const [feed, setFeed] = useState<Ev[]>(SEED);
  const [done, setDone] = useState(START_DONE);
  const [now, setNow] = useState(0);
  const next = useRef(3);

  useEffect(() => {
    if (!seen || prefersReducedMotion()) return;
    const id = window.setInterval(() => {
      const ev = POOL[next.current % POOL.length]!;
      next.current += 1;
      const t = Date.now();
      setNow(t);
      setFeed((f) => [{ ...ev, id: next.current, at: t }, ...f].slice(0, 3));
      if (ev.finished) setDone((d) => Math.min(TOTAL - 4, d + 1));
    }, 4200);
    return () => window.clearInterval(id);
  }, [seen]);

  const pct = Math.round((done / TOTAL) * 100);
  const shown = useTween(seen ? pct : 0, 1200, true);

  return (
    <figure className={`relative ${className}`}>
      {note}
      <div ref={ref} className="aurora p-4 sm:p-6 lg:p-8">
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="panel !bg-[#121620]/80">
            <div className="pp-head flex flex-wrap items-center justify-between gap-6">
              <div className="min-w-0 max-w-full">
                <p className="text-sm text-site-mist">Good evening,</p>
                <p data-no-glue className="break-words text-[clamp(1.5rem,6.4vw,1.875rem)] font-extrabold leading-tight" style={{ fontStretch: "118%" }}>
                  {partner}
                </p>
                <p className="mt-2 text-site-mist">
                  <span className="tabular-nums">{done}</span> of {TOTAL} people across 5 clients
                  have finished Monday.
                </p>
              </div>
              <div className="pp-gauge">
                <Gauge value={Math.round(shown)} size={132} sub="finished" />
              </div>
            </div>
            <ul className="mt-4 space-y-2 sm:mt-6">
              {CLIENTS.map((c) => (
                <li
                  key={c.name}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3 py-2.5"
                >
                  <MiniRing value={seen ? Math.round((c.done / c.of) * 100) : 0} size={36} />
                  <span className="min-w-0 flex-1 font-semibold sm:truncate">{c.name}</span>
                  <span className="basis-full pl-12 sm:basis-auto sm:pl-0">
                    <Pill tone={c.tone} dot>
                      {c.label}
                    </Pill>
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="panel !bg-[#121620]/80">
            <div className="flex items-center justify-between">
              <p className="font-bold">Live activity</p>
              <LiveDot />
            </div>
            <ul className="mt-4 space-y-3" aria-live="off">
              {feed.map((e) => (
                <li key={e.id} className="feed-in flex gap-3 text-[14px] leading-snug">
                  <Avatar name={e.who} size={30} />
                  <span>
                    <b>{e.who}</b> <span className="text-site-mist">{e.what}</span>
                    <span className="mt-0.5 block text-[12.5px] text-site-dim">
                      {e.org} · {since(e.at, now)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
      {caption ? (
        <figcaption className="mt-4 text-sm text-site-dim sm:mt-6">
          The partner portal, with sample data.
          <span className="hidden sm:inline">
            {" "}Every client's readiness, one-click reminders, and evidence on demand.
          </span>
        </figcaption>
      ) : null}
    </figure>
  );
}
