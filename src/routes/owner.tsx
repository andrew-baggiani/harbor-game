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
  const [stack, setStack] = useState<string[]>([]);
  const open = stack[stack.length - 1] ?? null;
  const setOpen = (key: string | null) => setStack(key ? [key] : []);
  const [adding, setAdding] = useState(false);
  const [panelTitle, setPanelTitle] = useState<string | null>(null);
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
  const [title, setTitle] = [panelTitle, setPanelTitle];
  return (
    <div className="portal min-h-dvh">
      <main className="mx-auto max-w-[1180px] px-4 py-8 md:px-6 md:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-site-dim">Dry Run Cyber</p>
            <h1 className="display text-[34px] leading-tight md:text-[40px]">Owner console</h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btn.primary} onClick={() => setAdding(true)}>
              Add account
            </button>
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
        open={!!open}
        onClose={() => setOpen(null)}
        title={account?.name ?? title ?? ""}
        hint={
          open?.startsWith("p:") ? "MSP partner" : account ? "Direct customer" : "Client workspace"
        }
      >
        {open ? (
          <AccountPanel
            key={open}
            accountKey={open}
            row={account}
            onChanged={load}
            onTitle={setTitle}
            onOpen={(k) => setStack((s) => [...s, k])}
            onBack={stack.length > 1 ? () => setStack((s) => s.slice(0, -1)) : undefined}
            onDeleted={() => {
              setStack((s) => s.slice(0, -1));
              void load();
            }}
          />
        ) : null}
      </Sheet>
      <Sheet
        open={adding}
        onClose={() => setAdding(false)}
        title="Add an account"
        hint="Create an MSP or a direct customer by hand."
      >
        <AddAccount
          onDone={(key) => {
            setAdding(false);
            void load().then(() => setOpen(key));
          }}
        />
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

function OverviewTab({ a, onChanged }: { a: Account; onChanged: () => Promise<void> }) {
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

/* ------------------------------------------------------------------ management panel */

type Detail = {
  key: string;
  kind: "msp" | "direct";
  name: string;
  domain: string | null;
  admins: { membershipId: string; userId: string; email: string; role: string }[];
  subscriptions: {
    id: string;
    orgId: string | null;
    plan: string | null;
    seats: number | null;
    status: string;
    endsAt: number | null;
    customer: string | null;
    subscription: string | null;
    createdAt: number | null;
  }[];
  clients: {
    id: string;
    name: string;
    domain: string | null;
    createdAt: number;
    learners: number;
    lastActive: number | null;
  }[];
  learners: {
    membershipId: string;
    userId: string;
    email: string;
    displayName: string | null;
    addedAt: number;
    lastActive: number | null;
    shiftsDone: number;
  }[];
};

type Tab = "overview" | "people" | "clients" | "plan" | "settings";

function AccountPanel({
  accountKey,
  row,
  onChanged,
  onTitle,
  onOpen,
  onBack,
  onDeleted,
}: {
  accountKey: string;
  row: Account | null;
  onChanged: () => Promise<void>;
  onTitle: (t: string | null) => void;
  onOpen: (key: string) => void;
  onBack?: () => void;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(row ? "overview" : "people");
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const out = await api<Detail>(`/api/owner?detail=${encodeURIComponent(accountKey)}`);
      setD(out);
      onTitle(out.name);
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [accountKey, onTitle]);
  useEffect(() => {
    void reload();
  }, [reload]);

  /** Run an owner action, then refresh this panel and the overview. */
  const act = useCallback(
    async (body: Record<string, unknown>, done?: string) => {
      setBusy(true);
      try {
        const out = await api<{ emailed?: boolean }>("/api/owner", {
          account: accountKey,
          ...body,
        });
        await Promise.all([reload(), onChanged()]);
        if (done)
          toast(
            out.emailed === false && /sign-in|link/i.test(done)
              ? `${done} Email isn't connected, so no email went out.`
              : done,
          );
        return true;
      } catch (e) {
        toast((e as Error).message, "err");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [accountKey, reload, onChanged, toast],
  );

  if (err) return <p className="text-site-alarm">{err}</p>;
  if (!d) return <p className="text-site-mist">Loading…</p>;

  const tabs: [Tab, string][] = [
    ...(row ? ([["overview", "Overview"]] as [Tab, string][]) : []),
    ["people", d.kind === "msp" ? "Admins" : "People"],
    ...(d.kind === "msp"
      ? ([["clients", `Clients (${d.clients.length})`]] as [Tab, string][])
      : []),
    ["plan", "Plan"],
    ["settings", "Settings"],
  ];

  return (
    <div className="flex flex-col gap-5">
      {onBack ? (
        <button type="button" className={`${btn.quiet} self-start`} onClick={onBack}>
          ← Back
        </button>
      ) : null}
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Account sections">
        {tabs.map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`rounded-full border px-3 py-1.5 text-sm ${tab === k ? "border-site-violet bg-site-violet/15" : "border-white/10 hover:border-white/25"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "overview" && row ? <OverviewTab a={row} onChanged={onChanged} /> : null}
      {tab === "people" ? <PeopleTab d={d} busy={busy} act={act} /> : null}
      {tab === "clients" ? <ClientsTab d={d} onOpen={onOpen} /> : null}
      {tab === "plan" ? <PlanTab d={d} row={row} busy={busy} act={act} /> : null}
      {tab === "settings" ? (
        <SettingsTab d={d} busy={busy} act={act} onDeleted={onDeleted} />
      ) : null}
    </div>
  );
}

type Act = (body: Record<string, unknown>, done?: string) => Promise<boolean>;

function Confirmable({
  label,
  confirmLabel,
  onConfirm,
  disabled,
}: {
  label: string;
  confirmLabel: string;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = window.setTimeout(() => setArmed(false), 4000);
    return () => window.clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button
      type="button"
      disabled={disabled}
      className="rounded-lg bg-site-alarm/15 px-2.5 py-1.5 text-sm font-semibold text-site-alarm ring-1 ring-site-alarm/30"
      onClick={onConfirm}
    >
      {confirmLabel}
    </button>
  ) : (
    <button type="button" disabled={disabled} className={btn.quiet} onClick={() => setArmed(true)}>
      {label}
    </button>
  );
}

function PeopleTab({ d, busy, act }: { d: Detail; busy: boolean; act: Act }) {
  const [email, setEmail] = useState("");
  const [q, setQ] = useState("");
  const learners = d.learners.filter(
    (l) =>
      !q ||
      l.email.includes(q.toLowerCase()) ||
      (l.displayName ?? "").toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className="flex flex-col gap-6">
      <section>
        <p className="text-sm font-semibold">Admins</p>
        {d.admins.length === 0 ? <p className="mt-1.5 text-site-mist">No admins yet.</p> : null}
        <ul className="mt-1.5 divide-y divide-white/5">
          {d.admins.map((m) => (
            <li
              key={m.membershipId}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <a href={`mailto:${m.email}`} className="underline underline-offset-4">
                {m.email}
              </a>
              <span className="flex gap-1">
                <button
                  type="button"
                  className={btn.quiet}
                  disabled={busy}
                  onClick={() =>
                    void act(
                      { action: "sendSignIn", email: m.email },
                      `Sign-in link sent to ${m.email}.`,
                    )
                  }
                >
                  Send sign-in link
                </button>
                <Confirmable
                  label="Remove"
                  confirmLabel="Confirm remove"
                  disabled={busy}
                  onConfirm={() =>
                    void act(
                      { action: "removeMember", membershipId: m.membershipId },
                      `${m.email} is no longer an admin.`,
                    )
                  }
                />
              </span>
            </li>
          ))}
        </ul>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act(
              { action: "addAdmin", email },
              `${email} is now an admin and has a sign-in link.`,
            ).then((ok) => ok && setEmail(""));
          }}
        >
          <label className="sr-only" htmlFor="add-admin">
            Admin email
          </label>
          <input
            id="add-admin"
            type="email"
            className={field}
            placeholder="name@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button
            type="submit"
            className={`${btn.ghost} shrink-0 whitespace-nowrap`}
            disabled={busy || !email.trim()}
          >
            Add admin
          </button>
        </form>
      </section>

      {d.kind === "direct" ? (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Learners ({d.learners.length})</p>
            {d.learners.length > 8 ? (
              <input
                className={`${field} !w-48 !py-1.5 text-sm`}
                placeholder="Filter"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                aria-label="Filter learners"
              />
            ) : null}
          </div>
          {d.learners.length === 0 ? (
            <p className="mt-1.5 text-site-mist">
              No learners yet. Their admin invites them from the portal.
            </p>
          ) : (
            <ul className="mt-1.5 max-h-[360px] divide-y divide-white/5 overflow-y-auto">
              {learners.map((l) => (
                <li
                  key={l.membershipId}
                  className="flex flex-wrap items-center justify-between gap-2 py-2 text-[14.5px]"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{l.email}</span>
                    <span className="text-[12.5px] text-site-dim">
                      {l.shiftsDone} shift{l.shiftsDone === 1 ? "" : "s"} done ·{" "}
                      {l.lastActive ? `played ${ago(l.lastActive)}` : "hasn't played"}
                    </span>
                  </span>
                  <span className="flex gap-1">
                    <button
                      type="button"
                      className={btn.quiet}
                      disabled={busy}
                      onClick={() =>
                        void act(
                          { action: "sendSignIn", email: l.email },
                          `Sign-in link sent to ${l.email}.`,
                        )
                      }
                    >
                      Send link
                    </button>
                    <Confirmable
                      label="Remove"
                      confirmLabel="Confirm remove"
                      disabled={busy}
                      onConfirm={() =>
                        void act(
                          { action: "removeMember", membershipId: l.membershipId },
                          `${l.email} removed.`,
                        )
                      }
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

function ClientsTab({ d, onOpen }: { d: Detail; onOpen: (key: string) => void }) {
  if (d.clients.length === 0) return <p className="text-site-mist">No clients yet.</p>;
  return (
    <ul className="divide-y divide-white/5">
      {d.clients.map((c) => (
        <li key={c.id}>
          <button
            type="button"
            onClick={() => onOpen(`o:${c.id}`)}
            className="flex w-full flex-wrap items-center justify-between gap-2 py-3 text-left hover:bg-white/[0.02]"
          >
            <span>
              <span className="block font-semibold">{c.name}</span>
              <span className="text-[12.5px] text-site-dim">
                {c.domain ?? "No domain"} · {c.learners} learner{c.learners === 1 ? "" : "s"} ·{" "}
                {c.lastActive ? `trained ${ago(c.lastActive)}` : "no training yet"}
              </span>
            </span>
            <span className="text-sm text-site-mist">Manage →</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function PlanTab({
  d,
  row,
  busy,
  act,
}: {
  d: Detail;
  row: Account | null;
  busy: boolean;
  act: Act;
}) {
  const [days, setDays] = useState(14);
  const [seats, setSeats] = useState(10);
  const orgSubs = d.subscriptions.filter((s) => (d.kind === "msp" ? !s.orgId : true));
  const latest = orgSubs[0] ?? null;
  const orgId = d.kind === "direct" ? d.key.slice(2) : null;
  const trialish =
    latest && !latest.subscription && (latest.plan === "trial" || latest.plan === "pilot");
  const stripeCustomer = d.subscriptions.find((s) => s.customer)?.customer;
  return (
    <div className="flex flex-col gap-6">
      <section>
        <p className="text-sm font-semibold">Current plan</p>
        {latest ? (
          <p className="mt-1.5 text-[15px]">
            {PLAN_NAME[latest.plan ?? ""] ?? latest.plan ?? "Unknown"} ·{" "}
            {latest.status.replace("_", " ")}
            {latest.seats ? ` · ${latest.seats} seats` : ""}
            {latest.endsAt
              ? ` · ${latest.endsAt > Date.now() ? "ends" : "ended"} ${new Date(latest.endsAt).toLocaleDateString()}`
              : ""}
          </p>
        ) : (
          <p className="mt-1.5 text-site-mist">
            No plan on file{d.kind === "msp" ? " (client pilots are on each client)" : ""}.
          </p>
        )}
        {stripeCustomer ? (
          <a
            href={`https://dashboard.stripe.com/customers/${stripeCustomer}`}
            target="_blank"
            rel="noreferrer"
            className={`${btn.ghost} mt-3`}
          >
            Open in Stripe
          </a>
        ) : null}
      </section>

      {orgId ? (
        <section className="flex flex-col gap-3">
          <p className="text-sm font-semibold">Change it</p>
          {trialish ? (
            <div className="flex flex-wrap gap-2">
              {[7, 14, 30].map((n) => (
                <button
                  key={n}
                  type="button"
                  className={btn.ghost}
                  disabled={busy}
                  onClick={() =>
                    void act({ action: "extend", orgId, days: n }, `Extended by ${n} days.`)
                  }
                >
                  +{n} days
                </button>
              ))}
              <Confirmable
                label="End trial now"
                confirmLabel="Confirm end trial"
                disabled={busy}
                onConfirm={() => void act({ action: "endTrial", orgId }, "Trial ended.")}
              />
            </div>
          ) : null}
          {!latest?.subscription || latest.status === "canceled" ? (
            <div className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="block text-[12.5px] text-site-dim">Days</span>
                <input
                  type="number"
                  min={1}
                  max={365}
                  className={`${field} !w-24`}
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                />
              </label>
              <label className="block">
                <span className="block text-[12.5px] text-site-dim">Seats</span>
                <input
                  type="number"
                  min={1}
                  max={10000}
                  className={`${field} !w-24`}
                  value={seats}
                  onChange={(e) => setSeats(Number(e.target.value))}
                />
              </label>
              <button
                type="button"
                className={btn.ghost}
                disabled={busy}
                onClick={() =>
                  void act(
                    { action: "startTrial", orgId, days, seats },
                    `New ${days}-day trial started.`,
                  )
                }
              >
                Start a new trial
              </button>
              {latest && !latest.subscription ? (
                <button
                  type="button"
                  className={btn.ghost}
                  disabled={busy}
                  onClick={() =>
                    void act({ action: "seats", orgId, seats }, `Seats set to ${seats}.`)
                  }
                >
                  Set seats
                </button>
              ) : null}
              <button
                type="button"
                className={btn.ghost}
                disabled={busy}
                onClick={() => void act({ action: "nfr", orgId }, "NFR seats granted.")}
              >
                Grant NFR seats
              </button>
            </div>
          ) : (
            <p className="text-sm text-site-dim">
              This is a paid plan, so seats and cancellations are changed in Stripe.
            </p>
          )}
        </section>
      ) : null}

      {d.kind === "msp" && row?.founding && !row.founding.vetted ? (
        <section>
          <p className="text-sm font-semibold">Founding partner</p>
          <p className="mt-1 text-sm text-site-mist">
            Approved automatically. Confirm to unlock their free client pilots.
          </p>
          <button
            type="button"
            className={`${btn.primary} mt-2`}
            disabled={busy}
            onClick={() =>
              void act(
                { action: "confirmFounding", partnerId: d.key.slice(2) },
                "Founding partner confirmed.",
              )
            }
          >
            Confirm founding partner
          </button>
        </section>
      ) : null}

      {d.subscriptions.length ? (
        <section>
          <p className="text-sm font-semibold">Plan history</p>
          <ul className="mt-1.5 divide-y divide-white/5 text-[14px]">
            {d.subscriptions.map((s) => (
              <li key={s.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  {PLAN_NAME[s.plan ?? ""] ?? s.plan} · {s.status.replace("_", " ")}
                  {s.orgId && d.kind === "msp" ? (
                    <span className="text-site-dim">
                      {" "}
                      · {d.clients.find((c) => c.id === s.orgId)?.name ?? "client"}
                    </span>
                  ) : null}
                </span>
                <span className="text-site-dim">
                  {s.createdAt ? new Date(s.createdAt).toLocaleDateString() : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function SettingsTab({
  d,
  busy,
  act,
  onDeleted,
}: {
  d: Detail;
  busy: boolean;
  act: Act;
  onDeleted: () => void;
}) {
  const [name, setName] = useState(d.name);
  const [domain, setDomain] = useState(d.domain ?? "");
  const [confirm, setConfirm] = useState("");
  const orgId = d.key.startsWith("o:") ? d.key.slice(2) : null;
  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void act({ action: "rename", name }, "Renamed.");
        }}
      >
        <label htmlFor="acct-name" className="text-sm font-semibold">
          Name
        </label>
        <div className="flex gap-2">
          <input
            id="acct-name"
            className={field}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            type="submit"
            className={btn.ghost}
            disabled={busy || !name.trim() || name === d.name}
          >
            Save
          </button>
        </div>
      </form>

      {orgId ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act({ action: "domain", orgId, domain: domain || null }, "Domain saved.");
          }}
        >
          <label htmlFor="acct-domain" className="text-sm font-semibold">
            Email domain
          </label>
          <div className="flex gap-2">
            <input
              id="acct-domain"
              className={field}
              placeholder="company.com"
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
            />
            <button
              type="submit"
              className={btn.ghost}
              disabled={busy || domain === (d.domain ?? "")}
            >
              Save
            </button>
          </div>
        </form>
      ) : null}

      <section className="rounded-2xl border border-site-alarm/30 bg-site-alarm/[0.06] p-4">
        <p className="font-semibold text-site-alarm">Delete this account</p>
        <p className="mt-1 text-sm leading-relaxed text-site-mist">
          {d.kind === "msp"
            ? `Deletes this MSP, its ${d.clients.length} client workspace${d.clients.length === 1 ? "" : "s"}, and all their training records. This can't be undone.`
            : "Deletes this workspace, its people's access and all its training records. This can't be undone."}{" "}
          A live Stripe subscription has to be canceled in Stripe first.
        </p>
        <label htmlFor="acct-confirm" className="mt-3 block text-sm">
          Type <b>{d.name}</b> to confirm
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="acct-confirm"
            className={field}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="off"
          />
          <button
            type="button"
            disabled={busy || confirm.trim() !== d.name.trim()}
            className="rounded-xl bg-site-alarm px-4 py-2.5 font-semibold text-white disabled:opacity-40"
            onClick={() =>
              void act({ action: "deleteAccount", confirm }, `${d.name} deleted.`).then(
                (ok) => ok && onDeleted(),
              )
            }
          >
            Delete
          </button>
        </div>
      </section>
    </div>
  );
}

function AddAccount({ onDone }: { onDone: (key: string) => void }) {
  const toast = useToast();
  const [kind, setKind] = useState<"msp" | "direct">("msp");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [domain, setDomain] = useState("");
  const [trial, setTrial] = useState(14);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const out = await api<{ key: string; emailed: boolean }>("/api/owner", {
            action: "createAccount",
            kind,
            name,
            email: email || undefined,
            domain: kind === "direct" ? domain || undefined : undefined,
            days: kind === "direct" && trial > 0 ? trial : undefined,
          });
          toast(
            email
              ? out.emailed
                ? `${name} created. ${email} has a sign-in link.`
                : `${name} created. Email isn't connected, so no link went out.`
              : `${name} created.`,
          );
          onDone(out.key);
        } catch (err) {
          toast((err as Error).message, "err");
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex gap-2" role="radiogroup" aria-label="Account type">
        {(["msp", "direct"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            onClick={() => setKind(k)}
            className={`flex-1 rounded-xl border px-3 py-2.5 text-sm font-semibold ${kind === k ? "border-site-violet bg-site-violet/15" : "border-white/10"}`}
          >
            {k === "msp" ? "MSP partner" : "Direct customer"}
          </button>
        ))}
      </div>
      <label className="block">
        <span className="text-sm font-semibold">Name</span>
        <input
          className={`${field} mt-1.5`}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={kind === "msp" ? "Harborview IT" : "Northwind Legal"}
        />
      </label>
      <label className="block">
        <span className="text-sm font-semibold">First admin's email (optional)</span>
        <input
          type="email"
          className={`${field} mt-1.5`}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="name@company.com"
        />
        <span className="mt-1 block text-[12.5px] text-site-dim">They get a sign-in link.</span>
      </label>
      {kind === "direct" ? (
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-sm font-semibold">Email domain</span>
            <input
              className={`${field} mt-1.5`}
              value={domain}
              onChange={(e) => setDomain(e.target.value)}
              placeholder="company.com"
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Trial days</span>
            <input
              type="number"
              min={0}
              max={365}
              className={`${field} mt-1.5`}
              value={trial}
              onChange={(e) => setTrial(Number(e.target.value))}
            />
            <span className="mt-1 block text-[12.5px] text-site-dim">0 for no trial.</span>
          </label>
        </div>
      ) : null}
      <button type="submit" className={btn.primary} disabled={busy || !name.trim()}>
        Create
      </button>
    </form>
  );
}
