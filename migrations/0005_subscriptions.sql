-- TeleSync Cloud 30-Day Subscription & Plan Requests Schema (migrations/0005_subscriptions.sql)
-- Adds subscription status tracking to users and creates manual 30-day plan / donation requests table.
-- Note: users.plan_expires_at already exists in 0001_init.sql.

ALTER TABLE users ADD COLUMN plan_name TEXT NOT NULL DEFAULT 'Free';
ALTER TABLE users ADD COLUMN plan_status TEXT NOT NULL DEFAULT 'expired' CHECK (plan_status IN ('active', 'pending', 'expired'));
ALTER TABLE users ADD COLUMN plan_started_at TEXT;
ALTER TABLE users ADD COLUMN last_payment_ref TEXT;

-- Ensure existing administrator accounts remain active upon migration
UPDATE users
SET
  plan_name = COALESCE(NULLIF(plan_name, 'Free'), 'Agency Scale'),
  plan_status = 'active',
  plan_started_at = COALESCE(plan_started_at, datetime('now')),
  plan_expires_at = COALESCE(plan_expires_at, datetime('now', '+365 days'))
WHERE role = 'admin';

-- Preserve active status for any users who already have a future expiry date
UPDATE users
SET
  plan_status = 'active',
  plan_started_at = COALESCE(plan_started_at, datetime('now'))
WHERE plan_expires_at IS NOT NULL
  AND plan_expires_at > datetime('now');

CREATE TABLE IF NOT EXISTS subscription_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL DEFAULT 'plan_pro',
  plan_name TEXT NOT NULL DEFAULT '30-Day Pro Plan',
  duration_days INTEGER NOT NULL DEFAULT 30,
  amount INTEGER NOT NULL DEFAULT 0,
  trx_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_subscription_orders_user ON subscription_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscription_orders_status ON subscription_orders(status, created_at DESC);
