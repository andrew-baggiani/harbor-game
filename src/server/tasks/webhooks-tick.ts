// Every five minutes: webhook retries (backoff in src/server/api/core.ts), the hourly client.overdue scan, and
// pruning old deliveries. Wired as a Cloudflare Cron Trigger by the nitro config in vite.config.ts (scheduledTasks).
import { defineTask } from "nitro/task";
import { getEnv } from "@/server/env";
import { webhookTick } from "@/server/api/events";

export default defineTask({
  meta: { name: "webhooks:tick", description: "Webhook retries, the client.overdue scan and the nightly PSA billing sync" },
  async run() {
    const env = await getEnv();
    if (!env.DB) return { result: "no database binding (preview or local), skipped" };
    const out = await webhookTick(env.DB, env);
    return { result: `${out.sent} sent, ${out.failed} failed${out.overdue ? `, overdue scan: ${out.overdue.checked} checked, ${out.overdue.emitted} emitted` : ""}${out.psa ? `, PSA nightly sync for ${out.psa} partner(s)` : ""}` };
  },
});
