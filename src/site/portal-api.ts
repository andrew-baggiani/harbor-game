// Small client for the portal API routes.
export type Membership = {
  role: "partner_admin" | "org_admin" | "learner";
  orgId: string | null;
  orgName: string | null;
  partnerId: string | null;
  partnerName: string | null;
  displayName: string | null;
};
export type Brand = { name: string; logo: string | null };
export type Me = { user: { id: string; email: string } | null; learnerOrg?: string | null; learnerOrgs?: string[]; memberships?: Membership[]; canPlay?: boolean; owner?: boolean; done?: string[]; allShifts?: boolean; program?: { program: import("@/content/week/program").Program; start: number } | null; brand?: Brand | null; nightShift?: { tier: "bronze" | "silver" | "gold" | null; missions: number; files: number } | null };
export type Learner = {
  userId: string;
  email: string;
  displayName: string | null;
  role: string;
  /** Invited, but they already had an account and haven't accepted yet. */
  pending?: boolean;
  monday: "Not started" | "In progress" | "Complete";
  score: number;
  lastActive: number | null;
  week?: Record<string, "Complete" | "In progress">;
  tracks?: string[];
  lastReminder?: number | null;
  /** Seconds across finished shifts: on the decisions vs. optional exploring. */
  time?: { onTask: number; exploring: number } | null;
  /** When their program schedule started. */
  start?: number;
  /** After Hours bonus: the cosmetic "Night shift" tier. Never part of status, score or evidence. */
  nightShift?: "bronze" | "silver" | "gold" | null;
};
export type OrgDetail = {
  org: { id: string; name: string; domain: string | null; partnerId: string | null; leaderboardEnabled: boolean; afterHoursEnabled?: boolean };
  learners: Learner[];
  campaign: { id: string; name: string; shifts: string[]; dueAt: number | null } | null;
  scenarios: { id: string; good: number; total: number }[];
  program: import("@/content/week/program").Program;
  /** False until an admin (or the partner default) has chosen a program for this org. */
  programSet?: boolean;
};
export type PartnerOrg = {
  id: string;
  name: string;
  domain: string | null;
  learners: number;
  completed: number;
  inProgress: number;
  notStarted: number;
  completion: number;
  avgScore: number | null;
  lastActive: number | null;
  dueAt: number | null;
};
export type Activity = { id: string; kind: string; shift?: string; scenarioId: string | null; good: boolean | null; ts: number; orgId: string; orgName: string; who: string };
export type LeaderRow = { rank?: number; name: string; score: number; complete: boolean; you: boolean };
export type Board = { enabled: boolean; isAdmin: boolean; rows: LeaderRow[] };

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data;
}
