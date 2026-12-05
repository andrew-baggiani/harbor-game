import { createFileRoute } from "@tanstack/react-router";
import { type ReactNode } from "react";
import { Copy, Download, ToastHost, btn, field, useToast } from "@/portal/ui";
import { Box, KitPage, copyText, download, printDoc, slug, useStored } from "@/site/guide/kit";
import { sourceById } from "@/site/guide/sources";
import { EMPTY_LOG, LOG_LABEL, REG_NOTES, STAGES, runbookMarkdown, type Log, type RegKey } from "@/site/guide/runbook";

const TITLE = "AI incident runbook: someone pasted client data into an AI tool";
const DESC = "A step-by-step runbook for MSPs and small businesses when company or client data goes into the wrong AI tool: contain, delete, assess HIPAA, GLBA, CUI and legal triggers, notify, and fix the cause. Printable, free, stays in your browser.";

export const Route = createFileRoute("/ai-security/incident")({
  head: () => ({
    meta: [
      { title: `${TITLE} · Dry Run Cyber` },
      { name: "description", content: DESC },
      { name: "theme-color", content: "#101319" },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:image", content: "https://dryruncyber.com/og-ai-security.jpg" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "canonical", href: "https://dryruncyber.com/ai-security/incident" },
    ],
  }),
  component: () => (
    <ToastHost>
      <Runbook />
    </ToastHost>
  ),
});

type State = { client: string; log: Log; done: Record<string, boolean>; regs: RegKey[] };
const START: State = { client: "", log: EMPTY_LOG, done: {}, regs: [] };
const parse = (raw: string | null): State | null => {
  if (!raw) return null;
  const x = JSON.parse(raw) as Partial<State>;
  return { ...START, ...x, log: { ...EMPTY_LOG, ...(x.log ?? {}) }, done: x.done ?? {}, regs: Array.isArray(x.regs) ? x.regs : [] };
};

function Runbook() {
  const [s, setS] = useStored<State>("drc-ai-incident-v1", START, parse);
  const toast = useToast();
  const total = STAGES.reduce((n, st) => n + st.steps.length, 0);
  const done = Object.values(s.done).filter(Boolean).length;
  const md = () => runbookMarkdown(s.log, s.done, s.regs, s.client);

  return (
    <KitPage
      current="/ai-security/incident"
      title="Someone pasted client data into an AI tool"
      fit={[["Someone pasted", 12.0141], ["client data into", 11.5819], ["an AI tool", 7.2353]]}
      lede={
        <p>
          It will happen. This runbook gets the help desk from the first call to a closed record without panic or blame. Tick steps as you go and fill
          the log; it stays in this browser until you export it.
        </p>
      }
      actions={
        <div className="no-print w-full max-w-[300px] rounded-2xl bg-white/[0.03] p-4 ring-1 ring-inset ring-white/[0.08]">
          <p className="hud text-[12px] text-site-dim">Progress</p>
          <p className="num mt-1 text-3xl font-extrabold" style={{ fontStretch: "118%" }}>
            {done}
            <span className="text-lg text-site-dim">/{total}</span>
          </p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <div className="h-full rounded-full bg-gradient-to-r from-site-violet-hi to-[#e3c48e] transition-all" style={{ width: `${(done / total) * 100}%` }} />
          </div>
        </div>
      }
    >
      <div className="no-print mt-8 flex flex-wrap gap-2">
        <button type="button" className={`${btn.primary} !py-2`} onClick={printDoc}>
          <Download size={16} /> Print or save PDF
        </button>
        <button
          type="button"
          className={`${btn.ghost} !py-2`}
          onClick={async () => {
            const ok = await copyText(md());
            toast(ok ? "Incident record copied." : "Copy isn't available here.", ok ? "ok" : "err");
          }}
        >
          <Copy size={15} /> Copy record
        </button>
        <button type="button" className={`${btn.ghost} !py-2`} onClick={() => download(md(), `${slug(s.client, "ai")}-incident.md`)}>
          Markdown
        </button>
        <button
          type="button"
          className={btn.quiet}
          onClick={() => {
            if (window.confirm("Clear this incident and start a new one?")) setS(START);
          }}
        >
          New incident
        </button>
      </div>

      <div className="print-doc mt-8 grid items-start gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
        <ol className="space-y-6">
          {STAGES.map((st, i) => (
            <li key={st.id} className="fm-cover p-5 sm:p-7">
              <div className="flex items-start gap-4">
                <span className="fm-num text-[44px] sm:text-[56px]" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="hud text-[12.5px] fm-gold">{st.when}</p>
                  <h2 className="mt-1 text-[22px] font-extrabold leading-tight" style={{ fontStretch: "112%" }}>
                    {st.title}
                  </h2>
                  <p className="mt-1.5 text-[15px] text-site-mist">{st.goal}</p>
                </div>
              </div>
              <ul className="mt-4 space-y-1">
                {st.steps.map((x) => {
                  const k = `${st.id}.${x.id}`;
                  return (
                    <li key={k}>
                      <Box checked={!!s.done[k]} onChange={(v) => setS({ ...s, done: { ...s.done, [k]: v } })}>
                        <span className={s.done[k] ? "text-site-dim line-through decoration-white/20" : ""}>{x.text}</span>
                        {x.detail ? <span className="mt-1 block text-[14px] leading-relaxed text-site-mist">{x.detail}</span> : null}
                        {x.src?.length ? <Docs ids={x.src} /> : null}
                      </Box>
                    </li>
                  );
                })}
              </ul>
              {st.id === "assess" ? <Regs value={s.regs} onChange={(regs) => setS({ ...s, regs })} /> : null}
            </li>
          ))}
        </ol>

        <aside aria-labelledby="log-h" className="print-keep space-y-4 lg:sticky lg:top-28">
          <div className="panel !p-5 sm:!p-6">
            <h2 id="log-h" className="text-[19px] font-bold">
              Incident log
            </h2>
            <p className="mt-1 text-[13.5px] text-site-dim">Stays in this browser. Describe data; never paste it here.</p>
            <label className="mt-4 block">
              <span className="mb-1.5 block text-sm font-semibold">Client</span>
              <input className={field} value={s.client} onChange={(e) => setS({ ...s, client: e.target.value })} placeholder="Kittredge Freight" />
            </label>
            {(Object.keys(LOG_LABEL) as (keyof Log)[]).map((k) => (
              <label key={k} className="mt-3 block">
                <span className="mb-1.5 block text-sm font-semibold">{LOG_LABEL[k]}</span>
                {k === "data" || k === "actions" || k === "notes" || k === "decision" ? (
                  <textarea rows={2} className={`${field} resize-y`} value={s.log[k]} onChange={(e) => setS({ ...s, log: { ...s.log, [k]: e.target.value } })} />
                ) : (
                  <input className={field} value={s.log[k]} onChange={(e) => setS({ ...s, log: { ...s.log, [k]: e.target.value } })} />
                )}
              </label>
            ))}
          </div>
          <div className="no-print rounded-2xl bg-site-violet/[0.07] p-5 ring-1 ring-inset ring-site-violet/30">
            <p className="font-bold">Stop the next one</p>
            <p className="mt-1 text-[14.5px] leading-relaxed text-site-mist">Most of these start with no approved tool. Run the assessment, give people a sanctioned place to work, and hand out the staff rules.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a href="/ai-security/assessment" className={`${btn.primary} !py-2 text-sm`}>
                Run the assessment
              </a>
              <a href="/ai-security/handout" className={`${btn.ghost} !py-2 text-sm`}>
                Staff handout
              </a>
            </div>
          </div>
        </aside>
      </div>
      <p className="mt-10 max-w-[60rem] text-[13.5px] leading-relaxed text-site-dim">
        Background for IT providers, not legal advice. Notification duties depend on the data, the client's contracts and where the affected people live;
        the client's counsel decides. Vendor retention details come from vendor documentation and can change.
      </p>
    </KitPage>
  );
}

function Docs({ ids }: { ids: string[] }) {
  return (
    <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
      {ids.map((id) => {
        const s = sourceById(id);
        return s ? (
          <a key={id} href={s.url} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold text-site-violet-hi hover:underline">
            {s.publisher} ↗
          </a>
        ) : null;
      })}
    </span>
  );
}

function Regs({ value, onChange }: { value: RegKey[]; onChange: (v: RegKey[]) => void }): ReactNode {
  return (
    <div className="mt-5 rounded-2xl bg-white/[0.025] p-4 ring-1 ring-inset ring-white/[0.07]">
      <p className="text-[15px] font-bold">What kind of regulated data was involved?</p>
      <div className="mt-2 grid gap-0.5">
        {REG_NOTES.map((r) => (
          <div key={r.id}>
            <Box checked={value.includes(r.id)} onChange={(v) => onChange(v ? [...value, r.id] : value.filter((x) => x !== r.id))}>
              {r.label}
            </Box>
            {value.includes(r.id) ? (
              <div className="fade-in mb-2 ml-10 rounded-xl border-l-2 border-[#e3c48e]/60 bg-[#e3c48e]/[0.05] px-3.5 py-2.5 text-[14.5px] leading-relaxed text-site-paper/90">
                {r.text}
                {r.src.length ? <Docs ids={r.src} /> : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
