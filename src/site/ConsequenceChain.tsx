import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CountUp, prefersReducedMotion, useInView } from "@/site/motion";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** "Mistakes come back" as a chain you can pull: pick something you did, and a fuse burns from it, the delay
 *  counts, and what it caused lands at the other end. Big screens get the list and one chain beside it; phones get
 *  the chain right under the choice. Reduced motion: the chain is simply there. */

export type Consequence = { now: string; gap: string; later: string };

export function ConsequenceChain({ items }: { items: readonly Consequence[] }) {
  const uid = useId();
  const [i, setI] = useState(0);
  const [armed, setArmed] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { margin: "0px 0px -30% 0px" });
  useIsoLayoutEffect(() => {
    if (!prefersReducedMotion()) setArmed(true);
  }, []);

  return (
    <div ref={ref} className="chain grid gap-8 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] lg:gap-14">
      <ol className="chain-list" aria-label="Things you might do">
        {items.map((r, k) => (
          <li key={r.now}>
            <button
              type="button"
              aria-expanded={k === i}
              aria-controls={`${uid}-c`}
              onClick={() => setI(k)}
              className="chain-pick"
              data-on={k === i}
            >
              <span className="chain-pick-n hud" aria-hidden="true">
                {String(k + 1).padStart(2, "0")}
              </span>
              <span className="min-w-0">{r.now}</span>
              <span className="chain-pick-gap hud" aria-hidden="true">
                {r.gap}
              </span>
            </button>
            {k === i ? (
              <div className="lg:hidden">
                <Chain key={`m${k}`} r={r} go={armed && seen} armed={armed} />
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      <div id={`${uid}-c`} className="hidden lg:block" aria-live="polite">
        <div className="lg:sticky lg:top-28">
          <Chain key={`d${i}`} r={items[i]!} go={armed && seen} armed={armed} />
        </div>
      </div>
    </div>
  );
}

function Chain({ r, go, armed }: { r: Consequence; go: boolean; armed: boolean }) {
  const [landed, setLanded] = useState(false);
  const secs = /^(\d+) seconds later$/i.exec(r.gap);
  useEffect(() => {
    if (!go) return;
    const t = window.setTimeout(() => setLanded(true), 1250);
    return () => window.clearTimeout(t);
  }, [go]);
  const state = !armed ? "still" : landed ? "landed" : go ? "burning" : "idle";
  return (
    <figure className="chain-fig" data-state={state}>
      <div className="chain-node chain-now">
        <span className="chain-k hud">What you did</span>
        <p className="mt-2 text-[17px] font-semibold leading-snug text-site-paper sm:text-lg">
          {r.now}
        </p>
      </div>
      <div className="chain-fuse" aria-hidden="true">
        <span className="chain-wick">
          <span className="chain-burn" />
          <span className="chain-spark" />
        </span>
      </div>
      <p className="chain-gap display uppercase text-site-alarm">
        {secs && armed && go ? (
          <>
            <CountUp to={Number(secs[1])} ms={1150} />
            {"\u00a0"}seconds later
          </>
        ) : (
          r.gap
        )}
      </p>
      <div className="chain-fuse chain-fuse-2" aria-hidden="true">
        <span className="chain-wick">
          <span className="chain-burn" />
        </span>
      </div>
      <div className="chain-node chain-later">
        <span className="chain-k hud">What comes back</span>
        <p className="mt-2 text-[17px] leading-relaxed text-site-paper/90">{r.later}</p>
      </div>
    </figure>
  );
}

