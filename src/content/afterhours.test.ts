import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEVICE_START,
  FILES,
  FILE_IDS,
  MISSION_IDS,
  NIGHT_MAIL,
  SLIPS,
  VISITORS,
  badgeCalls,
  cleanIds,
  deviceContact,
  deviceStep,
  nightReport,
  nightShiftLabel,
  tierOf,
} from "./afterhours.ts";
import { EMPTY_PLAYBOOK, SAMPLE_PLAYBOOK, resolvePlaybook } from "./playbook.ts";

const PB = resolvePlaybook({}, SAMPLE_PLAYBOOK, {});

test("tiers: bronze for any mission, silver for all four, gold adds every file", () => {
  assert.equal(tierOf(0, 5), null);
  assert.equal(tierOf(1, 0), "bronze");
  assert.equal(tierOf(3, 5), "bronze");
  assert.equal(tierOf(4, 4), "silver");
  assert.equal(tierOf(4, 5), "gold");
  assert.equal(nightShiftLabel("gold"), "Night shift: gold");
  assert.equal(nightShiftLabel(null), "");
});

test("the sweep has the five slips the brief names, and every fix is used", () => {
  assert.deepEqual(SLIPS.map((s) => s.id).sort(), ["badge", "bankform", "laptop", "payroll", "sticky"]);
  assert.deepEqual([...new Set(SLIPS.map((s) => s.fix))].sort(), ["collect", "lock", "return", "shred"]);
});

test("badge audit: a real coworker, a vendor with no appointment, a forgot-my-badge; one best call each", () => {
  assert.equal(VISITORS.length, 3);
  for (const v of VISITORS) assert.equal(Object.values(v.outcomes).filter((o) => o.outcome === "good").length, 1, v.id);
  assert.equal(VISITORS.find((v) => v.id === "dev")!.outcomes.letIn.outcome, "good");
  assert.equal(VISITORS.find((v) => v.id === "vendor")!.outcomes.letIn.outcome, "slip");
  assert.equal(VISITORS.find((v) => v.id === "forgot")!.outcomes.call.outcome, "good");
  // The helpdesk call uses the client's own number.
  assert.match(badgeCalls(PB)[1].label, /555-0142/);
  assert.match(badgeCalls(EMPTY_PLAYBOOK)[1].label, /IT Service Desk/);
});

test("the night inbox: six items, a mix, with an MFA-fatigue push and a lookalike-domain invoice", () => {
  assert.equal(NIGHT_MAIL.length, 6);
  const phish = NIGHT_MAIL.filter((m) => m.phish);
  assert.ok(phish.length >= 2 && phish.length <= 4);
  assert.ok(NIGHT_MAIL.some((m) => m.phish && m.kind === "push" && /request/i.test(m.subject)));
  const invoice = NIGHT_MAIL.find((m) => m.id === "invoice")!;
  assert.ok(invoice.phish && /to11brook/.test(invoice.address));
  // The report button follows the playbook's method.
  assert.match(nightReport(PB).label, /security@pinecrest\.example/);
  assert.equal(nightReport(EMPTY_PLAYBOOK).label, "Report phish");
});

test("the device: never touch it; photo, step back, then report to the after-hours line", () => {
  let s = DEVICE_START;
  const u = deviceStep(s, "unplug", PB);
  assert.equal(u.outcome, "slip");
  assert.equal(u.state.touched, true);
  assert.equal(deviceStep(s, "report", PB).state.report, false);
  s = deviceStep(s, "photo", PB).state;
  assert.equal(deviceStep(s, "report", PB).state.report, false);
  s = deviceStep(s, "back", PB).state;
  const r = deviceStep(s, "report", PB);
  assert.equal(r.state.report, true);
  assert.match(r.line, /555-0199/);
  assert.match(deviceContact(EMPTY_PLAYBOOK), /IT Service Desk/);
});

test("ids from storage or the wire are filtered to known ones", () => {
  assert.deepEqual(cleanIds(["device", "x", "sweep", "sweep"], MISSION_IDS), ["sweep", "device"]);
  assert.deepEqual(cleanIds("nope", FILE_IDS), []);
  assert.equal(FILES.length, 5);
});

test("only Harbor's own cast: no stock sample names, .example domains, 555-01xx numbers", () => {
  const all = JSON.stringify({ SLIPS, VISITORS, NIGHT_MAIL, FILES });
  assert.doesNotMatch(all, /northbridge|northwind|northgate|contoso|acme|fabrikam|globex|initech|microsoft|google/i);
  for (const m of all.match(/[a-z0-9.-]+@[a-z0-9.-]+/gi) ?? []) assert.match(m, /\.example$/, m);
  for (const n of all.match(/\b\d{3}-\d{4}\b/g) ?? []) assert.match(n, /^555-01\d\d$/, n);
});
