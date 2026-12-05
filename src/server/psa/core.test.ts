import { test } from "node:test";
import assert from "node:assert/strict";
import {
  atAdjustmentBody,
  atHeaders,
  atNoteBody,
  atQuery,
  atTicketBody,
  autotaskZoneOk,
  credsDisplay,
  cwAgreementsPath,
  cwAuthHeader,
  cwCompanySearch,
  cwHeaders,
  cwNoteBody,
  cwQuantityPatch,
  cwStatusPatch,
  cwTicketBody,
  errorCode,
  haloCloseBody,
  haloLineUpdate,
  haloList,
  haloNoteBody,
  haloTicketBody,
  haloTokenForm,
  isLoopbackDevUrl,
  nightlyDue,
  normalizeCwSite,
  normalizeHaloTenant,
  overdueDetails,
  overdueSummary,
  pickValue,
  planQuantity,
  readCreds,
  retryAfterMs,
  safeMessage,
  safeQuantity,
  syncHour,
} from "./core.ts";

const cw = { companyId: "copperline", publicKey: "PubKey1234", privateKey: "PrivKey5678", clientId: "11111111-2222-3333-4444-555555555555" };

/* ------------------------------------------------------------------ ConnectWise */

test("ConnectWise Basic auth is companyId+public:private, base64", () => {
  const h = cwAuthHeader(cw);
  assert.equal(h, `Basic ${btoa("copperline+PubKey1234:PrivKey5678")}`);
  const all = cwHeaders(cw);
  assert.equal(all.clientid, cw.clientId);
  assert.equal(all.authorization, h);
});

test("ConnectWise quantity update is a JSON Patch replace on quantity, never negative or fractional", () => {
  assert.deepEqual(cwQuantityPatch(42), [{ op: "replace", path: "quantity", value: 42 }]);
  assert.deepEqual(cwQuantityPatch(-3), [{ op: "replace", path: "quantity", value: 0 }]);
  assert.deepEqual(cwQuantityPatch(7.9), [{ op: "replace", path: "quantity", value: 7 }]);
});

test("ConnectWise conditions are quoted and encoded", () => {
  const p = cwCompanySearch('Kittredge "Freight"%');
  assert.ok(p.startsWith("/company/companies?conditions="));
  const cond = decodeURIComponent(p.split("conditions=")[1].split("&")[0]);
  assert.equal(cond, 'name like "%Kittredge \\"Freight\\"%" and deletedFlag = false');
  assert.equal(decodeURIComponent(cwAgreementsPath(19).split("conditions=")[1].split("&")[0]), "company/id = 19 and cancelledFlag = false");
});

test("ConnectWise ticket, note and close bodies", () => {
  const t = cwTicketBody({ companyId: "19", boardId: "3", priorityId: "8", summary: "x".repeat(150), details: "who is behind" });
  assert.deepEqual(t, { summary: "x".repeat(100), company: { id: 19 }, board: { id: 3 }, priority: { id: 8 }, initialDescription: "who is behind" });
  assert.equal("priority" in cwTicketBody({ companyId: "19", boardId: "3", priorityId: null, summary: "s", details: "d" }), false);
  assert.deepEqual(cwNoteBody("hi"), { text: "hi", internalAnalysisFlag: true, detailDescriptionFlag: false, resolutionFlag: false });
  assert.deepEqual(cwStatusPatch(77), [{ op: "replace", path: "status", value: { id: 77 } }]);
});

test("ConnectWise site: cloud login sites map to their api- host", () => {
  assert.equal(normalizeCwSite("na.myconnectwise.net"), "https://api-na.myconnectwise.net");
  assert.equal(normalizeCwSite("https://EU.myconnectwise.net/v4_6_release/"), "https://api-eu.myconnectwise.net");
  assert.equal(normalizeCwSite("api-au.myconnectwise.net"), "https://api-au.myconnectwise.net");
  assert.equal(normalizeCwSite("cw.copperline.example"), "https://cw.copperline.example");
  assert.equal(normalizeCwSite(""), null);
});

/* ------------------------------------------------------------------ Autotask */

test("Autotask headers and query body", () => {
  const h = atHeaders({ username: "api@copperline.example", secret: "s3cret", integrationCode: "TRACK1" });
  assert.equal(h.ApiIntegrationCode, "TRACK1");
  assert.equal(h.UserName, "api@copperline.example");
  assert.equal(h.Secret, "s3cret");
  assert.deepEqual(atQuery([{ op: "eq", field: "id", value: 1 }], ["id"]), { IncludeFields: ["id"], filter: [{ op: "eq", field: "id", value: 1 }] });
});

test("Autotask units change through an adjustment of the difference, effective today", () => {
  const now = Date.parse("2026-12-05T18:30:00Z");
  assert.deepEqual(atAdjustmentBody({ contractId: 10, contractServiceId: 20, current: 12, target: 9, now }), {
    contractID: 10,
    contractServiceID: 20,
    effectiveDate: "2026-12-05T00:00:00Z",
    unitChange: -3,
  });
  assert.equal(atAdjustmentBody({ contractId: 1, contractServiceId: 2, current: 0, target: -5, now }).unitChange, 0);
  assert.equal(atAdjustmentBody({ contractId: 1, contractServiceId: 2, current: 4, target: 30, now }).unitChange, 26);
});

test("Autotask ticket and note bodies", () => {
  const now = Date.parse("2026-12-05T00:00:00Z");
  const t = atTicketBody({ companyId: "500", boardId: "29682833", priorityId: "2", summary: "s", details: "d", statusNew: 1, now });
  assert.deepEqual(t, { companyID: 500, title: "s", description: "d", status: 1, priority: 2, queueID: 29682833, dueDateTime: "2026-12-07T00:00:00.000Z" });
  assert.deepEqual(atNoteBody(9, "n", { noteType: 1, publish: 2 }), { ticketID: 9, title: "Dry Run Cyber update", description: "n", noteType: 1, publish: 2 });
});

test("Autotask zone answers must be Autotask https hosts", () => {
  assert.equal(autotaskZoneOk("https://webservices3.autotask.net/atservicesrest/"), "https://webservices3.autotask.net/atservicesrest/");
  assert.equal(autotaskZoneOk("https://webservices14.autotask.net"), "https://webservices14.autotask.net/atservicesrest/");
  for (const bad of ["http://webservices3.autotask.net/atservicesrest/", "https://evil.example/atservicesrest/", "https://autotask.net.evil.example/", "https://webservices3.autotask.net:8443/", "https://u:p@webservices3.autotask.net/", 42, null])
    assert.equal(autotaskZoneOk(bad), null, String(bad));
});

test("picklist values: by label, then default, then fallback", () => {
  const list = [
    { value: "1", label: "New", isDefaultValue: true, isActive: true },
    { value: "5", label: "Complete", isActive: true },
    { value: "8", label: "Old", isActive: false },
  ];
  assert.equal(pickValue(list, { label: /^complete$/i, fallback: 99 }), 5);
  assert.equal(pickValue(list, { label: /^old$/i, fallback: 99 }), 1);
  assert.equal(pickValue([], { fallback: 5 }), 5);
});

/* ------------------------------------------------------------------ Halo */

test("Halo token request is client credentials with scope all", () => {
  const f = new URLSearchParams(haloTokenForm({ clientId: "cid", clientSecret: "a&b=c" }));
  assert.equal(f.get("grant_type"), "client_credentials");
  assert.equal(f.get("scope"), "all");
  assert.equal(f.get("client_secret"), "a&b=c");
});

test("Halo line update names only the one line", () => {
  assert.deepEqual(haloLineUpdate(31, 77, 14), [{ id: 77, ihid: 31, qty_order: 14 }]);
  assert.deepEqual(haloLineUpdate(31, 77, -1), [{ id: 77, ihid: 31, qty_order: 0 }]);
});

test("Halo ticket, note and close bodies are arrays", () => {
  assert.deepEqual(haloTicketBody({ companyId: "12", boardId: "4", priorityId: null, summary: "s", details: "d" }), [{ summary: "s", details: "d", client_id: 12, team_id: 4 }]);
  assert.deepEqual(haloNoteBody(5, "n"), [{ ticket_id: 5, note: "n", outcome: "Private Note", hiddenfromuser: true }]);
  assert.deepEqual(haloCloseBody(5), [{ id: 5, status_id: 9 }]);
  assert.deepEqual(haloList({ clients: [{ id: 1 }] }, "clients"), [{ id: 1 }]);
  assert.deepEqual(haloList([{ id: 2 }], "clients"), [{ id: 2 }]);
  assert.deepEqual(haloList({ nope: 1 }, "clients"), []);
  assert.equal(normalizeHaloTenant("Copperline.HaloPSA.com/"), "https://copperline.halopsa.com");
});

/* ------------------------------------------------------------------ planning, retries, safety */

test("quantities: never below zero, unchanged values skipped", () => {
  assert.equal(safeQuantity(-4), 0);
  assert.equal(safeQuantity("12"), 12);
  assert.equal(safeQuantity(NaN), 0);
  assert.deepEqual(planQuantity(12, 12), { action: "unchanged", from: 12, to: 12 });
  assert.deepEqual(planQuantity(12, 11), { action: "set", from: 12, to: 11 });
  assert.deepEqual(planQuantity(null, 3), { action: "set", from: null, to: 3 });
  assert.deepEqual(planQuantity(5, -2), { action: "set", from: 5, to: 0 });
});

test("retry timing honours Retry-After and stays capped", () => {
  assert.equal(retryAfterMs("2", 1), 2000);
  assert.equal(retryAfterMs("120", 1), 8000);
  assert.equal(retryAfterMs(null, 1), 1000);
  assert.equal(retryAfterMs(null, 3), 4000);
  const now = Date.parse("2026-12-05T00:00:00Z");
  assert.equal(retryAfterMs(new Date(now + 3000).toUTCString(), 1, now), 3000);
  assert.equal(errorCode(401), "auth");
  assert.equal(errorCode(404), "not_found");
  assert.equal(errorCode(429), "rate_limited");
  assert.equal(errorCode(503), "server");
  assert.equal(errorCode(null), "network");
});

test("PSA error text is trimmed and scrubbed of secrets", () => {
  assert.equal(safeMessage('{"message":"Bad key PrivKey5678 for member"}', ["PrivKey5678"]), "Bad key [redacted] for member");
  assert.equal(safeMessage("<html><b>Oops</b></html>"), "Oops");
  assert.equal(safeMessage("x".repeat(500)).length, 200);
});

test("credentials: required fields, and the display never contains a secret", () => {
  assert.equal(readCreds("connectwise", { companyId: "c", publicKey: "p" }).ok, false);
  assert.equal(readCreds("autotask", { username: "nope", secret: "s", integrationCode: "i" }).ok, false);
  const ok = readCreds("connectwise", cw);
  assert.ok(ok.ok);
  const shown = credsDisplay("connectwise", cw);
  assert.ok(!JSON.stringify(shown).includes(cw.privateKey) && !JSON.stringify(shown).includes(cw.publicKey));
  assert.equal(shown.last4, "5678");
  const at = { username: "api@copperline.example", secret: "VerySecret99", integrationCode: "TRACK" };
  assert.ok(!JSON.stringify(credsDisplay("autotask", at)).includes("VerySecret99"));
  const ha = { clientId: "abcd-efgh", clientSecret: "HaloSecret42" };
  assert.ok(!JSON.stringify(credsDisplay("halo", ha)).includes("HaloSecret42"));
});

test("loopback dev URLs: only the literal 127.0.0.1 spelling", () => {
  assert.ok(isLoopbackDevUrl("http://127.0.0.1:9931"));
  assert.ok(isLoopbackDevUrl("http://127.0.0.1:9931/atservicesrest/"));
  for (const bad of ["http://localhost:9931", "http://2130706433:9931", "http://[::1]:9931", "https://127.0.0.1:9931", "http://127.0.0.1:9931@evil.example", "http://127.0.0.1.evil.example:80"])
    assert.equal(isLoopbackDevUrl(bad), false, bad);
});

test("tickets: summary and details name the client, due date and who is behind", () => {
  const f = {
    clientName: "Pinecrest Credit Union",
    dueAt: "2026-11-30T00:00:00.000Z",
    total: 4,
    completed: 1,
    people: [
      { email: "teller1@pinecrest.example", name: "Teller One", behind: "Tuesday" },
      { email: "teller2@pinecrest.example", name: null, behind: "Monday" },
    ],
    link: "https://dryruncyber.com/portal?o=o_1",
  };
  assert.equal(overdueSummary(f), "Security awareness training overdue: Pinecrest Credit Union (3 of 4 unfinished, due 2026-11-30)");
  const d = overdueDetails(f);
  assert.ok(d.includes("Teller One <teller1@pinecrest.example>: behind on Tuesday"));
  assert.ok(d.includes("teller2@pinecrest.example: behind on Monday"));
  assert.ok(d.includes("Client page: https://dryruncyber.com/portal?o=o_1"));
});

test("nightly: once a day, at or after the sync hour", () => {
  const at = (h: number) => Date.parse(`2026-12-05T${String(h).padStart(2, "0")}:10:00Z`);
  assert.deepEqual(nightlyDue(at(6), 7, null), { due: false, day: "2026-12-05" });
  assert.deepEqual(nightlyDue(at(7), 7, null), { due: true, day: "2026-12-05" });
  assert.deepEqual(nightlyDue(at(22), 7, "2026-12-05"), { due: false, day: "2026-12-05" });
  assert.deepEqual(nightlyDue(at(9), 7, "2026-12-04"), { due: true, day: "2026-12-05" });
  assert.equal(syncHour(undefined), 7);
  assert.equal(syncHour("0"), 0);
  assert.equal(syncHour("24"), 7);
});
