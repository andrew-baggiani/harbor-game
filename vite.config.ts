import { join } from "node:path";
import { defineConfig } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { nitro } from "nitro/vite";
// @ts-expect-error JS plugin alongside the TS vite config
import { grokPwaPlugin } from "./scripts/grok-pwa-plugin.mjs";
// @ts-expect-error JS plugin alongside the TS vite config
import { appEnvPlugin } from "./scripts/app-env-plugin.mjs";

/**
 * Own hosting: `DEPLOY_TARGET=cloudflare` builds a Cloudflare Worker (see wrangler.jsonc)
 * Worker Previews (`wrangler preview`, run on every pull request) need a `previews` block. It has no D1 binding on
 * purpose, so a Preview can never read or write the production portal database: the portal API answers 503 there.
 * without the Grok-only chrome (the "Created with Grok" badge injector and PWA middleware).
 * Unset, the build is unchanged for the Grok / Vercel deploy.
 */
const CLOUDFLARE = process.env.DEPLOY_TARGET === "cloudflare";

// `0.0.0.0:8080` is the live-preview contract — don't change host/port.
// The dev server starts once `src/router.tsx` and `src/routes/` exist — see
// AGENTS.md § "First scaffold".
export default defineConfig(({ command, isPreview }) => ({
  server: {
    host: "0.0.0.0",
    port: 8080,
    strictPort: true,
  },
  preview: {
    host: "127.0.0.1",
    port: 8081,
    strictPort: true,
  },
  resolve: { tsconfigPaths: true },
  plugins: [
    // Dev-only /__app-env, read by scripts/check-auth-invariant.mjs.
    appEnvPlugin(),
    // PWA head + ?install=1 tutorial page; runs before Start/Nitro. Grok hosting only.
    ...(CLOUDFLARE ? [] : [grokPwaPlugin()]),
    tailwindcss(),
    tanstackStart(),
    ...(command === "build" || isPreview
      ? [
          nitro(
            CLOUDFLARE
              ? {
                  preset: "cloudflare_module",
                  // Founding Partner Pilot: daily nudges and owner digest (Cloudflare Cron Trigger, 9 AM Eastern).
                  experimental: { tasks: true },
                  tasks: {
                    "pilot:daily": { handler: join(process.cwd(), "src/server/tasks/pilot-daily.ts"), description: "Founding Partner Pilot nudges and owner digest" },
                    // The monthly training report to every MSP and direct customer (1st of the month, 8 AM Eastern).
                    "reports:monthly": { handler: join(process.cwd(), "src/server/tasks/reports-monthly.ts"), description: "Monthly training report" },
                    // Webhook retries with backoff and the hourly client.overdue scan (public API, /developers).
                    "webhooks:tick": { handler: join(process.cwd(), "src/server/tasks/webhooks-tick.ts"), description: "Webhook retries and overdue scan" },
                  },
                  scheduledTasks: { "0 14 * * *": ["pilot:daily"], "0 13 1 * *": ["reports:monthly"], "*/5 * * * *": ["webhooks:tick"] },
                  cloudflare: { wrangler: { name: "harbor-game", ai: { binding: "AI" }, ratelimits: [{ name: "CHAT_LIMIT", namespace_id: "1001", simple: { limit: 10, period: 60 } }], d1_databases: [{ binding: "DB", database_name: "dryrun-portal", database_id: "e5af5bcc-b08c-42d6-a30f-36c66d136caa" }], previews: { ai: { binding: "AI" }, ratelimits: [{ name: "CHAT_LIMIT", namespace_id: "1002", simple: { limit: 10, period: 60 } }] } } as Record<string, unknown> } }
              : {
                  preset: "vercel",
                  // Auto-registers server/middleware/* (the PWA install page +
                  // manifest + head-tag middleware). Nitro v3 defaults serverDir to
                  // false, so removing this silently unwires /?install=1 on deploys.
                  serverDir: "./server",
                },
          ),
        ]
      : []),
    viteReact(),
  ],
}));
