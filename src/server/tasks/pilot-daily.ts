// Daily at 14:00 UTC (9 AM Eastern): Founding Partner Pilot nudges and the owner's digest.
// Wired as a Cloudflare Cron Trigger by the nitro config in vite.config.ts (scheduledTasks).
import { defineTask } from "nitro/task";
import { getEnv } from "@/server/env";
import { runPilotDaily } from "@/server/pilot";

export default defineTask({
  meta: { name: "pilot:daily", description: "Founding Partner Pilot nudges and owner digest" },
  async run() {
    const env = await getEnv();
    if (!env.DB) return { result: "no database binding (preview or local), skipped" };
    const out = await runPilotDaily(env.DB, env);
    return { result: `${out.founders} founding partners, ${out.nudges} nudges sent, digest ${out.digest ? "sent" : "skipped"}` };
  },
});
