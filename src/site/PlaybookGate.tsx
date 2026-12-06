import { useEffect, useState, type ReactNode } from "react";
import { loadPlaybook } from "@/game/playbook";

/** Holds a shift back until the learner's playbook (src/game/playbook.ts) is in, at most a couple of seconds, so the
 *  world's props are drawn once with the final text. */
export function PlaybookGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    void loadPlaybook().then(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);
  return ready ? <>{children}</> : <div className="h-dvh w-full bg-[#07090e]" aria-busy="true" />;
}
