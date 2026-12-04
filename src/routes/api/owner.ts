import { createFileRoute } from "@tanstack/react-router";
import { context, guard } from "@/server/auth";
import { isOwner } from "@/server/billing";
import { bad, json, readJson } from "@/server/http";
import {
  accountDetail,
  addAdmin,
  addNote,
  confirmFounding,
  createAccount,
  deleteAccount,
  deleteNote,
  endTrialNow,
  extendPlan,
  giveNfr,
  ownerOverview,
  ownerTimeline,
  recentAudit,
  removeMember,
  renameAccount,
  sendSignIn,
  setCrm,
  setDomain,
  setSeats,
  startTrialFor,
} from "@/server/owner";

type Body = {
  action?: string;
  account?: string;
  stage?: string | null;
  followUp?: number | null;
  text?: string;
  id?: string;
  name?: string;
  email?: string;
  domain?: string | null;
  orgId?: string;
  partnerId?: string;
  membershipId?: string;
  days?: number;
  seats?: number;
  confirm?: string;
  kind?: "msp" | "direct";
};

// Owner only. GET → overview; ?account=<key> → notes and history; ?detail=<key> → clients, learners, admins, plans;
// ?audit=1 → the activity log. POST { action, … } → the management actions below. Every POST is audited.
export const Route = createFileRoute("/api/owner")({
  server: {
    handlers: {
      GET: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          if (!isOwner(ctx.env, ctx.access)) return bad("Not allowed.", 403);
          const q = new URL(request.url).searchParams;
          const account = q.get("account");
          if (account) return json(await ownerTimeline(ctx.db, account));
          const detail = q.get("detail");
          if (detail) {
            try {
              return json(await accountDetail(ctx.db, detail));
            } catch (err) {
              return bad((err as Error).message, 404);
            }
          }
          if (q.get("audit"))
            return json({ audit: await recentAudit(ctx.db, Number(q.get("limit")) || 150) });
          return json(await ownerOverview(ctx.db));
        }),
      POST: async ({ request }) =>
        guard(async () => {
          const ctx = await context(request);
          if (ctx instanceof Response) return ctx;
          if (!isOwner(ctx.env, ctx.access)) return bad("Not allowed.", 403);
          const b = (await readJson<Body>(request)) ?? {};
          const origin = new URL(request.url).origin;
          const key = b.account ?? "";
          try {
            switch (b.action) {
              case "createAccount":
                return json(
                  await createAccount(ctx.db, ctx.env, origin, {
                    kind: b.kind === "msp" ? "msp" : "direct",
                    name: b.name ?? "",
                    adminEmail: b.email,
                    domain: b.domain ?? undefined,
                    trialDays: b.days,
                  }),
                );
              case "crm":
                await setCrm(ctx.db, key, { stage: b.stage, followUp: b.followUp });
                break;
              case "note":
                await addNote(ctx.db, key, b.text ?? "");
                break;
              case "deleteNote":
                if (!b.id) return bad("Which note?");
                await deleteNote(ctx.db, key, b.id);
                break;
              case "rename":
                await renameAccount(ctx.db, key, b.name ?? "");
                break;
              case "domain":
                if (!b.orgId) return bad("Which workspace?");
                await setDomain(ctx.db, b.orgId, b.domain ?? null);
                break;
              case "addAdmin":
                return json({
                  ok: true,
                  ...(await addAdmin(ctx.db, ctx.env, origin, key, b.email ?? "")),
                });
              case "removeMember":
                if (!b.membershipId) return bad("Who?");
                await removeMember(ctx.db, key, b.membershipId);
                break;
              case "sendSignIn": {
                const out = await sendSignIn(ctx.db, ctx.env, origin, b.email ?? "");
                return json({ ok: true, emailed: out.emailed });
              }
              case "extend":
                if (!b.orgId) return bad("Which workspace?");
                await extendPlan(ctx.db, b.orgId, Number(b.days) || 7);
                break;
              case "endTrial":
                if (!b.orgId) return bad("Which workspace?");
                await endTrialNow(ctx.db, b.orgId);
                break;
              case "startTrial":
                if (!b.orgId) return bad("Which workspace?");
                await startTrialFor(ctx.db, b.orgId, Number(b.days) || 14, Number(b.seats) || 10);
                break;
              case "nfr":
                if (!b.orgId) return bad("Which workspace?");
                await giveNfr(ctx.db, b.orgId);
                break;
              case "seats":
                if (!b.orgId) return bad("Which workspace?");
                await setSeats(ctx.db, b.orgId, Number(b.seats) || 0);
                break;
              case "confirmFounding":
                if (!b.partnerId) return bad("Which partner?");
                await confirmFounding(ctx.db, b.partnerId);
                break;
              case "deleteAccount":
                return json({ ok: true, ...(await deleteAccount(ctx.db, key, b.confirm ?? "")) });
              default:
                return bad("Unknown action.");
            }
            return json({ ok: true });
          } catch (err) {
            return bad((err as Error).message);
          }
        }),
    },
  },
});
