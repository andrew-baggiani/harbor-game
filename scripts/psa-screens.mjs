// Screenshots of Integrations → Billing sync and the People list's remove step, against a Worker left running by
// `KEEP=1 node --experimental-strip-types scripts/psa-e2e.mjs`. Writes PNGs to $OUT (default /home/claude/qa/psa).
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { useSignInLink as postSignInLink } from "./e2e-helpers.mjs";

const BASE = process.env.BASE ?? "http://127.0.0.1:8866";
const OUT = process.env.OUT ?? "/home/claude/qa/psa";
mkdirSync(OUT, { recursive: true });

async function cookieFor(email) {
  const r = await fetch(`${BASE}/api/auth/request`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email }) });
  const { devLink } = await r.json();
  const { cookie } = await postSignInLink(BASE, devLink.replace(/^http:\/\/(localhost|127\.0\.0\.1):\d+/, BASE));
  const [name, value] = cookie.split("=");
  return { name, value, domain: "127.0.0.1", path: "/" };
}

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const shots = [];
for (const [w, h, tag] of [
  [1440, 1000, "desktop"],
  [390, 844, "mobile"],
]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: tag === "mobile" ? 2 : 1 });
  await ctx.addCookies([await cookieFor("admin@copperline.example")]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}/portal`, { waitUntil: "networkidle" });
  // The partner nav: Integrations (on phones it sits behind the menu).
  const nav = page.getByRole("button", { name: "Integrations" }).first();
  if (!(await nav.isVisible().catch(() => false))) await page.getByRole("button", { name: /menu/i }).first().click().catch(() => {});
  await page.getByRole("button", { name: "Integrations" }).first().click();
  await page.getByTestId("billing-sync").waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/billing-sync-${tag}.png`, fullPage: true });
  shots.push(`billing-sync-${tag}.png`);
  if (tag === "desktop") {
    await page.getByRole("button", { name: "Preview changes" }).click();
    await page.getByTestId("sync-result").waitFor();
    await page.getByTestId("sync-result").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/preview-${tag}.png` });
    shots.push(`preview-${tag}.png`);
    await page.getByRole("button", { name: /^(Map|Change) Pinecrest/ }).click();
    await page.getByTestId("map-sheet").waitFor();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: `${OUT}/map-sheet-${tag}.png` });
    shots.push(`map-sheet-${tag}.png`);
    await page.keyboard.press("Escape");
    await page.getByTestId("psa-help").scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${OUT}/help-${tag}.png` });
    shots.push(`help-${tag}.png`);
  }
  // People list: select and remove.
  await page.goto(`${BASE}/portal?o=${process.env.ORG ?? ""}`, { waitUntil: "networkidle" });
  const box = page.getByRole("checkbox", { name: /^Select / }).first();
  if (await box.isVisible().catch(() => false)) {
    await box.check();
    await page.screenshot({ path: `${OUT}/people-selected-${tag}.png` });
    shots.push(`people-selected-${tag}.png`);
    await page.getByRole("button", { name: /^Remove / }).first().click();
    await page.getByTestId("confirm-remove").waitFor();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/people-remove-confirm-${tag}.png` });
    shots.push(`people-remove-confirm-${tag}.png`);
  }
  console.log(tag, errors.length ? `page errors: ${errors.join(" | ")}` : "no page errors");
  await ctx.close();
}
await browser.close();
console.log(shots.map((s) => `${OUT}/${s}`).join("\n"));
