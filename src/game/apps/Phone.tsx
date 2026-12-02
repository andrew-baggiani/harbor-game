import type { ReactNode } from "react";
import { Avatar, Spark } from "@/game/apps/Desktop";
import type { Phone, Tone } from "@/game/apps/types";

// iPhone-style screens, drawn at 390x844 and scaled by AppScreen. System type, iOS-ish greys, no logos.

const FONT = `-apple-system, "SF Pro Text", "Segoe UI", system-ui, sans-serif`;
const TONE_FG: Record<Tone, string> = { warn: "#b45309", danger: "#d70015", info: "#0a66c2", ok: "#248a3d" };

function Shell({ children, dark = false, time = "9:41" }: { children: ReactNode; dark?: boolean; time?: string }) {
  return (
    <div className="flex h-full w-full flex-col" style={{ fontFamily: FONT, background: dark ? "#000" : "#f2f2f7", color: dark ? "#fff" : "#000" }}>
      <div className="flex h-12 shrink-0 items-end justify-between px-7 pb-1 text-[15px] font-semibold">
        <span>{time}</span>
        <span className="mb-[3px] h-6 w-28 rounded-full bg-black" />
        <span className="flex items-center gap-1.5">
          <span className="text-[12px]">●●●</span>
          <span className="h-3 w-6 rounded-[3px] border border-current p-[1px]">
            <span className="block h-full w-4/5 rounded-[1px] bg-current" />
          </span>
        </span>
      </div>
      <div className="min-h-0 flex-1">{children}</div>
      <div className="flex h-7 shrink-0 items-center justify-center">
        <span className="h-[5px] w-32 rounded-full" style={{ background: dark ? "#fff" : "#000" }} />
      </div>
    </div>
  );
}

export function PhoneScreen({ ui }: { ui: Phone }) {
  switch (ui.app) {
    case "call":
      return (
        <Shell dark>
          <div className="flex h-full flex-col items-center bg-gradient-to-b from-[#3a3a3c] to-[#1c1c1e] px-6 pt-16">
            <p className="text-[15px] text-white/70">{ui.state === "incoming" ? "mobile" : ui.state === "active" ? ui.time : "Call Ended"}</p>
            <p className="mt-2 text-[34px] font-semibold">{ui.name}</p>
            <p className="mt-1 text-[16px] text-white/70">{ui.sub}</p>
            {ui.note && <p className="mt-6 rounded-xl bg-white/10 px-4 py-3 text-center text-[15px] leading-snug">{ui.note}</p>}
            <div className="mt-auto mb-16 flex w-full justify-around">
              {ui.state === "incoming" ? (
                <>
                  <Round color="#ff3b30" label="Decline" />
                  <Round color="#34c759" label="Accept" />
                </>
              ) : ui.state === "active" ? (
                <Round color="#ff3b30" label="End" />
              ) : null}
            </div>
          </div>
        </Shell>
      );
    case "sms":
      return (
        <Shell>
          <div className="flex h-full flex-col bg-white">
            <div className="flex flex-col items-center border-b border-[#e5e5ea] pb-3 pt-2">
              <Avatar name={ui.contact} size={48} />
              <p className="mt-1 text-[13px]">{ui.contact}</p>
              {ui.sub && <p className="text-[11px] text-[#8e8e93]">{ui.sub}</p>}
            </div>
            <div className="flex-1 space-y-2 px-4 py-4">
              {ui.messages.map((m, i) => (
                <div key={i} className={`flex ${m.me ? "justify-end" : ""}`}>
                  <div className="max-w-[78%]">
                    {m.time && <p className="mb-1 text-center text-[11px] text-[#8e8e93]">{m.time}</p>}
                    <p className={`rounded-[20px] px-4 py-2 text-[16px] leading-snug ${m.me ? "bg-[#007aff] text-white" : "bg-[#e9e9eb]"}`}>
                      {m.text}
                      {m.link && <span className={`block underline ${m.me ? "" : "text-[#007aff]"}`}>{m.link}</span>}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mx-3 mb-2 rounded-full border border-[#d1d1d6] px-4 py-2 text-[15px] text-[#8e8e93]">Text Message</div>
          </div>
        </Shell>
      );
    case "push":
      return (
        <Shell dark>
          <div className="flex h-full flex-col items-center bg-gradient-to-b from-[#1e3a5f] to-[#0b1220] px-4 pt-8">
            <p className="text-[64px] font-light leading-none">9:41</p>
            <p className="mt-1 text-[17px] text-white/80">Thursday, December 3</p>
            <div className="mt-8 w-full">
              {Array.from({ length: Math.min(ui.stack ?? 0, 3) }, (_, i) => (
                <div key={i} className="mx-auto h-3 rounded-t-2xl bg-white/20" style={{ width: `${88 - i * 6}%`, marginTop: i ? -2 : 0 }} />
              ))}
              <div className="rounded-2xl bg-white/85 p-4 text-black backdrop-blur">
                <p className="flex items-center gap-2 text-[13px] text-black/60">
                  <span className="h-5 w-5 rounded-md bg-[#0f6cbd]" />
                  {ui.product.toUpperCase()}
                  <span className="ml-auto">now</span>
                </p>
                <p className="mt-2 text-[16px] font-semibold">{ui.title}</p>
                {ui.lines.map((l, i) => (
                  <p key={i} className="text-[15px] leading-snug">
                    {l}
                  </p>
                ))}
                {ui.count ? <p className="mt-2 text-[13px] text-black/60">{ui.count} more requests</p> : null}
                <div className="mt-3 flex gap-2">
                  {ui.buttons.map((b, i) => (
                    <span key={b} className={`flex-1 rounded-xl py-2 text-center text-[15px] font-semibold ${i === 0 ? "bg-[#007aff] text-white" : "bg-black/10"}`}>
                      {b}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </Shell>
      );
    case "wifi":
      return (
        <Shell>
          <div className="px-4">
            <p className="text-[34px] font-bold">Wi-Fi</p>
            {ui.banner && <p className="mt-2 rounded-xl bg-[#fff4ce] px-3 py-2 text-[14px] text-[#5c4400]">{ui.banner}</p>}
            <p className="mt-4 px-3 text-[13px] uppercase text-[#8e8e93]">Networks</p>
            <div className="mt-1 divide-y divide-[#e5e5ea] rounded-xl bg-white">
              {ui.networks.map((n) => (
                <div key={n.name} className="flex items-center gap-3 px-4 py-3 text-[17px]">
                  <span className="w-4 text-[#007aff]">{n.joined ? "✓" : ""}</span>
                  <span className="flex-1">
                    {n.name}
                    {n.note && <span className="block text-[12px] text-[#8e8e93]">{n.note}</span>}
                  </span>
                  {n.lock && <span className="text-[13px]">🔒</span>}
                  <span className="text-[15px]">📶</span>
                </div>
              ))}
            </div>
          </div>
        </Shell>
      );
    case "findmy":
      return (
        <Shell>
          <div className="relative h-full bg-[#dfe7d6]">
            <div className="absolute inset-0 opacity-60" style={{ backgroundImage: "linear-gradient(#c9d4bd 2px, transparent 2px), linear-gradient(90deg, #c9d4bd 2px, transparent 2px)", backgroundSize: "60px 60px" }} />
            <span className="absolute left-1/2 top-[30%] flex h-14 w-14 -translate-x-1/2 items-center justify-center rounded-full border-4 border-white bg-[#8e8e93] text-[22px] shadow-lg">💻</span>
            <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-white px-5 pb-6 pt-3">
              <span className="mx-auto block h-1 w-10 rounded-full bg-[#d1d1d6]" />
              <p className="mt-3 text-[22px] font-bold">{ui.device}</p>
              <p className="text-[15px] font-semibold" style={{ color: TONE_FG[ui.tone] }}>
                {ui.status}
              </p>
              {ui.lines.map((l, i) => (
                <p key={i} className="mt-1 text-[15px] text-[#3c3c43]">
                  {l}
                </p>
              ))}
              <div className="mt-4 grid grid-cols-2 gap-2 text-[15px] font-semibold text-[#007aff]">
                <span className="rounded-xl bg-[#f2f2f7] py-3 text-center">Mark As Lost</span>
                <span className="rounded-xl bg-[#f2f2f7] py-3 text-center">Erase</span>
              </div>
            </div>
          </div>
        </Shell>
      );
    case "post":
      return (
        <Shell>
          <div className="flex h-full flex-col bg-white px-4">
            <div className="flex items-center justify-between py-2 text-[16px]">
              <span>Cancel</span>
              <span className="font-semibold">{ui.product}</span>
              <span className={`rounded-full px-4 py-1 font-semibold text-white ${ui.posted ? "bg-[#34c759]" : "bg-[#0a66c2]"}`}>{ui.posted ? "Posted" : "Post"}</span>
            </div>
            <p className="mt-2 text-[16px] leading-snug">{ui.caption}</p>
            <div className="relative mt-3 h-[360px] overflow-hidden rounded-2xl bg-gradient-to-b from-[#cfd8e3] to-[#9fb0c4]">
              <div className="absolute right-4 top-4 h-32 w-48 rounded-md border-4 border-[#8a8a8a] bg-white p-2 font-mono text-[11px] leading-tight text-[#1b1b1b]">
                GUEST WIFI
                <br />
                Harbor_Guest
                <br />
                pw: Welcome2026!
              </div>
              <div className="absolute bottom-0 left-8 h-56 w-40 rounded-t-[50%] bg-[#3b4a5e]" />
              <div className="absolute bottom-28 left-[70px] h-20 w-16 rounded-full bg-[#d9b38c]" />
              <div className="absolute bottom-10 left-[84px] h-14 w-10 rounded-md border-2 border-white bg-[#e8f0fe] text-center text-[7px] font-bold leading-tight text-[#0f4a85]">
                HARBOR
                <br />
                STAFF
              </div>
            </div>
            {ui.flags && (
              <div className="mt-3 space-y-1">
                {ui.flags.map((f) => (
                  <p key={f} className="text-[13px] text-[#d70015]">
                    ⚠ {f}
                  </p>
                ))}
              </div>
            )}
          </div>
        </Shell>
      );
    case "assistant":
      return (
        <Shell dark={ui.product === "ChatGPT"}>
          <div className="flex h-full flex-col" style={{ background: ui.product === "ChatGPT" ? "#212121" : "#fff", color: ui.product === "ChatGPT" ? "#ececec" : "#1f1f1f" }}>
            <div className="flex items-center gap-2 px-4 py-2 text-[17px] font-semibold">
              {ui.product === "Gemini" ? <Spark size={20} /> : <span className="h-5 w-5 rounded-full border-2 border-current" />}
              {ui.product}
              {ui.mode && <span className="ml-auto rounded-full bg-[#10a37f]/20 px-2.5 py-0.5 text-[12px] text-[#19c37d]">{ui.mode}</span>}
            </div>
            <div className="flex-1 space-y-3 px-4 py-3 text-[15px] leading-snug">
              {ui.messages.map((m, i) => (
                <p
                  key={i}
                  className={m.me ? "ml-auto w-fit max-w-[80%] rounded-3xl px-4 py-2" : "max-w-[95%]"}
                  style={
                    m.me
                      ? { background: ui.product === "ChatGPT" ? "#303030" : "#e9eef6" }
                      : m.warn
                        ? { background: "#fde7e9", color: "#8a1c1c", borderRadius: 12, padding: "10px 12px", fontWeight: 600 }
                        : undefined
                  }
                >
                  {m.text}
                </p>
              ))}
            </div>
            <div className="mx-3 mb-2 rounded-3xl px-4 py-3 text-[15px]" style={{ background: ui.product === "ChatGPT" ? "#303030" : "#f0f4f9", color: "#8e8e93" }}>
              {ui.input ?? "Ask anything"}
            </div>
          </div>
        </Shell>
      );
    case "consent":
      return (
        <Shell>
          <div className="flex h-full flex-col bg-white px-6 pt-6">
            <div className="flex items-center gap-3">
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#8764b8] text-[20px] font-bold text-white">{ui.product[0]}</span>
              <span className="text-[13px] text-[#616161]">{ui.from}</span>
            </div>
            <p className="mt-5 text-[24px] font-semibold leading-tight">{ui.product} wants to</p>
            <ul className="mt-4 space-y-3">
              {ui.asks.map((a) => (
                <li key={a} className="flex gap-3 text-[16px]">
                  <span className="mt-0.5 text-[#0f6cbd]">✓</span>
                  {a}
                </li>
              ))}
            </ul>
            <p className="mt-5 text-[12px] leading-snug text-[#616161]">This app will keep access until you remove it. Unverified publisher.</p>
            <div className="mt-auto mb-6 grid grid-cols-2 gap-3 text-[16px] font-semibold">
              <span className="rounded-lg border border-[#d1d1d1] py-3 text-center">Cancel</span>
              <span className={`rounded-lg py-3 text-center text-white ${ui.granted ? "bg-[#34c759]" : "bg-[#0f6cbd]"}`}>{ui.granted ? "Granted" : ui.cta}</span>
            </div>
          </div>
        </Shell>
      );
    case "lock":
      return (
        <Shell dark>
          <div className="flex h-full flex-col justify-center px-6 text-center">
            <p className="text-[22px] font-semibold" style={{ color: TONE_FG[ui.tone] }}>
              {ui.title}
            </p>
            {ui.lines.map((l, i) => (
              <p key={i} className="mt-2 text-[16px] text-white/80">
                {l}
              </p>
            ))}
          </div>
        </Shell>
      );
  }
}

function Round({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex flex-col items-center gap-2 text-[14px]">
      <span className="h-[72px] w-[72px] rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}
