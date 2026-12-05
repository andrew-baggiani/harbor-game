import { createFileRoute } from "@tanstack/react-router";
import { getDb } from "@/server/env";
import { PLAN } from "@/server/billing";
import { publicSpotsLeft } from "@/server/pilot";

// Public: how many Founding Partner spots are left (confirmed partners only; unvetted instant approvals don't count), for the partners page. Cached briefly at the edge.
export const Route = createFileRoute("/api/spots")({
  server: {
    handlers: {
      GET: async () => {
        const db = await getDb();
        const left = db ? await publicSpotsLeft(db).catch(() => null) : null;
        return new Response(JSON.stringify({ left, total: PLAN.foundingPartnerSpots }), {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
        });
      },
    },
  },
});
