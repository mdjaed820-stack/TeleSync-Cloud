-- TeleSync Cloud Cloudflare D1 Initial Schema (migrations/0001_init.sql)
-- Zero runtime DDL: all tables, constraints, indexes, and default rows are defined here.

PRAGMA foreign_keys = ON;

-- 1. Subscription Plans
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_bdt INTEGER NOT NULL DEFAULT 0,
  max_accounts INTEGER NOT NULL DEFAULT 1,
  max_tasks INTEGER NOT NULL DEFAULT 2,
  max_groups_per_task INTEGER NOT NULL DEFAULT 5,
  allow_mtproto INTEGER NOT NULL DEFAULT 0,
  min_interval_minutes INTEGER NOT NULL DEFAULT 15,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. Users
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  plan_id TEXT NOT NULL DEFAULT 'plan_free',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  plan_expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON UPDATE CASCADE
);

-- 3. Telegram Accounts (Bot Tokens & MTProto Personal Sessions encrypted via Web Crypto AES-GCM)
CREATE TABLE IF NOT EXISTS tg_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('bot', 'mtproto')),
  label TEXT NOT NULL,
  telegram_username TEXT NOT NULL DEFAULT '',
  phone_masked TEXT NOT NULL DEFAULT '',
  api_id TEXT NOT NULL DEFAULT '',
  bot_token_enc TEXT,
  api_hash_enc TEXT,
  session_string_enc TEXT,
  credential_preview TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'flood_wait', 'error', 'disconnected')),
  flood_wait_until TEXT,
  last_checked_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 4. Reusable Post Templates Library
CREATE TABLE IF NOT EXISTS post_templates (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'promo' CHECK (category IN ('promo', 'announcement', 'digest', 'alert')),
  body_template TEXT NOT NULL DEFAULT '',
  media_type TEXT NOT NULL DEFAULT 'none' CHECK (media_type IN ('none', 'image', 'video')),
  media_url TEXT NOT NULL DEFAULT '',
  buttons_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 5. Auto-Post Tasks
CREATE TABLE IF NOT EXISTS autopost_tasks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  template_id TEXT,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('channel', 'bot', 'saved_messages')),
  source_ref TEXT NOT NULL,
  source_message_id INTEGER,
  mode TEXT NOT NULL DEFAULT 'copy' CHECK (mode IN ('forward', 'copy')),
  message_template TEXT NOT NULL DEFAULT '',
  media_type TEXT NOT NULL DEFAULT 'none' CHECK (media_type IN ('none', 'image', 'video')),
  media_url TEXT NOT NULL DEFAULT '',
  buttons_json TEXT NOT NULL DEFAULT '[]',
  spintax_enabled INTEGER NOT NULL DEFAULT 1,
  interval_minutes INTEGER NOT NULL DEFAULT 15,
  anti_ban_min_sec INTEGER NOT NULL DEFAULT 3,
  anti_ban_max_sec INTEGER NOT NULL DEFAULT 12,
  quiet_hours_enabled INTEGER NOT NULL DEFAULT 0,
  active_start_time TEXT NOT NULL DEFAULT '09:00',
  active_end_time TEXT NOT NULL DEFAULT '23:30',
  schedule_timezone TEXT NOT NULL DEFAULT 'Asia/Dhaka',
  active_days_json TEXT NOT NULL DEFAULT '["mon","tue","wed","thu","fri","sat","sun"]',
  flood_wait_pause INTEGER NOT NULL DEFAULT 1,
  sandbox_mode INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'flood_wait', 'error')),
  last_run_at TEXT,
  next_run_at TEXT NOT NULL,
  total_sent INTEGER NOT NULL DEFAULT 0,
  total_failed INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id) REFERENCES tg_accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (template_id) REFERENCES post_templates(id) ON DELETE SET NULL
);

-- 6. Target Groups (with Health & Auto-Pause Tracking)
CREATE TABLE IF NOT EXISTS target_groups (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  title TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_post_at TEXT,
  last_status TEXT NOT NULL DEFAULT 'idle' CHECK (last_status IN ('idle', 'sent', 'failed', 'flood_wait')),
  health_status TEXT NOT NULL DEFAULT 'healthy' CHECK (health_status IN ('healthy', 'slow_mode', 'muted_failed')),
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  auto_paused INTEGER NOT NULL DEFAULT 0,
  last_error_tip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (task_id) REFERENCES autopost_tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 7. Post Delivery Logs
CREATE TABLE IF NOT EXISTS post_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  target_chat_id TEXT NOT NULL,
  target_title TEXT NOT NULL,
  dispatch_mode TEXT NOT NULL CHECK (dispatch_mode IN ('forward', 'copy')),
  transport TEXT NOT NULL CHECK (transport IN ('bot_api', 'mtproto_bridge', 'sandbox')),
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'flood_wait', 'skipped')),
  rendered_preview TEXT NOT NULL DEFAULT '',
  anti_ban_delay_sec INTEGER NOT NULL DEFAULT 0,
  telegram_message_id TEXT,
  error_code TEXT,
  error_message TEXT,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (task_id) REFERENCES autopost_tasks(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id) REFERENCES tg_accounts(id) ON DELETE CASCADE
);

-- 8. TakaPulse Payment Orders
CREATE TABLE IF NOT EXISTS payment_orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  gateway TEXT NOT NULL DEFAULT 'takapulse',
  gateway_payment_id TEXT NOT NULL DEFAULT '',
  checkout_url TEXT NOT NULL DEFAULT '',
  amount_bdt INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'cancelled')),
  gateway_response_note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (plan_id) REFERENCES plans(id) ON UPDATE CASCADE
);

-- 9. Platform Settings
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_plan ON users(plan_id);

CREATE INDEX IF NOT EXISTS idx_tg_accounts_user ON tg_accounts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tg_accounts_status ON tg_accounts(status);

CREATE INDEX IF NOT EXISTS idx_post_templates_user ON post_templates(user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_autopost_tasks_user ON autopost_tasks(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_autopost_tasks_due ON autopost_tasks(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_autopost_tasks_account ON autopost_tasks(account_id);

CREATE INDEX IF NOT EXISTS idx_target_groups_task ON target_groups(task_id, is_active);
CREATE INDEX IF NOT EXISTS idx_target_groups_user ON target_groups(user_id);

CREATE INDEX IF NOT EXISTS idx_post_logs_user_created ON post_logs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_post_logs_task_created ON post_logs(task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_post_logs_status ON post_logs(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_orders_status ON payment_orders(status, created_at DESC);

-- Default Plans Catalog
INSERT OR IGNORE INTO plans (
  id, slug, name, description, price_bdt, max_accounts, max_tasks, max_groups_per_task, allow_mtproto, min_interval_minutes, is_active
) VALUES
  ('plan_free', 'free', 'Starter Free', 'Automated Telegram posting for solo channel owners', 0, 1, 2, 5, 0, 15, 1),
  ('plan_pro', 'pro', 'Growth Pro', 'Multi-group campaigns with personal account sync and 5-minute schedules', 490, 5, 15, 30, 1, 5, 1),
  ('plan_agency', 'agency', 'Agency Scale', 'High-volume Telegram network orchestration for teams and agencies', 1490, 20, 60, 100, 1, 5, 1);

-- Default Platform Settings
INSERT OR IGNORE INTO settings (key, value) VALUES
  ('site_url', ''),
  ('site_name', 'TeleSync Cloud'),
  ('site_tagline', 'Automated Telegram Multi-Group Publishing'),
  ('logo_url', ''),
  ('favicon_url', ''),
  ('google_login_enabled', '0'),
  ('google_client_id', ''),
  ('google_client_secret_enc', ''),
  ('google_client_secret_preview', ''),
  ('app_base_url', ''),
  ('mtproto_bridge_url', ''),
  ('bridge_secret_enc', ''),
  ('bridge_secret_preview', ''),
  ('bridge_last_status', 'unconfigured'),
  ('bridge_last_latency_ms', ''),
  ('bridge_last_ping_at', ''),
  ('bridge_last_cron_result', ''),
  ('mtproto_bridge_timeout_ms', '3000'),
  ('payment_gateway_url', ''),
  ('default_flood_wait_pause', '1'),
  ('max_cron_batch_size', '25'),
  ('maintenance_mode', '0');
