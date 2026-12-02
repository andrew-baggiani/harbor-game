-- Founding Partner Pilot. The app also creates these on first use (src/server/pilot.ts).
-- Client pilots themselves are rows in subscriptions with plan = 'pilot' (25 seats, 30 days).
CREATE TABLE IF NOT EXISTS founding_partners (
  partner_id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  nfr_org_id TEXT,
  approved_by TEXT NOT NULL, -- 'auto' (business email) or 'owner' (approved from /leads)
  started_at INTEGER NOT NULL,
  vetted_at INTEGER -- set when the owner confirms; client pilots stay locked until then (owner approvals: at once)
);

-- One row per nudge sent, so each goes out at most once.
CREATE TABLE IF NOT EXISTS pilot_emails (
  partner_id TEXT NOT NULL,
  step TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  PRIMARY KEY (partner_id, step)
);
