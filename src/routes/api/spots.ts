import { createFileRoute } from "@tanstack/react-router";
import { getDb } from "@/server/env";
import { PLAN } from "@/server/billing";
import { foundingSpotsLeft } from "@/server/pilot";

// Public: how many Founding Partner spots are left, for the partners page. Cached briefly at the edge.
export const Route = createFileRoute("/api/spots")({
  server: {
    handlers: {
      GET: async () => {
        const db = await getDb();
        const left = db ? await foundingSpotsLeft(db).catch(() => null) : null;
        return new Response(JSON.stringify({ left, total: PLAN.foundingPartnerSpots }), {
          headers: { "content-type": "application/json", "cache-control": "public, max-age=60" },
        });
      },
    },
  },
});
