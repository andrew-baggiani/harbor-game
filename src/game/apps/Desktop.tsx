import type { ReactNode } from "react";
import type { Desktop, Dialog, Mail, Page, Tone } from "@/game/apps/types";

// Desktop app lookalikes, drawn at 1280x800 and scaled by AppScreen. Segoe-style type, Fluent-ish colours,
// plain shapes for icons: no product logos.

const FONT = `"Segoe UI Variable", "Segoe UI", system-ui, -apple-system, sans-serif`;
const TONE: Record<Tone, { bg: string; fg: string; bd: string }> = {
  warn: { bg: "#fff4ce", fg: "#5c4400", bd: "#f2d27a" },
  danger: { bg: "#fde7e9", fg: "#8a1c1c", bd: "#f1aeb5" },
  info: { bg: "#ebf3fc", fg: "#0f4a85", bd: "#b4d3f5" },
  ok: { bg: "#e6f4ea", fg: "#0e5c2a", bd: "#a6d9b5" },
};

export function Banner({ tone, children, className = "" }: { tone: Tone; children: ReactNode; className?: string }) {
  const t = TONE[tone];
  return (
    <div className={`rounded-md border px-3 py-2 text-[13px] leading-snug ${className}`} style={{ background: t.bg, color: t.fg, borderColor: t.bd }}>
      {children}
    </div>
  );
}

const initials = (name: string) =>
  name
    .replace(/[^A-Za-z ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
const HUES = ["#c239b3", "#0f6cbd", "#038387", "#ca5010", "#8764b8", "#498205", "#d13438", "#4f6bed"];
const hue = (s: string) => HUES[[...s].reduce((n, c) => n + c.charCodeAt(0), 0) % HUES.length]!;

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: hue(name), fontSize: size * 0.38 }}
    >
      {initials(name)}
    </span>
  );
}

/** The app's own window: title bar with the product name in text, a search box, and a thin rail of plain icons. */
function Window({ product, accent, children, rail = 5, dark = false }: { product: string; accent: string; children: ReactNode; rail?: number; dark?: boolean }) {
  return (
    <div className="flex h-full w-full flex-col" style={{ fontFamily: FONT, background: dark ? "#1f1f1f" : "#f5f5f5", color: dark ? "#f0f0f0" : "#242424" }}>
      <div className="flex h-11 shrink-0 items-center gap-4 px-4 text-white" style={{ background: accent }}>
        <span className="grid grid-cols-3 gap-[3px] opacity-90">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="h-[3px] w-[3px] rounded-full bg-white" />
          ))}
        </span>
        <span className="text-[15px] font-semibold">{product}</span>
        <span className="mx-auto flex h-7 w-[420px] items-center rounded-md bg-white/20 px-3 text-[13px] text-white/80">Search</span>
        <Avatar name="You" size={28} />
      </div>
      <div className="flex min-h-0 flex-1">
        {rail > 0 && (
          <div className="flex w-14 shrink-0 flex-col items-center gap-4 border-r py-4" style={{ borderColor: dark ? "#333" : "#e0e0e0", background: dark ? "#292929" : "#ebebeb" }}>
            {Array.from({ length: rail }, (_, i) => (
              <span key={i} className="h-6 w-6 rounded-md" style={{ background: i === 0 ? accent : dark ? "#555" : "#c8c8c8", opacity: i === 0 ? 1 : 0.8 }} />
            ))}
          </div>
        )}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Outlook */

function MailView({ mail }: { mail: Mail }) {
  return (
    <div className="h-full overflow-hidden bg-white px-8 py-6">
      <h2 className="text-[22px] font-semibold leading-tight">{mail.subject}</h2>
      <div className="mt-4 flex items-start gap-3">
        <Avatar name={mail.from} size={40} />
        <div className="min-w-0 flex-1 text-[13px]">
          <p>
            <span className="text-[15px] font-semibold">{mail.from}</span> {mail.addr && <span className="text-[#616161]">&lt;{mail.addr}&gt;</span>}
          </p>
          <p className="text-[#616161]">To: {mail.to ?? "You"}</p>
          {mail.cc && <p className="text-[#616161]">Cc: {mail.cc}</p>}
        </div>
        <span className="text-[12px] text-[#616161]">{mail.time}</span>
      </div>
      {mail.banner && (
        <Banner tone={mail.banner.tone} className="mt-4">
          {mail.banner.text}
        </Banner>
      )}
      {mail.attachment && (
        <div className="mt-4 inline-flex items-center gap-3 rounded-md border border-[#e0e0e0] px-3 py-2">
          <span className="flex h-8 w-7 items-center justify-center rounded-sm bg-[#d13438] text-[10px] font-bold text-white">
            {mail.attachment.name.split(".").pop()?.toUpperCase().slice(0, 4)}
          </span>
          <span className="text-[13px]">
            <span className="block font-semibold">{mail.attachment.name}</span>
            <span className="text-[#616161]">{mail.attachment.size}</span>
          </span>
        </div>
      )}
      <div className="mt-5 space-y-3 text-[15px] leading-relaxed">
        {mail.body.map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
      {mail.button && <span className="mt-5 inline-block rounded-md bg-[#0f6cbd] px-5 py-2 text-[14px] font-semibold text-white">{mail.button}</span>}
      {mail.hidden && (
        <p className="mt-8 text-[10px] leading-tight" style={{ color: "#f4f4f4" }}>
          {mail.hidden}
        </p>
      )}
    </div>
  );
}

function Outlook({ ui }: { ui: Extract<Desktop, { app: "outlook" }> }) {
  return (
    <Window product={ui.personal ? "Outlook.com" : "Outlook"} accent="#0f6cbd">
      <div className="relative flex h-full">
        <div className="w-44 shrink-0 space-y-1 border-r border-[#e0e0e0] bg-[#fafafa] px-3 py-4 text-[13px]">
          <p className="mb-2 rounded-md bg-[#0f6cbd] px-3 py-1.5 text-center font-semibold text-white">New mail</p>
          {["Inbox", "Sent items", "Drafts", "Archive", "Junk email"].map((f, i) => (
            <p key={f} className={`rounded-md px-3 py-1.5 ${i === 0 ? "bg-[#e1ecf7] font-semibold" : ""}`}>
              {f}
            </p>
          ))}
        </div>
        <div className="w-[300px] shrink-0 border-r border-[#e0e0e0] bg-white">
          <p className="border-b border-[#e0e0e0] px-4 py-3 text-[14px] font-semibold">
            Focused <span className="ml-3 font-normal text-[#616161]">Other</span>
          </p>
          {ui.list.map((m, i) => (
            <div key={i} className={`border-b border-[#f0f0f0] px-4 py-2.5 ${m.active ? "border-l-4 border-l-[#0f6cbd] bg-[#ebf3fc]" : ""}`}>
              <div className="flex justify-between text-[13px]">
                <span className={m.unread ? "font-semibold" : ""}>{m.from}</span>
                <span className="text-[12px] text-[#616161]">{m.time}</span>
              </div>
              <p className={`truncate text-[13px] ${m.unread ? "font-semibold text-[#0f6cbd]" : ""}`}>{m.subject}</p>
              <p className="truncate text-[12px] text-[#616161]">{m.preview}</p>
            </div>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <MailView mail={ui.open} />
        </div>
        {ui.copilot && (
          <div className="w-[330px] shrink-0 border-l border-[#e0e0e0] bg-[#faf9fd] px-4 py-4 text-[13px]">
            <p className="flex items-center gap-2 text-[15px] font-semibold">
              <Spark /> Copilot
            </p>
            <p className="mt-3 font-semibold">{ui.copilot.title}</p>
            <ul className="mt-2 space-y-1.5">
              {ui.copilot.lines.map((l, i) => (
                <li key={i} className="flex gap-2">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-[#616161]" />
                  {l}
                </li>
              ))}
            </ul>
            {ui.copilot.draft && (
              <div className="mt-4 rounded-lg border border-[#d6d0f0] bg-white p-3">
                <p className="text-[12px] font-semibold text-[#5b4fc4]">Draft reply</p>
                <p className="mt-1 text-[12px] text-[#616161]">To: {ui.copilot.draft.to}</p>
                {ui.copilot.draft.attach && (
                  <p className="mt-1 inline-block rounded bg-[#f0f0f0] px-2 py-0.5 text-[12px]">📎 {ui.copilot.draft.attach}</p>
                )}
                <p className="mt-2 leading-snug">{ui.copilot.draft.body}</p>
                <span className="mt-3 inline-block rounded-md bg-[#0f6cbd] px-4 py-1.5 font-semibold text-white">{ui.copilot.draft.cta ?? "Send"}</span>
              </div>
            )}
          </div>
        )}
        {ui.toast && <Toast tone={ui.toast.tone} text={ui.toast.text} />}
      </div>
    </Window>
  );
}

function Toast({ tone, text }: { tone: Tone; text: string }) {
  const t = TONE[tone];
  return (
    <div className="absolute bottom-5 right-5 max-w-[420px] rounded-lg border px-4 py-3 text-[14px] font-semibold shadow-lg" style={{ background: t.bg, color: t.fg, borderColor: t.bd }}>
      {text}
    </div>
  );
}

/** A plain four-point star in a gradient: reads as "AI assistant" without being anyone's logo. */
export function Spark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <linearGradient id="spark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset="0.5" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#ec4899" />
        </linearGradient>
      </defs>
      <path d="M12 2c.6 4.8 2.4 7.4 10 10-7.6 2.6-9.4 5.2-10 10-.6-4.8-2.4-7.4-10-10 7.6-2.6 9.4-5.2 10-10z" fill="url(#spark)" />
    </svg>
  );
}

/* ------------------------------------------------------------------ Copilot */

function Copilot({ ui }: { ui: Extract<Desktop, { app: "copilot" }> }) {
  return (
    <Window product="Microsoft 365 Copilot" accent="#3f3a8c">
      <div className="flex h-full">
        <div className="w-56 shrink-0 border-r border-[#e6e3f5] bg-[#f7f6fc] px-3 py-4 text-[13px]">
          <p className="rounded-md bg-white px-3 py-2 font-semibold shadow-sm">+ New chat</p>
          <p className="mt-4 px-2 text-[12px] font-semibold text-[#616161]">Recent</p>
          {["Team budget", "Q3 vendor review", "Meeting notes recap"].map((t, i) => (
            <p key={t} className={`mt-1 truncate rounded-md px-3 py-1.5 ${i === 0 ? "bg-[#ebe8fb]" : ""}`}>
              {t}
            </p>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col bg-[#fcfcfe]">
          <div className="min-h-0 flex-1 overflow-hidden px-14 py-7">
            <div className="ml-auto w-fit max-w-[70%] rounded-2xl rounded-br-sm bg-[#e8e6fa] px-4 py-2.5 text-[15px]">{ui.prompt}</div>
            <div className="mt-6 flex gap-3">
              <Spark size={26} />
              <div className="min-w-0 flex-1 text-[15px] leading-relaxed">
                {ui.answer.map((p, i) => (
                  <p key={i} className={i ? "mt-2" : ""}>
                    {p}
                  </p>
                ))}
                {ui.table && (
                  <div className="mt-4 overflow-hidden rounded-lg border border-[#e0e0e0] bg-white">
                    {ui.table.caption && <p className="border-b border-[#e0e0e0] px-3 py-2 text-[13px] font-semibold">{ui.table.caption}</p>}
                    <table className="w-full text-left text-[13px]">
                      <thead className="bg-[#f5f5f5]">
                        <tr>
                          {ui.table.cols.map((c) => (
                            <th key={c} className="px-3 py-1.5 font-semibold">
                              {c}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {ui.table.rows.map((r, i) => (
                          <tr key={i} className="border-t border-[#f0f0f0]">
                            {r.map((c, j) => (
                              <td key={j} className="px-3 py-1.5">
                                {c}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {ui.table.flag && <p className="border-t border-[#e0e0e0] bg-[#fafafa] px-3 py-1.5 text-[12px] text-[#616161]">{ui.table.flag}</p>}
                  </div>
                )}
                {ui.draft && (
                  <div className="mt-4 rounded-lg border border-[#d6d0f0] bg-white p-4">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-[#5b4fc4]">{ui.draft.label}</p>
                    <div className="mt-2 space-y-2 text-[14px]">
                      {ui.draft.body.map((p, i) => (
                        <p key={i}>
                          {ui.draft!.highlight && p.includes(ui.draft!.highlight) ? (
                            <>
                              {p.split(ui.draft!.highlight)[0]}
                              <mark className="rounded bg-[#fff1b8] px-0.5">{ui.draft!.highlight}</mark>
                              {p.split(ui.draft!.highlight)[1]}
                            </>
                          ) : (
                            p
                          )}
                        </p>
                      ))}
                    </div>
                    <span className="mt-3 inline-block rounded-md bg-[#0f6cbd] px-4 py-1.5 text-[13px] font-semibold text-white">{ui.draft.cta ?? "Open in Outlook"}</span>
                  </div>
                )}
                {ui.sources && (
                  <div className="mt-4 flex flex-wrap gap-2 text-[12px]">
                    <span className="py-1 text-[#616161]">References</span>
                    {ui.sources.map((s, i) => (
                      <span
                        key={s.name}
                        className="rounded-full border px-2.5 py-1"
                        style={s.flag ? { borderColor: "#f2b8b5", background: "#fdecec", color: "#8a1c1c" } : { borderColor: "#e0e0e0", background: "#fff" }}
                      >
                        {i + 1}. {s.name}
                      </span>
                    ))}
                  </div>
                )}
                <p className="mt-3 text-[11px] text-[#8a8a8a]">AI-generated content may be incorrect</p>
              </div>
            </div>
            {ui.footer && (
              <Banner tone={ui.footer.tone} className="ml-10 mt-5">
                {ui.footer.text}
              </Banner>
            )}
          </div>
          <div className="mx-14 mb-6 flex h-12 items-center rounded-xl border border-[#d6d0f0] bg-white px-4 text-[14px] text-[#8a8a8a] shadow-sm">
            Message Copilot
          </div>
        </div>
      </div>
    </Window>
  );
}

/* ------------------------------------------------------------------ Teams */

function Teams({ ui }: { ui: Extract<Desktop, { app: "teams" }> }) {
  return (
    <Window product="Microsoft Teams" accent="#5b5fc7">
      <div className="relative flex h-full">
        <div className="w-64 shrink-0 border-r border-[#e0e0e0] bg-[#f5f5f5] px-3 py-4 text-[13px]">
          <p className="px-2 text-[15px] font-semibold">Chat</p>
          {[...new Set([ui.chat.name, "Floor 14 team", "Service Desk", "Facilities"])].map((c, i) => (
            <div key={c} className={`mt-1 flex items-center gap-2 rounded-md px-2 py-2 ${i === 0 ? "bg-white shadow-sm" : ""}`}>
              <Avatar name={c} size={28} />
              <span className="truncate">{c}</span>
            </div>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col bg-white">
          <div className="flex items-center gap-3 border-b border-[#e0e0e0] px-6 py-3">
            <Avatar name={ui.chat.name} size={32} />
            <span className="text-[16px] font-semibold">{ui.chat.name}</span>
            {ui.chat.note && <span className="text-[12px] text-[#616161]">{ui.chat.note}</span>}
          </div>
          <div className="min-h-0 flex-1 space-y-4 overflow-hidden px-8 py-6">
            {ui.messages.map((m, i) => (
              <div key={i} className={`flex gap-3 ${m.me ? "flex-row-reverse" : ""}`}>
                {!m.me && <Avatar name={m.from} size={32} />}
                <div className={`max-w-[70%] rounded-lg px-4 py-2.5 text-[14px] ${m.me ? "bg-[#e8ebfa]" : "bg-[#f5f5f5]"}`}>
                  {!m.me && (
                    <p className="text-[12px] text-[#616161]">
                      <span className="font-semibold text-[#242424]">{m.from}</span> {m.time}
                    </p>
                  )}
                  <p className="leading-relaxed">{m.text}</p>
                  {m.link && (
                    <div className="mt-2 rounded-md border border-[#e0e0e0] bg-white px-3 py-2">
                      <p className="font-semibold text-[#5b5fc7]">{m.link.title}</p>
                      <p className="text-[12px] text-[#616161]">{m.link.url}</p>
                      {m.link.note && <p className="mt-1 text-[12px]">{m.link.note}</p>}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="mx-8 mb-6 rounded-md border border-[#e0e0e0] px-4 py-3 text-[14px] text-[#8a8a8a]">{ui.compose ?? "Type a message"}</div>
        </div>
        {ui.toast && <Toast tone={ui.toast.tone} text={ui.toast.text} />}
      </div>
    </Window>
  );
}

/* ------------------------------------------------------------------ Browser */

function PageView({ page }: { page: Page }) {
  switch (page.kind) {
    case "transfer":
      return (
        <div className="flex h-full flex-col items-center justify-center bg-gradient-to-br from-[#1e3a8a] to-[#7c3aed] text-white">
          <p className="text-[34px] font-bold">{page.site}</p>
          <p className="mt-1 text-white/80">Send big files. Free. No account needed.</p>
          <div className="mt-8 w-[440px] rounded-2xl bg-white p-6 text-[#242424] shadow-2xl">
            <div className="flex items-center gap-3 rounded-lg border border-[#e0e0e0] p-3">
              <span className="flex h-10 w-9 items-center justify-center rounded bg-[#107c41] text-[10px] font-bold text-white">ZIP</span>
              <span className="text-[14px]">
                <span className="block font-semibold">{page.file}</span>
                <span className="text-[#616161]">Ready to upload</span>
              </span>
            </div>
            {page.link ? (
              <div className="mt-4 rounded-lg bg-[#f5f5f5] p-3 text-[13px]">
                <p className="font-semibold">Your link is ready</p>
                <p className="mt-1 text-[#0f6cbd]">{page.link}</p>
              </div>
            ) : (
              <p className="mt-4 rounded-lg bg-[#7c3aed] py-3 text-center font-semibold text-white">Upload &amp; get link</p>
            )}
            {page.note && <p className="mt-3 text-[12px] text-[#616161]">{page.note}</p>}
          </div>
        </div>
      );
    case "captcha":
      return (
        <div className="flex h-full items-center justify-center bg-[#f2f2f2]">
          <div className="w-[520px] rounded-md border border-[#d0d0d0] bg-white p-7 shadow-sm">
            <div className="flex items-center gap-3">
              <span className={`h-7 w-7 rounded border-2 ${page.done ? "border-[#0e7a0d] bg-[#0e7a0d]" : "border-[#c0c0c0]"}`} />
              <span className="text-[16px]">I'm not a robot</span>
            </div>
            <p className="mt-5 text-[17px] font-semibold">Verification steps</p>
            <ol className="mt-3 space-y-2 text-[15px]">
              {page.steps.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#0f6cbd] text-[12px] font-bold text-white">{i + 1}</span>
                  {s}
                </li>
              ))}
            </ol>
            <p className="mt-5 text-[12px] text-[#616161]">{page.site} · Protected by human verification</p>
          </div>
        </div>
      );
    case "writer":
      return (
        <div className="h-full bg-[#fbf7f1] px-16 py-8">
          <div className="flex items-center justify-between">
            <p className="text-[20px] font-bold text-[#b45309]">{page.site}</p>
            <p className="rounded-full bg-[#fde68a] px-3 py-1 text-[12px] font-semibold text-[#78350f]">{page.account}</p>
          </div>
          <p className="mt-6 text-[26px] font-semibold">Make any paragraph sound professional</p>
          <div className="mt-4 rounded-xl border border-[#e7dccb] bg-white p-5 text-[15px] leading-relaxed">
            {page.text.map((t, i) => (
              <p key={i}>{t}</p>
            ))}
          </div>
          <span className="mt-4 inline-block rounded-lg bg-[#b45309] px-6 py-2.5 font-semibold text-white">{page.sent ? "Cleaned up ✓" : page.cta}</span>
        </div>
      );
    case "forum":
      return (
        <div className="h-full bg-white px-14 py-7 text-[14px]">
          <p className="text-[13px] text-[#616161]">{page.site} › Windows Server › Questions</p>
          <p className="mt-3 text-[22px] font-semibold">{page.question}</p>
          <div className="mt-6 flex gap-5 rounded-lg border border-[#e0e0e0] p-5">
            <div className="text-center text-[#616161]">
              <p>▲</p>
              <p className="text-[20px] font-semibold text-[#242424]">{page.answer.votes}</p>
              <p>▼</p>
              <p className="mt-2 text-[#0e7a0d]">✔</p>
            </div>
            <div className="min-w-0 flex-1">
              <p className="leading-relaxed">{page.answer.text}</p>
              <pre className="mt-3 overflow-hidden whitespace-pre-wrap rounded-md bg-[#1e1e1e] p-3 font-mono text-[13px] text-[#d4d4d4]">{page.answer.code}</pre>
              <p className="mt-3 text-[12px] text-[#616161]">answered by {page.answer.user}</p>
            </div>
          </div>
        </div>
      );
    case "portal":
      return (
        <div className="h-full bg-[#f5f6f8] px-14 py-8">
          <p className="text-[15px] font-bold text-[#1e3a5f]">{page.site}</p>
          <div className="mt-6 max-w-[640px] rounded-lg border border-[#e0e0e0] bg-white p-6">
            <p className="text-[22px] font-semibold">{page.title}</p>
            <div className="mt-3 space-y-2 text-[15px] leading-relaxed">
              {page.lines.map((l, i) => (
                <p key={i}>{l}</p>
              ))}
            </div>
            {page.cta && (
              <span className="mt-5 inline-block rounded-md px-5 py-2 font-semibold text-white" style={{ background: page.tone === "danger" ? "#c50f1f" : "#0f6cbd" }}>
                {page.cta}
              </span>
            )}
          </div>
        </div>
      );
    case "feed":
      return (
        <div className="flex h-full justify-center bg-black text-[#e7e9ea]">
          <div className="w-[600px] border-x border-[#2f3336]">
            <p className="border-b border-[#2f3336] px-4 py-3 text-[18px] font-bold">Home</p>
            <div className="border-b border-[#2f3336] px-4 py-3">
              <div className="flex gap-3">
                <Avatar name={page.post.name} size={40} />
                <div className="min-w-0 flex-1 text-[15px]">
                  <p>
                    <span className="font-bold">{page.post.name}</span> <span className="text-[#71767b]">{page.post.handle}</span>
                  </p>
                  <p className="mt-1 leading-snug">{page.post.text}</p>
                  <div className="mt-3 flex h-48 items-center justify-center rounded-2xl border border-[#2f3336] bg-gradient-to-br from-[#0f172a] to-[#1e293b] text-[28px] font-black text-[#38bdf8]">
                    2× FASTER PC
                  </div>
                  {page.post.promoted && <p className="mt-2 text-[12px] text-[#71767b]">Promoted</p>}
                </div>
              </div>
            </div>
            {page.reply && (
              <div className="flex gap-3 px-4 py-3">
                <Avatar name={page.reply.name} size={40} />
                <div className="text-[15px]">
                  <p className="font-bold">{page.reply.name}</p>
                  <p className="mt-1 leading-snug">{page.reply.text}</p>
                  {page.reply.link && <p className="mt-1 text-[#1d9bf0]">{page.reply.link}</p>}
                </div>
              </div>
            )}
          </div>
        </div>
      );
  }
}

function Browser({ ui }: { ui: Extract<Desktop, { app: "browser" }> }) {
  return (
    <div className="relative flex h-full w-full flex-col" style={{ fontFamily: FONT, background: "#f7f7f7", color: "#242424" }}>
      <div className="flex h-10 shrink-0 items-end gap-1 bg-[#e8e8e8] px-3">
        <span className="flex h-8 w-60 items-center gap-2 rounded-t-lg bg-white px-3 text-[12px]">
          <span className="h-3.5 w-3.5 rounded-sm bg-[#9aa0a6]" />
          <span className="truncate">{ui.tab}</span>
        </span>
        <span className="mb-1.5 ml-2 text-[16px] text-[#616161]">+</span>
        {ui.profile && <span className="mb-1.5 ml-auto rounded-full bg-[#fde68a] px-3 py-0.5 text-[11px] font-semibold text-[#78350f]">{ui.profile}</span>}
      </div>
      <div className="flex h-11 shrink-0 items-center gap-3 border-b border-[#e0e0e0] bg-white px-4 text-[#616161]">
        <span>←</span>
        <span>→</span>
        <span>↻</span>
        <span className="flex h-8 flex-1 items-center gap-2 rounded-full bg-[#f1f3f4] px-4 text-[13px] text-[#242424]">
          <span className={ui.secure === false ? "text-[#c50f1f]" : ""}>{ui.secure === false ? "⚠ Not secure" : "🔒"}</span>
          {ui.url}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        <PageView page={ui.page} />
      </div>
      {ui.toast && <Toast tone={ui.toast.tone} text={ui.toast.text} />}
    </div>
  );
}

/* ------------------------------------------------------------------ Share dialog, sheet, flow, agent */

function Share({ ui }: { ui: Extract<Desktop, { app: "share" }> }) {
  return (
    <Window product="OneDrive" accent="#0f6cbd" rail={0}>
      <div className="relative h-full bg-[#f5f5f5]">
        <div className="grid grid-cols-4 gap-4 p-8 opacity-50">
          {["Drawings", "Quotes", "Site photos", "Contracts", "Archive", "Templates", "Shared", "Invoices"].map((f) => (
            <div key={f} className="rounded-lg bg-white p-4 text-[13px]">
              <span className="mb-2 block h-8 w-10 rounded bg-[#ffb900]" />
              {f}
            </div>
          ))}
        </div>
        <div className="absolute left-1/2 top-1/2 w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-xl bg-white p-6 shadow-2xl">
          <p className="text-[20px] font-semibold">Share "{ui.file}"</p>
          <div className="mt-4 flex items-center gap-2 rounded-md border border-[#e0e0e0] px-3 py-2.5 text-[14px]">
            {ui.people?.length ? (
              ui.people.map((p) => (
                <span key={p} className="rounded-full bg-[#ebf3fc] px-2.5 py-0.5 text-[13px] text-[#0f4a85]">
                  {p}
                </span>
              ))
            ) : (
              <span className="text-[#8a8a8a]">Add a name, group or email</span>
            )}
          </div>
          <div
            className="mt-3 flex items-center gap-3 rounded-md border px-3 py-2.5 text-[14px]"
            style={ui.mode === "anyone" ? { borderColor: "#f1aeb5", background: "#fdf3f4" } : { borderColor: "#a6d9b5", background: "#f1faf3" }}
          >
            <span className="text-[18px]">{ui.mode === "anyone" ? "🌐" : "🔒"}</span>
            <span>
              <span className="block font-semibold">{ui.mode === "anyone" ? "Anyone with the link can view" : "Only the people you choose"}</span>
              <span className="text-[12px] text-[#616161]">{ui.mode === "anyone" ? "No sign-in needed. Works if forwarded." : "They sign in with their work account."}</span>
            </span>
          </div>
          {ui.message && <p className="mt-3 rounded-md border border-[#e0e0e0] px-3 py-2 text-[14px]">{ui.message}</p>}
          <div className="mt-5 flex items-center justify-between">
            <span className="text-[13px] text-[#0f6cbd]">Copy link</span>
            <span className="rounded-md bg-[#0f6cbd] px-6 py-2 text-[14px] font-semibold text-white">{ui.sent ? "Sent ✓" : "Send"}</span>
          </div>
          {ui.sent && <Banner tone={ui.mode === "anyone" ? "danger" : "ok"} className="mt-4">{ui.sent}</Banner>}
        </div>
      </div>
    </Window>
  );
}

function Sheet({ ui }: { ui: Extract<Desktop, { app: "sheet" }> }) {
  const letters = "ABCDEFGH";
  return (
    <Window product="Excel" accent="#107c41" rail={0}>
      <div className="flex h-full flex-col bg-white">
        <div className="flex items-center gap-3 border-b border-[#e0e0e0] px-4 py-2 text-[13px]">
          <span className="font-semibold">{ui.file}</span>
          {ui.tag && <span className="rounded bg-[#fde7e9] px-2 py-0.5 text-[12px] font-semibold text-[#8a1c1c]">{ui.tag}</span>}
        </div>
        <table className="w-full table-fixed border-collapse text-[13px]">
          <thead>
            <tr className="bg-[#f3f3f3] text-[#616161]">
              <th className="w-10 border border-[#e0e0e0]" />
              {ui.cols.map((_, i) => (
                <th key={i} className="border border-[#e0e0e0] py-0.5 font-normal">
                  {letters[i]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-[#e0e0e0] bg-[#f3f3f3] text-center text-[#616161]">1</td>
              {ui.cols.map((c) => (
                <td key={c} className="border border-[#e0e0e0] px-2 py-1 font-semibold">
                  {c}
                </td>
              ))}
            </tr>
            {ui.rows.map((r, i) => (
              <tr key={i} style={ui.hot?.includes(i) ? { background: "#fff4ce" } : undefined}>
                <td className="border border-[#e0e0e0] bg-[#f3f3f3] text-center text-[#616161]">{i + 2}</td>
                {r.map((c, j) => (
                  <td key={j} className="truncate border border-[#e0e0e0] px-2 py-1">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {ui.note && (
          <Banner tone={ui.note.tone} className="m-4">
            {ui.note.text}
          </Banner>
        )}
      </div>
    </Window>
  );
}

function Flow({ ui }: { ui: Extract<Desktop, { app: "flow" }> }) {
  return (
    <Window product="Power Automate" accent="#0066ff" rail={4}>
      <div className="h-full bg-[#f8f8f8] px-10 py-6">
        <div className="flex items-center justify-between">
          <p className="text-[20px] font-semibold">{ui.name}</p>
          <Banner tone={ui.status.tone}>{ui.status.text}</Banner>
        </div>
        <p className="text-[13px] text-[#616161]">Owner: {ui.owner}</p>
        <div className="mx-auto mt-6 flex w-[560px] flex-col items-center">
          {ui.steps.map((s, i) => (
            <div key={i} className="flex w-full flex-col items-center">
              {i > 0 && <span className="h-6 w-px bg-[#8a8a8a]" />}
              <div className="w-full rounded-lg border bg-white px-4 py-3 shadow-sm" style={{ borderColor: s.hot ? "#f1aeb5" : "#e0e0e0", background: s.hot ? "#fdf3f4" : "#fff" }}>
                <p className="text-[14px] font-semibold">{s.title}</p>
                <p className="text-[13px] text-[#616161]">{s.detail}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </Window>
  );
}

function Agent({ ui }: { ui: Extract<Desktop, { app: "agent" }> }) {
  return (
    <Window product="Copilot Studio" accent="#3f3a8c" rail={4}>
      <div className="h-full bg-white px-10 py-6">
        <div className="flex items-center gap-3">
          <Spark size={28} />
          <p className="text-[22px] font-semibold">{ui.name}</p>
          <Banner tone={ui.status.tone} className="ml-auto">
            {ui.status.text}
          </Banner>
        </div>
        <p className="mt-1 text-[13px] text-[#616161]">Owner: {ui.owner}</p>
        <div className="mt-5 grid grid-cols-3 gap-3">
          {ui.stats.map(([k, v]) => (
            <div key={k} className="rounded-lg border border-[#e0e0e0] p-3">
              <p className="text-[12px] text-[#616161]">{k}</p>
              <p className="text-[22px] font-semibold">{v}</p>
            </div>
          ))}
        </div>
        <p className="mt-5 text-[14px] font-semibold">Activity</p>
        <div className="mt-2 divide-y divide-[#f0f0f0] rounded-lg border border-[#e0e0e0] text-[14px]">
          {ui.log.map((l, i) => (
            <p key={i} className="flex gap-4 px-4 py-2" style={l.hot ? { background: "#fff4ce" } : undefined}>
              <span className="w-14 shrink-0 text-[#616161]">{l.time}</span>
              {l.text}
            </p>
          ))}
        </div>
      </div>
    </Window>
  );
}

/* ------------------------------------------------------------------ Meeting */

function Meeting({ ui }: { ui: Extract<Desktop, { app: "meeting" }> }) {
  return (
    <div className="relative flex h-full w-full flex-col bg-[#1b1a22] text-white" style={{ fontFamily: FONT }}>
      <div className="flex h-11 items-center gap-3 px-4 text-[14px]">
        <span className="font-semibold">{ui.title}</span>
        <span className="text-white/60">{ui.time}</span>
        <span className="ml-auto rounded bg-[#c50f1f] px-3 py-1 text-[13px] font-semibold">Leave</span>
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 p-3">
        {ui.tiles.map((t, i) => (
          <div
            key={i}
            className={`relative flex items-center justify-center overflow-hidden rounded-lg ${t.kind === "candidate" ? "col-span-2 row-span-1" : ""}`}
            style={{ background: t.kind === "candidate" ? "linear-gradient(160deg,#3a4a5e,#1e2836)" : "#2d2c36" }}
          >
            {t.kind === "candidate" ? (
              <div className="relative">
                <div className="h-44 w-36 rounded-[45%] bg-gradient-to-b from-[#d9b38c] to-[#b98d68]" style={t.glitch ? { filter: "blur(0.6px)", boxShadow: "6px 0 0 rgba(0,255,255,0.25), -6px 0 0 rgba(255,0,80,0.25)" } : undefined} />
                <div className="absolute -bottom-20 left-1/2 h-24 w-56 -translate-x-1/2 rounded-t-[60%] bg-[#2b3d55]" />
              </div>
            ) : (
              <Avatar name={t.name} size={64} />
            )}
            <span className="absolute bottom-2 left-2 rounded bg-black/50 px-2 py-0.5 text-[12px]">{t.name}</span>
            {t.glitch && <span className="absolute right-2 top-2 rounded bg-black/50 px-2 py-0.5 text-[11px] text-white/80">Audio ahead of video</span>}
          </div>
        ))}
      </div>
      {ui.caption && <p className="mx-auto mb-3 rounded-md bg-black/60 px-4 py-2 text-[15px]">{ui.caption}</p>}
      {ui.banner && (
        <Banner tone={ui.banner.tone} className="absolute right-5 top-14 max-w-[360px]">
          {ui.banner.text}
        </Banner>
      )}
      <div className="flex h-14 items-center justify-center gap-3 bg-[#141319]">
        {["Mic", "Camera", "Share", "Chat"].map((b) => (
          <span key={b} className="rounded-md bg-white/10 px-4 py-1.5 text-[13px]">
            {b}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ Admin console, terminal, notes, copy, dialogs */

function Console({ ui }: { ui: Extract<Desktop, { app: "console" }> }) {
  return (
    <Window product={ui.product} accent="#243a5e" rail={6}>
      <div className="flex h-full">
        <div className="min-w-0 flex-1 bg-white px-10 py-6">
          <p className="text-[12px] text-[#616161]">{ui.crumbs.join("  ›  ")}</p>
          <p className="mt-2 text-[24px] font-semibold">{ui.title}</p>
          {ui.subtitle && <p className="text-[14px] text-[#616161]">{ui.subtitle}</p>}
          {ui.banner && (
            <Banner tone={ui.banner.tone} className="mt-4">
              {ui.banner.text}
            </Banner>
          )}
          <dl className="mt-5 grid grid-cols-[200px_1fr] gap-x-6 gap-y-2.5 text-[14px]">
            {ui.fields.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-[#616161]">{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          {ui.table && (
            <table className="mt-5 w-full text-left text-[13px]">
              <thead className="border-b border-[#e0e0e0] text-[#616161]">
                <tr>
                  {ui.table.cols.map((c) => (
                    <th key={c} className="py-2 font-semibold">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ui.table.rows.map((r, i) => (
                  <tr key={i} className="border-b border-[#f0f0f0]" style={ui.table!.hot?.includes(i) ? { background: "#fff4ce" } : undefined}>
                    {r.map((c, j) => (
                      <td key={j} className="py-2 pr-4">
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="mt-6 flex gap-3">
            {ui.actions.map((a) => (
              <span
                key={a.label}
                className="rounded-md border px-4 py-2 text-[14px] font-semibold"
                style={
                  a.kind === "primary"
                    ? { background: "#0f6cbd", color: "#fff", borderColor: "#0f6cbd" }
                    : a.kind === "danger"
                      ? { background: "#c50f1f", color: "#fff", borderColor: "#c50f1f" }
                      : { borderColor: "#d1d1d1" }
                }
              >
                {a.label}
              </span>
            ))}
          </div>
        </div>
        {ui.side && (
          <div className="w-[320px] shrink-0 border-l border-[#e0e0e0] bg-[#fafafa] px-5 py-6 text-[13px]">
            <p className="text-[15px] font-semibold">{ui.side.title}</p>
            <div className="mt-3 space-y-2">
              {ui.side.lines.map((l, i) => (
                <p key={i} className="leading-snug">
                  {l}
                </p>
              ))}
            </div>
          </div>
        )}
      </div>
    </Window>
  );
}

function Terminal({ ui }: { ui: Extract<Desktop, { app: "terminal" }> }) {
  const col: Record<Tone, string> = { warn: "#f9f1a5", danger: "#f48771", info: "#9cdcfe", ok: "#89d185" };
  return (
    <div className="flex h-full w-full flex-col bg-[#0c0c0c]" style={{ fontFamily: FONT }}>
      <div className="flex h-9 items-center bg-[#202020] px-4 text-[12px] text-white/80">{ui.title}</div>
      <div className="flex-1 space-y-1 p-5 font-mono text-[15px] text-[#cccccc]">
        {ui.lines.map((l, i) => (
          <p key={i} style={l.tone ? { color: col[l.tone] } : undefined} className="whitespace-pre-wrap">
            {l.text}
          </p>
        ))}
      </div>
    </div>
  );
}

function Notepad({ ui }: { ui: Extract<Desktop, { app: "notepad" }> }) {
  return (
    <div className="flex h-full w-full flex-col bg-[#3b3b3b]" style={{ fontFamily: FONT }}>
      <div className="flex h-9 items-center bg-[#2b2b2b] px-4 text-[12px] text-white/80">{ui.title} - Notepad</div>
      <div className="flex-1 bg-[#d9d9d9] px-10 py-8 font-mono text-[17px] leading-relaxed text-[#1b1b1b]">
        {ui.lines.map((l, i) => (
          <p key={i}>{l || " "}</p>
        ))}
        {ui.timer && <p className="mt-6 text-[40px] font-bold tracking-widest">{ui.timer}</p>}
      </div>
    </div>
  );
}

function CopyProgress({ ui }: { ui: Extract<Desktop, { app: "copyprogress" }> }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#1f3b5c]" style={{ fontFamily: FONT }}>
      <div className="w-[560px] rounded-lg bg-[#fafafa] p-6 text-[#242424] shadow-2xl">
        <p className="text-[15px]">
          Copying {ui.items} from <span className="font-semibold text-[#0f6cbd]">{ui.from}</span> to <span className="font-semibold text-[#0f6cbd]">{ui.to}</span>
        </p>
        <p className="mt-4 text-[22px] font-light">{ui.done ? "Complete" : `${ui.percent}% complete`}</p>
        <div className="mt-3 h-6 w-full bg-[#e6e6e6]">
          <div className="h-full bg-[#06b025]" style={{ width: `${ui.percent}%` }} />
        </div>
        <p className="mt-3 text-[13px] text-[#616161]">Speed: 42.8 MB/s</p>
      </div>
    </div>
  );
}

function DialogBox({ d }: { d: Dialog }) {
  const dark = d.look === "claude";
  const accent = d.look === "chrome" ? "#1a73e8" : d.look === "claude" ? "#c96442" : "#0f6cbd";
  return (
    <div
      className="w-[520px] rounded-xl p-6 shadow-2xl"
      style={{ background: dark ? "#262624" : "#fff", color: dark ? "#ececec" : "#242424", fontFamily: FONT, border: d.look === "windows" ? "1px solid #d0d0d0" : undefined }}
    >
      <p className="text-[20px] font-semibold leading-snug">{d.title}</p>
      {d.publisher && (
        <p className="mt-2 text-[13px]">
          Publisher: <span className="font-semibold">{d.publisher.name}</span>{" "}
          <span style={{ color: d.publisher.verified ? "#0e7a0d" : "#c50f1f" }}>{d.publisher.verified ? "✔ verified" : "⚠ unverified"}</span>
        </p>
      )}
      {d.lead && <p className="mt-3 text-[14px]">{d.lead}</p>}
      {d.items && (
        <ul className="mt-3 space-y-1.5 text-[14px]">
          {d.items.map((it) => (
            <li key={it} className="flex gap-2">
              <span className="mt-[2px]">•</span>
              {it}
            </li>
          ))}
        </ul>
      )}
      {d.note && (
        <Banner tone={d.note.tone} className="mt-4">
          {d.note.text}
        </Banner>
      )}
      <div className="mt-6 flex justify-end gap-3">
        {d.buttons.map((b) => (
          <span
            key={b.label}
            className="rounded-md px-5 py-2 text-[14px] font-semibold"
            style={b.primary ? { background: accent, color: "#fff" } : { border: `1px solid ${dark ? "#555" : "#d1d1d1"}` }}
          >
            {b.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function DesktopScreen({ ui }: { ui: Desktop }) {
  switch (ui.app) {
    case "outlook":
      return <Outlook ui={ui} />;
    case "copilot":
      return <Copilot ui={ui} />;
    case "teams":
      return <Teams ui={ui} />;
    case "browser":
      return <Browser ui={ui} />;
    case "share":
      return <Share ui={ui} />;
    case "sheet":
      return <Sheet ui={ui} />;
    case "flow":
      return <Flow ui={ui} />;
    case "agent":
      return <Agent ui={ui} />;
    case "meeting":
      return <Meeting ui={ui} />;
    case "console":
      return <Console ui={ui} />;
    case "terminal":
      return <Terminal ui={ui} />;
    case "notepad":
      return <Notepad ui={ui} />;
    case "copyprogress":
      return <CopyProgress ui={ui} />;
    case "dialog":
      return (
        <div className="relative h-full w-full">
          <DesktopScreen ui={ui.behind} />
          <div className="absolute inset-0 flex items-center justify-center bg-black/35">
            <DialogBox d={ui.dialog} />
          </div>
        </div>
      );
  }
}
