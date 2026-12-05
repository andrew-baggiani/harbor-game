// "API & webhooks": API keys and signed webhooks for an MSP (covering all its clients) or a direct customer.
// Keys and signing secrets are shown once, right after they're made; after that only their last four characters.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/site/portal-api";
import { copyText } from "@/site/guide/kit";
import { Alert, Bolt, Check, ConfirmButton, Copy, EmptyState, Lock, Panel, PanelHead, Pill, Plus, Skeleton, ago, btn, field, shortDate, useToast, type Tone } from "@/portal/ui";

type Key = { id: string; name: string; last4: string; display: string; scopes: string[]; createdBy: string | null; createdAt: number; lastUsedAt: number | null; revokedAt: number | null };
type Hook = { id: string; url: string; events: string[]; active: boolean; secretLast4: string; createdAt: number; lastStatus: number | null; lastError: string | null; lastAttemptAt: number | null; lastSuccessAt: number | null; failures: number };
type Delivery = { id: string; endpointId: string; eventId: string; type: string; status: "pending" | "sending" | "delivered" | "failed" | "cancelled"; attempts: number; lastStatus: number | null; lastError: string | null; createdAt: number; deliveredAt: number | null; nextAttemptAt: number | null };
type Data = { keys: Key[]; webhooks: Hook[]; deliveries: Delivery[]; events: string[]; limits: { keys: number; endpoints: number; requestsPerMinute: number } };

export type IntegrationScope = { partnerId: string; orgId?: undefined } | { orgId: string; partnerId?: undefined };

const EVENT_NOTE: Record<string, string> = {
  "learner.enrolled": "Someone was added to a client. Billing counts go up.",
  "learner.removed": "Someone left a client. Billing counts go down.",
  "learner.shift_completed": "A learner finished a shift.",
  "client.overdue": "A client passed its due date with people unfinished.",
  "client.completed": "Everyone at a client finished the program.",
  "evidence.ready": "A client's evidence pack has something new (finished, or a new month).",
};

function scopeBody(s: IntegrationScope) {
  return s.partnerId ? { partnerId: s.partnerId } : { orgId: s.orgId };
}

export function IntegrationsPanel({ scope, intro }: { scope: IntegrationScope; intro?: ReactNode }) {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const q = scope.partnerId ? `partner=${encodeURIComponent(scope.partnerId)}` : `org=${encodeURIComponent(scope.orgId ?? "")}`;
  const load = useCallback(() => {
    api<Data>(`/api/integrations?${q}`)
      .then((r) => {
        setD(r);
        setErr(null);
      })
      .catch((e) => setErr((e as Error).message));
  }, [q]);
  useEffect(load, [load]);
  if (err) return <Panel><p className="text-sm text-site-alarm" role="alert">{err}</p></Panel>;
  if (!d) return <Skeleton className="h-64" />;
  return (
    <div className="space-y-6">
      {intro}
      <Keys scope={scope} d={d} reload={load} />
      <Webhooks scope={scope} d={d} reload={load} />
      <DeliveryLog d={d} />
    </div>
  );
}

/* ------------------------------------------------------------------ show-once box */

function OnceBox({ label, value, onDone, children }: { label: string; value: string; onDone: () => void; children?: ReactNode }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 rounded-2xl border border-[#ffb547]/30 bg-[#ffb547]/[0.06] p-4" role="status">
      <p className="flex items-start gap-2 text-sm font-semibold text-[#ffc56b]">
        <Alert size={17} className="mt-0.5 shrink-0" /> Copy this now. It won't be shown again; if it's lost, make a new one and delete this one.
      </p>
      <label className="mt-3 block text-[13px] text-site-dim">{label}</label>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <code className="min-w-0 flex-1 select-all break-all rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 font-mono text-[13.5px] text-site-paper" data-testid="once-value">
          {value}
        </code>
        <button
          type="button"
          className={btn.ghost}
          onClick={async () => {
            const ok = await copyText(value);
            setCopied(ok);
            toast(ok ? "Copied." : "Couldn't copy; select it and copy by hand.", ok ? "ok" : "err");
          }}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {children}
      <div className="mt-3 flex justify-end">
        <button type="button" className={btn.primary} onClick={onDone}>
          I've stored it safely
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ keys */

function Keys({ scope, d, reload }: { scope: IntegrationScope; d: Data; reload: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const active = d.keys.filter((k) => !k.revokedAt);
  const revoked = d.keys.filter((k) => k.revokedAt);
  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ key: string }>("/api/integrations", { action: "createKey", name, ...scopeBody(scope) });
      setFresh(r.key);
      setName("");
      reload();
    } catch (error) {
      setErr((error as Error).message);
    }
    setBusy(false);
  }
  return (
    <Panel>
      <PanelHead
        title="API keys"
        hint={
          scope.partnerId
            ? "A key reads data for every client you manage, from your PSA, documentation tool or scripts. Read-only for now."
            : "A key reads your organization's training data, from your own tools or scripts. Read-only for now."
        }
        action={<Pill tone="dim">{active.length} of {d.limits.keys} active</Pill>}
      />
      <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-white/[0.07] bg-black/20 px-3.5 py-3 text-sm text-site-mist">
        <Lock size={17} className="mt-0.5 shrink-0 text-site-violet-hi" />
        <p>
          Treat a key like a password: it can read names, emails and training records. Keep it in a secrets store, use it only from servers (never in a web page), and send it in the{" "}
          <code className="font-mono text-[12.5px] text-site-paper">Authorization</code> header. Revoke it the moment it might have leaked. We store only a hash.
        </p>
      </div>
      {fresh ? (
        <OnceBox label="Your new API key" value={fresh} onDone={() => setFresh(null)}>
          <p className="mt-2 text-[13px] text-site-dim">
            Try it: <code className="font-mono text-site-mist">curl -H "Authorization: Bearer …" https://dryruncyber.com/api/v1/me</code>
          </p>
        </OnceBox>
      ) : (
        <form onSubmit={create} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
          <label className="grid gap-1.5 text-sm">
            <span className="text-site-mist">Name it after what will use it</span>
            <input className={field} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="e.g. ConnectWise billing sync" />
          </label>
          <button type="submit" disabled={busy || !name.trim()} className={btn.primary}>
            <Plus size={16} /> {busy ? "Creating…" : "Create key"}
          </button>
          {err ? <p className="text-sm text-site-alarm sm:col-span-2" role="alert">{err}</p> : null}
        </form>
      )}
      {active.length ? (
        <ul className="mt-5 divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {active.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5">
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{k.name}</p>
                <p className="mt-0.5 text-[13px] text-site-dim">
                  <code className="font-mono text-site-mist">{k.display}</code> · made {shortDate(k.createdAt)}
                  {k.createdBy ? ` by ${k.createdBy}` : ""} · {k.lastUsedAt ? `last used ${ago(k.lastUsedAt)}` : "never used"}
                </p>
              </div>
              <Pill tone="mint">Read only</Pill>
              <ConfirmButton
                className={`${btn.quiet} text-site-alarm hover:text-site-alarm`}
                confirm="Revoke now"
                busyLabel="Revoking…"
                onConfirm={async () => {
                  try {
                    await api("/api/integrations", { action: "revokeKey", id: k.id, ...scopeBody(scope) });
                    toast(`Revoked “${k.name}”. Anything using it stops working now.`);
                    reload();
                  } catch (e) {
                    toast((e as Error).message, "err");
                  }
                }}
              >
                Revoke
              </ConfirmButton>
            </li>
          ))}
        </ul>
      ) : fresh ? null : (
        <p className="mt-4 text-sm text-site-dim">No keys yet.</p>
      )}
      {revoked.length ? (
        <details className="mt-3 text-sm text-site-dim">
          <summary className="cursor-pointer select-none">Revoked keys ({revoked.length})</summary>
          <ul className="mt-2 space-y-1">
            {revoked.map((k) => (
              <li key={k.id}>
                {k.name} · <code className="font-mono">{k.display}</code> · revoked {shortDate(k.revokedAt)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Panel>
  );
}

/* ------------------------------------------------------------------ webhooks */

function hookHealth(h: Hook): { tone: Tone; label: string } {
  if (!h.active) return { tone: "dim", label: "Paused" };
  if (h.lastAttemptAt === null) return { tone: "dim", label: "No deliveries yet" };
  if (h.lastStatus !== null && h.lastStatus >= 200 && h.lastStatus < 300 && !h.lastError) return { tone: "mint", label: `Last: ${h.lastStatus} OK` };
  return { tone: h.failures >= 5 ? "alarm" : "amber", label: `Last: ${h.lastStatus ?? "no response"}${h.failures > 1 ? ` · ${h.failures} failures in a row` : ""}` };
}

function Webhooks({ scope, d, reload }: { scope: IntegrationScope; d: Data; reload: () => void }) {
  const toast = useToast();
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["learner.enrolled", "learner.removed", "client.overdue"]);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [testing, setTesting] = useState<string | null>(null);
  async function create(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ secret: string }>("/api/integrations", { action: "createWebhook", url, events, ...scopeBody(scope) });
      setFresh(r.secret);
      setUrl("");
      reload();
    } catch (error) {
      setErr((error as Error).message);
    }
    setBusy(false);
  }
  async function test(h: Hook) {
    setTesting(h.id);
    try {
      const r = await api<{ status: string; httpStatus: number | null; error: string | null }>("/api/integrations", { action: "testWebhook", id: h.id, ...scopeBody(scope) });
      toast(r.status === "delivered" ? `Test event delivered (HTTP ${r.httpStatus}).` : `Test event failed: ${r.error ?? `HTTP ${r.httpStatus}`}. It will be retried.`, r.status === "delivered" ? "ok" : "err");
    } catch (e) {
      toast((e as Error).message, "err");
    }
    setTesting(null);
    reload();
  }
  async function update(h: Hook, patch: { active?: boolean }) {
    try {
      await api("/api/integrations", { action: "updateWebhook", id: h.id, ...patch, ...scopeBody(scope) });
      reload();
    } catch (e) {
      toast((e as Error).message, "err");
    }
  }
  return (
    <Panel>
      <PanelHead
        title="Webhooks"
        hint="We POST a signed JSON event to your URL when something happens. Failed sends retry with backoff for about two days."
        action={<Pill tone="dim">{d.webhooks.length} of {d.limits.endpoints}</Pill>}
      />
      {d.webhooks.length ? (
        <ul className="mt-4 space-y-3">
          {d.webhooks.map((h) => {
            const health = hookHealth(h);
            return (
              <li key={h.id} className="rounded-2xl border border-white/[0.07] bg-black/20 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="break-all font-mono text-[13.5px] text-site-paper">{h.url}</p>
                    <p className="mt-1 text-[13px] text-site-dim">
                      Secret <code className="font-mono">whsec_…{h.secretLast4}</code> · added {shortDate(h.createdAt)}
                      {h.lastAttemptAt ? ` · last attempt ${ago(h.lastAttemptAt)}` : ""}
                    </p>
                  </div>
                  <Pill tone={health.tone} dot>
                    {health.label}
                  </Pill>
                </div>
                {h.lastError && health.tone !== "mint" ? <p className="mt-2 text-[13px] text-[#ffc56b]">{h.lastError}</p> : null}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {h.events.map((e) => (
                    <Pill key={e} tone="violet">
                      {e}
                    </Pill>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                  <button type="button" className={btn.ghost} disabled={testing === h.id || !h.active} onClick={() => test(h)}>
                    <Bolt size={16} /> {testing === h.id ? "Sending…" : "Send test event"}
                  </button>
                  <button type="button" className={btn.quiet} onClick={() => update(h, { active: !h.active })}>
                    {h.active ? "Pause" : "Resume"}
                  </button>
                  <span className="ml-auto">
                    <ConfirmButton
                      className={`${btn.quiet} text-site-alarm hover:text-site-alarm`}
                      confirm="Delete endpoint"
                      busyLabel="Deleting…"
                      onConfirm={async () => {
                        try {
                          await api("/api/integrations", { action: "deleteWebhook", id: h.id, ...scopeBody(scope) });
                          toast("Webhook deleted. Nothing more is sent to it.");
                          reload();
                        } catch (e) {
                          toast((e as Error).message, "err");
                        }
                      }}
                    >
                      Delete
                    </ConfirmButton>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {fresh ? (
        <OnceBox label="Signing secret for this endpoint" value={fresh} onDone={() => setFresh(null)}>
          <p className="mt-2 text-[13px] text-site-dim">
            Check the <code className="font-mono text-site-mist">X-DRC-Signature</code> header on every event with this secret.{" "}
            <a className="underline decoration-white/25 underline-offset-4 hover:text-site-paper" href="/developers#verify" target="_blank" rel="noreferrer">
              How to verify
            </a>
          </p>
        </OnceBox>
      ) : d.webhooks.length < d.limits.endpoints ? (
        <form onSubmit={create} className="mt-5 grid gap-4 border-t border-white/[0.06] pt-5">
          <label className="grid gap-1.5 text-sm">
            <span className="text-site-mist">Endpoint URL (https, public)</span>
            <input className={field} value={url} inputMode="url" onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.copperline.example/dryrun" />
          </label>
          <fieldset>
            <legend className="text-sm text-site-mist">Events to send</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {d.events.map((e) => (
                <label key={e} className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/[0.07] bg-black/20 px-3 py-2.5 text-sm">
                  <input type="checkbox" className="mt-1 accent-[#8b2cf5]" checked={events.includes(e)} onChange={(x) => setEvents((v) => (x.target.checked ? [...v, e] : v.filter((y) => y !== e)))} />
                  <span>
                    <span className="font-mono text-[13px] text-site-paper">{e}</span>
                    <span className="mt-0.5 block text-[12.5px] text-site-dim">{EVENT_NOTE[e]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-center gap-3">
            <a href="/developers#webhooks" target="_blank" rel="noreferrer" className="text-sm text-site-dim underline decoration-white/20 underline-offset-4 hover:text-site-paper">
              Payloads and signatures
            </a>
            <button type="submit" disabled={busy || !url.trim() || !events.length} className={`${btn.primary} ml-auto`}>
              <Plus size={16} /> {busy ? "Checking…" : "Add endpoint"}
            </button>
          </div>
          {err ? <p className="text-sm text-site-alarm" role="alert">{err}</p> : null}
        </form>
      ) : null}
    </Panel>
  );
}

/* ------------------------------------------------------------------ delivery log */

function inTime(ms: number | null): string {
  if (!ms) return "soon";
  const m = Math.round((ms - Date.now()) / 60_000);
  if (m < 1) return "now";
  if (m < 60) return `in ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `in ${h} hr` : `in ${Math.round(h / 24)} days`;
}

const DELIVERY_TONE: Record<Delivery["status"], Tone> = { delivered: "mint", pending: "amber", sending: "violet", failed: "alarm", cancelled: "dim" };

function DeliveryLog({ d }: { d: Data }) {
  const [only, setOnly] = useState<string>("all");
  if (!d.webhooks.length) return null;
  const rows = d.deliveries.filter((x) => only === "all" || x.endpointId === only);
  const host = (id: string) => {
    const h = d.webhooks.find((w) => w.id === id);
    try {
      return h ? new URL(h.url).host : "deleted endpoint";
    } catch {
      return "endpoint";
    }
  };
  return (
    <Panel>
      <PanelHead
        title="Recent deliveries"
        hint="The last 50 events sent, with what your endpoint answered. Pending ones are waiting for their next retry."
        action={
          d.webhooks.length > 1 ? (
            <select className={`${field} !w-auto !py-1.5 text-sm`} value={only} onChange={(e) => setOnly(e.target.value)} aria-label="Filter by endpoint">
              <option value="all">All endpoints</option>
              {d.webhooks.map((w) => (
                <option key={w.id} value={w.id}>
                  {host(w.id)}
                </option>
              ))}
            </select>
          ) : null
        }
      />
      {rows.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-sm">
            <thead className="text-[12.5px] text-site-dim">
              <tr>
                <th className="py-2 pr-3 font-semibold">Event</th>
                <th className="py-2 pr-3 font-semibold">Endpoint</th>
                <th className="py-2 pr-3 font-semibold">Result</th>
                <th className="py-2 pr-3 font-semibold">Attempts</th>
                <th className="py-2 font-semibold">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3 font-mono text-[12.5px] text-site-paper">{r.type}</td>
                  <td className="py-2.5 pr-3 text-site-mist">{host(r.endpointId)}</td>
                  <td className="py-2.5 pr-3">
                    <Pill tone={DELIVERY_TONE[r.status]}>
                      {r.status === "delivered" ? `${r.lastStatus} delivered` : r.status === "pending" ? `retrying ${inTime(r.nextAttemptAt)}` : r.status}
                    </Pill>
                    {r.lastError && r.status !== "delivered" ? <span className="ml-2 text-[12.5px] text-site-dim">{r.lastError}</span> : null}
                  </td>
                  <td className="py-2.5 pr-3 text-site-mist">{r.attempts}</td>
                  <td className="py-2.5 text-site-dim">{ago(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState compact title="Nothing sent yet">
          Send a test event, or wait for the next enrollment, finished shift or due date.
        </EmptyState>
      )}
    </Panel>
  );
}

