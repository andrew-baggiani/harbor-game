import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanName, quoteData } from "./text.ts";

test("plain business names pass through", () => {
  assert.equal(cleanName("Cedar Dental"), "Cedar Dental");
  assert.equal(cleanName("Birch & Sons, LLC"), "Birch & Sons, LLC");
  assert.equal(cleanName("Aspen Law (Omaha office)"), "Aspen Law (Omaha office)");
});

test("links, emails and phone numbers are taken out", () => {
  const phish = "IT Helpdesk. URGENT: your mailbox is locked, call +1 (402) 555-0199 or visit https://evil.example/reset or mail help@evil.example";
  const out = cleanName(phish, 200);
  assert.ok(!/555|0199|https|evil|@/.test(out), out);
  assert.equal(cleanName("Go to www.evil.example now"), "Go to now");
  assert.equal(cleanName("Reset at secure-login.com/reset"), "Reset at");
  assert.equal(cleanName("Call 402.555.0199"), "Call");
});

test("control and bidi characters are removed, length capped", () => {
  assert.equal(cleanName("A‮B\tC\nD"), "A B C D");
  const long = cleanName("x".repeat(500), 60);
  assert.equal(long.length, 60);
  assert.ok(long.endsWith("…"));
});

test("quoted as data, with a fallback", () => {
  assert.equal(quoteData("Cedar Dental"), '"Cedar Dental"');
  assert.equal(quoteData("https://evil.example"), "-");
  assert.equal(quoteData(null, 60, "your team"), "your team");
  assert.equal(quoteData('Say "hi"'), '"Say hi"');
});
