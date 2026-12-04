// Monthly at 13:00 UTC on the 1st (8 AM Eastern): the training report to every MSP and direct customer admin.
// Wired as a Cloudflare Cron Trigger by the nitro config in vite.config.ts (scheduledTasks).
import { defineTask } from "nitro/task";
import { getEnv } from "@/server/env";
import { runMonthlyReports } from "@/server/report";

export default defineTask({
  meta: { name: "reports:monthly", description: "Monthly training report to partners and direct customers" },
  async run() {
    const env = await getEnv();
    if (!env.DB) return { result: "no database binding (preview or local), skipped" };
    const out = await runMonthlyReports(env.DB, env);
    return { result: `${out.partners} partners, ${out.direct} direct customers, ${out.sent} reports sent` };
  },
});
