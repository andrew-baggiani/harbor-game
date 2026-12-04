import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type Me } from "@/site/portal-api";
import {
  Panel,
  PanelHead,
  Pill,
  Sheet,
  ToastHost,
  ago,
  btn,
  field,
  shortDate,
  useToast,
  type Tone,
} from "@/portal/ui";

export const Route = createFileRoute("/owner")({
  head: () => ({
    meta: [
      { title: "Owner console · Dry Run Cyber" },
      { name: "robots", content: "noindex" },
      { name: "theme-color", content: "#101319" },
    ],
  }),
  component: () => (
    <ToastHost>
      <Owner />
    </ToastHost>
  ),
});

const STAGES = ["lead", "pilot", "paying", "at_risk", "churned"] as const;
type Stage = (typeof STAGES)[number];
const STAGE: Record<Stage, { label: string; tone: Tone }> = {
  lead: { label: "Lead", tone: "dim" },
  pilot: { label: "Pilot", tone: "violet" },
  paying: { label: "Paying", tone: "mint" },
  at_risk: { label: "At risk", tone: "alarm" },
  churned: { label: "Churned", tone: "dim" },
};
const PLAN_NAME: Record<string, string> = {
  msp: "Partner plan",
  teams: "Business",
  founders: "Founders",
  trial: "Trial",
  pilot: "Pilot",
  nfr: "NFR",
};

type Account = {
  key: string;
  kind: "msp" | "direct";
  id: string;
  name: string;
  createdAt: number;
  admins: string[];
  clients: number | null;
  learners: number;
  plan: string | null;
  status: string | null;
  paid: boolean;
  endsAt: number | null;
  mrr: number;
  lastActive: number | null;
  founding: { approvedBy: string; vetted: boolean } | null;
  pilots: { active: number; ended: number } | null;
  stage: Stage;
  stageSet: boolean;
  followUp: number | null;
  notes: number;
};
type Overview = {
  totals: {
    mrr: number;
    payingMsps: number;
    msps: number;
    payingDirect: number;
    direct: number;
    learners: number;
    pilots: number;
    activeThisWeek: number;
  };
  accounts: Account[];
  watch: { key: string; name: string; reason: string; tone: "alarm" | "amber" | "violet" }[];
  newLeads: number;
};
type LogRow = {
  at: number;
  email: string | null;
  area: string;
  action: string;
  target: string | null;
  status: number | null;
};
type Timeline = { notes: { id: string; at: number; text: string }[]; events: LogRow[] };

const money = (n: number) =>
  n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n < 100 ? 2 : 0,
  });
const ACTION: Record<string, string> = {
  signin_email: "Signed in (email link)",
  signin_sso: "Signed in (Microsoft/Google)",
  directory_import: "Imported people from directory",
  invite: "Invited people",
  remind: "Sent reminders",
  campaign: "Changed training program",
  settings: "Changed settings",
  createOrg: "Added a client",
  create: "Created a workspace",
  checkout: "Opened checkout",
  portal: "Opened billing",
  approvePartner: "Approved partner",
  confirmPartner: "Confirmed partner",
  declinePartner: "Declined partner",
  startTrial: "Started a trial",
  status: "Changed lead status",
  defaultProgram: "Changed default program",
  reportPreview: "Sent a report preview",
  crm: "Updated CRM",
  note: "Added a note",
  deleteNote: "Deleted a note",
};
const describe = (r: LogRow) =>
  `${ACTION[r.action] ?? r.action}${r.status && r.status >= 400 ? " (failed)" : ""}`;

function Owner() {
  const [me, setMe] = useState<Me | null>(null);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "msp" | "direct" | Stage>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [log, setLog] = useState<LogRow[] | null>(null);
  const [showLog, setShowLog] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>("/api/owner"));
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    api<Me>("/api/me")
      .then((m) => {
        setMe(m);
        if (m.owner) void load();
      })
      .catch(() => setMe({ user: null }));
  }, [load]);

  useEffect(() => {
    if (showLog && !log)
      void api<{ audit: LogRow[] }>("/api/owner?audit=1").then((r) => setLog(r.audit));
  }, [showLog, log]);

  const shown = useMemo(() => {
    const list = data?.accounts ?? [];
    const needle = q.trim().toLowerCase();
    return list
      .filter((a) =>
        filter === "all"
          ? true
          : filter === "msp" || filter === "direct"
            ? a.kind === filter
            : a.stage === filter,
      )
      .filter(
        (a) =>
          !needle ||
          a.name.toLowerCase().includes(needle) ||
          a.admins.some((e) => e.toLowerCase().includes(needle)),
      )
      .sort((a, b) => b.mrr - a.mrr || b.learners - a.learners || b.createdAt - a.createdAt);
  }, [data, filter, q]);

  if (!me) return <div className="portal min-h-dvh" aria-busy="true" />;
  if (!me.owner)
    return (
      <div className="portal flex min-h-dvh items-center justify-center p-6">
        <p className="text-site-mist">
          This page is for the Dry Run Cyber owner.{" "}
          <a href="/login?next=/owner" className="underline">
            Sign in
          </a>
        </p>
      </div>
    );

  const t = data?.totals;
  const account = data?.accounts.find((a) => a.key === open) ?? null;
  return (
    <div className="portal min-h-dvh">
      <main className="mx-auto max-w-[1180px] px-4 py-8 md:px-6 md:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-site-dim">Dry Run Cyber</p>
            <h1 className="display text-[34px] leading-tight md:text-[40px]">Owner console</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="/leads" className={btn.ghost}>
              Leads{data?.newLeads ? ` (${data.newLeads} new)` : ""}
            </a>
            <a
              href="https://dashboard.stripe.com"
              target="_blank"
              rel="noreferrer"
              className={btn.ghost}
            >
              Stripe
            </a>
            <button
              type="button"
              className={btn.ghost}
              onClick={() => setShowLog((v) => !v)}
              aria-expanded={showLog}
            >
              Activity log
            </button>
          </div>
        </div>

        {error ? (
          <p className="mt-6 rounded-xl border border-site-alarm/30 bg-site-alarm/10 p-4">
            {error}
          </p>
        ) : null}

        <div className="mt-7 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat
            label="Monthly revenue"
            value={t ? money(t.mrr) : "…"}
            hint="Estimate from list prices. Stripe has the exact figure."
          />
          <Stat label="Paying MSPs" value={t ? `${t.payingMsps} of ${t.msps}` : "…"} />
          <Stat label="Paying direct" value={t ? `${t.payingDirect} of ${t.direct}` : "…"} />
          <Stat
            label="Learners"
            value={t ? t.learners.toLocaleString() : "…"}
            hint={
              t
                ? `${t.pilots} pilots or trials running · ${t.activeThisWeek} accounts active this week`
                : undefined
            }
          />
        </div>

        {showLog ? (
          <Panel className="mt-6">
            <PanelHead
              title="Activity log"
              hint="Sign-ins and every admin and owner action, newest first."
            />
            {log === null ? (
              <p className="mt-4 text-site-mist">Loading…</p>
            ) : log.length === 0 ? (
              <p className="mt-4 text-site-mist">Nothing logged yet.</p>
            ) : (
              <ul className="mt-4 max-h-[420px] divide-y divide-white/5 overflow-y-auto text-[14px]">
                {log.map((r, i) => (
                  <li key={i} className="grid gap-1 py-2.5 md:grid-cols-[150px_1fr_auto] md:gap-4">
                    <span className="text-site-dim">{new Date(r.at).toLocaleString()}</span>
                    <span>
                      <b className="font-semibold">{r.email ?? "Someone"}</b> · {describe(r)}
                      {r.target ? <span className="text-site-dim"> · {r.target}</span> : null}
                    </span>
                    <span className="text-site-dim">{r.area}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}

        <Panel className="mt-6">
          <PanelHead
            title="Needs a look"
            hint="Payments failing, trials and pilots ending, follow-ups due, paying accounts gone quiet."
          />
          {!data ? (
            <p className="mt-4 text-site-mist">Loading…</p>
          ) : data.watch.length === 0 ? (
            <p className="mt-4 text-site-mist">All clear.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-2">
              {data.watch.map((w, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => setOpen(w.key)}
                    className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3 text-left transition hover:border-white/15"
                  >
                    <span className="font-semibold">{w.name}</span>
                    <Pill tone={w.tone} dot>
                      {w.reason}
                    </Pill>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel className="mt-6">
          <PanelHead
            title="Accounts"
            hint="Every MSP and direct customer. Open one for its details, stage, follow-up and notes."
            action={
              <label className="w-full md:w-64">
                <span className="sr-only">Search accounts</span>
                <input
                  className={field}
                  placeholder="Search name or admin email"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </label>
            }
          />
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter accounts">
            {(["all", "msp", "direct", ...STAGES] as const).map((k) => {
              const n = data
                ? data.accounts.filter((a) =>
                    k === "all"
                      ? true
                      : k === "msp" || k === "direct"
                        ? a.kind === k
                        : a.stage === k,
                  ).length
                : 0;
              const label =
                k === "all"
                  ? "All"
                  : k === "msp"
                    ? "MSPs"
                    : k === "direct"
                      ? "Direct"
                      : STAGE[k].label;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={filter === k}
                  onClick={() => setFilter(k)}
                  className={`rounded-full border px-3.5 py-1.5 text-sm ${filter === k ? "border-site-violet bg-site-violet/15" : "border-white/10 hover:border-white/25"}`}
                >
                  {label} ({n})
                </button>
              );
            })}
          </div>

          {!data ? (
            <p className="mt-6 text-site-mist">Loading…</p>
          ) : shown.length === 0 ? (
            <p className="mt-6 text-site-mist">No accounts match.</p>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-[14.5px]">
                <thead className="text-[12.5px] text-site-dim">
                  <tr className="border-b border-white/10">
                    <th className="py-2.5 pr-3 font-semibold">Account</th>
                    <th className="py-2.5 pr-3 font-semibold">Stage</th>
                    <th className="py-2.5 pr-3 font-semibold">Plan</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">Learners</th>
                    <th className="py-2.5 pr-3 text-right font-semibold">Monthly</th>
                    <th className="py-2.5 pr-3 font-semibold">Last training</th>
                    <th className="py-2.5 font-semibold">Follow up</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((a) => (
                    <tr
                      key={a.key}
                      className="border-b border-white/5 align-top hover:bg-white/[0.02]"
                    >
                      <td className="py-3 pr-3">
                        <button
                          type="button"
                          onClick={() => setOpen(a.key)}
                          className="text-left font-semibold underline-offset-4 hover:underline"
                        >
                          {a.name}
                        </button>
                        <div className="text-[12.5px] text-site-dim">
                          {a.kind === "msp"
                            ? `MSP · ${a.clients} client${a.clients === 1 ? "" : "s"}`
                            : "Direct"}
                          {a.admins[0] ? ` · ${a.admins[0]}` : ""}
                        </div>
                      </td>
                      <td className="py-3 pr-3">
                        <Pill tone={STAGE[a.stage].tone}>{STAGE[a.stage].label}</Pill>
                      </td>
                      <td className="py-3 pr-3">
                        {a.plan ? (
                          (PLAN_NAME[a.plan] ?? a.plan)
                        ) : (
                          <span className="text-site-dim">None</span>
                        )}
                        {a.status && a.status !== "active" ? (
                          <div className="text-[12.5px] text-site-dim">
                            {a.status.replace("_", " ")}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 pr-3 text-right tabular-nums">{a.learners}</td>
                      <td className="py-3 pr-3 text-right tabular-nums">
                        {a.mrr ? money(a.mrr) : <span className="text-site-dim">–</span>}
                      </td>
                      <td className="py-3 pr-3 text-site-mist">
                        {a.lastActive ? (
                          ago(a.lastActive)
                        ) : (
                          <span className="text-site-dim">Never</span>
                        )}
                      </td>
                      <td
                        className={`py-3 ${a.followUp && a.followUp < Date.now() ? "text-site-alarm" : "text-site-mist"}`}
                      >
                        {a.followUp ? (
                          shortDate(a.followUp)
                        ) : (
                          <span className="text-site-dim">–</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </main>

      <Sheet
        open={!!account}
        onClose={() => setOpen(null)}
        title={account?.name ?? ""}
        hint={account?.kind === "msp" ? "MSP partner" : "Direct customer"}
      >
        {account ? <AccountSheet a={account} onChanged={load} /> : null}
      </Sheet>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="panel !p-4 md:!p-5">
      <p className="text-[13px] text-site-dim">{label}</p>
      <p className="mt-1 text-[24px] font-bold tabular-nums md:text-[28px]">{value}</p>
      {hint ? <p className="mt-1 text-[12.5px] leading-snug text-site-dim">{hint}</p> : null}
    </div>
  );
}

const toDateInput = (ms: number | null) => (ms ? new Date(ms).toISOString().slice(0, 10) : "");

function AccountSheet({ a, onChanged }: { a: Account; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const loadTimeline = useCallback(async () => {
    setTimeline(await api<Timeline>(`/api/owner?account=${encodeURIComponent(a.key)}`));
  }, [a.key]);
  useEffect(() => {
    setTimeline(null);
    void loadTimeline();
  }, [loadTimeline]);

  async function crm(input: { stage?: Stage | null; followUp?: number | null }) {
    setBusy(true);
    try {
      await api("/api/owner", { action: "crm", account: a.key, ...input });
      await onChanged();
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }

  async function addNote() {
    if (!note.trim()) return;
    setBusy(true);
    try {
      await api("/api/owner", { action: "note", account: a.key, text: note });
      setNote("");
      await Promise.all([loadTimeline(), onChanged()]);
    } catch (e) {
      toast((e as Error).message, "err");
    } finally {
      setBusy(false);
    }
  }

  async function removeNote(id: string) {
    setBusy(true);
    try {
      await api("/api/owner", { action: "deleteNote", account: a.key, id });
      await Promise.all([loadTimeline(), onChanged()]);
    } finally {
      setBusy(false);
    }
  }

  const rows: [string, string][] = [
    [
      "Plan",
      a.plan
        ? `${PLAN_NAME[a.plan] ?? a.plan}${a.status ? ` (${a.status.replace("_", " ")})` : ""}`
        : "None yet",
    ],
    ["Monthly (estimate)", a.mrr ? money(a.mrr) : "–"],
    ["Learners", String(a.learners)],
    ...(a.kind === "msp" ? ([["Clients", String(a.clients ?? 0)]] as [string, string][]) : []),
    ...(a.pilots
      ? ([["Client pilots", `${a.pilots.active} running, ${a.pilots.ended} ended`]] as [
          string,
          string,
        ][])
      : []),
    ...(a.endsAt ? ([["Trial ends", shortDate(a.endsAt) ?? "–"]] as [string, string][]) : []),
    ...(a.founding
      ? ([
          [
            "Founding partner",
            `${a.founding.approvedBy === "auto" ? "Auto-approved" : "Approved by you"}${a.founding.vetted ? ", confirmed" : ", waiting for your confirmation"}`,
          ],
        ] as [string, string][])
      : []),
    ["Last training", a.lastActive ? ago(a.lastActive) : "Never"],
    ["Signed up", shortDate(a.createdAt) ?? "–"],
  ];

  return (
    <div className="flex flex-col gap-6">
      <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 text-[14.5px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-site-dim">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>

      {a.admins.length ? (
        <div>
          <p className="text-sm font-semibold">Admins</p>
          <ul className="mt-1.5 flex flex-col gap-1 text-[14.5px]">
            {a.admins.map((e) => (
              <li key={e}>
                <a href={`mailto:${e}`} className="underline underline-offset-4">
                  {e}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm font-semibold">Stage</span>
          <select
            className={`${field} mt-1.5`}
            value={a.stageSet ? a.stage : ""}
            disabled={busy}
            onChange={(e) => void crm({ stage: (e.target.value || null) as Stage | null })}
          >
            <option value="">Automatic ({STAGE[a.stage].label})</option>
            {STAGES.map((s) => (
              <option key={s} value={s}>
                {STAGE[s].label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm font-semibold">Follow up on</span>
          <input
            type="date"
            className={`${field} mt-1.5`}
            value={toDateInput(a.followUp)}
            disabled={busy}
            onChange={(e) =>
              void crm({
                followUp: e.target.value ? new Date(`${e.target.value}T09:00:00`).getTime() : null,
              })
            }
          />
        </label>
      </div>

      <div>
        <label htmlFor="owner-note" className="text-sm font-semibold">
          Add a note
        </label>
        <textarea
          id="owner-note"
          rows={3}
          className={`${field} mt-1.5`}
          placeholder="Call notes, what they asked for, next step…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <button
          type="button"
          className={`${btn.primary} mt-2`}
          disabled={busy || !note.trim()}
          onClick={() => void addNote()}
        >
          Save note
        </button>
      </div>

      <div>
        <p className="text-sm font-semibold">History</p>
        {!timeline ? (
          <p className="mt-2 text-site-mist">Loading…</p>
        ) : timeline.notes.length + timeline.events.length === 0 ? (
          <p className="mt-2 text-site-mist">
            Nothing yet. Notes and admin actions on this account show up here.
          </p>
        ) : (
          <ul className="mt-2 flex flex-col gap-2.5 text-[14px]">
            {[
              ...timeline.notes.map((n) => ({ at: n.at, note: n })),
              ...timeline.events.map((e) => ({ at: e.at, event: e })),
            ]
              .sort((x, y) => y.at - x.at)
              .map((item, i) =>
                "note" in item && item.note ? (
                  <li
                    key={`n${item.note.id}`}
                    className="rounded-xl border border-site-violet/25 bg-site-violet/[0.06] p-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-[12.5px] text-site-dim">
                      <span>Note · {new Date(item.at).toLocaleString()}</span>
                      <button
                        type="button"
                        className="underline underline-offset-2 hover:text-site-paper"
                        onClick={() => void removeNote(item.note!.id)}
                      >
                        Delete
                      </button>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap leading-relaxed">{item.note.text}</p>
                  </li>
                ) : "event" in item && item.event ? (
                  <li
                    key={`e${i}`}
                    className="flex flex-wrap gap-x-2 border-l-2 border-white/10 pl-3"
                  >
                    <span className="text-site-dim">{new Date(item.at).toLocaleString()}</span>
                    <span>
                      {item.event.email ?? "Someone"}: {describe(item.event)}
                    </span>
                  </li>
                ) : null,
              )}
          </ul>
        )}
      </div>
    </div>
  );
}
