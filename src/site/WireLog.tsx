import { useRef } from "react";
import { useInView } from "@/site/motion";
import { Clue } from "@/site/quest/QuestHud";

/**
 * The developers page's hero visual: where the training data goes (the shift, then the API and MCP server, then
 * your PSA, docs and assistant) and a short request log of what that looks like on the wire. Every line shows
 * documented behaviour: read-only GETs, a signed webhook, an MCP tool call, and a key sent in a URL being refused
 * with 400 (that last line is also one of the site's hidden red flags).
 */
const LOG: { s: string; m: string; p: React.ReactNode; t: string; tone?: "bad" | "hook" | "mcp" }[] = [
  { s: "200", m: "GET", p: "/api/v1/clients", t: "38 ms" },
  { s: "200", m: "GET", p: "/api/v1/clients/o_1f0e…/progress", t: "41 ms" },
  { s: "200", m: "POST", p: "hooks.copperline.example · client.overdue", t: "signed", tone: "hook" },
  { s: "400", m: "GET", p: "KEY", t: "refused", tone: "bad" },
  { s: "200", m: "MCP", p: "tools/call overdue_report", t: "read-only", tone: "mcp" },
  { s: "200", m: "GET", p: "/api/v1/usage", t: "52 ms" },
];

const NODES: [string, string][] = [
  ["Night shift", "Decisions and finishes"],
  ["API v1 · MCP", "Read-only keys"],
  ["Your stack", "PSA, docs, assistant"],
];

export function WireLog() {
  const ref = useRef<HTMLDivElement>(null);
  const seen = useInView(ref, { margin: "0px" });
  return (
    <div ref={ref} className={`wire ${seen ? "is-in" : ""}`}>
      <ol className="wire-flow" aria-label="How the data flows">
        {NODES.map(([a, b], i) => (
          <li key={a} style={{ "--i": i } as React.CSSProperties}>
            <span className="wire-node">
              <span className="font-semibold text-site-paper">{a}</span>
              <span className="text-[12.5px] text-site-dim">{b}</span>
            </span>
            {i < NODES.length - 1 ? <span className="wire-link" aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>
      <div className="wire-log" role="group" aria-label="Sample request log">
        <p className="wire-head hud" aria-hidden="true">
          <span>Request log</span>
          <span className="wire-live">Sample</span>
        </p>
        <ul className="font-mono text-[12.5px] sm:text-[13px]">
          {LOG.map((l, i) => (
            <li key={i} className="wire-row" data-tone={l.tone} style={{ "--i": i } as React.CSSProperties}>
              <span className="wire-s">{l.s}</span>
              <span className="wire-m">{l.m}</span>
              <span className="wire-p">
                {l.p === "KEY" ? (
                  <Clue id="urlkey" label="A request with an API key in the URL">
                    /api/v1/clients?api_key=drc_live_9xQ…
                  </Clue>
                ) : (
                  l.p
                )}
              </span>
              <span className="wire-t">{l.t}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
