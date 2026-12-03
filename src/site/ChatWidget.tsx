import { useEffect, useRef, useState } from "react";

type Msg = { role: "user" | "assistant"; content: string };

/** Opening questions, by who's usually asking. */
const STARTERS: { who: string; qs: string[] }[] = [
  { who: "I run an MSP", qs: ["How does reselling work, and what's my margin?", "What's the Founding Partner Pilot?"] },
  { who: "I'm buying for my team", qs: ["What happens in the Monday shift?", "How long does the whole thing take?"] },
  { who: "Compliance and audits", qs: ["Which frameworks does the record map to?", "What's in the evidence pack?"] },
  { who: "Not a gamer?", qs: ["Can people skip the 3D game?"] },
];

/** Follow-ups offered after an answer, picked by what the conversation is about. */
const FOLLOW: { when: RegExp; qs: string[] }[] = [
  { when: /msp|partner|resell|margin|client/i, qs: ["What's the Founding Partner Pilot?", "Can I put my logo on it?", "How do I apply?"] },
  { when: /price|cost|\$|trial|buy|plan/i, qs: ["Is there a free trial?", "How does the founding price work?", "Can we pay by invoice?"] },
  { when: /complian|audit|nist|cmmc|hipaa|cis|evidence|record/i, qs: ["What's in the evidence pack?", "Can I see a sample record?", "Is it a guarantee for an audit?"] },
  { when: /monday|shift|week|game|scene|play/i, qs: ["How long does the whole week take?", "Do the shifts unlock in order?", "What's in the AI shifts?"] },
  { when: /time|long|minute|hour/i, qs: ["Can people skip the 3D game?", "Do the shifts unlock in order?", "What's the monthly reminder?"] },
  { when: /ai|copilot|chatgpt|agent|deepfake/i, qs: ["What's in the AI agents shift?", "Does it cover deepfake calls?", "Which frameworks does the record map to?"] },
  { when: /privacy|data|gdpr|dpa|security/i, qs: ["Where is the data stored?", "Do you sign a DPA?", "What do you store about learners?"] },
];
const DEFAULT_FOLLOW = ["How long does the whole week take?", "How does reselling work, and what's my margin?", "Is there a free trial?"];

function followUps(msgs: Msg[]): string[] {
  const asked = new Set(msgs.filter((m) => m.role === "user").map((m) => m.content.trim().toLowerCase()));
  const recent = msgs.slice(-2).map((m) => m.content).join(" ");
  const pool = [...(FOLLOW.find((f) => f.when.test(recent))?.qs ?? []), ...DEFAULT_FOLLOW];
  return [...new Set(pool)].filter((q) => !asked.has(q.toLowerCase())).slice(0, 3);
}

/** Turns site paths and the contact email in an answer into links. */
function Linked({ text }: { text: string }) {
  const parts = text.split(/(\/(?:pricing|partners|week|coverage|sample-record|privacy|terms|ai-security|evidence)(?:#[a-z-]+)?\b|hello@dryruncyber\.com)/g);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <a key={i} href={p.includes("@") ? `mailto:${p}` : p} className="font-semibold text-site-paper underline decoration-site-violet underline-offset-4 hover:decoration-2">
            {p.includes("@") ? p : `dryruncyber.com${p}`}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

export function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  // On the homepage the floating button would sit on top of the hero game, so it appears once the visitor scrolls past it.
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const on = () => setShown(window.location.pathname !== "/" || window.scrollY > window.innerHeight * (window.innerWidth >= 640 ? 0.6 : 1.1));
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, []);

  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [msgs, busy]);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        launcher.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy) return;
    const next: Msg[] = [...msgs, { role: "user", content: question }];
    setMsgs(next);
    setText("");
    setBusy(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });
      const data = (await res.json()) as { reply?: string; error?: string };
      setMsgs((m) => [...m, { role: "assistant", content: data.reply ?? data.error ?? "Something went wrong. Email hello@dryruncyber.com." }]);
    } catch {
      setMsgs((m) => [...m, { role: "assistant", content: "Couldn't reach the assistant. Check your connection, or email hello@dryruncyber.com." }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        ref={launcher}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="site-chat"
        tabIndex={shown || open ? 0 : -1}
        className={`fixed bottom-5 right-5 z-40 flex items-center gap-2.5 rounded-full border border-site-violet bg-site-ink-2 p-2.5 sm:py-2.5 sm:pl-3 sm:pr-4 text-[15px] font-semibold text-site-paper shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)] hover:bg-[#1f1630] transition-[opacity,transform,background-color] duration-300 ${shown || open ? "opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}
      >
        <img src="/brand/dry-run-cyber-icon-dark-surface.svg" alt="" className="h-7 w-7 rounded-full" />
        <span className={open ? "" : "sr-only sm:not-sr-only"}>{open ? "Close" : "Ask a question"}</span>
      </button>

      {open && (
        <section
          id="site-chat"
          role="dialog"
          aria-label="Ask Dry Run Cyber"
          className="fixed bottom-20 right-3 z-40 flex h-[min(560px,calc(100dvh-7rem))] w-[min(400px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-site-rule bg-site-ink-2 shadow-[0_40px_90px_-30px_rgba(0,0,0,0.9)] sm:right-5"
        >
          <header className="border-b border-site-rule bg-gradient-to-br from-site-violet/25 to-transparent px-5 py-4">
            <div className="flex items-center gap-3">
              <img src="/brand/dry-run-cyber-icon-dark-surface.svg" alt="" className="h-9 w-9 rounded-full" />
              <div>
                <p className="font-bold" style={{ fontStretch: "112%" }}>Ask Dry Run Cyber</p>
                <p className="flex items-center gap-1.5 text-[13px] text-site-mist">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#4ade80]" aria-hidden="true" /> Answers about the game, pricing, partners and compliance
                </p>
              </div>
            </div>
            <p className="mt-2 text-[12px] text-site-dim">An AI assistant, so it can get things wrong. A person answers at hello@dryruncyber.com.</p>
          </header>

          <div ref={list} className="flex-1 space-y-3 overflow-y-auto px-5 py-4 text-[15px] leading-relaxed" aria-live="polite">
            {msgs.length === 0 && (
              <div>
                <p className="text-site-mist">Anything about the game, the week of shifts, how long it takes, the compliance record, or reselling it to your clients.</p>
                <div className="mt-4 space-y-3">
                  {STARTERS.map((g) => (
                    <div key={g.who}>
                      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-site-dim">{g.who}</p>
                      <div className="mt-1.5 flex flex-wrap gap-2">
                        {g.qs.map((q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => ask(q)}
                            className="rounded-full border border-site-rule px-3 py-1.5 text-left text-[13.5px] text-site-paper transition-colors hover:border-site-violet hover:bg-site-violet/10"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) =>
              m.role === "user" ? (
                <p key={i} className="ml-8 rounded-2xl rounded-br-sm bg-site-violet/25 px-3.5 py-2.5 text-site-paper">{m.content}</p>
              ) : (
                <p key={i} className="mr-6 whitespace-pre-wrap text-site-mist">
                  <Linked text={m.content} />
                </p>
              ),
            )}
            {busy && (
              <p className="flex items-center gap-1.5 text-site-dim" aria-label="Writing an answer">
                {[0, 1, 2].map((d) => (
                  <span key={d} className="chat-dot h-1.5 w-1.5 rounded-full bg-site-violet" style={{ animationDelay: `${d * 0.15}s` }} />
                ))}
              </p>
            )}
            {!busy && msgs.length > 0 && msgs[msgs.length - 1]!.role === "assistant" && (
              <div className="flex flex-wrap gap-2 pt-1">
                {followUps(msgs).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => ask(q)}
                    className="rounded-full border border-site-rule px-3 py-1.5 text-left text-[13px] text-site-mist transition-colors hover:border-site-violet hover:text-site-paper"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>

          <form
            className="flex items-end gap-2 border-t border-site-rule p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(text);
            }}
          >
            <label htmlFor="chat-input" className="sr-only">Your question</label>
            <textarea
              id="chat-input"
              ref={input}
              rows={1}
              value={text}
              maxLength={600}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(text);
                }
              }}
              placeholder="Type a question"
              className="max-h-28 min-h-11 flex-1 resize-none rounded-md border border-site-rule bg-site-ink px-3 py-2.5 text-[15px] text-site-paper placeholder:text-site-dim focus:border-site-violet focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !text.trim()}
              className="h-11 rounded-md bg-site-violet px-4 text-[15px] font-semibold text-white transition-colors hover:bg-site-violet-hi disabled:opacity-40"
            >
              Send
            </button>
          </form>
        </section>
      )}
    </>
  );
}
