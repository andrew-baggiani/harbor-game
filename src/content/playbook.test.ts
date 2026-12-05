import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_PLAYBOOK,
  PlaybookError,
  SAMPLE_PLAYBOOK,
  cleanText,
  cleanUrl,
  coveredTopics,
  hasProcedures,
  mondayChoiceLine,
  practicedStatement,
  readStored,
  reportControl,
  resolvePlaybook,
  sanitizePlaybook,
  scenarioLine,
  summaryRows,
  topicLine,
  validPhone,
} from "./playbook.ts";

const MSP = { helpdeskName: "Copperline Helpdesk", helpdeskPhone: "555-0142", helpdeskEmail: "help@copperline.example", phishMethod: "button" as const };

test("org overrides win, absent keys inherit the MSP's default", () => {
  const pb = resolvePlaybook(MSP, { phishMethod: "forward", phishAddress: "security@pinecrest.example" }, { companyName: "Pinecrest Credit Union" });
  assert.equal(pb.helpdeskName, "Copperline Helpdesk");
  assert.equal(pb.sources.helpdeskName, "partner");
  assert.equal(pb.phishMethod, "forward");
  assert.equal(pb.sources.phishMethod, "org");
  assert.equal(pb.companyName, "Pinecrest Credit Union");
  assert.equal(pb.sources.companyName, "derived");
});

test("an org's deliberate blank overrides the default instead of inheriting", () => {
  const pb = resolvePlaybook(MSP, { helpdeskPhone: "" }, {});
  assert.equal(pb.helpdeskPhone, "");
  assert.equal(pb.sources.helpdeskPhone, "org");
  assert.equal(pb.helpdeskName, "Copperline Helpdesk");
});

test("company name and logo never come from the MSP", () => {
  const pb = resolvePlaybook({ companyName: "Copperline Networks", logo: "data:image/png;base64,AAAA" } as never, {}, { companyName: "Kittredge Freight" });
  assert.equal(pb.companyName, "Kittredge Freight");
  assert.equal(pb.logo, "");
  assert.deepEqual(sanitizePlaybook({ companyName: "X", logo: "data:image/png;base64,AAAA", helpdeskName: "Y" }, "partner"), { helpdeskName: "Y" });
});

test("an org's own company name beats the derived one; a blank one falls back to nothing", () => {
  assert.equal(resolvePlaybook({}, { companyName: "Summit Ortho" }, { companyName: "Summit Orthopedics LLC" }).companyName, "Summit Ortho");
  assert.equal(resolvePlaybook({}, { companyName: "" }, { companyName: "Summit Orthopedics" }).companyName, "");
});

test("nothing set: empty, no procedures, no lines, generic report control", () => {
  const pb = resolvePlaybook(null, null, {});
  assert.equal(hasProcedures(pb), false);
  assert.deepEqual(coveredTopics(pb), []);
  for (const t of ["phish", "payment", "visitor", "mfa", "usb", "it"] as const) assert.equal(topicLine(pb, t), "");
  assert.equal(reportControl(pb, "Report phish").label, "Report phish");
  assert.equal(practicedStatement(pb), "");
  assert.deepEqual(summaryRows(EMPTY_PLAYBOOK), []);
});

test("sanitizing strips control and bidi characters and angle brackets, collapses space, caps length", () => {
  assert.equal(cleanText("  Copper\u0000line‮ Help\ndesk <b>  ", 40), "Copper line Help desk b");
  assert.equal(cleanText("x".repeat(500), 40).length, 40);
  const out = sanitizePlaybook({ helpdeskName: "Copperline\tHelpdesk​", visitorRule: "a".repeat(400) }, "org");
  assert.equal(out.helpdeskName, "Copperline Helpdesk");
  assert.equal(out.visitorRule?.length, 120);
});

test("emails, phones and URLs are checked", () => {
  assert.throws(() => sanitizePlaybook({ helpdeskEmail: "not an email" }, "org"), PlaybookError);
  assert.throws(() => sanitizePlaybook({ phishAddress: "a@b" }, "org"), PlaybookError);
  assert.throws(() => sanitizePlaybook({ helpdeskPhone: "call me" }, "org"), PlaybookError);
  assert.throws(() => sanitizePlaybook({ phishMethod: "carrier pigeon" }, "org"), PlaybookError);
  assert.throws(() => sanitizePlaybook({ helpdeskPortal: "http://help.copperline.example" }, "org"), PlaybookError);
  assert.throws(() => sanitizePlaybook({ helpdeskPortal: "javascript:alert(1)" }, "org"), PlaybookError);
  assert.throws(() => sanitizePlaybook({ logo: "data:image/svg+xml;base64,PHN2Zz4=" }, "org"), PlaybookError);
  for (const ok of ["555-0142", "+1 (555) 010-0142", "555 0142 ext 12", "ext 4100", "4100"]) assert.equal(validPhone(ok), true, ok);
  for (const bad of ["12", "555-0142; DROP", "+", "phone"]) assert.equal(validPhone(bad), false, bad);
  assert.equal(cleanUrl("help.copperline.example/portal"), "https://help.copperline.example/portal");
  assert.equal(cleanUrl("https://user:pw@help.copperline.example"), null);
  assert.equal(cleanUrl("https://localhost"), null);
  assert.equal(sanitizePlaybook({ helpdeskPortal: "https://help.copperline.example/" }, "org").helpdeskPortal, "https://help.copperline.example");
});

test("errors name the field", () => {
  try {
    sanitizePlaybook({ helpdeskPhone: "nope" }, "partner");
    assert.fail("should throw");
  } catch (e) {
    assert.equal((e as PlaybookError).field, "helpdeskPhone");
  }
});

test("absent keys stay absent; blanks stay blank; unknown keys drop", () => {
  assert.deepEqual(sanitizePlaybook({ helpdeskName: "", bogus: "x", helpdeskPhone: undefined }, "org"), { helpdeskName: "" });
});

test("stored records are read leniently: one bad field doesn't lose the rest", () => {
  const out = readStored(JSON.stringify({ helpdeskName: "Copperline Helpdesk", helpdeskPhone: "nope", phishMethod: "forward" }), "org");
  assert.deepEqual(out, { helpdeskName: "Copperline Helpdesk", phishMethod: "forward" });
  assert.deepEqual(readStored("{not json", "org"), {});
});

test("debrief lines use the company's own procedure", () => {
  const pb = resolvePlaybook({}, SAMPLE_PLAYBOOK, {});
  assert.equal(
    scenarioLine(pb, "MON-02-phishing"),
    "The right move at Pinecrest Credit Union: forward it to security@pinecrest.example, and call Copperline Helpdesk at 555-0142 if you clicked anything.",
  );
  assert.match(mondayChoiceLine(pb, "wire-call"), /call the vendor on the number already on file, then get a second approval\.$/);
  assert.match(mondayChoiceLine(pb, "door-hold"), /^The rule at Pinecrest Credit Union: everyone signs in at the front desk\. Not sure about someone\? Call Copperline Helpdesk at 555-0142\.$/);
  assert.match(scenarioLine(pb, "MON-07-signin"), /After hours: Copperline on-call at 555-0199\.$/);
  assert.match(scenarioLine(pb, "MON-04-usb"), /Hand it to Copperline Helpdesk at 555-0142\./);
  assert.equal(scenarioLine(pb, "MON-09-cleandesk"), "");
  assert.equal(practicedStatement(pb), "Staff practiced Pinecrest Credit Union's own reporting procedure.");
});

test("a method that can't be followed gives no phishing line (falls back)", () => {
  assert.equal(topicLine(resolvePlaybook({}, { phishMethod: "forward" }, {}), "phish"), "");
  assert.equal(topicLine(resolvePlaybook({}, { phishMethod: "call" }, {}), "phish"), "");
  // Forwarding falls back to the helpdesk email when no phish address is set.
  assert.match(topicLine(resolvePlaybook({}, { phishMethod: "forward", helpdeskEmail: "help@copperline.example" }, {}), "phish"), /forward it to help@copperline\.example/);
});

test("the inbox report control matches the method", () => {
  const base = { helpdeskName: "Copperline Helpdesk", helpdeskPhone: "555-0142" };
  assert.equal(reportControl(resolvePlaybook({}, { ...base, phishMethod: "button" }, {}), "Report phish").label, "Report phishing");
  assert.equal(reportControl(resolvePlaybook({}, { ...base, phishMethod: "forward", phishAddress: "security@pinecrest.example" }, {}), "x").label, "Forward to security@pinecrest.example");
  assert.equal(reportControl(resolvePlaybook({}, { ...base, phishMethod: "call" }, {}), "x").label, "Report: call Copperline Helpdesk · 555-0142");
});
