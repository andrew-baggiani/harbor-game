import { useEffect, useRef, useState, type ReactNode } from "react";
import { CLUES, CLUE_ORDER, clearLast, dismissQuest, findClue, resetQuest, useQuest, type ClueId } from "@/site/quest/quest";

/**
 * A hidden red flag. Renders its children as a quiet button: nothing announces it until someone looks closely
 * (hover or keyboard focus shows a faint dashed ring). Activating it records the find.
 */
export function Clue({
  id,
  label,
  children,
  className = "",
  style,
}: {
  id: ClueId;
  /** What a screen reader hears, phrased as something you'd notice, never as "a clue". */
  label: string;
  children: ReactNode;
  className?: string;
  style?: React.CSSProperties;
}) {
  const { found } = useQuest();
  const got = found.includes(id);
  return (
    <button
      type="button"
      className={`clue ${got ? "is-found" : ""} ${className}`}
      aria-label={got ? `${label} (red flag found)` : label}
      onClick={() => findClue(id)}
      style={style}
    >
      {children}
    </button>
  );
}

/**
 * The quest's only chrome: a small chip, bottom left, that appears once the first red flag is found, a short note
 * each time one is found, and a closing card when all five are. Nothing renders before the first find.
 */
export function QuestHud() {
  const q = useQuest();
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState(false);
  const prevDone = useRef<boolean | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  // The closing card opens the moment the fifth one is found (not on every page load after that).
  useEffect(() => {
    if (prevDone.current === false && q.done) {
      opener.current = document.activeElement as HTMLElement | null;
      setCard(true);
    }
    prevDone.current = q.done;
  }, [q.done]);

  // The note for the latest find clears itself.
  useEffect(() => {
    if (!q.last || card) return;
    const t = window.setTimeout(clearLast, 7000);
    return () => window.clearTimeout(t);
  }, [q.last, q.found.length, card]);

  useEffect(() => {
    if (!card) return;
    cardRef.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [card]);

  function close() {
    setCard(false);
    clearLast();
    opener.current?.focus?.();
  }

  if (q.found.length === 0 || (q.dismissed && !q.last)) return null;
  const n = q.found.length;
  const note = q.last && !card ? CLUES[q.last] : null;

  return (
    <>
      <div className="quest-hud" role="region" aria-label="Red flag hunt">
        <div aria-live="polite" className="quest-note-slot">
          {note ? (
            <div className="quest-note">
              <p className="hud text-[11.5px] tracking-[0.16em] text-[#c4a574]">
                Red flag {CLUE_ORDER.indexOf(q.last!) >= 0 ? `${n} of ${CLUE_ORDER.length}` : ""}
              </p>
              <p className="mt-1 font-semibold text-site-paper">{note.title}</p>
              <p className="mt-1 text-[13.5px] leading-relaxed text-site-mist">{note.note}</p>
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="quest-chip"
          aria-expanded={open}
          aria-controls="quest-list"
          onClick={() => setOpen((o) => !o)}
        >
          <span className="quest-pips" aria-hidden="true">
            {CLUE_ORDER.map((c) => (
              <i key={c} data-on={q.found.includes(c) || undefined} />
            ))}
          </span>
          <span>
            Red flags <span className="tabular-nums">{n}/{CLUE_ORDER.length}</span>
          </span>
        </button>
        {open ? (
          <div id="quest-list" className="quest-list">
            <p className="text-[13.5px] leading-relaxed text-site-mist">
              Five security red flags are hidden around this site. Look closely at the screens, desks and samples.
            </p>
            <ul className="mt-3 space-y-1.5 text-[13.5px]">
              {CLUE_ORDER.map((c) => {
                const got = q.found.includes(c);
                return (
                  <li key={c} className="flex items-start gap-2">
                    <span aria-hidden="true" className={got ? "text-site-mint" : "text-site-dim"}>
                      {got ? "✓" : "·"}
                    </span>
                    <span className={got ? "text-site-paper" : "text-site-dim"}>
                      {got ? CLUES[c].title : "Not found yet"}
                      <span className="block text-[12.5px] text-site-dim">{CLUES[c].where}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 flex gap-3 text-[13px]">
              <button type="button" className="text-site-mist underline underline-offset-4 hover:text-site-paper" onClick={resetQuest}>
                Start over
              </button>
              <button
                type="button"
                className="text-site-mist underline underline-offset-4 hover:text-site-paper"
                onClick={() => {
                  setOpen(false);
                  dismissQuest();
                }}
              >
                Hide
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {card ? (
        <div className="quest-scrim" onClick={(e) => e.target === e.currentTarget && close()}>
          <div
            ref={cardRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="quest-done-title"
            className="quest-card"
          >
            <p className="hud text-[12px] tracking-[0.2em] text-[#c4a574]">5 of 5 red flags</p>
            <h2 id="quest-done-title" className="display mt-3 text-[30px] leading-[0.95] sm:text-[38px]">
              You'd pass the night shift.
            </h2>
            <p className="mt-3 text-[15.5px] leading-relaxed text-site-mist">
              A lookalike domain, a badge, a sticky note, a QR sticker and a key in a URL. Your team meets their cousins
              on floor 14, with someone waiting on them and the clock running.
            </p>
            <div className="mt-6 grid gap-2.5 sm:flex sm:flex-wrap">
              <a href="/#night" onClick={close} className="quest-cta quest-cta-primary">
                Walk through Monday
              </a>
              <a href="/pricing#trial" onClick={close} className="quest-cta">
                Start a free trial
              </a>
            </div>
            <button type="button" onClick={close} className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-lg text-site-mist hover:bg-white/[0.06]" aria-label="Close">
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
