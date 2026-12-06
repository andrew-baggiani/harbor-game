// Partner (MSP) workspace: overview, client list, evidence.
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, type Activity, type Brand, type PartnerOrg } from "@/site/portal-api";
import { PlaybookEditor } from "@/portal/Playbook";
import type { OrgTab } from "@/portal/Org";
import { ProgramEditor } from "@/portal/ProgramEditor";
import { DEFAULT_PROGRAM, type Program } from "@/content/week/program";
import { BillingCard } from "@/portal/Billing";
import { IntegrationsPanel } from "@/portal/Integrations";
import { BillingSyncPanel } from "@/portal/BillingSync";
import { TRACK_LIST } from "@/game/week";
import {
  Arrow,
  Avatar,
  Bolt,
  Building,
  Clock,
  Download,
  EmptyState,
  Gauge,
  Hud,
  LiveDot,
  Mail,
  Meter,
  MiniRing,
  Panel,
  PanelHead,
  Pill,
  Plus,
  Search,
  Sheet,
  Shield,
  Skeleton,
  Stat,
  StatusPill,
  ago,
  personName,
  btn,
  daysUntil,
  field,
  greeting,
  scenarioName,
  shortDate,
  useToast,
  type Tone,
} from "@/portal/ui";

export type PartnerSection = "overview" | "clients" | "evidence" | "program" | "settings" | "integrations";

type Props = {
  partnerId: string;
  name: string;
  section: PartnerSection;
  orgs: PartnerOrg[] | null;
  reload: () => void;
  openOrg: (id: string, tab?: OrgTab) => void;
  goSection: (s: PartnerSection) => void;
};

export function PartnerHome(props: Props) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      {props.section === "overview" ? <Overview {...props} onAdd={() => setAdding(true)} /> : null}
      {props.section === "clients" ? <Clients {...props} onAdd={() => setAdding(true)} /> : null}
      {props.section === "evidence" ? <Evidence {...props} /> : null}
      {props.section === "program" ? <DefaultProgram partnerId={props.partnerId} /> : null}
      {props.section === "settings" ? <PartnerSettings partnerId={props.partnerId} /> : null}
      {props.section === "integrations" ? <PartnerIntegrations partnerId={props.partnerId} /> : null}
      <AddClient open={adding} onClose={() => setAdding(false)} partnerId={props.partnerId} onCreated={(id) => { props.reload(); props.openOrg(id); }} />
    </>
  );
}

/* ------------------------------------------------------------------ status */

export function clientStatus(o: Pick<PartnerOrg, "learners" | "completion" | "inProgress" | "dueAt">): { tone: Tone; label: string } {
  if (!o.learners) return { tone: "dim", label: "Invite people" };
  if (o.completion >= 100) return { tone: "mint", label: "Complete" };
  const d = daysUntil(o.dueAt);
  if (d !== null && d < 0) return { tone: "alarm", label: "Overdue" };
  if (d !== null && d <= 3) return { tone: "amber", label: d === 0 ? "Due today" : `Due in ${d} day${d === 1 ? "" : "s"}` };
  if (o.inProgress > 0 || o.completion > 0) return { tone: "violet", label: "In progress" };
  return { tone: "dim", label: "Not started" };
}

function totals(orgs: PartnerOrg[]) {
  const t = orgs.reduce(
    (a, o) => ({
      learners: a.learners + o.learners,
      completed: a.completed + o.completed,
      inProgress: a.inProgress + o.inProgress,
      notStarted: a.notStarted + o.notStarted,
      scoreSum: a.scoreSum + (o.avgScore ?? 0) * (o.completed + o.inProgress),
      scored: a.scored + (o.avgScore !== null ? o.completed + o.inProgress : 0),
    }),
    { learners: 0, completed: 0, inProgress: 0, notStarted: 0, scoreSum: 0, scored: 0 },
  );
  return { ...t, completion: t.learners ? Math.round((t.completed / t.learners) * 100) : 0, avgScore: t.scored ? Math.round(t.scoreSum / t.scored) : null };
}

/* ------------------------------------------------------------------ overview */

function Overview({ partnerId, name, orgs, openOrg, goSection, onAdd }: Props & { onAdd: () => void }) {
  const t = useMemo(() => totals(orgs ?? []), [orgs]);
  const nudges = useMemo(() => buildNudges(orgs ?? []), [orgs]);
  const loading = !orgs;
  const ranked = useMemo(() => byAttention(orgs ?? []), [orgs]);
  const summary = loading
    ? "Pulling in your clients…"
    : !orgs.length
      ? "Add your first client and you'll see their readiness here as people play."
      : t.learners
        ? `${t.completed} of ${t.learners} ${t.learners === 1 ? "person" : "people"} across ${orgs.length} client${orgs.length === 1 ? "" : "s"} have finished their training.${t.inProgress ? ` ${t.inProgress} ${t.inProgress === 1 ? "is" : "are"} part way through.` : ""}`
        : `${orgs.length} client${orgs.length === 1 ? "" : "s"} set up. Invite their people to get the week started.`;

  return (
    <div className="space-y-6">
      <section className="aurora px-5 py-6 sm:px-9 sm:py-9" aria-labelledby="hello">
        <div className="flex items-start justify-between gap-6 md:items-center">
          <div className="min-w-0 max-w-xl">
            <Hud>{greeting()}</Hud>
            <h1 id="hello" className="display mt-2 text-[clamp(1.9rem,4.4vw,3.2rem)] font-extrabold leading-[1.02]" style={{ fontStretch: "118%" }}>
              {name}
            </h1>
            <p className="mt-3 text-[16px] leading-relaxed text-site-mist sm:mt-4 sm:text-[17px]">{summary}</p>
          </div>
          <div className="hidden md:block">
            <Gauge value={t.completion} size={188} sub="finished" />
          </div>
          <div className="md:hidden">
            <Gauge value={t.completion} size={104} sub="done" />
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:gap-3">
          <button type="button" className={`${btn.primary} col-span-2`} onClick={onAdd}>
            <Plus /> Add a client
          </button>
          <button type="button" className={btn.ghost} onClick={() => goSection("evidence")}>
            <Shield /> Evidence
          </button>
          <ReportButton body={{ action: "reportPreview", partnerId }} path="/api/partner" />
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-2.5 sm:mt-8 sm:grid-cols-4 sm:gap-3">
          <Stat label="Clients" value={orgs ? orgs.length : null} />
          <Stat label="People enrolled" value={orgs ? t.learners : null} />
          <Stat label="Part way" value={orgs ? t.inProgress : null} live={t.inProgress > 0} hint="Started their training but not finished it" />
          <Stat label="Avg. score" value={t.avgScore} sub={t.avgScore !== null ? "/ 950" : undefined} />
        </dl>
      </section>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-6">
          {loading ? (
            <Skeleton className="h-[220px] !rounded-[22px]" />
          ) : orgs.length ? (
            <Panel>
              <PanelHead
                eyebrow="Needs attention"
                title={nudges.length ? `${nudges.length} thing${nudges.length === 1 ? "" : "s"} worth doing today` : "Nothing urgent"}
                hint={nudges.length ? "Sorted by what moves readiness most. Overdue first." : "Every client with people enrolled has them moving. New decisions show up in live activity."}
              />
              {nudges.length ? (
                <ul className="mt-4 space-y-2">
                  {nudges.slice(0, 5).map((n) => (
                    <li key={n.key}>
                      <button
                        type="button"
                        onClick={() => openOrg(n.orgId, n.tab)}
                        className="group flex w-full items-center gap-3.5 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-3 text-left transition hover:border-site-violet/40 hover:bg-site-violet/[0.06] sm:gap-4 sm:px-4"
                      >
                        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${TONE_BG[n.tone]}`}>{n.icon === "mail" ? <Mail /> : n.icon === "clock" ? <Clock /> : <Bolt />}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold leading-snug">{n.title}</span>
                          <span className="mt-0.5 block text-sm text-site-dim">{n.detail}</span>
                        </span>
                        <span className="hud hidden shrink-0 items-center gap-1 !text-[13px] text-site-violet-hi transition group-hover:translate-x-0.5 sm:flex">
                          {n.cta} <Arrow size={15} />
                        </span>
                        <Arrow size={16} className="shrink-0 text-site-dim sm:hidden" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </Panel>
          ) : null}

          <section aria-labelledby="clients-h">
            <div className="mb-3 flex items-end justify-between gap-4">
              <h2 id="clients-h" className="text-xl font-bold">
                Clients
              </h2>
              {orgs && orgs.length ? (
                <button type="button" className={btn.quiet} onClick={() => goSection("clients")}>
                  {orgs.length > 6 ? `All ${orgs.length}` : "Open list"} <Arrow size={16} />
                </button>
              ) : null}
            </div>
            {loading ? (
              <Skeleton className="h-[260px] !rounded-[22px]" />
            ) : !orgs.length ? (
              <EmptyClients onAdd={onAdd} />
            ) : (
              <ClientTable orgs={ranked.slice(0, 6)} onOpen={(id) => openOrg(id)} />
            )}
          </section>
        </div>

        <ActivityFeed scope={`partner=${encodeURIComponent(partnerId)}`} showOrg onOpenOrg={(id) => openOrg(id)} />
      </div>
    </div>
  );
}

const TONE_BG: Record<Tone, string> = {
  alarm: "bg-site-alarm/15 text-site-alarm",
  amber: "bg-[#ffb547]/15 text-[#ffc56b]",
  violet: "bg-site-violet/15 text-site-violet-hi",
  mint: "bg-site-mint/15 text-site-mint",
  dim: "bg-white/[0.06] text-site-mist",
};

type Nudge = { key: string; orgId: string; tab: OrgTab; title: string; detail: string; cta: string; tone: Tone; icon: "mail" | "bolt" | "clock"; weight: number };
function buildNudges(orgs: PartnerOrg[]): Nudge[] {
  const out: Nudge[] = [];
  for (const o of orgs) {
    const d = daysUntil(o.dueAt);
    const overdue = d !== null && d < 0;
    const soon = d !== null && d >= 0 && d <= 3;
    if (!o.learners) {
      out.push({ key: `inv-${o.id}`, orgId: o.id, tab: "people", title: `Invite ${o.name}'s team`, detail: "Nobody's enrolled yet. Paste their emails and Monday goes out right away.", cta: "Invite", tone: "violet", icon: "mail", weight: 50 });
      continue;
    }
    if (o.notStarted > 0) {
      out.push({
        key: `nudge-${o.id}`,
        orgId: o.id,
        tab: "people",
        title: `${o.notStarted} ${o.notStarted === 1 ? "person hasn't" : "people haven't"} started at ${o.name}`,
        detail: overdue ? `Due ${shortDate(o.dueAt)}, now passed. A reminder usually does it.` : soon ? `Due ${shortDate(o.dueAt)}. Send a one-click reminder.` : "Send a one-click reminder with a fresh link.",
        cta: "Remind",
        tone: overdue ? "alarm" : soon ? "amber" : "violet",
        icon: "bolt",
        weight: (overdue ? 130 : soon ? 100 : 30) + o.notStarted,
      });
    } else if ((overdue || soon) && o.inProgress > 0) {
      // Everyone started, but the date's close or gone and some aren't done.
      out.push({
        key: `due-${o.id}`,
        orgId: o.id,
        tab: "people",
        title: `${o.inProgress} still part way at ${o.name}`,
        detail: overdue ? `Their due date (${shortDate(o.dueAt)}) has passed.` : `Due ${shortDate(o.dueAt)}. A nudge gets them over the line.`,
        cta: "Review",
        tone: overdue ? "alarm" : "amber",
        icon: "clock",
        weight: (overdue ? 120 : 90) + o.inProgress,
      });
    }
  }
  return out.sort((a, b) => b.weight - a.weight);
}

/** Overdue and due-soon first, then clients with nobody invited, then the least finished. */
function byAttention(orgs: PartnerOrg[]) {
  const rank = (o: PartnerOrg) => ({ alarm: 0, amber: 1, dim: o.learners ? 3 : 2, violet: 4, mint: 5 })[clientStatus(o).tone];
  return [...orgs].sort((a, b) => rank(a) - rank(b) || a.completion - b.completion);
}

function dueText(o: PartnerOrg) {
  if (!o.dueAt) return null;
  const d = daysUntil(o.dueAt);
  return d !== null && d < 0 ? `${shortDate(o.dueAt)} · passed` : shortDate(o.dueAt);
}

/** Clients at a glance: a table on wide screens, a stack of rows on phones. */
export function ClientTable({ orgs, onOpen }: { orgs: PartnerOrg[]; onOpen: (id: string) => void }) {
  return (
    <div className="panel !p-0 overflow-hidden">
      <table className="hidden w-full text-left md:table">
        <caption className="sr-only">Clients and where they stand</caption>
        <thead>
          <tr className="border-b border-white/[0.06]">
            <th scope="col" className="hud px-5 py-3 !text-[12px] font-semibold text-site-dim">Client</th>
            <th scope="col" className="hud px-3 py-3 !text-[12px] font-semibold text-site-dim">Status</th>
            <th scope="col" className="hud w-[26%] px-3 py-3 !text-[12px] font-semibold text-site-dim">Progress</th>
            <th scope="col" className="hud px-3 py-3 !text-[12px] font-semibold text-site-dim">Due</th>
            <th scope="col" className="w-10 px-3 py-3"><span className="sr-only">Open</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {orgs.map((o) => {
            const s = clientStatus(o);
            return (
              <tr key={o.id} className="group cursor-pointer transition hover:bg-white/[0.03]" onClick={() => onOpen(o.id)}>
                <td className="px-5 py-3.5">
                  <div className="flex items-center gap-3">
                    <MiniRing value={o.completion} size={38} />
                    <div className="min-w-0">
                      <button type="button" className="block max-w-[260px] truncate text-left font-semibold hover:underline focus-visible:underline" onClick={(e) => { e.stopPropagation(); onOpen(o.id); }}>
                        {o.name}
                      </button>
                      <span className="block truncate text-[13px] text-site-dim">{o.domain ?? "No domain set"}</span>
                    </div>
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-3.5">
                  <StatusPill tone={s.tone}>{s.label}</StatusPill>
                </td>
                <td className="px-3 py-3.5">
                  <ClientMeter o={o} />
                  <p className="mt-1.5 whitespace-nowrap text-[13px] text-site-mist" title={o.learners ? `${o.completed} finished, ${o.inProgress} part way, ${o.notStarted} not started` : undefined}>
                    {o.learners ? (
                      <>
                        <b className="num text-site-paper">{o.completed}</b> of <span className="num">{o.learners}</span> finished
                      </>
                    ) : (
                      <span className="text-site-dim">No one invited</span>
                    )}
                  </p>
                </td>
                <td className="whitespace-nowrap px-3 py-3.5 text-[14px]">
                  <span className={s.tone === "alarm" ? "text-site-alarm" : "text-site-mist"}>{o.dueAt ? shortDate(o.dueAt) : <span className="text-site-dim">–</span>}</span>
                  <span className="block text-[12.5px] text-site-dim">{o.lastActive ? ago(o.lastActive) : "No activity"}</span>
                </td>
                <td className="px-3 py-3.5 text-site-dim transition group-hover:translate-x-0.5 group-hover:text-site-paper">
                  <Arrow size={16} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ul className="divide-y divide-white/[0.05] md:hidden">
        {orgs.map((o) => {
          const s = clientStatus(o);
          return (
            <li key={o.id}>
              <button type="button" onClick={() => onOpen(o.id)} className="flex w-full items-center gap-3.5 px-4 py-4 text-left transition active:bg-white/[0.04]">
                <MiniRing value={o.completion} size={44} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 font-semibold leading-snug">{o.name}</span>
                    <StatusPill tone={s.tone}>{s.label}</StatusPill>
                  </span>
                  <span className="mt-2 block">
                    <ClientMeter o={o} />
                  </span>
                  <span className="mt-1.5 flex justify-between gap-2 text-[13px] text-site-mist">
                    <span>{o.learners ? `${o.completed} of ${o.learners} finished` : "No one invited"}</span>
                    <span className="text-site-dim">{dueText(o) ? `Due ${dueText(o)}` : ago(o.lastActive)}</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ClientMeter({ o }: { o: PartnerOrg }) {
  return (
    <Meter
      className="h-1.5"
      total={o.learners}
      parts={[
        { n: o.completed, className: "bg-site-mint" },
        { n: o.inProgress, className: "bg-site-violet-hi" },
      ]}
    />
  );
}

function EmptyClients({ onAdd }: { onAdd: () => void }) {
  return (
    <EmptyState
      icon={<Building size={28} />}
      title="Your first client takes about a minute"
      action={
        <button type="button" className={btn.primary} onClick={onAdd}>
          <Plus /> Add a client
        </button>
      }
    >
      Name them, paste their team's emails, and everyone gets a link to Monday's shift. Results show up here live.
    </EmptyState>
  );
}

/* ------------------------------------------------------------------ live activity */

const SHIFT_LABEL: Record<string, string> = { ai: "AI at work", agents: "AI agents", reminder: "this month's reminder" };
const shiftLabel = (id?: string) => (id ? (SHIFT_LABEL[id] ?? (TRACK_LIST.find((t) => t.id === id)?.day ? `the ${TRACK_LIST.find((t) => t.id === id)!.day} track` : id[0].toUpperCase() + id.slice(1))) : "Monday");

export function ActivityFeed({ scope, showOrg, onOpenOrg, limit = 8 }: { scope: string; showOrg?: boolean; onOpenOrg?: (id: string) => void; limit?: number }) {
  const [items, setItems] = useState<Activity[] | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const first = useRef(true);
  const load = useCallback(() => {
    api<{ items: Activity[] }>(`/api/activity?${scope}`)
      .then((d) => setItems(d.items))
      .catch(() => setItems((x) => x ?? []));
  }, [scope]);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 12_000);
    return () => window.clearInterval(t);
  }, [load]);
  useEffect(() => {
    if (!items) return;
    const t = window.setTimeout(() => {
      items.forEach((i) => seen.current.add(i.id));
      first.current = false;
    }, 50);
    return () => window.clearTimeout(t);
  }, [items]);

  return (
    <Panel as="aside" className="xl:!sticky xl:top-8">
      <PanelHead title="Live activity" action={<LiveDot label="Live" />} />
      {!items ? (
        <div className="mt-5 space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-11" />
          ))}
        </div>
      ) : !items.length ? (
        <div className="mt-5">
          <EmptyState compact title="Quiet so far">
            Decisions show up here the moment people make them.
          </EmptyState>
        </div>
      ) : (
        <ol className="mt-4 space-y-0.5" aria-live="off">
          {items.slice(0, limit).map((i) => {
            const fresh = !first.current && !seen.current.has(i.id);
            const done = i.kind === "shift_complete";
            return (
              <li key={i.id} className={`flex gap-3 rounded-xl px-1.5 py-2.5 ${fresh ? "feed-in" : ""}`}>
                <span className="relative shrink-0">
                  <Avatar name={personName(i.who)} size={32} />
                  <span
                    aria-hidden="true"
                    className={`absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-[#151923] ${done ? "bg-site-mint" : i.good ? "bg-site-violet-hi" : "bg-site-alarm"}`}
                  />
                </span>
                <div className="min-w-0 flex-1 text-[14px] leading-snug">
                  <p>
                    <b className="font-semibold">{personName(i.who)}</b>{" "}
                    {done ? (
                      <span className="text-site-mint">finished {shiftLabel(i.shift)}</span>
                    ) : i.good ? (
                      <span className="text-site-mist">
                        made the right call on <span className="text-site-paper">{scenarioName(i.scenarioId)}</span>
                      </span>
                    ) : (
                      <span className="text-site-mist">
                        missed <span className="text-site-paper">{scenarioName(i.scenarioId)}</span>
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-site-dim">
                    {showOrg ? (
                      <>
                        <button type="button" className="rounded hover:text-site-paper hover:underline" onClick={() => onOpenOrg?.(i.orgId)}>
                          {i.orgName}
                        </button>
                        {" · "}
                      </>
                    ) : null}
                    {ago(i.ts)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ clients list */

function Clients({ orgs, openOrg, onAdd }: Props & { onAdd: () => void }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"name" | "completion" | "attention">("attention");
  const list = useMemo(() => {
    const xs = (orgs ?? []).filter((o) => `${o.name} ${o.domain ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
    if (sort === "name") return xs.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "completion") return xs.sort((a, b) => b.completion - a.completion);
    return byAttention(xs);
  }, [orgs, q, sort]);
  const counts = useMemo(() => {
    const c = { alarm: 0, amber: 0, mint: 0 } as Record<string, number>;
    for (const o of orgs ?? []) c[clientStatus(o).tone] = (c[clientStatus(o).tone] ?? 0) + 1;
    return c;
  }, [orgs]);

  return (
    <div>
      <PageHead
        title="Clients"
        lede={
          orgs?.length
            ? `${orgs.length} organization${orgs.length === 1 ? "" : "s"}${counts.alarm ? ` · ${counts.alarm} overdue` : ""}${counts.amber ? ` · ${counts.amber} due soon` : ""}${counts.mint ? ` · ${counts.mint} complete` : ""}`
            : "Every organization you manage, with where they stand."
        }
        action={
          <button type="button" className={btn.primary} onClick={onAdd}>
            <Plus /> Add a client
          </button>
        }
      />
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative min-w-0 flex-1 sm:max-w-sm">
          <span className="sr-only">Search clients</span>
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-site-dim" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or domain" className={`${field} pl-10`} />
        </label>
        <Segmented
          label="Sort clients"
          value={sort}
          onChange={setSort}
          options={[
            ["attention", "Needs attention"],
            ["completion", "Most finished"],
            ["name", "A–Z"],
          ]}
        />
      </div>
      <div className="mt-5">
        {!orgs ? (
          <Skeleton className="h-[320px] !rounded-[22px]" />
        ) : !orgs.length ? (
          <EmptyClients onAdd={onAdd} />
        ) : !list.length ? (
          <EmptyState compact title={`No clients match “${q}”`}>
            <button type="button" className="font-semibold text-site-violet-hi hover:underline" onClick={() => setQ("")}>
              Clear the search
            </button>
          </EmptyState>
        ) : (
          <ClientTable orgs={list} onOpen={(id) => openOrg(id)} />
        )}
      </div>
    </div>
  );
}

/** Page title, one line on what it's for, and the page's main action. */
export function PageHead({ title, lede, action, eyebrow }: { title: string; lede?: ReactNode; action?: ReactNode; eyebrow?: string }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 max-w-3xl">
        {eyebrow ? <Hud className="mb-2 block">{eyebrow}</Hud> : null}
        <h1 className="display text-[clamp(1.9rem,3.6vw,2.6rem)] font-extrabold leading-[1.02]" style={{ fontStretch: "118%" }}>
          {title}
        </h1>
        {lede ? <p className="mt-2 text-[16px] leading-relaxed text-site-mist">{lede}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** A small set of mutually exclusive choices (sort, filter). Arrow keys move between them. */
export function Segmented<T extends string>({ label, value, onChange, options, wrap }: { label: string; value: T; onChange: (v: T) => void; options: readonly (readonly [T, ReactNode])[]; wrap?: boolean }) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={`flex max-w-full rounded-xl border border-white/10 bg-white/[0.02] p-1 ${wrap ? "flex-wrap" : "overflow-x-auto"}`}
      onKeyDown={(e) => {
        if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
        const i = options.findIndex(([k]) => k === value);
        const n = options[(i + (e.key === "ArrowRight" ? 1 : options.length - 1)) % options.length];
        onChange(n[0]);
        (e.currentTarget.querySelectorAll("button")[options.indexOf(n)] as HTMLButtonElement | undefined)?.focus();
        e.preventDefault();
      }}
    >
      {options.map(([k, l]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={value === k}
          tabIndex={value === k ? 0 : -1}
          onClick={() => onChange(k)}
          className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition ${value === k ? "bg-white/10 text-site-paper shadow-[inset_0_0_0_1px_rgba(255,255,255,.08)]" : "text-site-mist hover:text-site-paper"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ evidence */

const FRAMEWORKS = ["NIST SP 800-53", "NIST SP 800-171", "CMMC Level 2", "HIPAA Security Rule", "CIS Controls v8.1", "NIST CSF 2.0"];

function Evidence({ orgs, openOrg }: Props) {
  return (
    <div className="space-y-6">
      <PageHead
        eyebrow="For auditors and insurers"
        title="Evidence"
        lede="Every decision is logged with the controls it covers. When someone asks for proof of training, send the client's evidence pack; the decision log is the raw record behind it."
      />
      <div className="flex flex-wrap items-center gap-2">
        {FRAMEWORKS.map((f) => (
          <Pill key={f} tone="violet">
            {f}
          </Pill>
        ))}
        <a href="/coverage" className="hud inline-flex items-center gap-1 rounded-lg px-2 py-1 !text-[13px] text-site-violet-hi hover:underline">
          See the control map <Arrow size={15} />
        </a>
      </div>
      <Panel className="!p-0">
        {!orgs ? (
          <div className="space-y-3 p-6">
            <Skeleton className="h-12" />
            <Skeleton className="h-12" />
          </div>
        ) : !orgs.length ? (
          <div className="p-6">
            <EmptyState compact title="No evidence yet">
              Add a client first. Their evidence builds up as people play.
            </EmptyState>
          </div>
        ) : (
          <ul className="divide-y divide-white/[0.06]">
            {orgs.map((o) => {
              const ready = o.completed + o.inProgress > 0;
              return (
                <li key={o.id} className="flex flex-col gap-3 px-4 py-4 sm:px-6 md:flex-row md:items-center md:gap-4">
                  <div className="flex min-w-0 flex-1 items-center gap-3.5">
                    <MiniRing value={o.completion} size={40} />
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openOrg(o.id, "plan")}>
                      <span className="block truncate font-semibold hover:underline">{o.name}</span>
                      <span className="block text-sm text-site-dim">
                        {ready ? `${o.completed} of ${o.learners} finished · last activity ${ago(o.lastActive).toLowerCase()}` : o.learners ? "Ready once someone makes their first decision" : "Invite people to start a record"}
                      </span>
                    </button>
                  </div>
                  {ready ? (
                    <div className="grid grid-cols-2 gap-2 md:flex md:shrink-0">
                      <a href={`/evidence?org=${encodeURIComponent(o.id)}`} target="_blank" rel="noopener" className={`${btn.primary} !px-3.5 !py-2 text-sm`}>
                        <Shield size={16} /> Evidence pack<span className="sr-only"> for {o.name} (PDF, opens in a new tab)</span>
                      </a>
                      <a href={`/api/export?org=${encodeURIComponent(o.id)}`} className={`${btn.ghost} !px-3.5 !py-2 text-sm`}>
                        <Download size={16} /> Decision log<span className="sr-only"> for {o.name} (CSV)</span>
                      </a>
                    </div>
                  ) : (
                    <span className="hud shrink-0 !text-[12px] text-site-dim md:pr-2">Nothing to export yet</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Panel>
      <p className="text-sm text-site-dim">Evidence packs open as a printable page: save it as a PDF from your browser. The decision log is a CSV with one row per decision.</p>
    </div>
  );
}

/** The MSP's own brand and billing, apart from the client work. */
function PartnerSettings({ partnerId }: { partnerId: string }) {
  return (
    <div className="space-y-6">
      <PageHead title="Brand, playbook and billing" lede="How your clients see you, the procedures their people practice, and how you pay for their seats." />
      <BrandCard partnerId={partnerId} />
      <section id="playbook" aria-labelledby="pb-default-h" className="space-y-3 pt-2">
        <h2 id="pb-default-h" className="text-xl font-bold">
          Playbook defaults
        </h2>
        <p className="max-w-2xl text-[15px] text-site-mist">
          Set your helpdesk and the usual procedures once. Every client inherits them and overrides only what differs, on that client's Settings tab.
        </p>
        <PlaybookEditor level="partner" id={partnerId} />
      </section>
      <BillingCard partnerId={partnerId} />
    </div>
  );
}

/** Integrations: PSA billing sync, and the API keys and webhooks it (and everything else) builds on. */
function PartnerIntegrations({ partnerId }: { partnerId: string }) {
  const [tab, setTab] = useState<"billing" | "api">(() => (typeof window !== "undefined" && /^#(api|mcp|ai)$/.test(window.location.hash) ? "api" : "billing"));
  return (
    <div className="space-y-6">
      <PageHead
        title="Integrations"
        lede={
          tab === "billing" ? (
            <>Keep every client's seat count in your PSA equal to its active learners, every night, and open a ticket when a client falls behind.</>
          ) : (
            <>
              Read your clients' training status, usage and evidence from your own tools and AI assistants, and get told when something changes.{" "}
              <a href="/developers" target="_blank" rel="noreferrer" className="text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60">
                Developer docs
              </a>
            </>
          )
        }
      />
      <Segmented
        label="Integration"
        value={tab}
        onChange={setTab}
        options={[
          ["billing", "Billing sync"],
          ["api", "API, AI assistants & webhooks"],
        ]}
      />
      {tab === "billing" ? <BillingSyncPanel partnerId={partnerId} /> : <IntegrationsPanel scope={{ partnerId }} />}
    </div>
  );
}

/* ------------------------------------------------------------------ the MSP's own brand */

/** Your name and logo on your clients' learner screens, invite emails and evidence packs. */
function BrandCard({ partnerId }: { partnerId: string }) {
  const toast = useToast();
  const [brand, setBrand] = useState<Brand | null>(null);
  const [name, setName] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<{ brand: Brand | null }>(`/api/brand?partner=${encodeURIComponent(partnerId)}`)
      .then((r) => {
        setBrand(r.brand);
        setName(r.brand?.name ?? "");
        setLogo(r.brand?.logo ?? null);
      })
      .catch(() => {});
  }, [partnerId]);
  const pick = (f: File | undefined) => {
    setErr(null);
    if (!f) return;
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setErr("Use a PNG, JPEG or WebP.");
    if (f.size > 140_000) return setErr("Keep the logo under 140 KB.");
    const r = new FileReader();
    r.onload = () => setLogo(String(r.result));
    r.readAsDataURL(f);
  };
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ brand: Brand | null }>("/api/brand", { partnerId, name, logo });
      setBrand(r.brand);
      toast(r.brand ? "Saved. Your clients see your brand from now on." : "Brand removed.");
    } catch (error) {
      setErr((error as Error).message);
    }
    setBusy(false);
  }
  return (
    <Panel>
      <PanelHead title="Your brand" hint="Shown to your clients' people on their training page, in invite emails, and on every evidence pack." />
      <form onSubmit={save} className="mt-4 grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <label className="grid gap-1.5 text-sm">
          <span className="text-site-mist">Company name, as clients know you</span>
          <input className={field} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. Copperline Networks" />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="text-site-mist">Logo (PNG, JPEG or WebP, under 140 KB)</span>
          <input type="file" accept="image/png,image/jpeg,image/webp" className="max-w-full text-sm text-site-mist file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-white/[0.08] file:px-3 file:py-2.5 file:font-semibold file:text-site-paper hover:file:bg-white/[0.12]" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
        <div className="sm:col-span-2">
          <Hud className="!text-[11.5px] text-site-dim">What their people see</Hud>
          <div className="mt-2 flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.07] bg-black/25 px-4 py-3 text-sm text-site-mist">
            {logo ? <img src={logo} alt="Your logo" className="h-10 max-w-[170px] rounded-lg bg-white/95 object-contain px-2 py-1" /> : <span className="grid h-10 w-10 place-items-center rounded-lg border border-dashed border-white/15 text-[11px] text-site-dim">Logo</span>}
            <span>
              Training from <span className="font-semibold text-site-paper">{name.trim() || "your company"}</span>
            </span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          {logo ? (
            <button type="button" className={btn.quiet} onClick={() => setLogo(null)}>
              Remove logo
            </button>
          ) : null}
          <button type="submit" disabled={busy} className={`${btn.primary} ml-auto`}>
            {busy ? "Saving…" : brand ? "Save changes" : "Save brand"}
          </button>
        </div>
        {err ? (
          <p className="text-sm text-site-alarm sm:col-span-2" role="alert">
            {err}
          </p>
        ) : null}
      </form>
    </Panel>
  );
}

/* ------------------------------------------------------------------ add client */

function AddClient({ open, onClose, partnerId, onCreated }: { open: boolean; onClose: () => void; partnerId: string; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const toast = useToast();
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const o = await api<{ id: string; name: string }>("/api/partner", { action: "createOrg", partnerId, name, domain: domain.replace(/^https?:\/\//, "").replace(/\/.*$/, "") });
      toast(`${o.name} is set up. Invite their people next.`);
      setName("");
      setDomain("");
      onClose();
      onCreated(o.id);
    } catch (error) {
      setErr((error as Error).message);
    }
    setBusy(false);
  }
  return (
    <Sheet open={open} onClose={onClose} title="Add a client" hint="You can invite their people on the next screen.">
      <form onSubmit={submit} className="space-y-5">
        <div>
          <label htmlFor="cn" className="block text-sm font-semibold">
            Client name
          </label>
          <input id="cn" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Kittredge Freight" className={`mt-2 ${field}`} />
        </div>
        <div>
          <label htmlFor="cd" className="block text-sm font-semibold">
            Email domain <span className="font-normal text-site-dim">(needed for free pilots)</span>
          </label>
          <input id="cd" value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="e.g. kittredgefreight.com" className={`mt-2 ${field}`} />
          <p className="mt-2 text-sm text-site-dim">During a free pilot, invites go only to addresses at this domain.</p>
        </div>
        {err ? (
          <p className="text-sm text-site-alarm" role="alert">
            {err}
          </p>
        ) : null}
        <button type="submit" disabled={busy || !name.trim()} className={`${btn.primary} w-full !py-3`}>
          {busy ? "Setting up…" : "Add client"}
        </button>
      </form>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ default program for new clients */

function DefaultProgram({ partnerId }: { partnerId: string }) {
  const toast = useToast();
  const [value, setValue] = useState<Program | null>(null);
  useEffect(() => {
    api<{ defaultProgram: Program }>(`/api/partner?partner=${encodeURIComponent(partnerId)}`)
      .then((r) => setValue(r.defaultProgram))
      .catch(() => setValue(DEFAULT_PROGRAM));
  }, [partnerId]);
  return (
    <div className="space-y-6">
      <PageHead
        title="Default program"
        lede="The package every new client starts on, and how fast. Pick a different package per client on that client's Training program tab. Clients who already chose a program keep it."
      />
      {value ? (
        <ProgramEditor
          value={value}
          allowFixedDate={false}
          saveLabel="Save default"
          onSave={async (p) => {
            try {
              const r = await api<{ defaultProgram: Program }>("/api/partner", {
                action: "defaultProgram",
                partnerId,
                shifts: p.shifts,
                pace: p.pace,
                windowDays: p.windowDays,
                package: p.package,
                extras: { newHire: p.extras.newHire, drills: p.extras.drills },
              });
              setValue(r.defaultProgram);
              toast("Default saved. New clients start on it.");
            } catch (err) {
              toast((err as Error).message, "err");
            }
          }}
        />
      ) : (
        <Skeleton className="h-[420px] !rounded-[22px]" />
      )}
    </div>
  );
}

/** Sends this month's report (normally on the 1st) to the person clicking, so they can see what clients will get. */
export function ReportButton({ path, body }: { path: string; body: Record<string, unknown> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      className={btn.ghost}
      title="Sends you this month's report now. It also goes out automatically on the 1st of each month."
      onClick={async () => {
        setBusy(true);
        try {
          const r = await api<{ sent: number; to: string }>(path, body);
          toast(r.sent ? `Report sent to ${r.to}. It also goes out on the 1st of every month.` : "Nothing to report yet: add a client and invite people first.");
        } catch (err) {
          toast((err as Error).message, "err");
        }
        setBusy(false);
      }}
    >
      <Mail />{" "}
      {busy ? (
        "Sending…"
      ) : (
        <>
          <span className="sm:hidden">Email report</span>
          <span className="hidden sm:inline">Email me the report</span>
        </>
      )}
    </button>
  );
}
