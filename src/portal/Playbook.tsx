// "Your playbook" in the portal: the MSP's defaults (partner settings), each client's overrides (client Settings tab,
// with an inherit state per field), a 2-minute setup card for new clients, and the learner's "Your company's rules"
// card. The preview draws the in-game monitor sticker and poster with the game's own canvas code.
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  LABELS,
  LIMITS,
  ORG_ONLY,
  PlaybookError,
  resolvePlaybook,
  sanitizePlaybook,
  summaryRows,
  topicLine,
  type Playbook,
  type PlaybookFields,
  type PlaybookKey,
} from "@/content/playbook";
import { drawMonitorSticker, drawPlaybookPoster } from "@/game/playbookArt";
import { api } from "@/site/portal-api";
import { Hud, Panel, PanelHead, Skeleton, btn, field, useToast } from "@/portal/ui";

type Level = "partner" | "org";
type Editor = {
  level: Level;
  own: PlaybookFields;
  defaults: PlaybookFields;
  resolved: Playbook;
  suggest: { companyName: string | null; domain: string | null };
  updatedAt: number | null;
};

type TextKey = Exclude<PlaybookKey, "logo" | "phishMethod">;

const GROUPS: { title: string; hint: string; keys: PlaybookKey[] }[] = [
  { title: "Company", hint: "How the company is named in the game's feedback and on the learner's home page.", keys: ["companyName", "logo"] },
  { title: "Who to report to", hint: "On the monitor sticker, the posters and the call-IT button.", keys: ["helpdeskName", "helpdeskPhone", "helpdeskEmail", "helpdeskPortal"] },
  { title: "Suspicious email", hint: "The in-game inbox's report control switches to this method.", keys: ["phishMethod", "phishAddress"] },
  { title: "Payment and bank-detail changes", hint: "Shown after the wire, invoice and payroll decisions.", keys: ["paymentRule"] },
  { title: "Visitors and badges", hint: "Shown after the tailgating and badge decisions.", keys: ["visitorRule"] },
  { title: "After hours (optional)", hint: "Added to the sign-in and urgent-report feedback.", keys: ["afterHoursName", "afterHoursPhone"] },
];

const PLACEHOLDER: Record<TextKey, string> = {
  companyName: "Pinecrest Credit Union",
  helpdeskName: "Copperline Helpdesk",
  helpdeskPhone: "555-0142",
  helpdeskEmail: "help@copperline.example",
  helpdeskPortal: "https://help.copperline.example",
  phishAddress: "security@pinecrest.example",
  paymentRule: "Call the vendor on the number already on file, then get a second approval",
  visitorRule: "Everyone signs in at the front desk",
  afterHoursName: "Copperline on-call",
  afterHoursPhone: "555-0199",
};

const METHODS: { id: "button" | "forward" | "call"; label: string; hint: string }[] = [
  { id: "button", label: "The Report button", hint: "The Report button in Outlook or Gmail" },
  { id: "forward", label: "Forward it", hint: "Forward to a security address" },
  { id: "call", label: "Call the helpdesk", hint: "Phone the helpdesk" },
];

/** The playbook editor for one level. */
export function PlaybookEditor({ level, id, onSaved, compact }: { level: Level; id: string; onSaved?: () => void; compact?: boolean }) {
  const toast = useToast();
  const [ed, setEd] = useState<Editor | null>(null);
  const [draft, setDraft] = useState<PlaybookFields>({});
  const [err, setErr] = useState<{ field: PlaybookKey | null; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    api<Editor>(`/api/playbook?${level}=${encodeURIComponent(id)}`)
      .then((e) => {
        setEd(e);
        setDraft(e.own);
      })
      .catch((e: Error) => setLoadErr(e.message));
  }, [level, id]);

  const keys = useMemo(() => GROUPS.flatMap((g) => g.keys).filter((k) => level === "org" || !ORG_ONLY.includes(k)), [level]);
  const live = useMemo(
    () => (ed ? (level === "org" ? resolvePlaybook(ed.defaults, draft, { companyName: ed.suggest.companyName }) : resolvePlaybook(draft, {}, { companyName: "Pinecrest Credit Union" })) : null),
    [ed, draft, level],
  );

  if (loadErr) return <Panel><p className="text-site-alarm">{loadErr}</p></Panel>;
  if (!ed || !live) return <Skeleton className="h-[420px] !rounded-[22px]" />;

  const inherits = (k: PlaybookKey) => level === "org" && !(k in draft);
  const set = (k: PlaybookKey, v: string | undefined) => {
    setErr(null);
    setDraft((d) => {
      const next = { ...d } as Record<string, string | undefined>;
      if (v === undefined) delete next[k];
      else next[k] = v;
      return next as PlaybookFields;
    });
  };
  const inheritedValue = (k: PlaybookKey): string => {
    if (k === "companyName") return ed.suggest.companyName ?? "";
    return String((ed.defaults as Record<string, string | undefined>)[k] ?? "");
  };
  const hasPartner = level === "org" && Object.keys(ed.defaults).length > 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    try {
      sanitizePlaybook(draft, level);
    } catch (x) {
      if (x instanceof PlaybookError) {
        setErr({ field: x.field, message: x.message });
        document.getElementById(`pb-${x.field}`)?.focus();
        return;
      }
    }
    setBusy(true);
    try {
      const next = await api<Editor>("/api/playbook", { level, id, fields: draft });
      setEd(next);
      setDraft(next.own);
      toast(level === "partner" ? "Defaults saved. Clients who inherit them see the change on their next shift." : "Playbook saved. People see it on their next shift.");
      onSaved?.();
    } catch (x) {
      setErr({ field: null, message: (x as Error).message });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]" noValidate>
      <div className="min-w-0 space-y-5">
        {GROUPS.map((g) => {
          const ks = g.keys.filter((k) => keys.includes(k));
          if (!ks.length) return null;
          return (
            <Panel key={g.title}>
              <PanelHead title={g.title} hint={g.hint} />
              <div className="mt-4 space-y-4">
                {ks.map((k) => (
                  <FieldRow
                    key={k}
                    k={k}
                    level={level}
                    inherit={inherits(k)}
                    inherited={inheritedValue(k)}
                    inheritLabel={k === "companyName" ? "Use the client's name" : k === "logo" ? "No logo" : hasPartner ? "Use the MSP default" : "Leave unset"}
                    value={String((draft as Record<string, string | undefined>)[k] ?? "")}
                    error={err?.field === k ? err.message : null}
                    suggestDomain={ed.suggest.domain}
                    onInherit={(on) => set(k, on ? undefined : k === "companyName" ? (ed.suggest.companyName ?? "") : inheritedValue(k))}
                    onChange={(v) => set(k, v)}
                    compact={compact}
                  />
                ))}
              </div>
            </Panel>
          );
        })}
        {err && !err.field ? (
          <p className="text-sm text-site-alarm" role="alert">
            {err.message}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={busy} className={`${btn.primary} w-full sm:w-auto`}>
            {busy ? "Saving…" : level === "partner" ? "Save defaults" : "Save playbook"}
          </button>
          {ed.updatedAt ? <span className="text-sm text-site-dim">Last saved {new Date(ed.updatedAt).toLocaleDateString()}</span> : null}
        </div>
      </div>
      <div className="xl:sticky xl:top-6">
        <PlaybookPreview pb={live} sample={level === "partner"} />
      </div>
    </form>
  );
}

function FieldRow({
  k,
  level,
  inherit,
  inherited,
  inheritLabel,
  value,
  error,
  suggestDomain,
  onInherit,
  onChange,
  compact,
}: {
  k: PlaybookKey;
  level: Level;
  inherit: boolean;
  inherited: string;
  inheritLabel: string;
  value: string;
  error: string | null;
  suggestDomain: string | null;
  onInherit: (on: boolean) => void;
  onChange: (v: string) => void;
  compact?: boolean;
}) {
  const id = `pb-${k}`;
  const errId = `${id}-err`;
  const fileRef = useRef<HTMLInputElement>(null);
  const label = (
    <label htmlFor={id} className="text-sm font-semibold">
      {LABELS[k]}
    </label>
  );
  const toggle =
    level === "org" ? (
      <label className="flex shrink-0 cursor-pointer items-center gap-2 text-[13px] text-site-mist">
        <input type="checkbox" className="h-4 w-4 accent-[#8b2cf5]" checked={inherit} onChange={(e) => onInherit(e.target.checked)} />
        {inheritLabel}
      </label>
    ) : null;
  const shownInherited = k === "logo" ? (inherited ? "Logo set" : "") : inherited;
  let control: ReactNode;
  if (inherit) {
    control = (
      <p id={id} tabIndex={-1} className="rounded-xl border border-dashed border-white/10 px-3.5 py-2.5 text-[15px] text-site-dim">
        {k === "phishMethod" ? (METHODS.find((m) => m.id === inherited)?.hint ?? "Not set") : shownInherited || "Not set"}
      </p>
    );
  } else if (k === "phishMethod") {
    control = (
      <div id={id} tabIndex={-1} role="radiogroup" aria-label={LABELS[k]} className="grid gap-2 sm:grid-cols-3">
        {METHODS.map((m) => (
          <label key={m.id} className={`flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition ${value === m.id ? "border-site-violet bg-site-violet/10" : "border-white/10 hover:border-white/20"}`}>
            <input type="radio" name="pb-method" className="accent-[#8b2cf5]" checked={value === m.id} onChange={() => onChange(m.id)} />
            <span>
              <span className="block font-semibold">{m.label}</span>
              <span className="block text-[12.5px] text-site-dim">{m.hint}</span>
            </span>
          </label>
        ))}
      </div>
    );
  } else if (k === "logo") {
    control = (
      <div className="flex flex-wrap items-center gap-3">
        {value ? <img src={value} alt="Company logo" className="h-10 max-w-[170px] rounded-lg bg-white/95 object-contain px-2 py-1" /> : <span className="text-sm text-site-dim">No logo. Upload one, or leave it off.</span>}
        <input
          ref={fileRef}
          id={id}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          aria-describedby={error ? errId : undefined}
          className="max-w-full text-sm text-site-mist file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-white/[0.08] file:px-3 file:py-2.5 file:font-semibold file:text-site-paper"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 140_000) {
              onChange("data:invalid");
              return;
            }
            const r = new FileReader();
            r.onload = () => onChange(String(r.result));
            r.readAsDataURL(f);
          }}
        />
        {value ? (
          <button type="button" className={btn.quiet} onClick={() => onChange("")}>
            Remove logo
          </button>
        ) : null}
      </div>
    );
  } else {
    const long = k === "paymentRule" || k === "visitorRule";
    const max = LIMITS[k as TextKey];
    const ph = k === "phishAddress" && suggestDomain ? `security@${suggestDomain}` : PLACEHOLDER[k as TextKey];
    const type = k === "helpdeskEmail" || k === "phishAddress" ? "email" : k === "helpdeskPhone" || k === "afterHoursPhone" ? "tel" : k === "helpdeskPortal" ? "url" : "text";
    control = long ? (
      <textarea
        id={id}
        rows={compact ? 2 : 2}
        maxLength={max}
        value={value}
        placeholder={`e.g. ${ph}`}
        aria-invalid={!!error}
        aria-describedby={error ? errId : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={`${field} resize-y`}
      />
    ) : (
      <input
        id={id}
        type={type}
        inputMode={type === "tel" ? "tel" : type === "email" ? "email" : undefined}
        maxLength={max}
        value={value}
        placeholder={`e.g. ${ph}`}
        aria-invalid={!!error}
        aria-describedby={error ? errId : undefined}
        onChange={(e) => onChange(e.target.value)}
        className={field}
      />
    );
  }
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {label}
        {toggle}
      </div>
      {control}
      {error ? (
        <p id={errId} className="mt-1.5 text-sm text-site-alarm" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Draws a playbook prop with the game's own canvas code. */
function PropCanvas({ w, h, draw, className, label }: { w: number; h: number; draw: (g: CanvasRenderingContext2D) => void; className: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext("2d");
    if (g) draw(g);
  }, [draw]);
  return <canvas ref={ref} width={w} height={h} className={className} role="img" aria-label={label} />;
}

/** The monitor sticker, the poster and a sample debrief line, as the game will show them. */
export function PlaybookPreview({ pb, sample }: { pb: Playbook; sample?: boolean }) {
  const sticker = useMemo(() => (g: CanvasRenderingContext2D) => drawMonitorSticker(g, pb), [pb]);
  const poster = useMemo(() => (g: CanvasRenderingContext2D) => drawPlaybookPoster(g, pb), [pb]);
  const lines = [topicLine(pb, "phish"), topicLine(pb, "payment")].filter(Boolean);
  const stickerLabel = `Monitor sticker: ${[pb.helpdeskName, pb.helpdeskPhone].filter(Boolean).join(", ") || "generic"}`;
  return (
    <Panel>
      <PanelHead title="Preview" hint={sample ? "With a sample client, Pinecrest Credit Union." : "What people see in the game."} />
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-4">
        <div>
          <Hud className="!text-[11px] text-site-dim">Monitor sticker</Hud>
          <div className="mt-2 rounded-xl bg-[#1b1d22] p-3">
            <div className="rounded-md bg-[#0c0e12] p-2">
              <div className="aspect-[16/10] rounded-sm bg-[#203246]" />
            </div>
            <PropCanvas w={440} h={200} draw={sticker} className="-mt-5 ml-2 w-[78%] rotate-[-2deg] rounded-sm shadow-lg" label={stickerLabel} />
          </div>
        </div>
        <div>
          <Hud className="!text-[11px] text-site-dim">Poster · elevators and kitchen</Hud>
          <PropCanvas w={600} h={840} draw={poster} className="mt-2 w-full rounded-md shadow-lg" label="Playbook poster" />
        </div>
      </div>
      <div className="mt-5">
        <Hud className="!text-[11px] text-site-dim">Debrief, after the phishing email</Hud>
        <div className="mt-2 border-l-2 border-[#c4a574] bg-black/30 px-3.5 py-2.5">
          <p className="text-[11px] font-semibold tracking-[0.2em] text-[#c4a574] uppercase">Narrator · debrief</p>
          <p className="mt-1 text-sm leading-snug text-site-paper">Right move. The name looked right. The address didn't. Report button, every time.</p>
          {lines.length ? (
            <p className="mt-2 border-t border-white/10 pt-2 text-sm leading-snug text-[#f0d29a]">{lines[0]}</p>
          ) : (
            <p className="mt-2 border-t border-white/10 pt-2 text-[13px] text-site-dim">Pick how to report a phish to add your company's line here. Until then, people see the generic debrief.</p>
          )}
        </div>
        {lines[1] ? <p className="mt-2 text-[13px] leading-snug text-site-mist">After the wire decision: {lines[1]}</p> : null}
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ onboarding: the 2-minute setup card */

const DISMISS = "drc-playbook-setup-dismissed";

/** Shown on a client's People tab until its playbook has something of its own (or the admin dismisses it). */
export function PlaybookSetupCard({ orgId, onOpen }: { orgId: string; onOpen: () => void }) {
  const [state, setState] = useState<"hide" | "show">("hide");
  useEffect(() => {
    let live = true;
    try {
      if ((localStorage.getItem(DISMISS) ?? "").split(",").includes(orgId)) return;
    } catch {
      /* fine */
    }
    api<Editor>(`/api/playbook?org=${encodeURIComponent(orgId)}`)
      .then((e) => {
        const own = Object.keys(e.own).filter((k) => k !== "companyName");
        if (live && !own.length && e.updatedAt === null) setState("show");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [orgId]);
  if (state === "hide") return null;
  const dismiss = () => {
    try {
      const prev = (localStorage.getItem(DISMISS) ?? "").split(",").filter(Boolean);
      localStorage.setItem(DISMISS, [...prev, orgId].join(","));
    } catch {
      /* fine */
    }
    setState("hide");
  };
  return (
    <Panel className="!border-site-violet/30 !bg-site-violet/[0.06]">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <Hud>Setup · about 2 minutes</Hud>
          <h2 className="mt-1 text-[17px] font-bold">Put their own procedures in the game</h2>
          <p className="mt-1 text-sm text-site-mist">
            Their helpdesk number on the monitor sticker, their way to report a phish in the inbox, their payment and visitor rules in the feedback. Anything you
            leave blank uses your defaults.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className={btn.ghost} onClick={dismiss}>
            Later
          </button>
          <button type="button" className={btn.primary} onClick={onOpen}>
            Set up the playbook
          </button>
        </div>
      </div>
    </Panel>
  );
}

/* ------------------------------------------------------------------ the learner's card */

/** "Your company's rules": the learner's own playbook, in a few lines. Nothing when the playbook is empty. */
export function CompanyRulesCard() {
  const [pb, setPb] = useState<Playbook | null>(null);
  useEffect(() => {
    api<{ playbook: Playbook }>("/api/playbook?logo=1")
      .then((r) => setPb(r.playbook))
      .catch(() => {});
  }, []);
  const rows = pb ? summaryRows(pb) : [];
  if (!pb || !rows.length) return null;
  return (
    <Panel>
      <PanelHead title="Your company's rules" hint={pb.companyName ? `How ${pb.companyName} does it. The game uses these too.` : "The game uses these too."} />
      {pb.logo && pb.logo.startsWith("data:image/") ? <img src={pb.logo} alt={pb.companyName || "Company logo"} className="mt-3 h-9 max-w-[160px] rounded-lg bg-white/95 object-contain px-2 py-1" /> : null}
      <dl className="mt-4 space-y-3 text-[14.5px]">
        {rows.map((r) => (
          <div key={r.label}>
            <dt className="text-[12.5px] font-semibold tracking-wide text-site-dim uppercase">{r.label}</dt>
            <dd className="mt-0.5 break-words text-site-paper">{r.value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
