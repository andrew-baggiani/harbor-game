// Bakes every decision's app screen (src/content/week/screens.ts) into the 3D monitor and phone textures.
// Usage: start the site (wrangler dev or npm run dev), then: node scripts/render-screens.mjs http://localhost:8799
// Writes public/assets/textures/ui/<beat>-a.webp and <beat>-b.webp. Needs Playwright and sharp.
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import sharp from "sharp";

const base = process.argv[2] ?? "http://localhost:8799";
const src = fs.readFileSync("src/content/week/screens.ts", "utf8");
const ids = [...src.matchAll(/^ {2}"([A-Z]{2,3}-\d{2}-[a-z-]+)": \{/gm)].map((m) => m[1]);
const hasB = new Set([...src.matchAll(/^ {2}"([A-Z]{2,3}-\d{2}-[a-z-]+)": \{[\s\S]*?^ {2}\},/gm)].filter((m) => /^ {4}b: /m.test(m[0])).map((m) => m[1]));
const out = "public/assets/textures/ui";
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 844 }, deviceScaleFactor: 1 });
let n = 0;
for (const id of ids)
  for (const side of hasB.has(id) ? ["a", "b"] : ["a"]) {
    await page.goto(`${base}/lab/screens?id=${id}&b=${side === "b" ? 1 : 0}`, { waitUntil: "networkidle" });
    const el = await page.waitForSelector("#screen");
    const png = await el.screenshot();
    const meta = await sharp(png).metadata();
    // Phones at full size; desktops at 1024 wide, plenty for a monitor in the room.
    const img = meta.width > 600 ? sharp(png).resize({ width: 1024 }) : sharp(png);
    await img.webp({ quality: 82 }).toFile(path.join(out, `${id}-${side}.webp`));
    n++;
  }
await browser.close();
console.log(`${n} textures written to ${out}`);
