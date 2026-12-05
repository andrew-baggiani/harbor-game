// Integrations → "Billing sync": keep each client's seat count in the MSP's PSA equal to its active learners.
// One PSA connection per partner (ConnectWise PSA, Autotask or HaloPSA). Credentials go in once and never come back
// to the browser; the server keeps them encrypted and shows only "connected as … / …last4".
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/site/portal-api";
import { Alert, Check, ConfirmButton, EmptyState, Lock, Panel, PanelHead, Pill, Refresh, Search, Sheet, Skeleton, Switch, ago, btn, field, shortDate, useToast, type Tone } from "@/portal/ui";

type Kind = "connectwise" | "autotask" | "halo";
const LABEL: Record<Kind, string> = { connectwise: "ConnectWise PSA", autotask: "Autotask", halo: "HaloPSA" };
const TERMS: Record<Kind, { company: string; agreement: string; line: string; board: string; identifier: string }> = {
  connectwise: { company: "Company", agreement: "Agreement", line: "Agreement addition", board: "Service board", identifier: "Product ID on the addition" },
  autotask: { company: "Company", agreement: "Recurring service contract", line: "Contract service", board: "Queue", identifier: "Service name" },
  halo: { company: "Client", agreement: "Recurring invoice", line: "Invoice line", board: "Team", identifier: "Item code on the line" },
};

type Connection = {
  kind: Kind;
  host: string;
  account: string;
  secretLast4: string;
  productIdentifier: string | null;
  enabled: boolean;
  tickets: { enabled: boolean; boardId: string | null; boardName: string | null; priorityId: string | null; priorityName: string | null; closeOnComplete: boolean };
  connectedAt: number;
  lastTestAt: number | null;
  lastError: string | null;
  lastErrorAt: number | null;
  lastSyncAt: number | null;
  lastSyncSummary: string | null;
};
type Mapping = {
  companyId: string;
  companyName: string | null;
  agreementId: string;
  agreementName: string | null;
  lineId: string;
  lineName: string | null;
  lastQty: number | null;
  lastSyncedAt: number | null;
  brokenAt: number | null;
  brokenReason: string | null;
};
type Client = { id: string; name: string; activeLearners: number; mapping: Mapping | null };
type LogRow = { id: string; run_id: string; trigger: string; org_name: string | null; at: number; old_qty: number | null; new_qty: number | null; outcome: "updated" | "unchanged" | "error" | "skipped"; http_status: number | null; message: string | null };
type TicketRow = { id: string; org_name: string; due_at: string; psa_ticket_id: string | null; state: string; notes: number; last_error: string | null; updated_at: number };
type Data = { connection: Connection | null; clients: Client[]; log: LogRow[]; tickets: TicketRow[]; keyReady: boolean; devLocal: boolean; syncHourUtc: number };
type Option = { id: string; name: string; detail?: string | null; identifier?: string | null; quantity?: number | null };
type SyncRow = { orgId: string; orgName: string; company: string | null; line: string | null; from: number | null; to: number; outcome: "updated" | "unchanged" | "would_update" | "error" | "skipped"; httpStatus: number | null; message: string | null };
type SyncResult = { runId: string; dryRun: boolean; rows: SyncRow[]; stopped: string | null };

export function BillingSyncPanel({ partnerId }: { partnerId: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api<Data>(`/api/psa?partner=${encodeURIComponent(partnerId)}`)
      .then((r) => {
        setD(r);
        setErr(null);
      })
      .catch((e) => setErr((e as Error).message));
  }, [partnerId]);
  useEffect(load, [load]);
  if (err) return <Panel><p className="text-sm text-site-alarm" role="alert">{err}</p></Panel>;
  if (!d) return <Skeleton className="h-64" />;
  const broken = d.clients.filter((c) => c.mapping?.brokenAt);
  return (
    <div className="space-y-6" data-testid="billing-sync">
      {!d.keyReady ? (
        <div className="flex items-start gap-3 rounded-2xl border border-[#ffb547]/30 bg-[#ffb547]/[0.06] p-4 text-sm" role="status">
          <Lock size={18} className="mt-0.5 shrink-0 text-[#ffc56b]" />
          <p>
            <b className="text-[#ffc56b]">Billing sync isn't switched on for this account yet.</b> PSA credentials are only ever stored encrypted, and the encryption key
            hasn't been set up. Nothing you type here will be saved until it is. Email <a className="underline" href="mailto:support@dryruncyber.com">support@dryruncyber.com</a> and we'll turn it on.
          </p>
        </div>
      ) : null}
      {broken.length ? (
        <div className="flex items-start gap-3 rounded-2xl border border-site-alarm/40 bg-site-alarm/[0.08] p-4 text-sm" role="alert" data-testid="broken-alert">
          <Alert size={18} className="mt-0.5 shrink-0 text-site-alarm" />
          <p>
            <b>{broken.length === 1 ? `${broken[0].name}'s mapping is broken.` : `${broken.length} client mappings are broken.`}</b>{" "}
            The {d.connection ? TERMS[d.connection.kind].line.toLowerCase() : "line"} we update couldn't be found in your PSA, so {broken.length === 1 ? "its" : "their"} count isn't syncing. Map {broken.length === 1 ? "it" : "them"} again below.
          </p>
        </div>
      ) : null}
      {d.connection ? <ConnectionCard partnerId={partnerId} d={d} reload={load} /> : <ConnectForm partnerId={partnerId} d={d} onDone={load} />}
      {d.connection ? (
        <>
          <Mappings partnerId={partnerId} d={d} conn={d.connection} reload={load} />
          <SyncPanel partnerId={partnerId} d={d} conn={d.connection} reload={load} />
          <Tickets partnerId={partnerId} d={d} conn={d.connection} reload={load} />
          <SyncLog d={d} />
        </>
      ) : null}
      <Help />
    </div>
  );
}

/* ------------------------------------------------------------------ connect */

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="text-site-mist">{label}</span>
      {children}
      {hint ? <span className="text-[12.5px] text-site-dim">{hint}</span> : null}
    </label>
  );
}

function ConnectForm({ partnerId, d, onDone, onCancel, current }: { partnerId: string; d: Data; onDone: () => void; onCancel?: () => void; current?: Kind }) {
  const toast = useToast();
  const [kind, setKind] = useState<Kind>(current ?? "connectwise");
  const [v, setV] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: string) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const input = (k: string, placeholder: string, secret = false) => (
    <input className={field} value={v[k] ?? ""} onChange={set(k)} placeholder={placeholder} type={secret ? "password" : "text"} autoComplete="off" spellCheck={false} name={`psa-${k}`} />
  );
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ confirmed: string }>("/api/psa", { action: "connect", partnerId, kind, ...v });
      setV({});
      toast(`Connected: ${r.confirmed}.`);
      onDone();
    } catch (error) {
      setErr((error as Error).message);
    }
    setBusy(false);
  }
  return (
    <Panel>
      <PanelHead title={current ? "Replace the connection" : "Connect your PSA"} hint="We test the credentials before saving anything. They're stored encrypted and never shown again." />
      <form onSubmit={submit} className="mt-5 grid gap-4" data-testid="connect-form">
        <fieldset>
          <legend className="text-sm text-site-mist">Your PSA</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-3" role="radiogroup">
            {(Object.keys(LABEL) as Kind[]).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => {
                  setKind(k);
                  setErr(null);
                }}
                className={`rounded-xl border px-4 py-3 text-left font-semibold transition ${kind === k ? "border-site-violet bg-site-violet/[0.12] text-site-paper" : "border-white/[0.08] bg-black/20 text-site-mist hover:border-white/20"}`}
              >
                {LABEL[k]}
                <span className="mt-0.5 block text-[12px] font-normal text-site-dim">{k === "connectwise" ? "Manage, cloud or on-premise" : k === "autotask" ? "Datto / Kaseya Autotask PSA" : "Cloud or self-hosted"}</span>
              </button>
            ))}
          </div>
        </fieldset>
        {kind === "connectwise" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Site" hint="Where you sign in, like na.myconnectwise.net, or your own host.">{input("url", "na.myconnectwise.net")}</Field>
            <Field label="Company ID" hint="The company you type at the ConnectWise sign-in.">{input("companyId", "copperline")}</Field>
            <Field label="API member public key">{input("publicKey", "Public key", true)}</Field>
            <Field label="API member private key">{input("privateKey", "Private key", true)}</Field>
            <Field label="clientId" hint="Free from developer.connectwise.com/ClientID.">{input("clientId", "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx")}</Field>
            <Field label="Product ID to update (optional)" hint="Pre-selects the matching agreement addition when you map a client.">{input("productIdentifier", "DRC-SAT")}</Field>
          </div>
        ) : kind === "autotask" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="API user username" hint="We look up your Autotask zone from it.">{input("username", "drc-sync@copperline.example")}</Field>
            <Field label="API user secret">{input("secret", "Secret", true)}</Field>
            <Field label="API tracking identifier (integration code)">{input("integrationCode", "Tracking identifier", true)}</Field>
            <Field label="Service to update (optional)" hint="Pre-selects the matching contract service when you map a client.">{input("productIdentifier", "Security Awareness Training")}</Field>
            {d.devLocal ? <Field label="Local zone lookup (development only)">{input("devZoneLookup", "http://127.0.0.1:9932")}</Field> : null}
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Halo address" hint="Your HaloPSA URL, like copperline.halopsa.com.">{input("url", "copperline.halopsa.com")}</Field>
            <Field label="Client ID">{input("clientId", "Client ID")}</Field>
            <Field label="Client secret">{input("clientSecret", "Client secret", true)}</Field>
            <Field label="Item code to update (optional)" hint="Pre-selects the matching recurring invoice line when you map a client.">{input("productIdentifier", "DRC-SAT")}</Field>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 text-[13px] text-site-dim">
            <Lock size={15} /> Encrypted at rest. Only "connected as …" and the last four characters are ever shown.
          </p>
          <span className="ml-auto flex gap-2">
            {onCancel ? <button type="button" className={btn.ghost} onClick={onCancel}>Cancel</button> : null}
            <button type="submit" className={btn.primary} disabled={busy || !d.keyReady}>
              <Check size={16} /> {busy ? "Testing…" : "Test and connect"}
            </button>
          </span>
        </div>
        {err ? <p className="text-sm text-site-alarm" role="alert">{err}</p> : null}
      </form>
    </Panel>
  );
}

function ConnectionCard({ partnerId, d, reload }: { partnerId: string; d: Data; reload: () => void }) {
  const toast = useToast();
  const c = d.connection!;
  const [replacing, setReplacing] = useState(false);
  const [testing, setTesting] = useState(false);
  if (replacing) return <ConnectForm partnerId={partnerId} d={d} current={c.kind} onCancel={() => setReplacing(false)} onDone={() => { setReplacing(false); reload(); }} />;
  return (
    <Panel>
      <PanelHead
        title={`${LABEL[c.kind]}`}
        hint={`${c.host} · connected ${shortDate(c.connectedAt)}${c.lastTestAt ? ` · tested ${ago(c.lastTestAt)}` : ""}`}
        action={
          <Pill tone={c.lastError ? "alarm" : "mint"} dot>
            {c.lastError ? "Needs attention" : "Connected"}
          </Pill>
        }
      />
      <p className="mt-4 flex flex-wrap items-center gap-2 text-[14.5px]" data-testid="connected-as">
        <Check size={17} className="text-site-mint" /> Connected as <b>{c.account}</b>
        <span className="text-site-dim">· secret …{c.secretLast4}</span>
      </p>
      {c.lastError ? (
        <p className="mt-3 flex items-start gap-2 rounded-xl bg-site-alarm/[0.08] px-3.5 py-2.5 text-sm text-site-paper" role="alert">
          <Alert size={16} className="mt-0.5 shrink-0 text-site-alarm" /> {c.lastError}
        </p>
      ) : null}
      <div className="mt-4 border-t border-white/[0.06] pt-4">
        <Switch
          checked={c.enabled}
          label="Nightly sync"
          hint={`Every night at ${String(d.syncHourUtc).padStart(2, "0")}:00 UTC. Turn off to pause without disconnecting.`}
          onChange={async (on) => {
            try {
              await api("/api/psa", { action: "settings", partnerId, enabled: on });
              reload();
            } catch (e) {
              toast((e as Error).message, "err");
            }
          }}
        />
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4">
        <button
          type="button"
          className={btn.ghost}
          disabled={testing}
          onClick={async () => {
            setTesting(true);
            try {
              const r = await api<{ confirmed: string }>("/api/psa", { action: "test", partnerId });
              toast(`Works: ${r.confirmed}.`);
            } catch (e) {
              toast((e as Error).message, "err");
            }
            setTesting(false);
            reload();
          }}
        >
          <Refresh size={16} /> {testing ? "Testing…" : "Test connection"}
        </button>
        <button type="button" className={btn.quiet} onClick={() => setReplacing(true)}>
          Replace credentials
        </button>
        <span className="ml-auto">
          <ConfirmButton
            className={`${btn.quiet} text-site-alarm hover:text-site-alarm`}
            confirm="Disconnect and forget credentials"
            busyLabel="Disconnecting…"
            onConfirm={async () => {
              try {
                await api("/api/psa", { action: "disconnect", partnerId });
                toast("Disconnected. Credentials and mappings are deleted; the sync log stays.");
                reload();
              } catch (e) {
                toast((e as Error).message, "err");
              }
            }}
          >
            Disconnect
          </ConfirmButton>
        </span>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ mappings */

function mappingTone(c: Client): { tone: Tone; label: string } {
  if (!c.mapping) return { tone: "dim", label: "Not mapped" };
  if (c.mapping.brokenAt) return { tone: "alarm", label: "Broken" };
  return { tone: "mint", label: "Mapped" };
}

function Mappings({ partnerId, d, conn, reload }: { partnerId: string; d: Data; conn: Connection; reload: () => void }) {
  const toast = useToast();
  const [editing, setEditing] = useState<Client | null>(null);
  const [productId, setProductId] = useState(conn.productIdentifier ?? "");
  const t = TERMS[conn.kind];
  return (
    <Panel>
      <PanelHead
        title="Clients"
        hint={`Map each client to the ${t.company.toLowerCase()}, ${t.agreement.toLowerCase()} and ${t.line.toLowerCase()} whose quantity should match its active learners.`}
        action={<Pill tone="dim">{d.clients.filter((c) => c.mapping).length} of {d.clients.length} mapped</Pill>}
      />
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("/api/psa", { action: "settings", partnerId, productIdentifier: productId });
            toast("Saved.");
            reload();
          } catch (error) {
            toast((error as Error).message, "err");
          }
        }}
      >
        <label className="grid min-w-[220px] flex-1 gap-1.5 text-sm">
          <span className="text-site-mist">{t.identifier} to pre-select</span>
          <input className={field} value={productId} onChange={(e) => setProductId(e.target.value)} placeholder="DRC-SAT" />
        </label>
        <button type="submit" className={btn.ghost} disabled={(conn.productIdentifier ?? "") === productId.trim()}>
          Save
        </button>
      </form>
      {d.clients.length ? (
        <ul className="mt-5 divide-y divide-white/[0.06] border-t border-white/[0.06]" data-testid="mapping-list">
          {d.clients.map((c) => {
            const s = mappingTone(c);
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5" data-client={c.name}>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {c.name} <span className="font-normal text-site-dim">· {c.activeLearners} active learner{c.activeLearners === 1 ? "" : "s"}</span>
                  </p>
                  {c.mapping ? (
                    <p className="mt-0.5 truncate text-[13px] text-site-dim">
                      {c.mapping.companyName ?? `#${c.mapping.companyId}`} → {c.mapping.agreementName ?? `#${c.mapping.agreementId}`} → {c.mapping.lineName ?? `#${c.mapping.lineId}`}
                      {c.mapping.lastQty !== null ? ` · PSA quantity ${c.mapping.lastQty}` : ""}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[13px] text-site-dim">Not synced until it's mapped.</p>
                  )}
                  {c.mapping?.brokenReason ? <p className="mt-1 text-[13px] text-site-alarm">{c.mapping.brokenReason}</p> : null}
                </div>
                <Pill tone={s.tone} dot>
                  {s.label}
                </Pill>
                <button type="button" className={btn.ghost} onClick={() => setEditing(c)} aria-label={`${c.mapping ? "Change" : "Map"} ${c.name}`}>
                  {c.mapping ? "Change" : "Map"}
                </button>
                {c.mapping ? (
                  <ConfirmButton
                    className={`${btn.quiet} text-site-mist`}
                    confirm="Stop syncing"
                    busyLabel="Removing…"
                    onConfirm={async () => {
                      try {
                        await api("/api/psa", { action: "unmap", partnerId, orgId: c.id });
                        reload();
                      } catch (e) {
                        toast((e as Error).message, "err");
                      }
                    }}
                  >
                    Unmap
                  </ConfirmButton>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <EmptyState compact title="No clients yet">Add a client first; then map it here.</EmptyState>
      )}
      <MapSheet partnerId={partnerId} conn={conn} client={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); reload(); }} />
    </Panel>
  );
}

/** A searchable list fed by the PSA. */
function Picker({ label, options, value, onPick, loading, search, onSearch, empty }: { label: string; options: Option[] | null; value: string | null; onPick: (o: Option) => void; loading: boolean; search?: string; onSearch?: (q: string) => void; empty: string }) {
  const [filter, setFilter] = useState("");
  const shown = (options ?? []).filter((o) => !filter || `${o.name} ${o.detail ?? ""}`.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="grid gap-1.5 text-sm">
      <span className="text-site-mist">{label}</span>
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-site-dim" />
        <input
          className={`${field} !py-2 pl-9`}
          value={onSearch ? (search ?? "") : filter}
          placeholder={onSearch ? "Search your PSA" : "Filter"}
          aria-label={`Search ${label}`}
          onChange={(e) => (onSearch ? onSearch(e.target.value) : setFilter(e.target.value))}
        />
      </div>
      <ul className="max-h-44 overflow-y-auto rounded-xl border border-white/[0.07] bg-black/20" role="listbox" aria-label={label}>
        {loading ? <li className="px-3 py-2.5 text-site-dim">Loading from your PSA…</li> : null}
        {!loading && options && !shown.length ? <li className="px-3 py-2.5 text-site-dim">{empty}</li> : null}
        {!loading &&
          shown.slice(0, 100).map((o) => (
            <li key={o.id}>
              <button
                type="button"
                role="option"
                aria-selected={value === o.id}
                onClick={() => onPick(o)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left transition ${value === o.id ? "bg-site-violet/20 text-site-paper" : "hover:bg-white/[0.05]"}`}
              >
                <span className="min-w-0 truncate">
                  {o.name}
                  {o.detail ? <span className="ml-1.5 text-site-dim">{o.detail}</span> : null}
                </span>
                {typeof o.quantity === "number" ? <span className="num shrink-0 text-[12.5px] text-site-dim">qty {o.quantity}</span> : null}
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}

function MapSheet({ partnerId, conn, client, onClose, onDone }: { partnerId: string; conn: Connection; client: Client | null; onClose: () => void; onDone: () => void }) {
  const t = TERMS[conn.kind];
  const [q, setQ] = useState("");
  const [companies, setCompanies] = useState<Option[] | null>(null);
  const [agreements, setAgreements] = useState<Option[] | null>(null);
  const [lines, setLines] = useState<Option[] | null>(null);
  const [company, setCompany] = useState<Option | null>(null);
  const [agreement, setAgreement] = useState<Option | null>(null);
  const [line, setLine] = useState<Option | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const search = useCallback(
    async (what: string, extra: Record<string, unknown>) => {
      setLoading(what);
      setErr(null);
      try {
        return (await api<{ options: Option[] }>("/api/psa", { action: "search", partnerId, what, ...extra })).options;
      } catch (e) {
        setErr((e as Error).message);
        return [];
      } finally {
        setLoading(null);
      }
    },
    [partnerId],
  );
  useEffect(() => {
    if (!client) return;
    setQ(client.mapping?.companyName ?? client.name.split(" ")[0]);
    setCompany(client.mapping ? { id: client.mapping.companyId, name: client.mapping.companyName ?? client.mapping.companyId } : null);
    setAgreement(client.mapping ? { id: client.mapping.agreementId, name: client.mapping.agreementName ?? client.mapping.agreementId } : null);
    setLine(client.mapping ? { id: client.mapping.lineId, name: client.mapping.lineName ?? client.mapping.lineId } : null);
    setAgreements(null);
    setLines(null);
  }, [client]);
  useEffect(() => {
    if (!client) return;
    const h = window.setTimeout(async () => setCompanies(await search("companies", { q })), 300);
    return () => window.clearTimeout(h);
  }, [q, client, search]);
  useEffect(() => {
    if (!company) return;
    void search("agreements", { companyId: company.id }).then(setAgreements);
  }, [company, search]);
  useEffect(() => {
    if (!agreement) return;
    void search("lines", { agreementId: agreement.id }).then((ls) => {
      setLines(ls);
      const want = (conn.productIdentifier ?? "").trim().toLowerCase();
      const match = want ? ls.find((l) => (l.identifier ?? "").toLowerCase() === want || l.name.toLowerCase().includes(want)) : null;
      setLine((cur) => (cur && ls.some((l) => l.id === cur.id) ? cur : (match ?? (ls.length === 1 ? ls[0] : null))));
    });
  }, [agreement, conn.productIdentifier, search]);
  async function save() {
    if (!client || !company || !agreement || !line) return;
    setBusy(true);
    try {
      await api("/api/psa", {
        action: "map",
        partnerId,
        orgId: client.id,
        companyId: company.id,
        companyName: company.name,
        agreementId: agreement.id,
        agreementName: agreement.name,
        lineId: line.id,
        lineName: line.name,
      });
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  }
  return (
    <Sheet open={!!client} onClose={onClose} title={client ? `Map ${client.name}` : "Map"} hint={`Its ${t.line.toLowerCase()} quantity will follow its active learners (${client?.activeLearners ?? 0} now).`}>
      <div className="grid gap-5" data-testid="map-sheet">
        <Picker label={t.company} options={companies} value={company?.id ?? null} loading={loading === "companies"} search={q} onSearch={setQ} empty="No match. Try part of the name." onPick={(o) => { setCompany(o); setAgreement(null); setLine(null); setLines(null); }} />
        {company ? (
          <Picker label={t.agreement} options={agreements} value={agreement?.id ?? null} loading={loading === "agreements"} empty={`No ${t.agreement.toLowerCase()}s for ${company.name}.`} onPick={(o) => { setAgreement(o); setLine(null); }} />
        ) : null}
        {agreement ? <Picker label={t.line} options={lines} value={line?.id ?? null} loading={loading === "lines"} empty={`Nothing on this ${t.agreement.toLowerCase()} yet. Add the product in your PSA first.`} onPick={setLine} /> : null}
        {err ? <p className="text-sm text-site-alarm" role="alert">{err}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={btn.ghost} onClick={onClose}>Cancel</button>
          <button type="button" className={btn.primary} disabled={!company || !agreement || !line || busy} onClick={save}>
            <Check size={16} /> {busy ? "Saving…" : "Save mapping"}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ preview and sync */

const OUTCOME: Record<SyncRow["outcome"], { tone: Tone; label: string }> = {
  updated: { tone: "mint", label: "Updated" },
  would_update: { tone: "violet", label: "Will change" },
  unchanged: { tone: "dim", label: "No change" },
  error: { tone: "alarm", label: "Error" },
  skipped: { tone: "amber", label: "Skipped" },
};

function SyncPanel({ partnerId, d, conn, reload }: { partnerId: string; d: Data; conn: Connection; reload: () => void }) {
  const toast = useToast();
  const [result, setResult] = useState<SyncResult | null>(null);
  const [busy, setBusy] = useState<"preview" | "sync" | null>(null);
  const mapped = d.clients.filter((c) => c.mapping).length;
  async function run(kind: "preview" | "sync") {
    setBusy(kind);
    try {
      const r = await api<SyncResult>("/api/psa", { action: kind, partnerId });
      setResult(r);
      if (kind === "sync") {
        const n = r.rows.filter((x) => x.outcome === "updated").length;
        const e = r.rows.filter((x) => x.outcome === "error" || x.outcome === "skipped").length;
        toast(e ? `Synced with ${e} problem${e === 1 ? "" : "s"}. See below.` : n ? `Updated ${n} client${n === 1 ? "" : "s"} in ${LABEL[conn.kind]}.` : "Everything already matched.", e ? "err" : "ok");
        reload();
      }
    } catch (e) {
      toast((e as Error).message, "err");
    }
    setBusy(null);
  }
  return (
    <Panel>
      <PanelHead
        title="Sync"
        hint={conn.lastSyncAt ? `Last sync ${ago(conn.lastSyncAt)}: ${conn.lastSyncSummary ?? ""}.` : "Not synced yet. Preview first to see exactly what would change."}
      />
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={btn.ghost} disabled={!mapped || !!busy} onClick={() => run("preview")}>
          <Search size={16} /> {busy === "preview" ? "Reading your PSA…" : "Preview changes"}
        </button>
        <ConfirmButton className={btn.primary} confirm={`Update ${LABEL[conn.kind]} now`} busyLabel="Syncing…" onConfirm={() => run("sync")}>
          <Refresh size={16} /> Sync now
        </ConfirmButton>
      </div>
      {result ? (
        <div className="mt-5" data-testid="sync-result">
          <p className="text-sm text-site-mist">
            {result.dryRun ? "Preview: nothing has been written to your PSA." : "Sync finished."}
            {result.stopped ? <span className="ml-1 text-site-alarm">Stopped: {result.stopped}</span> : null}
          </p>
          <ResultTable rows={result.rows} />
        </div>
      ) : null}
    </Panel>
  );
}

function ResultTable({ rows }: { rows: SyncRow[] }) {
  if (!rows.length) return <p className="mt-3 text-sm text-site-dim">No clients are mapped yet.</p>;
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="text-[12.5px] text-site-dim">
          <tr>
            <th className="py-2 pr-3 font-semibold">Client</th>
            <th className="py-2 pr-3 font-semibold">PSA quantity</th>
            <th className="py-2 pr-3 font-semibold">Result</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.05]">
          {rows.map((r) => (
            <tr key={r.orgId}>
              <td className="py-2.5 pr-3">
                {r.orgName}
                {r.line ? <span className="block text-[12px] text-site-dim">{r.line}</span> : null}
              </td>
              <td className="num py-2.5 pr-3">
                {r.from ?? "?"} → <b>{r.to}</b>
              </td>
              <td className="py-2.5 pr-3">
                <Pill tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</Pill>
                {r.message ? <span className="ml-2 text-[12.5px] text-site-dim">{r.message}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ tickets */

function Tickets({ partnerId, d, conn, reload }: { partnerId: string; d: Data; conn: Connection; reload: () => void }) {
  const toast = useToast();
  const t = TERMS[conn.kind];
  const [s, setS] = useState(conn.tickets);
  const [boards, setBoards] = useState<Option[] | null>(null);
  const [priorities, setPriorities] = useState<Option[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setS(conn.tickets), [conn.tickets]);
  useEffect(() => {
    if (!s.enabled || boards) return;
    Promise.all([
      api<{ options: Option[] }>("/api/psa", { action: "search", partnerId, what: "boards" }),
      api<{ options: Option[] }>("/api/psa", { action: "search", partnerId, what: "priorities" }),
    ])
      .then(([b, p]) => {
        setBoards(b.options);
        setPriorities(p.options);
      })
      .catch((e) => setErr((e as Error).message));
  }, [s.enabled, boards, partnerId]);
  const dirty = JSON.stringify(s) !== JSON.stringify(conn.tickets);
  return (
    <Panel>
      <PanelHead title="Overdue tickets" hint={`When a mapped client passes its due date with people unfinished, open one ticket in ${LABEL[conn.kind]} for that company, listing who's behind.`} />
      <div className="mt-4 space-y-4">
        <Switch checked={s.enabled} label="Open a ticket when a client goes overdue" hint="One per client per due date. Later changes add a note, never a second ticket." onChange={(on) => setS((x) => ({ ...x, enabled: on }))} />
        {s.enabled ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm">
              <span className="text-site-mist">{t.board}</span>
              <select className={field} value={s.boardId ?? ""} onChange={(e) => setS((x) => ({ ...x, boardId: e.target.value || null, boardName: boards?.find((b) => b.id === e.target.value)?.name ?? null }))}>
                <option value="">{boards ? "Choose…" : "Loading…"}</option>
                {(boards ?? []).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-site-mist">Priority</span>
              <select className={field} value={s.priorityId ?? ""} onChange={(e) => setS((x) => ({ ...x, priorityId: e.target.value || null, priorityName: priorities?.find((b) => b.id === e.target.value)?.name ?? null }))}>
                <option value="">PSA default</option>
                {(priorities ?? []).map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </label>
            <div className="sm:col-span-2">
              <Switch checked={s.closeOnComplete} label="Close the ticket when everyone finishes" hint="Off: we add a final note and leave closing to your team." onChange={(on) => setS((x) => ({ ...x, closeOnComplete: on }))} />
            </div>
          </div>
        ) : null}
        {err ? <p className="text-sm text-site-alarm" role="alert">{err}</p> : null}
        <div className="flex justify-end">
          <button
            type="button"
            className={btn.primary}
            disabled={!dirty || (s.enabled && !s.boardId)}
            onClick={async () => {
              try {
                await api("/api/psa", { action: "settings", partnerId, tickets: s });
                toast("Ticket settings saved.");
                reload();
              } catch (e) {
                toast((e as Error).message, "err");
              }
            }}
          >
            Save ticket settings
          </button>
        </div>
      </div>
      {d.tickets.length ? (
        <ul className="mt-5 divide-y divide-white/[0.06] border-t border-white/[0.06] text-sm" data-testid="ticket-list">
          {d.tickets.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="min-w-0 flex-1">
                <b>{x.org_name}</b> <span className="text-site-dim">· due {x.due_at.slice(0, 10)}{x.psa_ticket_id ? ` · ticket #${x.psa_ticket_id}` : ""}{x.notes ? ` · ${x.notes} note${x.notes === 1 ? "" : "s"}` : ""}</span>
                {x.last_error ? <span className="block text-[12.5px] text-site-alarm">{x.last_error}</span> : null}
              </span>
              <Pill tone={x.state === "open" ? "amber" : x.state === "error" ? "alarm" : "mint"}>{x.state === "completed_noted" ? "finished, noted" : x.state}</Pill>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

/* ------------------------------------------------------------------ log */

function SyncLog({ d }: { d: Data }) {
  const [only, setOnly] = useState<"all" | "changes" | "errors">("all");
  const rows = useMemo(() => d.log.filter((r) => only === "all" || (only === "errors" ? r.outcome === "error" || r.outcome === "skipped" : r.outcome === "updated")), [d.log, only]);
  return (
    <Panel>
      <PanelHead
        title="Sync log"
        hint="Every client on every sync: the PSA quantity before and after, and what the PSA answered. Kept 90 days."
        action={
          <select className={`${field} !w-auto !py-1.5 text-sm`} value={only} onChange={(e) => setOnly(e.target.value as typeof only)} aria-label="Filter the log">
            <option value="all">Everything</option>
            <option value="changes">Changes</option>
            <option value="errors">Problems</option>
          </select>
        }
      />
      {rows.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm" data-testid="sync-log">
            <thead className="text-[12.5px] text-site-dim">
              <tr>
                <th className="py-2 pr-3 font-semibold">When</th>
                <th className="py-2 pr-3 font-semibold">Client</th>
                <th className="py-2 pr-3 font-semibold">Quantity</th>
                <th className="py-2 pr-3 font-semibold">Result</th>
                <th className="py-2 font-semibold">PSA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3 text-site-dim">
                    {ago(r.at)}
                    <span className="block text-[11.5px]">{r.trigger}</span>
                  </td>
                  <td className="py-2.5 pr-3">{r.org_name}</td>
                  <td className="num py-2.5 pr-3">
                    {r.old_qty ?? "?"} → {r.new_qty ?? "?"}
                  </td>
                  <td className="py-2.5 pr-3">
                    <Pill tone={OUTCOME[r.outcome].tone}>{OUTCOME[r.outcome].label}</Pill>
                    {r.message ? <span className="mt-1 block text-[12.5px] text-site-dim">{r.message}</span> : null}
                  </td>
                  <td className="num py-2.5 text-site-mist">{r.http_status ?? "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState compact title="Nothing logged yet">Run a sync, or wait for tonight's.</EmptyState>
      )}
    </Panel>
  );
}

/* ------------------------------------------------------------------ help */

function Help() {
  const link = "text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60";
  return (
    <Panel>
      <PanelHead title="Where to find your API credentials" hint="Use a dedicated API account for Dry Run Cyber and give it only what's below. You can revoke it in your PSA at any time." />
      <div className="mt-5 grid gap-5 text-[14px] leading-relaxed text-site-mist lg:grid-cols-3" data-testid="psa-help">
        <section>
          <h3 className="font-semibold text-site-paper">ConnectWise PSA</h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Create a security role for the integration (System → Security Roles).</li>
            <li>System → Members → API Members: add a member with that role, then generate a public/private key pair on its API Keys tab.</li>
            <li>Get a clientId at <a className={link} href="https://developer.connectwise.com/ClientID" target="_blank" rel="noreferrer">developer.connectwise.com/ClientID</a>.</li>
          </ol>
          <p className="mt-2 font-semibold text-site-paper">Minimum role</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Companies → Company Maintenance: Inquire</li>
            <li>Finance → Agreements: Inquire, Edit</li>
            <li>For tickets: Service Desk → Service Tickets: Add, Inquire, Edit; Close Service Tickets: Edit</li>
            <li>For the board and priority lists: System → Table Setup: Inquire</li>
          </ul>
        </section>
        <section>
          <h3 className="font-semibold text-site-paper">Autotask</h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Admin → Resources/Users: add an API user (security level API User). Generate its secret.</li>
            <li>Set its API tracking identifier to Custom (Internal Integration) and copy the code.</li>
            <li>The username is enough for us to find your zone.</li>
          </ol>
          <p className="mt-2 font-semibold text-site-paper">Minimum access</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Use a copy of the API User level restricted to: companies (view), contracts (view and edit, to add contract service adjustments)</li>
            <li>For tickets: tickets and ticket notes (add, edit)</li>
            <li>Contract visibility can't be "none": Autotask hides contract services from users without it.</li>
          </ul>
          <p className="mt-2 text-[12.5px] text-site-dim">
            <a className={link} href="https://autotask.net/help/developerhelp/content/apis/rest/General_Topics/REST_Security_Auth.htm" target="_blank" rel="noreferrer">Autotask: REST API security and authentication</a>
          </p>
        </section>
        <section>
          <h3 className="font-semibold text-site-paper">HaloPSA</h3>
          <ol className="mt-2 list-decimal space-y-1 pl-5">
            <li>Configuration → Integrations → HaloPSA API → View Applications → New.</li>
            <li>Authentication method: Client ID and Secret. Log in as a dedicated API agent.</li>
            <li>Copy the client ID and secret; your Halo address is the URL you sign in at.</li>
          </ol>
          <p className="mt-2 font-semibold text-site-paper">Minimum permissions (Permissions tab)</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>Customers: read</li>
            <li>Invoices (recurring invoices): read and edit</li>
            <li>For tickets: tickets read and edit (teams and priorities are read with them)</li>
          </ul>
          <p className="mt-2 text-[12.5px] text-site-dim">
            We ask for scope "all", which means everything this application is allowed: the permissions you tick are the limit.{" "}
            <a className={link} href="https://halopsa.com/guides/article?kbid=1499" target="_blank" rel="noreferrer">Halo: API setup guide</a>
          </p>
        </section>
      </div>
    </Panel>
  );
}
