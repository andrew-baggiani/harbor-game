import { test } from "node:test";
import assert from "node:assert/strict";
import { isBusinessEmail, outsideAdminDomain } from "./domains.ts";

test("business vs free mail", () => {
  assert.equal(isBusinessEmail("ops@cedardental.test"), true);
  assert.equal(isBusinessEmail("someone@gmail.com"), false);
  assert.equal(isBusinessEmail("x@Outlook.com"), false);
});

test("a business admin may invite colleagues on the same domain and its subdomains", () => {
  assert.deepEqual(outsideAdminDomain("ops@cedardental.test", ["a@cedardental.test", "b@clinic.cedardental.test"]), []);
  assert.deepEqual(outsideAdminDomain("ops@cedardental.test", ["a@cedardental.test", "victim@bank.example", "x@cedardental.test.evil.example"]), ["victim@bank.example", "x@cedardental.test.evil.example"]);
  assert.deepEqual(outsideAdminDomain("ops@cedardental.test", ["a@evilcedardental.test"]), ["a@evilcedardental.test"]);
});

test("a free-mail admin may invite only themselves", () => {
  assert.deepEqual(outsideAdminDomain("me@gmail.com", ["me@gmail.com"]), []);
  assert.deepEqual(outsideAdminDomain("me@gmail.com", ["friend@gmail.com", "me@gmail.com"]), ["friend@gmail.com"]);
});
