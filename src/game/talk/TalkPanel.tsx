import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { sayLine } from "@/game/audio";
import { Closeup, hasCloseup } from "@/game/talk/closeups";
import { Dialogue, type TalkContent, type TalkResult } from "@/game/talk/dialogue";
import { runOrder } from "@/game/runOrder";

// In-world conversation bar: the scene stays visible, the current line and your
// options sit at the bottom. 👁 options inspect, gold-edged options do something and stay done.

const GOLD = "#c4a574";

export function TalkPanel({ content, onDone }: { content: TalkContent; onDone: (r: TalkResult) => void }) {
  const d = useMemo(() => new Dialogue(content), [content]);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const spoken = useRef(content.start);
  // A 👁 option with a picture: show the picture first, the written note once you're done looking.
  const [looking, setLooking] = useState<{ id: string; label: string; text: string } | null>(null);

  // Voice each new node (the start node is voiced by the beat's own v1 clip).
  useEffect(() => {
    if (!content.voice || d.node === spoken.current) return;
    spoken.current = d.node;
    const n = content.nodes[d.node];
    sayLine(`${content.voice}-${d.node}`, n.say, n.kind ?? content.speaker.kind ?? "narrator", n.who ?? content.speaker.who, "dialog");
  });

  const allNotes = d.lines.filter((l) => l.who === "look" || l.who === "act");
  const notes = looking ? allNotes.slice(0, -1) : allNotes;
  const lastYou = [...d.lines].reverse().find((l) => l.who === "you");
  const last = d.last;
  const who = last.by ?? content.speaker.who;
  const quoted = !content.narration || !!last.by;
  // Looks and small actions keep their place; the decisions themselves are shuffled for this run.
  const raw = d.options();
  const fixed = raw.filter((o) => o.kind === "look" || o.kind === "act");
  const opts = [...fixed, ...runOrder(raw.filter((o) => o.kind !== "look" && o.kind !== "act"), (o) => o.id)];
  // One thing to say isn't a choice: show it as the line that carries the conversation on (Space, Enter or a click).
  const only = !d.ended && opts.length === 1 && opts[0].kind !== "look" ? opts[0] : null;

  const pick = (o: (typeof opts)[number]) => {
    d.pick(o.id);
    if (o.kind === "look" && hasCloseup(content.id, o.id)) {
      const text = content.choices[o.id]?.look ?? "";
      setLooking({ id: o.id, label: o.label, text });
    }
    rerender();
    // The beat's own voiced debrief explains what happened, so no summary card here.
    if (d.ended) window.setTimeout(() => onDone(d.result()), 700);
  };
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const onlyId = only?.id ?? null;
  useEffect(() => {
    if (!onlyId || looking) return;
    const key = (e: KeyboardEvent) => {
      if (e.repeat || (e.code !== "Space" && e.code !== "Enter" && e.code !== "NumpadEnter")) return;
      const o = pickRef.current;
      e.preventDefault();
      e.stopImmediatePropagation();
      const opt = d.options().find((x) => x.id === onlyId);
      if (opt) o(opt);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [onlyId, looking, d]);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center p-3 text-[#f4f0e6] md:p-6"
      onKeyDownCapture={(e) => e.stopPropagation()}
      onKeyUpCapture={(e) => e.stopPropagation()}
    >
      <div className="drc-rise pointer-events-auto max-h-[78dvh] w-full max-w-2xl overflow-y-auto border border-white/10 bg-[#0c0d0f]/92 shadow-2xl backdrop-blur">
        <div className="h-px bg-gradient-to-r from-transparent via-[#c4a574]/70 to-transparent" />
        <div className="p-5 md:p-6">
        <p className="font-game text-[11px] tracking-[0.24em] uppercase" style={{ color: GOLD }}>
          {who} {!last.by && <span className="ml-1 tracking-[0.14em] text-[#a8a59c] normal-case">{content.speaker.role}</span>}
        </p>
        {lastYou && <p className="mt-3 text-sm text-[#a8a59c]">You: “{lastYou.text}”</p>}
        <p className="mt-2 font-display text-xl leading-snug md:text-2xl">{quoted ? `“${last.text}”` : last.text}</p>

        {notes.length > 0 && (
          <ul className="mt-3 space-y-1 border-l-2 pl-3 text-sm" style={{ borderColor: GOLD }}>
            {notes.map((l, i) => (
              <li key={i} className={l.who === "act" ? "text-[#e9dcc0]" : "text-[#d9d4c7]"}>
                {l.who === "act" ? `✓ ${l.text}` : l.text}
              </li>
            ))}
          </ul>
        )}

        {only ? (
          <button
            type="button"
            onClick={() => pick(only)}
            className="mt-4 flex min-h-11 w-full items-center gap-3 border-t border-white/10 pt-3 text-left text-sm text-[#d9d4c7] hover:text-[#f4f0e6]"
          >
            <span className="hidden h-7 min-w-14 items-center justify-center rounded-md border border-white/25 border-b-[3px] border-b-white/35 bg-white/[0.07] px-2 font-game text-xs font-semibold tracking-wide text-[#f4f0e6] md:inline-flex">SPACE</span>
            <span className="italic">“{only.label}”</span>
            <span className="ml-auto font-game text-[11px] tracking-[0.2em]" style={{ color: GOLD }}>
              CONTINUE ▸
            </span>
          </button>
        ) : !d.ended ? (
          <div className="mt-4 grid gap-2 md:grid-cols-2">
            {opts.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => pick(o)}
                className={`min-h-11 px-3 py-2 text-left text-sm transition-colors ${
                  o.kind === "look"
                    ? "border border-dashed border-white/25 text-[#d9d4c7] hover:border-white/45 hover:text-[#f4f0e6]"
                    : o.kind === "act"
                      ? "border border-[#c4a574]/50 hover:border-[#c4a574] hover:bg-[#c4a574]/10"
                      : "border border-white/20 hover:border-[#c4a574]/70 hover:bg-white/5"
                }`}
              >
                {o.kind === "look" ? `👁 ${o.label}` : o.label}
              </button>
            ))}
          </div>
        ) : null}
        </div>
      </div>
      {looking && <Closeup scenario={content.id} choice={looking.id} label={looking.label} alt={looking.text} onClose={() => setLooking(null)} />}
    </div>
  );
}
