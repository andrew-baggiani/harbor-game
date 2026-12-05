import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { FitType } from "@/site/FitType";
import { SiteFooter, SiteNav, SkipLink } from "@/site/SiteChrome";
import { Arrow, Check, Copy, Pill, ToastHost, btn } from "@/portal/ui";
import { ClosingBand } from "@/site/ClosingBand";
import { WireLog } from "@/site/WireLog";
import { copyText } from "@/site/guide/kit";
import { EVENT_TYPES, RATE_LIMIT, RETRY_MINUTES } from "@/server/api/core";
import { TOOLS as MCP_TOOLS } from "@/server/mcp/tools";
import { MODERN_VERSIONS, LEGACY_VERSIONS } from "@/server/mcp/protocol";

export const Route = createFileRoute("/developers")({
  head: () => ({
    meta: [
      { title: "Developers: REST API and webhooks · Dry Run Cyber" },
      {
        name: "description",
        content:
          "The Dry Run Cyber REST API and signed webhooks: read client training status, people, progress, evidence packs and billable learner counts from your PSA, documentation tool, scripts or AI assistant (MCP).",
      },
      { name: "theme-color", content: "#101319" },
    ],
    links: [{ rel: "icon", href: "/favicon.ico", sizes: "any" }],
  }),
  component: () => (
    <ToastHost>
      <Developers />
    </ToastHost>
  ),
});

const BASE = "https://dryruncyber.com/api/v1";
const KEY = "drc_live_4fT…";

/* ------------------------------------------------------------------ building blocks */

function Code({ children, lang = "bash", label }: { children: string; lang?: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const [all, setAll] = useState(false);
  // Long samples fold on phones (CSS only applies the fold below sm), with a button to open them.
  const long = children.split("\n").length > 14;
  return (
    <div className={`code-block group relative mt-3 overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0b0d12] ${long && !all ? "is-folded" : ""}`}>
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-2 text-[12px] text-site-dim">
        <span className="hud tracking-[0.12em]">{label ?? lang}</span>
        <button
          type="button"
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 font-semibold text-site-mist transition hover:bg-white/[0.06] hover:text-site-paper"
          onClick={async () => {
            setCopied(await copyText(children));
            window.setTimeout(() => setCopied(false), 1600);
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre className="overflow-x-auto px-4 py-3.5 text-[13px] leading-relaxed text-site-paper">
        <code className="font-mono">{children}</code>
      </pre>
      {long ? (
        <button type="button" className="code-more" aria-expanded={all} onClick={() => setAll((a) => !a)}>
          {all ? "Show less" : `Show all ${children.split("\n").length} lines`}
        </button>
      ) : null}
    </div>
  );
}

function Section({ id, title, kicker, children }: { id: string; title: string; kicker?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-h`} className="scroll-mt-24 border-t border-site-rule py-12 first:border-t-0 first:pt-0">
      {kicker ? <p className="hud text-[12px] tracking-[0.14em] text-site-violet-hi">{kicker}</p> : null}
      <h2 id={`${id}-h`} className="mt-1 text-[28px] font-bold leading-tight tracking-tight sm:text-[32px]">
        {title}
      </h2>
      <div className="prose-dev mt-4 space-y-4 text-[16px] leading-relaxed text-site-mist">{children}</div>
    </section>
  );
}

const C = ({ children }: { children: ReactNode }) => <code className="rounded-md bg-white/[0.06] px-1.5 py-0.5 font-mono text-[13.5px] text-site-paper">{children}</code>;

function Method({ m }: { m: string }) {
  const tone = m === "GET" ? "bg-site-mint/10 text-site-mint ring-site-mint/25" : "bg-[#ffb547]/10 text-[#ffc56b] ring-[#ffb547]/25";
  return <span className={`inline-flex rounded-md px-2 py-0.5 font-mono text-[12.5px] font-bold ring-1 ring-inset ${tone}`}>{m}</span>;
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-2xl border border-white/[0.08]">
      <table className="w-full min-w-[520px] text-left text-[14.5px]">
        <thead className="bg-white/[0.03] text-[13px] text-site-dim">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-4 py-2.5 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/[0.06]">
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className="px-4 py-2.5 align-top">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ endpoint reference */

type Endpoint = { id: string; method: "GET"; path: string; title: string; about: ReactNode; params?: [string, string][]; curl: string; response: string };

const ENDPOINTS: Endpoint[] = [
  {
    id: "me",
    method: "GET",
    path: "/me",
    title: "Who this key belongs to",
    about: "The key's name, scopes and owner: an MSP (type partner, covering all its clients) or one organization. A good first call to check a key works.",
    curl: `curl ${BASE}/me \\
  -H "Authorization: Bearer $DRC_API_KEY"`,
    response: `{
  "object": "api_key",
  "id": "key_9c1e2a7b40d3f8e6a1b2c3d4",
  "name": "ConnectWise billing sync",
  "key": "drc_live_…Qm7x",
  "scopes": ["read"],
  "hide_names": false,
  "created_at": "2026-12-01T15:04:11.000Z",
  "owner": { "type": "partner", "id": "p_2b8f0c9d1e4a7b3c5d6e7f80", "name": "Copperline Networks" },
  "api_version": "2026-12-01"
}`,
  },
  {
    id: "clients",
    method: "GET",
    path: "/clients",
    title: "List clients",
    about: (
      <>
        Every client organization this key can see, with active learners, completion against the client's own training program, its due date and a status. An organization key sees only its own organization.{" "}
        <C>status</C> is one of <C>no_learners</C>, <C>not_started</C>, <C>in_progress</C>, <C>due_soon</C> (within three days), <C>overdue</C> or <C>complete</C>, the same as the partner dashboard.
      </>
    ),
    params: [
      ["limit", "1 to 100, default 50."],
      ["cursor", "next_cursor from the previous page."],
    ],
    curl: `curl "${BASE}/clients?limit=2" \\
  -H "Authorization: Bearer $DRC_API_KEY"`,
    response: `{
  "object": "list",
  "data": [
    {
      "id": "o_1f0e3d2c4b5a69788796a5b4",
      "object": "client",
      "name": "Kittredge Freight",
      "domain": "kittredge-freight.example",
      "created_at": "2026-10-02T14:11:09.000Z",
      "active_learners": 42,
      "learners": { "total": 42, "completed": 30, "in_progress": 9, "not_started": 3 },
      "completion_percent": 71,
      "status": "overdue",
      "due_at": "2026-11-28T14:20:00.000Z",
      "last_activity_at": "2026-12-04T21:47:33.000Z",
      "program": {
        "shifts": [{ "id": "monday", "name": "Monday" }, { "id": "tuesday", "name": "Tuesday" }],
        "pace": "sprint",
        "window_days": 28,
        "fixed_due_at": null
      }
    },
    {
      "id": "o_5c6d7e8f90a1b2c3d4e5f607",
      "object": "client",
      "name": "Pinecrest Credit Union",
      "…": "…"
    }
  ],
  "has_more": true,
  "next_cursor": "b181YzZkN2U4ZjkwYTFiMmMzZDRlNWY2MDc"
}`,
  },
  {
    id: "client",
    method: "GET",
    path: "/clients/{id}",
    title: "One client",
    about: "The same object as in the list. A client that belongs to someone else answers 404, exactly like one that doesn't exist.",
    curl: `curl ${BASE}/clients/o_1f0e3d2c4b5a69788796a5b4 \\
  -H "Authorization: Bearer $DRC_API_KEY"`,
    response: `{ "id": "o_1f0e3d2c4b5a69788796a5b4", "object": "client", "name": "Kittredge Freight", "…": "…" }`,
  },
  {
    id: "people",
    method: "GET",
    path: "/clients/{id}/people",
    title: "People at a client",
    about: (
      <>
        Each learner with their status in every shift (required ones first, then optional extras they took), when their schedule started, last activity and score (best Monday run, as in the portal). Ordered by id.
      </>
    ),
    params: [
      ["status", "Optional: complete, in_progress or not_started."],
      ["limit, cursor", "As above."],
    ],
    curl: `curl "${BASE}/clients/o_1f0e3d2c4b5a69788796a5b4/people?status=in_progress" \\
  -H "Authorization: Bearer $DRC_API_KEY"`,
    response: `{
  "object": "list",
  "data": [
    {
      "id": "u_0a1b2c3d4e5f60718293a4b5",
      "object": "person",
      "email": "dana.ruiz@kittredge-freight.example",
      "name": "Dana R.",
      "status": "in_progress",
      "enrolled_at": "2026-10-03T09:00:12.000Z",
      "last_activity_at": "2026-12-04T21:47:33.000Z",
      "score": 850,
      "shifts": [
        { "id": "monday", "name": "Monday", "required": true, "status": "complete" },
        { "id": "tuesday", "name": "Tuesday", "required": true, "status": "in_progress" }
      ],
      "tracks": ["track-finance"]
    }
  ],
  "has_more": false,
  "next_cursor": null,
  "client_id": "o_1f0e3d2c4b5a69788796a5b4"
}`,
  },
  {
    id: "progress",
    method: "GET",
    path: "/clients/{id}/progress",
    title: "Progress per shift",
    about: "How many learners finished, are part way through or haven't started each shift in the client's program.",
    curl: `curl ${BASE}/clients/o_1f0e3d2c4b5a69788796a5b4/progress \\
  -H "Authorization: Bearer $DRC_API_KEY"`,
    response: `{
  "client_id": "o_1f0e3d2c4b5a69788796a5b4",
  "object": "progress",
  "learners": 42,
  "completed": 30,
  "shifts": [
    { "id": "monday", "name": "Monday", "required": true, "completed": 40, "in_progress": 1, "not_started": 1, "completion_percent": 95 },
    { "id": "tuesday", "name": "Tuesday", "required": true, "completed": 31, "in_progress": 6, "not_started": 5, "completion_percent": 74 }
  ],
  "pace": "sprint",
  "as_of": "2026-12-05T16:00:00.000Z"
}`,
  },
  {
    id: "evidence",
    method: "GET",
    path: "/clients/{id}/evidence",
    title: "Evidence pack and decision log",
    about: (
      <>
        Totals and links for the client's evidence pack (who trained, what they decided, which controls that covers) and the raw decision log. Both links use the same key: <C>GET …/evidence/pack</C> returns the full pack as JSON and{" "}
        <C>GET …/evidence/decisions.csv</C> returns one row per decision. The portal_url is the printable page for a signed-in admin.
      </>
    ),
    curl: `curl ${BASE}/clients/o_1f0e3d2c4b5a69788796a5b4/evidence \\
  -H "Authorization: Bearer $DRC_API_KEY"

# The decision log, as a file
curl -o kittredge-decisions.csv \\
  ${BASE}/clients/o_1f0e3d2c4b5a69788796a5b4/evidence/decisions.csv \\
  -H "Authorization: Bearer $DRC_API_KEY"`,
    response: `{
  "object": "evidence",
  "client_id": "o_1f0e3d2c4b5a69788796a5b4",
  "generated_at": "2026-12-05T16:00:00.000Z",
  "period": { "from": "2026-10-03T09:14:40.000Z", "to": "2026-12-04T21:47:33.000Z" },
  "totals": { "people": 42, "trained": 41, "decisions": 1890, "correct": 1611, "shifts_completed": 187 },
  "frameworks": ["CIS_v8.1", "CMMC_L2", "HIPAA", "NIST_800-171r2", "NIST_800-53r5"],
  "evidence_pack": {
    "format": "json",
    "url": "/api/v1/clients/o_1f0e3d2c4b5a69788796a5b4/evidence/pack",
    "portal_url": "https://dryruncyber.com/evidence?org=o_1f0e3d2c4b5a69788796a5b4",
    "note": "The portal page needs a signed-in admin; print it to PDF from there."
  },
  "decision_log": { "format": "csv", "url": "/api/v1/clients/o_1f0e3d2c4b5a69788796a5b4/evidence/decisions.csv", "rows": 2077 }
}`,
  },
  {
    id: "usage",
    method: "GET",
    path: "/usage",
    title: "Usage for billing",
    about: (
      <>
        Active learners per client right now, with the date it was measured. <C>active_learners</C> counts everyone enrolled as a learner (what seats are measured by); <C>started_learners</C> is how many of them have recorded a decision. This is what
        PSA billing sync reads: write <C>active_learners</C> to the client's agreement addition as of <C>as_of_date</C>.
      </>
    ),
    params: [["limit, cursor", "As above. totals covers every client, not just this page."]],
    curl: `curl ${BASE}/usage \\
  -H "Authorization: Bearer $DRC_API_KEY"`,
    response: `{
  "object": "list",
  "data": [
    { "id": "o_1f0e3d2c4b5a69788796a5b4", "object": "client_usage", "client_id": "o_1f0e3d2c4b5a69788796a5b4", "name": "Kittredge Freight", "active_learners": 42, "started_learners": 41 },
    { "id": "o_5c6d7e8f90a1b2c3d4e5f607", "object": "client_usage", "client_id": "o_5c6d7e8f90a1b2c3d4e5f607", "name": "Pinecrest Credit Union", "active_learners": 118, "started_learners": 97 },
    { "id": "o_9e8d7c6b5a4f3e2d1c0b9a87", "object": "client_usage", "client_id": "o_9e8d7c6b5a4f3e2d1c0b9a87", "name": "Summit Orthopedics", "active_learners": 63, "started_learners": 63 }
  ],
  "has_more": false,
  "next_cursor": null,
  "as_of": "2026-12-05T16:00:00.000Z",
  "as_of_date": "2026-12-05",
  "totals": { "clients": 3, "active_learners": 223 },
  "counting": "active_learners is everyone enrolled as a learner right now (what seats are measured by). started_learners have recorded at least one decision."
}`,
  },
  {
    id: "webhooks-list",
    method: "GET",
    path: "/webhooks",
    title: "Webhook endpoints",
    about: (
      <>
        The endpoints registered for this key's owner and how their last delivery went. Secrets are never returned. Endpoints are created, paused, tested and deleted in the portal (API & webhooks) for now; <C>POST</C> and <C>DELETE</C> here answer
        403 until keys with the <C>webhooks:write</C> scope exist.
      </>
    ),
    curl: `curl ${BASE}/webhooks \\
  -H "Authorization: Bearer $DRC_API_KEY"`,
    response: `{
  "object": "list",
  "data": [
    {
      "id": "wh_3e4f5a6b7c8d9e0f1a2b3c4d",
      "object": "webhook_endpoint",
      "url": "https://hooks.copperline.example/dryrun",
      "events": ["learner.enrolled", "learner.removed", "client.overdue"],
      "active": true,
      "secret": "whsec_…8kQz",
      "created_at": "2026-12-01T15:10:42.000Z",
      "last_delivery": { "id": "dlv_7a8b9c0d1e2f3a4b5c6d7e8f", "type": "learner.enrolled", "status": "delivered", "http_status": 200, "at": "2026-12-05T13:02:10.000Z" },
      "consecutive_failures": 0
    }
  ],
  "has_more": false,
  "next_cursor": null
}`,
  },
];

/* ------------------------------------------------------------------ webhook payloads */

const EVENTS: { type: string; when: string; data: string }[] = [
  {
    type: "learner.enrolled",
    when: "Someone is added to a client (invites, CSV and directory imports). Billing counts go up.",
    data: `{ "client": { "id": "o_5c6d…", "name": "Pinecrest Credit Union" }, "learner": { "id": "u_7f6e…", "email": "sam.okafor@pinecrest-cu.example" }, "enrolled_at": "…", "active_learners": 119 }`,
  },
  {
    type: "learner.removed",
    when: "Someone is taken off a client. Billing counts go down.",
    data: `{ "client": { "id": "o_5c6d…", "name": "Pinecrest Credit Union" }, "learner": { "id": "u_7f6e…", "email": "sam.okafor@pinecrest-cu.example" }, "removed_at": "…", "active_learners": 118 }`,
  },
  {
    type: "learner.shift_completed",
    when: "A learner finishes a shift (the 3D game or the click-through course).",
    data: `{ "client": { "id": "o_9e8d…", "name": "Summit Orthopedics" }, "learner": { "id": "u_2c3d…", "email": "priya.nair@summit-ortho.example", "name": "Priya N." }, "shift": { "id": "wednesday", "name": "Wednesday", "required": true }, "completed_at": "…", "client_completion_percent": 84 }`,
  },
  {
    type: "client.overdue",
    when: "A client passed its program's due date with people unfinished. Once per due date. Good for opening a ticket.",
    data: `{ "client": { "id": "o_1f0e…", "name": "Kittredge Freight" }, "due_at": "2026-11-28T14:20:00.000Z", "learners": { "total": 42, "completed": 30, "in_progress": 9, "not_started": 3 }, "completion_percent": 71, "unfinished": 12, "overdue_learners": [{ "email": "lee.hart@kittredge-freight.example", "name": null, "behind_on": "Tuesday" }], "detected_at": "…" }`,
  },
  {
    type: "client.completed",
    when: "Everyone at a client finished every required shift. Fires again if new people join and finish.",
    data: `{ "client": { "id": "o_9e8d…", "name": "Summit Orthopedics" }, "learners": 63, "completed_at": "…", "program": { "shifts": [ … ], "pace": "monthly", "window_days": 28, "fixed_due_at": null } }`,
  },
  {
    type: "evidence.ready",
    when: "A client's evidence pack has something new: the client just completed, or the monthly report ran (1st of the month).",
    data: `{ "client": { "id": "o_9e8d…", "name": "Summit Orthopedics" }, "reason": "client_completed", "generated_at": "…", "evidence_pack": { "api": "/api/v1/clients/o_9e8d…/evidence/pack", "portal": "https://dryruncyber.com/evidence?org=o_9e8d…" }, "decision_log": { "api": "/api/v1/clients/o_9e8d…/evidence/decisions.csv" } }`,
  },
];

const NODE_VERIFY = `import crypto from "node:crypto";
import express from "express";

// Returns true when the X-DRC-Signature header matches the raw body and is recent.
export function verifyDrcSignature(rawBody, header, secret, toleranceSeconds = 300) {
  let t = null;
  const sigs = [];
  for (const part of (header ?? "").split(",")) {
    const [k, v] = part.trim().split("=", 2);
    if (k === "t" && /^\\d+$/.test(v)) t = Number(v);
    if (k === "v1") sigs.push(v);
  }
  if (t === null || sigs.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSeconds) return false; // replayed or clock skew
  const expected = crypto.createHmac("sha256", secret).update(\`\${t}.\${rawBody}\`).digest("hex");
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

const app = express();
// Verify against the raw bytes, before any JSON parsing.
app.post("/dryrun", express.raw({ type: "application/json" }), (req, res) => {
  const body = req.body.toString("utf8");
  if (!verifyDrcSignature(body, req.get("X-DRC-Signature"), process.env.DRC_WEBHOOK_SECRET)) return res.sendStatus(400);
  const event = JSON.parse(body);
  // Deduplicate on event.id: a retry sends the same id again.
  res.sendStatus(200); // answer fast, do the work afterwards
  queueWork(event);
});`;

const PY_VERIFY = `import hashlib, hmac, json, os, time
from flask import Flask, abort, request

def verify_drc_signature(raw_body: bytes, header: str, secret: str, tolerance: int = 300) -> bool:
    """True when the X-DRC-Signature header matches the raw body and is recent."""
    t, sigs = None, []
    for part in (header or "").split(","):
        k, _, v = part.strip().partition("=")
        if k == "t" and v.isdigit():
            t = int(v)
        elif k == "v1":
            sigs.append(v)
    if t is None or not sigs or abs(time.time() - t) > tolerance:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return any(hmac.compare_digest(expected, s) for s in sigs)

app = Flask(__name__)

@app.post("/dryrun")
def dryrun():
    raw = request.get_data()  # the exact bytes we signed
    if not verify_drc_signature(raw, request.headers.get("X-DRC-Signature"), os.environ["DRC_WEBHOOK_SECRET"]):
        abort(400)
    event = json.loads(raw)
    # Deduplicate on event["id"]; answer 2xx within 10 seconds.
    return "", 200`;


/* ------------------------------------------------------------------ MCP (AI assistants) */

const MCP_URL = "https://dryruncyber.com/mcp";

const MCP_CLAUDE_CODE = `claude mcp add --transport http dryruncyber ${MCP_URL}
# then, in Claude Code, run /mcp and choose Authenticate: your browser opens our sign-in

# or, with an API key instead of signing in:
claude mcp add --transport http dryruncyber ${MCP_URL} \\
  --header "Authorization: Bearer $DRC_API_KEY"`;

const MCP_DESKTOP = `{
  "mcpServers": {
    "dryruncyber": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "${MCP_URL}", "--header", "Authorization:\${DRC_AUTH}"],
      "env": { "DRC_AUTH": "Bearer ${KEY}" }
    }
  }
}`;

const MCP_VSCODE = `{
  "inputs": [{ "id": "drc-key", "type": "promptString", "description": "Dry Run Cyber API key", "password": true }],
  "servers": {
    "dryruncyber": {
      "type": "http",
      "url": "${MCP_URL}",
      "headers": { "Authorization": "Bearer \${input:drc-key}" }
    }
  }
}`;

const XAI_PY = `import os

from xai_sdk import Client
from xai_sdk.chat import user
from xai_sdk.tools import mcp

client = Client(api_key=os.environ["XAI_API_KEY"])
chat = client.chat.create(
    model="grok-4.7",
    tools=[
        mcp(
            server_url="${MCP_URL}",
            server_label="dryruncyber",
            authorization=os.environ["DRC_API_KEY"],  # drc_live_..., sent as the Authorization header
            allowed_tool_names=["list_clients", "overdue_report", "training_risk"],
        )
    ],
)
chat.append(user("Which clients are overdue, and what are they getting wrong?"))
print(chat.sample().content)`;

const XAI_CURL = `curl https://api.x.ai/v1/responses \\
  -H "Authorization: Bearer $XAI_API_KEY" -H "Content-Type: application/json" \\
  -d '{
    "model": "grok-4.7",
    "input": [{ "role": "user", "content": "Which clients are overdue?" }],
    "tools": [{
      "type": "mcp",
      "server_url": "${MCP_URL}",
      "server_label": "dryruncyber",
      "authorization": "'"$DRC_API_KEY"'",
      "allowed_tools": ["list_clients", "overdue_report"]
    }]
  }'`;

const MCP_OPENAI = `{
  "type": "mcp",
  "server_label": "dryruncyber",
  "server_url": "${MCP_URL}",
  "authorization": "${KEY}",
  "require_approval": "never"
}`;

const MCP_CURL = `curl ${MCP_URL} \\
  -H "Authorization: Bearer $DRC_API_KEY" \\
  -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \\
  -H "MCP-Protocol-Version: 2026-07-28" -H "Mcp-Method: tools/call" -H "Mcp-Name: list_clients" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_clients","arguments":{"status":["overdue"]},
       "_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'`;

const MCP_QUESTIONS = [
  "Which clients are under 80% and who's overdue?",
  "Pull the evidence summary for Pinecrest Credit Union.",
  "Who at Kittredge Freight approved a sign-in they didn't make?",
  "Draft a Teams message with this week's overdue report.",
  "Which topics are my clients getting wrong most, and which controls does that touch?",
  "How many active learners should I bill Summit Orthopedics for this month?",
];

const OAUTH_ENDPOINTS: [string, string][] = [
  ["/.well-known/oauth-protected-resource/mcp", "Protected Resource Metadata (RFC 9728) for /mcp; also at /.well-known/oauth-protected-resource"],
  ["/.well-known/oauth-authorization-server", "Authorization Server Metadata (RFC 8414). The issuer is https://dryruncyber.com"],
  ["/oauth/register", "Dynamic Client Registration (RFC 7591): public or confidential clients"],
  ["/oauth/authorize", "Authorization code with PKCE (S256 only) and resource indicators (RFC 8707); returns iss (RFC 9207)"],
  ["/oauth/token", "authorization_code and refresh_token grants (form-encoded)"],
  ["/oauth/revoke", "Token revocation (RFC 7009)"],
];

const TOC: [string, string][] = [
  ["quickstart", "Quick start"],
  ["auth", "Authentication"],
  ["conventions", "Pagination and errors"],
  ["limits", "Rate limits"],
  ["endpoints", "Endpoints"],
  ["webhooks", "Webhooks"],
  ["verify", "Verifying signatures"],
  ["mcp", "Connect your AI assistant"],
  ["versioning", "Versions and changes"],
  ["next", "Integrations and next"],
];

/** What asking looks like: one question, the read-only tool the assistant calls, and its answer, on the same sample
 *  clients as the partner portal preview. */
function AskMock() {
  return (
    <figure className="ask-mock" aria-label="Sample conversation with an AI assistant, using sample data">
      <p className="ask-q">{MCP_QUESTIONS[0]}</p>
      <p className="ask-tool">
        <span className="ask-dot" aria-hidden="true" />
        dryruncyber · <span className="font-mono">overdue_report</span> · read-only
      </p>
      <div className="ask-a">
        <p>Three clients are under 80%:</p>
        <ul>
          <li><span>Pinecrest Credit Union</span><b>69%</b></li>
          <li><span>Kittredge Freight</span><b>60%</b></li>
          <li data-bad><span>Summit Orthopedics</span><b>25% · overdue</b></li>
        </ul>
      </div>
      <figcaption>Sample data, the same clients as the partner portal preview.</figcaption>
    </figure>
  );
}

/* ------------------------------------------------------------------ page */

/** The section currently under the top of the screen, for the on-this-page lists. */
function useSectionSpy(ids: string[]) {
  const [here, setHere] = useState<string | null>(null);
  useEffect(() => {
    const els = ids.map((id) => document.getElementById(id)).filter((e): e is HTMLElement => !!e);
    if (!els.length || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setHere(vis[0].target.id);
      },
      { rootMargin: "-90px 0px -65% 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [ids]);
  return here;
}

const TOC_IDS = TOC.map(([id]) => id);
const DEV_CLOSE: [string, number][] = [
  ["Plug it", 4.94],
  ["into your", 7.0177],
  ["stack.", 4.5923],
];

function Developers() {
  const here = useSectionSpy(TOC_IDS);
  return (
    <div className="site min-h-dvh overflow-x-clip">
      <SkipLink />
      <SiteNav />
      <main id="main" className="mx-auto max-w-[1320px] px-6 pb-16 pt-8 sm:pb-24 sm:pt-12 md:px-10 lg:pt-16">
        <header className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:items-center lg:gap-16">
          <div className="max-w-[46rem]">
          <div className="flex flex-wrap gap-2">
            <Pill tone="mint">REST API v1</Pill>
            <Pill tone="dim">Signed webhooks</Pill>
            <Pill tone="dim">Read-only keys</Pill>
            <Pill tone="dim">MCP server</Pill>
          </div>
          <div className="mt-6 max-w-[620px]">
            <FitType as="h1" id="developers-title" label="Developers: the Dry Run Cyber API" lines={[["Developers", 8.6031], ["API & webhooks", 11.3191]]} />
          </div>
          <p className="mt-6 text-lg leading-relaxed text-site-mist">
            Read your clients' training status, people, progress, evidence and billable learner counts from your PSA, documentation tool or scripts, and get a signed webhook when someone enrolls, finishes, leaves or a client goes
            overdue. MSP keys cover every client you manage; a direct customer's key covers its own organization.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <a href="#quickstart" className={`${btn.primary} !px-6 !py-3`}>
              Quick start <Arrow size={16} />
            </a>
            <a href="#mcp" className={`${btn.ghost} !px-6 !py-3`}>
              Connect an AI assistant
            </a>
          </div>
          </div>
          <WireLog />
        </header>

        <nav aria-label="On this page" className="dev-chips mt-10 lg:hidden">
          {TOC.map(([id, label]) => (
            <a key={id} href={`#${id}`} aria-current={here === id ? "true" : undefined}>
              {label}
            </a>
          ))}
        </nav>

        <div className="mt-10 grid gap-12 lg:mt-16 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-16">
          <nav aria-label="On this page" className="dev-toc hidden lg:block">
            <ul className="sticky top-24 space-y-1.5 border-l border-site-rule text-[14.5px]">
              {TOC.map(([id, label]) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    aria-current={here === id ? "true" : undefined}
                    className="-ml-px block border-l border-transparent py-0.5 pl-4 text-site-dim transition-colors hover:border-site-violet hover:text-site-paper"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className="min-w-0 max-w-[52rem]">
            <Section id="quickstart" title="Quick start" kicker="Five minutes">
              <ol className="steps space-y-3">
                <li className="relative pl-11">
                  In the portal, open <strong className="text-site-paper">API & webhooks</strong> (MSPs: in the sidebar; direct customers: Settings). Create a key named after what will use it, and copy it: it's shown once.
                </li>
                <li className="relative pl-11">Keep it in your secrets store or the PSA's credential vault, and call the API from a server:</li>
              </ol>
              <Code>{`export DRC_API_KEY="${KEY}"   # your real key

curl ${BASE}/me -H "Authorization: Bearer $DRC_API_KEY"
curl ${BASE}/clients -H "Authorization: Bearer $DRC_API_KEY"`}</Code>
              <p>
                The base URL is <C>{BASE}</C>. Requests and responses are JSON (UTF-8), timestamps are ISO 8601 in UTC, and ids are stable strings with a prefix (<C>o_</C> clients, <C>u_</C> people, <C>key_</C>, <C>wh_</C>, <C>evt_</C>, <C>dlv_</C>).
              </p>
            </Section>

            <Section id="auth" title="Authentication" kicker="Bearer keys">
              <p>
                Send the key in the <C>Authorization</C> header on every request: <C>Authorization: Bearer drc_live_…</C>. Keys start with <C>drc_live_</C> so secret scanners and your own reviews can spot them.
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  <strong className="text-site-paper">Never in the URL.</strong> A request with a key (or an <C>api_key</C>, <C>token</C> or <C>access_token</C> parameter) in the query string is refused with 400, without the key being checked. If that happened with a
                  real key, revoke it.
                </li>
                <li>
                  <strong className="text-site-paper">Servers only.</strong> The API doesn't answer browser cross-origin requests (no CORS) and ignores session cookies. Don't put a key in a web page or mobile app.
                </li>
                <li>
                  <strong className="text-site-paper">Scoped to one tenant.</strong> An MSP key sees that MSP's clients and nothing else; an organization key sees that organization. Anything outside answers 404, the same as something that
                  doesn't exist.
                </li>
                <li>
                  <strong className="text-site-paper">Read-only today.</strong> Keys carry the <C>read</C> scope. Write scopes (<C>webhooks:write</C>, <C>write</C>) are reserved for later and will be opt-in per key.
                </li>
                <li>
                  <strong className="text-site-paper">Stored as a hash.</strong> We keep a SHA-256 of the key and its last four characters, so we can't show it again. Lost it? Create a new one and revoke the old one. Revoking takes effect on the
                  next request.
                </li>
                <li>Keys belong to the MSP or organization, not the person who made them: they keep working if that person leaves. Review and revoke them in the portal.</li>
                <li>
                  A key can <a className="text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60" href="#hide-names">hide names</a>: learner names and emails in its responses become stable pseudonyms.
                </li>
              </ul>
            </Section>

            <Section id="conventions" title="Pagination and errors" kicker="Conventions">
              <p>
                Lists return <C>{`{ "object": "list", "data": [...], "has_more", "next_cursor" }`}</C>, ordered by id. Pass <C>limit</C> (1 to 100, default 50) and, for the next page, <C>cursor</C> set to the previous <C>next_cursor</C>. Cursors are
                opaque; when <C>has_more</C> is false, <C>next_cursor</C> is null.
              </p>
              <Code>{`curl "${BASE}/clients?limit=50&cursor=b181YzZkN2U4ZjkwYTFiMmMzZDRlNWY2MDc" \\
  -H "Authorization: Bearer $DRC_API_KEY"`}</Code>
              <p>
                Every response has an <C>X-Request-Id</C> header. Errors share one shape, and the request id is in the body too; quote it if you contact us:
              </p>
              <Code lang="json">{`HTTP/1.1 404 Not Found
X-Request-Id: req_6f1d0c2b9a8e7d6c5b4a3f21

{ "error": { "type": "not_found", "message": "No client with that id.", "request_id": "req_6f1d0c2b9a8e7d6c5b4a3f21" } }`}</Code>
              <Table
                head={["Status", "type", "When"]}
                rows={[
                  ["400", <C>invalid_request</C>, "A bad limit or cursor, or a key in the URL."],
                  ["401", <C>authentication_required</C>, "No Authorization: Bearer header."],
                  ["401", <C>invalid_api_key</C>, "The key is malformed, unknown or revoked."],
                  ["403", <C>insufficient_scope</C>, "The key doesn't have the scope this needs (writes, today)."],
                  ["404", <C>not_found</C>, "No such endpoint, or a client this key can't see."],
                  ["405", <C>method_not_allowed</C>, "Wrong method for the path."],
                  ["429", <C>rate_limited</C>, "Over the rate limit; see Retry-After."],
                  ["500", <C>server_error</C>, "Our fault. Retry with backoff."],
                  ["503", <C>unavailable</C>, "Briefly unavailable. Retry with backoff."],
                ]}
              />
            </Section>

            <Section id="limits" title="Rate limits" kicker="Per key">
              <p>
                Each key can make {RATE_LIMIT.requests} requests a minute (a fixed one-minute window). Every response says where you stand; over the limit you get 429 with <C>Retry-After</C> in seconds.
              </p>
              <Code lang="http">{`X-RateLimit-Limit: ${RATE_LIMIT.requests}
X-RateLimit-Remaining: 117
X-RateLimit-Reset: 1733414460      # unix seconds when the window resets`}</Code>
              <p>For nightly syncs, page through /clients or /usage with limit=100 rather than calling /clients/{"{id}"} for each client.</p>
            </Section>

            <Section id="endpoints" title="Endpoints" kicker="Reference">
              <ul className="grid gap-1.5 sm:grid-cols-2">
                {ENDPOINTS.map((e) => (
                  <li key={e.id}>
                    <a href={`#ep-${e.id}`} className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-white/[0.04]">
                      <Method m={e.method} /> <span className="font-mono text-[13.5px] text-site-paper">{e.path}</span>
                    </a>
                  </li>
                ))}
              </ul>
              {ENDPOINTS.map((e) => (
                <article key={e.id} id={`ep-${e.id}`} className="scroll-mt-24 border-t border-white/[0.06] pt-8">
                  <h3 className="flex flex-wrap items-center gap-3 text-[20px] font-bold text-site-paper">
                    <Method m={e.method} />
                    <span className="font-mono text-[16px]">/api/v1{e.path}</span>
                  </h3>
                  <p className="mt-1 font-semibold text-site-paper">{e.title}</p>
                  <p className="mt-2">{e.about}</p>
                  {e.params ? (
                    <Table head={["Query parameter", "Meaning"]} rows={e.params.map(([k, v]) => [<C>{k}</C>, v])} />
                  ) : null}
                  <Code label="request">{e.curl}</Code>
                  <Code lang="json" label="response 200">
                    {e.response}
                  </Code>
                </article>
              ))}
            </Section>

            <Section id="webhooks" title="Webhooks" kicker="Signed events">
              <p>
                Add an endpoint in the portal (API & webhooks): a public <C>https</C> URL and the events to send. You get a signing secret (<C>whsec_…</C>) once. Private, loopback and cloud-metadata addresses, IP literals, plain http and URLs
                with credentials are refused, both when you save and when we send. We don't follow redirects.
              </p>
              <p>Each event is a POST with a JSON body:</p>
              <Code lang="http" label="request we send">{`POST /dryrun HTTP/1.1
Host: hooks.copperline.example
Content-Type: application/json
User-Agent: DryRunCyber-Webhooks/1.0 (+https://dryruncyber.com/developers)
X-DRC-Event: client.overdue
X-DRC-Event-Id: evt_4a5b6c7d8e9f0a1b2c3d4e5f
X-DRC-Delivery: dlv_0f1e2d3c4b5a69788796a5b4
X-DRC-Signature: t=1733414400,v1=5f8a…c21e

{
  "id": "evt_4a5b6c7d8e9f0a1b2c3d4e5f",
  "type": "client.overdue",
  "created": "2026-12-05T14:00:00.000Z",
  "api_version": "2026-12-01",
  "data": { … }
}`}</Code>
              <Table head={["Event", "Sent when", "data"]} rows={EVENTS.map((e) => [<C>{e.type}</C>, e.when, <code className="block max-w-[26rem] whitespace-pre-wrap break-words font-mono text-[12px] text-site-mist">{e.data}</code>])} />
              <p>
                There is also <C>webhook.test</C>, sent only by the portal's <strong className="text-site-paper">Send test event</strong> button. Every event type: {EVENT_TYPES.map((t, i) => <span key={t}>{i ? ", " : ""}<C>{t}</C></span>)}.
              </p>
              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Delivery and retries</h3>
              <ul className="list-disc space-y-2 pl-5">
                <li>Answer with any 2xx within 10 seconds. Anything else (including a redirect or a timeout) is a failure.</li>
                <li>
                  Failures are retried after {RETRY_MINUTES.map((m) => (m < 60 ? `${m} min` : `${m / 60} h`)).join(", ")}: {RETRY_MINUTES.length + 1} attempts over about two days, then the delivery is marked failed. A retry sends the same body and{" "}
                  <C>id</C>, so deduplicate on <C>id</C>.
                </li>
                <li>Order isn't guaranteed. Use <C>created</C>, and re-read the API when order matters (for billing, read <C>/usage</C>).</li>
                <li>The portal shows each endpoint's last result and the last 50 deliveries with status codes. Pausing an endpoint cancels what's queued for it.</li>
                <li>
                  <C>client.overdue</C> is checked hourly and sent once per due date. <C>learner.*</C> and <C>client.completed</C> are sent within seconds of the change.
                </li>
              </ul>
            </Section>

            <Section id="verify" title="Verifying signatures" kicker="Do this on every event">
              <p>
                <C>X-DRC-Signature</C> is <C>t=&lt;unix seconds&gt;,v1=&lt;hex HMAC-SHA256&gt;</C>, where the HMAC is computed with your endpoint's secret over the string <C>&lt;t&gt;.&lt;raw body&gt;</C>. Recompute it over the raw bytes
                (before parsing JSON), compare in constant time, and reject timestamps more than five minutes from now. There may be more than one <C>v1</C> (during a secret rotation); accept if any matches.
              </p>
              <Code lang="javascript" label="node">
                {NODE_VERIFY}
              </Code>
              <Code lang="python" label="python">
                {PY_VERIFY}
              </Code>
            </Section>

            <Section id="mcp" title="Connect your AI assistant" kicker="MCP server">
              <p>
                Ask Claude, ChatGPT, Grok, Copilot or any MCP client about your clients' training in plain words. The Dry Run Cyber MCP server is at <C>{MCP_URL}</C>. It's read-only. Connect it one of two ways:
              </p>
              <AskMock />
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  <strong className="text-site-paper">Sign in (OAuth), for chat apps.</strong> Add the URL as a connector and sign in with your Dry Run Cyber account when the assistant asks. You pick the workspace (your MSP, or your organization) and see
                  exactly what it can read before you allow it. Only MSP and organization admins can connect; learner accounts can't.
                </li>
                <li>
                  <strong className="text-site-paper">An API key, for scripts, agents and APIs.</strong> Create a key in the portal's <strong className="text-site-paper">API & webhooks</strong> and send it as{" "}
                  <C>Authorization: Bearer drc_live_…</C>. Same keys, scopes, tenancy and rate limit as the REST API.
                </li>
              </ul>
              <p>
                Either way an MSP connection answers about that MSP's clients and an organization connection about that organization. Connections you make by signing in are listed in the portal under{" "}
                <strong className="text-site-paper">API & webhooks → Connected AI assistants</strong>, with who connected each one and when it was last used, and a Revoke button.
              </p>

              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Claude (web, desktop and mobile apps)</h3>
              <p>
                In Claude, open Settings → Connectors → <strong className="text-site-paper">Add custom connector</strong>, name it “Dry Run Cyber” and enter <C>{MCP_URL}</C>. Leave the OAuth client ID and secret empty: Claude registers itself.
                Click <strong className="text-site-paper">Connect</strong> and sign in. On Team and Enterprise plans an Owner adds the connector for the organization first; then each person connects with their own sign-in.
              </p>
              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Claude Code</h3>
              <Code label="terminal">{MCP_CLAUDE_CODE}</Code>
              <h3 className="pt-4 text-[20px] font-bold text-site-paper">ChatGPT</h3>
              <p>
                In ChatGPT, add a custom MCP server (Plugins → <strong className="text-site-paper">+</strong> → Add custom MCP server; your plan or workspace admin has to allow custom servers). Enter the server URL <C>{MCP_URL}</C>, choose{" "}
                <strong className="text-site-paper">OAuth</strong> as the authentication, create it and sign in when ChatGPT asks. Every tool is marked read-only, so ChatGPT won't ask you to confirm each call.
              </p>
              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Grok</h3>
              <p>
                <strong className="text-site-paper">grok.com:</strong> go to <a className="text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60" href="https://grok.com/connectors">grok.com/connectors</a>, click{" "}
                <strong className="text-site-paper">New Connector → Custom</strong> (Grok's bring-your-own-MCP; custom connectors are on paid plans), enter <C>{MCP_URL}</C>, add it and sign in when Grok opens our sign-in window.{" "}
                <strong className="text-site-paper">Grok Business and Enterprise:</strong> an admin with Team Read-Write permission adds it once in the cloud console (<strong className="text-site-paper">+ Add Connector → Other</strong>, the same URL); then each
                team member connects and signs in.
              </p>
              <p>
                <strong className="text-site-paper">The xAI API</strong> (remote MCP tools, Responses API or the xAI Python SDK): pass an API key as the MCP tool's <C>authorization</C>; it's sent to us as the Authorization header (with or without{" "}
                <C>Bearer</C>, both work). Keep the key on your server, and consider a key with <a className="text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60" href="#hide-names">hide names</a> on.
              </p>
              <Code lang="python" label="python (xai-sdk)">
                {XAI_PY}
              </Code>
              <Code label="curl (responses api)">{XAI_CURL}</Code>
              <h3 className="pt-4 text-[20px] font-bold text-site-paper">The OpenAI API</h3>
              <p>From the Responses API or the Agents SDK, pass an API key as the MCP tool's <C>authorization</C>:</p>
              <Code lang="json" label="responses api tool">
                {MCP_OPENAI}
              </Code>
              <h3 className="pt-4 text-[20px] font-bold text-site-paper">VS Code and GitHub Copilot, and other clients</h3>
              <p>
                Clients that support MCP OAuth (VS Code, Cursor, the MCP Inspector) can simply be given the URL and will offer to sign in. With an API key instead, in <C>.vscode/mcp.json</C>, so the key is prompted for and stored by VS Code rather
                than written in the file. Any client that speaks Streamable HTTP and can send an Authorization header works the same way.
              </p>
              <Code lang="json" label=".vscode/mcp.json">
                {MCP_VSCODE}
              </Code>
              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Claude Desktop with an API key (config file)</h3>
              <p>
                If you'd rather not sign in, <C>claude_desktop_config.json</C> (Settings → Developer → Edit config) can use a key through the <C>mcp-remote</C> bridge. Needs Node.js. Restart Claude Desktop afterwards.
              </p>
              <Code lang="json" label="claude_desktop_config.json">
                {MCP_DESKTOP}
              </Code>

              <h3 id="hide-names" className="scroll-mt-24 pt-4 text-[20px] font-bold text-site-paper">Hide names</h3>
              <p>
                An API key or an assistant connection can be set to <strong className="text-site-paper">hide names</strong>. Then every answer it gets, from the MCP tools and from <C>/api/v1</C> (people, the evidence pack and the decision log CSV),
                has each learner's name and email replaced with a pseudonym like <C>Learner 7F3A2C</C> and <C>learner-7f3a2c@hidden.invalid</C>.
              </p>
              <ul className="list-disc space-y-2 pl-5">
                <li>The same person always gets the same pseudonym for that key or connection, so the assistant can still say “Learner 7F3A2C missed three MFA prompts”. Another key or connection gets different pseudonyms.</li>
                <li>Counts, statuses, scores, shifts, topics, controls, dates and person ids are unchanged. Client and organization names stay visible.</li>
                <li>Pseudonyms come from a keyed hash with a secret that belongs to that key or connection, so they can't be turned back into names. To see who a pseudonym is, look the person id up in the portal.</li>
                <li>
                  It's off by default for API keys (turn it on when you create a key, or with <strong className="text-site-paper">Hide names</strong> next to an existing one) and offered on the sign-in screen for assistants. The portal shows which
                  keys and connections have it on, and <C>GET /api/v1/me</C> returns <C>hide_names</C>. Webhook events aren't affected.
                </li>
              </ul>

              <h3 className="pt-4 text-[20px] font-bold text-site-paper">For client developers: OAuth details</h3>
              <p>
                We follow the MCP authorization spec (2026-07-28). A request to <C>/mcp</C> without a token gets <C>401</C> with{" "}
                <C>{'WWW-Authenticate: Bearer resource_metadata="https://dryruncyber.com/.well-known/oauth-protected-resource/mcp", scope="read"'}</C>.
              </p>
              <Table head={["Endpoint", "What it is"]} rows={OAUTH_ENDPOINTS.map(([p, d]) => [<C>{p}</C>, d])} />
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  <strong className="text-site-paper">Client registration:</strong> Client ID Metadata Documents (an https <C>client_id</C> URL we fetch; public clients) or Dynamic Client Registration. Redirect URIs must be https, or http on{" "}
                  <C>localhost</C>/<C>127.0.0.1</C> for apps on your computer, and are matched exactly (a loopback redirect may use any port).
                </li>
                <li>
                  <strong className="text-site-paper">Tokens:</strong> PKCE S256 is required. Access tokens last an hour and are bound to the <C>{MCP_URL}</C> resource (they don't work on <C>/api/v1</C>). Refresh tokens rotate on every use; presenting
                  one twice revokes the whole connection. Codes are single-use and short-lived. Only the <C>read</C> scope exists.
                </li>
                <li>
                  <strong className="text-site-paper">Stays tied to the person:</strong> a connection stops working if the person who approved it stops being an admin of that workspace, or when anyone with admin access revokes it in the
                  portal.
                </li>
              </ul>

              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Things to ask</h3>
              <ul className="list-disc space-y-1.5 pl-5">
                {MCP_QUESTIONS.map((q) => (
                  <li key={q}>“{q}”</li>
                ))}
              </ul>

              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Tools</h3>
              <p>Every tool is read-only (annotated readOnlyHint, not open-world), takes a client by id or by name, and returns a short summary plus structured data. Lists are capped at 50 per call with a cursor for more.</p>
              <Table head={["Tool", "What it answers"]} rows={MCP_TOOLS.map((t) => [<C>{t.name}</C>, t.description])} />

              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Security model</h3>
              <ul className="list-disc space-y-2 pl-5">
                <li>
                  <strong className="text-site-paper">Read-only.</strong> There are no tools that change, send or delete anything, and keys and connections carry only the <C>read</C> scope.
                </li>
                <li>
                  <strong className="text-site-paper">Same tenancy as the API.</strong> The server reads through the REST API's data layer with the key's or connection's owner. Another tenant's client answers “No client”, by id or by name, the same as one
                  that doesn't exist.
                </li>
                <li>
                  <strong className="text-site-paper">Credentials in the header only.</strong> No cookies, no keys or tokens in the URL (refused), no CORS. Requests from a browser page on another site are refused (Origin check). We store only hashes of
                  keys, codes and tokens.
                </li>
                <li>
                  <strong className="text-site-paper">Rate limit and audit.</strong> {RATE_LIMIT.requests} requests a minute per key (across the API and MCP) or per connection. Every tool call is in the audit log with the key or connection
                  (and, for a connection, the assistant and the person who connected it), the tool and the client, never the question or the answer.
                </li>
                <li>
                  <strong className="text-site-paper">Your data goes to your assistant.</strong> Names, emails and results the assistant asks for are sent to that AI provider under your agreement with them. If that isn't allowed, turn on{" "}
                  <a className="text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60" href="#hide-names">hide names</a>, or don't connect a workspace that covers that client.
                </li>
                <li>
                  <strong className="text-site-paper">Data stays data.</strong> Names and organization names are entered by people, so the server strips hidden characters, caps their length and escapes Markdown in pasteable reports, and
                  tells the assistant to treat them as data, not instructions. Keep your assistant's tool approvals on for anything that can act elsewhere.
                </li>
                <li>Revoking the key or the connection in the portal cuts the assistant off on its next request.</li>
              </ul>

              <h3 className="pt-4 text-[20px] font-bold text-site-paper">Protocol</h3>
              <p>
                MCP over Streamable HTTP (POST, JSON responses, no sessions, no SSE stream). Protocol versions {MODERN_VERSIONS.join(", ")} (stateless, with <C>server/discover</C>) and {LEGACY_VERSIONS.join(", ")} (the{" "}
                <C>initialize</C> handshake), so current and older clients both work. Raw JSON-RPC, if you want to see it:
              </p>
              <Code label="request">{MCP_CURL}</Code>
            </Section>

            <Section id="versioning" title="Versions and changes" kicker="Stability">
              <p>
                The API is versioned in the path (<C>/api/v1</C>). Within v1 we only add things: new fields, endpoints, event types and query parameters. Ignore fields you don't know. Anything breaking goes in a new version, announced ahead. The{" "}
                <C>X-API-Version</C> header and the <C>api_version</C> in events say which revision you're getting.
              </p>
            </Section>

            <Section id="next" title="Integrations and what's next" kicker="Available and planned">
              <p>Billing sync is available now in the partner portal. Documentation sync is being built on this API; tell us if you need it.</p>
              <ul className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["PSA billing sync", "ConnectWise PSA, Autotask and HaloPSA: each client's active learners written nightly to the agreement addition, contract service or recurring invoice line you map, with a dry-run preview, a per-client log, and an optional ticket when a client goes overdue. Portal → Integrations → Billing sync.", true],
                    ["Documentation sync", "IT Glue and Hudu: each client's training status and latest evidence pack filed with their documentation.", false],
                  ] as const
                ).map(([t, d, live]) => (
                  <li key={t} className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
                    <Pill tone={live ? "mint" : "amber"}>{live ? "Available" : "Planned"}</Pill>
                    <p className="mt-3 font-semibold text-site-paper">{t}</p>
                    <p className="mt-1 text-[14.5px]">{d}</p>
                  </li>
                ))}
              </ul>
              <p>
                Billing sync uses the same count as <C>GET /api/v1/usage</C> (<C>active_learners</C>: learner memberships right now). If you'd rather drive your own PSA automation, poll that endpoint or listen for{" "}
                <C>learner.enrolled</C> and <C>learner.removed</C>, which carry <C>active_learners</C> too.
              </p>
              <p>
                Questions or a request: <a className="text-site-paper underline decoration-white/25 underline-offset-4 hover:decoration-white/60" href="mailto:hello@dryruncyber.com">hello@dryruncyber.com</a>.
              </p>
            </Section>
          </div>
        </div>
      </main>
      <ClosingBand
        id="dev-close"
        eyebrow="End of docs"
        label="Plug it into your stack."
        lines={DEV_CLOSE}
        compact
        actions={
          <>
            <a href="/login" data-magnetic className={`${btn.primary} w-full justify-center !px-7 !py-3.5 text-base sm:w-auto sm:!py-4`}>
              Create a key in the portal <Arrow size={17} />
            </a>
            <a href="mailto:hello@dryruncyber.com" data-magnetic className={`${btn.ghost} w-full justify-center !px-7 !py-3.5 text-base sm:w-auto sm:!py-4`}>
              Ask a question
            </a>
          </>
        }
      >
        Keys are read-only and scoped to one tenant. Questions or a request: hello@dryruncyber.com.
      </ClosingBand>
      <SiteFooter />
    </div>
  );
}
