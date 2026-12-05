// Local mock servers for the three PSA APIs billing sync talks to, matching the documented request and response
// shapes (see the references at the top of src/server/psa/core.ts). Invented data only; .example domains.
//
//   node scripts/psa-mocks.mjs            # ConnectWise :9931, Autotask :9932, HaloPSA :9933
//
// Point a connection at them with wrangler dev --var DRC_DEV_LOCAL_PSA:1 (loopback is refused otherwise):
//   ConnectWise site http://127.0.0.1:9931, company "copperline", public "CWPUBLIC01", private "CWPRIVATE99", any clientId
//   Autotask user drc-sync@copperline.example, secret "ATSECRET77", integration code "ATCODE55", zone lookup http://127.0.0.1:9932
//   HaloPSA http://127.0.0.1:9933, client id "halo-client-1", secret "HALOSECRET33"
//
// Control endpoints on each port (used by scripts/psa-e2e.mjs):
//   GET  /__mock/requests        every request seen (method, path, body, auth header present)
//   POST /__mock/fault           { method, path (regex), status, times, retryAfter } to fail matching requests
//   GET  /__mock/state           the mock's data (quantities, tickets, notes)
//   POST /__mock/reset           clear requests and faults
import http from "node:http";

export const CREDS = {
  connectwise: { companyId: "copperline", publicKey: "CWPUBLIC01", privateKey: "CWPRIVATE99", clientId: "6a1f0d0e-0000-4000-8000-00000000c0de" },
  autotask: { username: "drc-sync@copperline.example", secret: "ATSECRET77", integrationCode: "ATCODE55" },
  halo: { clientId: "halo-client-1", clientSecret: "HALOSECRET33" },
};

const COMPANIES = [
  { id: 19, name: "Kittredge Freight", identifier: "KITTFREIGHT" },
  { id: 23, name: "Pinecrest Credit Union", identifier: "PINECRESTCU" },
  { id: 31, name: "Summit Orthopedics", identifier: "SUMMITORTHO" },
  { id: 40, name: "Copperline Networks (internal)", identifier: "COPPERLINE" },
];

function server(name, port, handler) {
  const requests = [];
  let faults = [];
  const srv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const send = (status, obj, headers = {}) => {
        res.writeHead(status, { "content-type": "application/json", ...headers });
        res.end(obj === undefined ? "" : JSON.stringify(obj));
      };
      if (url.pathname.startsWith("/__mock/")) {
        if (url.pathname === "/__mock/requests") return send(200, requests);
        if (url.pathname === "/__mock/state") return send(200, handler.state());
        if (url.pathname === "/__mock/reset") {
          requests.length = 0;
          faults = [];
          return send(200, { ok: true });
        }
        if (url.pathname === "/__mock/fault") {
          const f = JSON.parse(body || "{}");
          faults.push({ method: f.method ?? null, re: new RegExp(f.path ?? "."), status: f.status ?? 500, times: f.times ?? 1, retryAfter: f.retryAfter ?? null });
          return send(200, { ok: true });
        }
        return send(404, { error: "no such control" });
      }
      let parsed = null;
      try {
        parsed = body ? JSON.parse(body) : null;
      } catch {
        parsed = body;
      }
      const auth = !!(req.headers.authorization || req.headers.secret);
      requests.push({ method: req.method, path: url.pathname + url.search, body: parsed, auth, at: Date.now() });
      const fault = faults.find((f) => f.times > 0 && (!f.method || f.method === req.method) && f.re.test(url.pathname + url.search));
      if (fault) {
        fault.times--;
        return send(fault.status, { message: `Injected ${fault.status}` }, fault.retryAfter !== null ? { "retry-after": String(fault.retryAfter) } : {});
      }
      try {
        const out = await handler.handle(req, url, parsed, body);
        send(out.status ?? 200, out.body, out.headers);
      } catch (err) {
        send(500, { message: String(err?.message ?? err) });
      }
    });
  });
  srv.keepAliveTimeout = 120_000;
  return new Promise((resolve) => srv.listen(port, "127.0.0.1", () => resolve({ name, port, close: () => srv.close() })));
}

/* ------------------------------------------------------------------ ConnectWise PSA */

function connectwise() {
  const agreements = [
    { id: 501, name: "Kittredge Managed Services", company: 19, type: { name: "Managed Services" } },
    { id: 502, name: "Pinecrest Managed Services", company: 23, type: { name: "Managed Services" } },
    { id: 503, name: "Summit Security Bundle", company: 31, type: { name: "Security" } },
  ];
  const additions = [
    { id: 9001, agreement: 501, product: { id: 77, identifier: "DRC-SAT" }, description: "Security awareness training (per user)", quantity: 10, cancelledDate: null },
    { id: 9002, agreement: 501, product: { id: 78, identifier: "M365-BP" }, description: "Microsoft 365 Business Premium", quantity: 14, cancelledDate: null },
    { id: 9003, agreement: 502, product: { id: 77, identifier: "DRC-SAT" }, description: "Security awareness training (per user)", quantity: 2, cancelledDate: null },
    { id: 9004, agreement: 503, product: { id: 77, identifier: "DRC-SAT" }, description: "Security awareness training (per user)", quantity: 0, cancelledDate: null },
  ];
  const boards = [
    { id: 1, name: "Help Desk" },
    { id: 4, name: "Account Management" },
  ];
  const statuses = { 1: [{ id: 11, name: "New", closedStatus: false }, { id: 19, name: ">Closed", closedStatus: true }], 4: [{ id: 41, name: "New", closedStatus: false }, { id: 49, name: "Closed", closedStatus: true }] };
  const tickets = [];
  const notes = [];
  const API = "/v4_6_release/apis/3.0";
  const want = `Basic ${Buffer.from(`${CREDS.connectwise.companyId}+${CREDS.connectwise.publicKey}:${CREDS.connectwise.privateKey}`).toString("base64")}`;
  const nf = () => ({ status: 404, body: { code: "NotFound", message: "Record not found" } });
  return {
    state: () => ({ additions, tickets, notes }),
    async handle(req, url, body) {
      if (!url.pathname.startsWith(API)) return nf();
      if (req.headers.authorization !== want) return { status: 401, body: { code: "Unauthorized", message: "Authentication failed" } };
      if (!req.headers.clientid) return { status: 400, body: { code: "InvalidObject", message: "clientId header is required" } };
      const p = url.pathname.slice(API.length);
      const cond = url.searchParams.get("conditions") ?? "";
      let m;
      if (req.method === "GET" && p === "/company/companies") {
        const like = /name like "%(.*)%"/.exec(cond)?.[1]?.toLowerCase() ?? "";
        return { body: COMPANIES.filter((c) => c.name.toLowerCase().includes(like)).slice(0, Number(url.searchParams.get("pageSize") ?? 25)) };
      }
      if (req.method === "GET" && p === "/finance/agreements") {
        const id = Number(/company\/id = (\d+)/.exec(cond)?.[1]);
        return { body: agreements.filter((a) => a.company === id).map(({ company, ...a }) => a) };
      }
      if ((m = /^\/finance\/agreements\/(\d+)\/additions$/.exec(p)) && req.method === "GET") {
        if (!agreements.some((a) => a.id === Number(m[1]))) return nf();
        return { body: additions.filter((a) => a.agreement === Number(m[1])).map(({ agreement, ...a }) => a) };
      }
      if ((m = /^\/finance\/agreements\/(\d+)\/additions\/(\d+)$/.exec(p))) {
        const a = additions.find((x) => x.agreement === Number(m[1]) && x.id === Number(m[2]));
        if (!a) return nf();
        if (req.method === "GET") return { body: { id: a.id, quantity: a.quantity, cancelledDate: a.cancelledDate } };
        if (req.method === "PATCH") {
          if (!Array.isArray(body) || body.length !== 1 || body[0].op !== "replace" || body[0].path !== "quantity" || typeof body[0].value !== "number")
            return { status: 400, body: { code: "InvalidObject", message: "Expected a JSON Patch replace of quantity" } };
          a.quantity = body[0].value;
          return { body: { ...a, agreement: undefined } };
        }
      }
      if (req.method === "GET" && p === "/service/boards") return { body: boards };
      if (req.method === "GET" && p === "/service/priorities") return { body: [{ id: 8, name: "Priority 3 - Normal Response" }, { id: 7, name: "Priority 2 - Quick Response" }] };
      if ((m = /^\/service\/boards\/(\d+)\/statuses$/.exec(p))) return { body: (statuses[m[1]] ?? []).filter((s) => !cond.includes("closedStatus = true") || s.closedStatus) };
      if (req.method === "POST" && p === "/service/tickets") {
        if (!body?.summary || !body?.company?.id || !body?.board?.id) return { status: 400, body: { code: "InvalidObject", message: "summary, company and board are required" } };
        const t = { id: 70000 + tickets.length + 1, ...body, status: { id: statuses[body.board.id]?.[0]?.id ?? 0 }, closedFlag: false };
        tickets.push(t);
        return { status: 201, body: t };
      }
      if ((m = /^\/service\/tickets\/(\d+)\/notes$/.exec(p)) && req.method === "POST") {
        if (!tickets.some((t) => t.id === Number(m[1]))) return nf();
        const n = { id: notes.length + 1, ticketId: Number(m[1]), ...body };
        notes.push(n);
        return { status: 201, body: n };
      }
      if ((m = /^\/service\/tickets\/(\d+)$/.exec(p))) {
        const t = tickets.find((x) => x.id === Number(m[1]));
        if (!t) return nf();
        if (req.method === "PATCH") {
          for (const op of body ?? []) if (op.path === "status") t.status = op.value;
          t.closedFlag = Object.values(statuses).flat().some((s) => s.id === t.status.id && s.closedStatus);
        }
        return { body: { id: t.id, closedFlag: t.closedFlag } };
      }
      return nf();
    },
  };
}

/* ------------------------------------------------------------------ Autotask */

function autotask(port) {
  const today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)).toISOString();
  const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0, 23, 59, 59)).toISOString();
  const data = {
    Companies: COMPANIES.map((c) => ({ id: c.id + 1000, companyName: c.name, companyNumber: c.identifier, isActive: true })),
    Contracts: [
      { id: 601, companyID: 1019, contractName: "Kittredge Recurring", contractType: 7, status: 1, endDate: "2027-12-31T00:00:00Z" },
      { id: 602, companyID: 1023, contractName: "Pinecrest Recurring", contractType: 7, status: 1, endDate: "2027-12-31T00:00:00Z" },
      { id: 603, companyID: 1023, contractName: "Pinecrest Block Hours", contractType: 4, status: 1, endDate: "2027-12-31T00:00:00Z" },
    ],
    ContractServices: [
      { id: 7001, contractID: 601, serviceID: 88, internalDescription: "", invoiceDescription: "Per user" },
      { id: 7002, contractID: 602, serviceID: 88, internalDescription: "", invoiceDescription: "Per user" },
      { id: 7003, contractID: 602, serviceID: 89, internalDescription: "", invoiceDescription: "Backup" },
    ],
    Services: [
      { id: 88, name: "Security Awareness Training" },
      { id: 89, name: "Cloud Backup" },
    ],
    ContractServiceUnits: [
      { id: 1, contractServiceID: 7001, serviceID: 88, units: 6, startDate: start, endDate: end },
      { id: 2, contractServiceID: 7003, serviceID: 89, units: 30, startDate: start, endDate: end },
    ],
    Tickets: [],
    TicketNotes: [],
  };
  const adjustments = [];
  const fields = {
    Tickets: [
      { name: "status", isPickList: true, picklistValues: [{ value: "1", label: "New", isDefaultValue: true, isActive: true }, { value: "5", label: "Complete", isActive: true }, { value: "8", label: "In Progress", isActive: true }] },
      { name: "priority", isPickList: true, picklistValues: [{ value: "1", label: "High", isActive: true }, { value: "2", label: "Medium", isDefaultValue: true, isActive: true }, { value: "3", label: "Low", isActive: true }] },
      { name: "queueID", isPickList: true, picklistValues: [{ value: "29682833", label: "Client Portal", isActive: true }, { value: "29683481", label: "Account Management", isActive: true }] },
      { name: "title", isPickList: false, picklistValues: null },
    ],
    TicketNotes: [
      { name: "noteType", isPickList: true, picklistValues: [{ value: "1", label: "Task Summary", isActive: true }, { value: "2", label: "Task Detail", isDefaultValue: true, isActive: true }] },
      { name: "publish", isPickList: true, picklistValues: [{ value: "1", label: "All Autotask Users", isActive: true }, { value: "2", label: "Internal Project Team", isDefaultValue: true, isActive: true }] },
    ],
  };
  const ok = (h) => h.apiintegrationcode === CREDS.autotask.integrationCode && h.username === CREDS.autotask.username && h.secret === CREDS.autotask.secret;
  const match = (row, f) => {
    if (f.op === "and") return f.items.every((x) => match(row, x));
    if (f.op === "or") return f.items.some((x) => match(row, x));
    const v = row[f.field];
    switch (f.op) {
      case "eq":
        return v === f.value;
      case "contains":
        return String(v ?? "").toLowerCase().includes(String(f.value).toLowerCase());
      case "in":
        return f.value.includes(v);
      case "lte":
        return String(v) <= String(f.value);
      case "gte":
        return String(v) >= String(f.value);
      default:
        throw new Error(`op ${f.op} not mocked`);
    }
  };
  const BASE = "/atservicesrest/v1.0";
  return {
    state: () => ({ units: data.ContractServiceUnits, adjustments, tickets: data.Tickets, notes: data.TicketNotes }),
    async handle(req, url, body) {
      if (url.pathname === `${BASE}/zoneInformation`) {
        const user = url.searchParams.get("user");
        if (user !== CREDS.autotask.username) return { status: 404, body: { errors: ["Zone information could not be determined"] } };
        return { body: { zoneName: "Mock Zone", url: `http://127.0.0.1:${port}/atservicesrest/`, webUrl: "https://ww3.autotask.net/", ci: 20264 } };
      }
      if (!ok(req.headers)) return { status: 401, body: { errors: ["Unauthorized"] } };
      const p = url.pathname.slice(BASE.length);
      let m;
      if ((m = /^\/(\w+)\/query$/.exec(p)) && req.method === "POST") {
        const rows = data[m[1]];
        if (!rows) return { status: 404, body: { errors: [`Unknown entity ${m[1]}`] } };
        const items = rows.filter((r) => (body?.filter ?? []).every((f) => match(r, f))).filter((r) => m[1] !== "ContractServiceUnits" || r.units > 0);
        return { body: { items, pageDetails: { count: items.length, requestCount: 500, prevPageUrl: null, nextPageUrl: null } } };
      }
      if ((m = /^\/(\w+)\/entityInformation\/fields$/.exec(p))) return { body: { fields: fields[m[1]] ?? [] } };
      if (p === "/ContractServiceAdjustments" && req.method === "POST") {
        const svc = data.ContractServices.find((s) => s.id === body?.contractServiceID);
        if (!svc || typeof body.unitChange !== "number" || !body.effectiveDate) return { status: 500, body: { errors: ["contractServiceID, effectiveDate and unitChange are required"] } };
        adjustments.push(body);
        let u = data.ContractServiceUnits.find((x) => x.contractServiceID === svc.id);
        if (!u) data.ContractServiceUnits.push((u = { id: data.ContractServiceUnits.length + 1, contractServiceID: svc.id, serviceID: svc.serviceID, units: 0, startDate: start, endDate: end }));
        u.units += body.unitChange;
        if (u.units < 0) return { status: 500, body: { errors: ["Units can't go below zero"] } };
        return { body: { itemId: 90000 + adjustments.length } };
      }
      if (p === "/Tickets" && req.method === "POST") {
        for (const f of ["companyID", "title", "status", "priority", "dueDateTime"]) if (body?.[f] === undefined) return { status: 500, body: { errors: [`${f} is required`] } };
        const t = { id: 81000 + data.Tickets.length + 1, ...body };
        data.Tickets.push(t);
        return { body: { itemId: t.id } };
      }
      if (p === "/Tickets" && req.method === "PATCH") {
        const t = data.Tickets.find((x) => x.id === body?.id);
        if (!t) return { status: 404, body: { errors: ["not found"] } };
        Object.assign(t, body);
        return { body: { itemId: t.id } };
      }
      if ((m = /^\/Tickets\/(\d+)\/Notes$/.exec(p)) && req.method === "POST") {
        if (!data.Tickets.some((t) => t.id === Number(m[1]))) return { status: 404, body: { errors: ["not found"] } };
        for (const f of ["description", "noteType", "publish", "ticketID"]) if (body?.[f] === undefined) return { status: 500, body: { errors: [`${f} is required`] } };
        data.TicketNotes.push({ id: data.TicketNotes.length + 1, ...body });
        return { body: { itemId: data.TicketNotes.length } };
      }
      if ((m = /^\/Tickets\/(\d+)$/.exec(p))) {
        const t = data.Tickets.find((x) => x.id === Number(m[1]));
        return t ? { body: { item: t } } : { status: 404, body: { errors: ["not found"] } };
      }
      return { status: 404, body: { errors: ["not mocked"] } };
    },
  };
}

/* ------------------------------------------------------------------ HaloPSA */

function halo() {
  const clients = COMPANIES.map((c) => ({ id: c.id + 2000, name: c.name }));
  const invoices = [
    { id: 301, client_id: 2019, reference: "Kittredge monthly", lines: [{ id: 3011, ihid: 301, item_code: "DRC-SAT", item_shortdescription: "Security awareness training", qty_order: 4 }, { id: 3012, ihid: 301, item_code: "BKP", item_shortdescription: "Backup", qty_order: 9 }] },
    { id: 302, client_id: 2023, reference: "Pinecrest monthly", lines: [{ id: 3021, ihid: 302, item_code: "DRC-SAT", item_shortdescription: "Security awareness training", qty_order: 1 }] },
  ];
  const tickets = [];
  const actions = [];
  const tokens = new Set();
  return {
    state: () => ({ invoices, tickets, actions }),
    async handle(req, url, body, raw) {
      if (url.pathname === "/auth/token" && req.method === "POST") {
        const f = new URLSearchParams(raw);
        if (f.get("grant_type") !== "client_credentials" || f.get("client_id") !== CREDS.halo.clientId || f.get("client_secret") !== CREDS.halo.clientSecret || f.get("scope") !== "all")
          return { status: 401, body: { error: "invalid_client" } };
        const t = `tok_${Math.random().toString(36).slice(2)}`;
        tokens.add(t);
        return { body: { access_token: t, token_type: "Bearer", expires_in: 3600 } };
      }
      if (!url.pathname.startsWith("/api/")) return { status: 404, body: {} };
      const tok = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
      if (!tok || !tokens.has(tok)) return { status: 401, body: { message: "Unauthorized" } };
      const p = url.pathname.slice(4).toLowerCase();
      let m;
      if (p === "/client" && req.method === "GET") {
        const q = (url.searchParams.get("search") ?? "").toLowerCase();
        const list = clients.filter((c) => c.name.toLowerCase().includes(q)).slice(0, Number(url.searchParams.get("count") ?? 50));
        return { body: { record_count: list.length, clients: list } };
      }
      if (p === "/recurringinvoice" && req.method === "GET") {
        const cid = Number(url.searchParams.get("client_id"));
        return { body: { record_count: 1, invoices: invoices.filter((i) => !cid || i.client_id === cid) } };
      }
      if ((m = /^\/recurringinvoice\/(\d+)$/.exec(p)) && req.method === "GET") {
        const inv = invoices.find((i) => i.id === Number(m[1]));
        return inv ? { body: inv } : { status: 404, body: { message: "Not found" } };
      }
      if (p === "/recurringinvoice/updatelines" && req.method === "POST") {
        if (!Array.isArray(body)) return { status: 400, body: { message: "Expected an array of lines" } };
        for (const l of body) {
          const inv = invoices.find((i) => i.id === l.ihid);
          const line = inv?.lines.find((x) => x.id === l.id);
          if (!line) return { status: 400, body: { message: `Line ${l.id} not found` } };
          if (typeof l.qty_order === "number") line.qty_order = l.qty_order;
        }
        return { body: body };
      }
      if (p === "/team" && req.method === "GET") return { body: [{ id: 1, name: "1st Line Support" }, { id: 4, name: "Account Management" }] };
      if (p === "/priority" && req.method === "GET") return { body: [{ priorityid: 1, name: "Critical", slaid: 1 }, { priorityid: 3, name: "Medium", slaid: 1 }, { priorityid: 3, name: "Medium", slaid: 2 }] };
      if (p === "/tickets" && req.method === "POST") {
        if (!Array.isArray(body)) return { status: 400, body: { message: "Expected an array" } };
        const out = body.map((t) => {
          if (t.id) {
            const ex = tickets.find((x) => x.id === t.id);
            Object.assign(ex ?? {}, t);
            return ex;
          }
          const n = { id: 5000 + tickets.length + 1, status_id: 1, ...t };
          tickets.push(n);
          return n;
        });
        return { status: 201, body: out.length === 1 ? out[0] : out };
      }
      if ((m = /^\/tickets\/(\d+)$/.exec(p))) {
        const t = tickets.find((x) => x.id === Number(m[1]));
        return t ? { body: t } : { status: 404, body: { message: "Not found" } };
      }
      if (p === "/actions" && req.method === "POST") {
        for (const a of body ?? []) {
          if (!tickets.some((t) => t.id === a.ticket_id)) return { status: 400, body: { message: "ticket not found" } };
          actions.push({ id: actions.length + 1, ...a });
        }
        return { status: 201, body };
      }
      return { status: 404, body: { message: "not mocked" } };
    },
  };
}

export async function startMocks(ports = { connectwise: 9931, autotask: 9932, halo: 9933 }) {
  return Promise.all([server("connectwise", ports.connectwise, connectwise()), server("autotask", ports.autotask, autotask(ports.autotask)), server("halo", ports.halo, halo())]);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = await startMocks();
  for (const x of s) console.log(`${x.name} mock on http://127.0.0.1:${x.port}`);
}
