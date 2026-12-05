import { isOwner } from "@/server/billing";
import { createFileRoute } from "@tanstack/react-router";
import { guard, requireAccess } from "@/server/auth";
import { isPackage } from "@/content/week/packages";
import { assertPartnerAdmin, createOrg, createPartner, partnerOverview } from "@/server/db";
import { partnerDefault, savePartnerDefault } from "@/server/program";
import { sendPartnerReport } from "@/server/report";
import { cleanProgram, type Program } from "@/content/week/program";
import { bad, json, readJson } from "@/server/http";

// GET ?partner= → client orgs with completion. POST { action: "create" | "createOrg", ... }.
export const Route = createFileRoute("/api/partner")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const partnerId = new URL(request.url).searchParams.get("partner");
          if (!partnerId) return bad("partner required");
          const orgs = await partnerOverview(ctx.db, ctx.access, partnerId);
          return json({ orgs, defaultProgram: await partnerDefault(ctx.db, partnerId) });
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await requireAccess(request);
          if (ctx instanceof Response) return ctx;
          const body = await readJson<{
            action?: string;
            name?: string;
            partnerId?: string;
            domain?: string;
            shifts?: string[];
            pace?: string;
            windowDays?: number;
            /** Package (short | full | week) and add-ons (newHire, drills). src/content/week/packages.ts */
            package?: string;
            extras?: { newHire?: boolean; drills?: boolean };
          }>(request);
          // The program new clients start on (each client's admin can still change theirs).
          if (body?.action === "defaultProgram" && body.partnerId) {
            assertPartnerAdmin(ctx.access, body.partnerId);
            const p = cleanProgram({
              shifts: Array.isArray(body.shifts) ? body.shifts.map(String) : undefined,
              pace: body.pace as Program["pace"],
              windowDays: body.windowDays,
              package: isPackage(body.package) ? body.package : undefined,
              extras: { newHire: !!body.extras?.newHire, drills: !!body.extras?.drills },
            });
            return json({ defaultProgram: await savePartnerDefault(ctx.db, body.partnerId, p) });
          }
          // A preview of this month's report, to the person asking.
          if (body?.action === "reportPreview" && body.partnerId) {
            assertPartnerAdmin(ctx.access, body.partnerId);
            const sent = await sendPartnerReport(ctx.db, ctx.env, body.partnerId, { to: [ctx.access.user.email], preview: true });
            return json({ sent, to: ctx.access.user.email });
          }
          const name = body?.name?.trim().slice(0, 120);
          if (!name) return bad("Name required");
          if (body?.action === "create") {
            // Partner workspaces come from an approved application (/partners), not self-serve.
            if (!isOwner(ctx.env, ctx.access)) return bad("Partner access comes with an approved application. Apply at dryruncyber.com/partners.", 403);
            return json(await createPartner(ctx.db, ctx.access, name));
          }
          if (body?.action === "createOrg" && body.partnerId)
            return json(
              await createOrg(ctx.db, ctx.access, {
                name,
                partnerId: body.partnerId,
                domain: body.domain?.trim() || null,
                package: isPackage(body.package) ? body.package : null,
              }),
            );
          return bad("Unknown action");
        }),
    },
  },
});
