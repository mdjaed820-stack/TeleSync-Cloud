-- Shared custom-timing scheduler table (one 1-minute Cloudflare Cron for all users).
-- All timestamps use UTC SQLite format ('YYYY-MM-DD HH:MM:SS') so `next_run_at <= datetime('now')`
-- uses the composite index cleanly with zero table scans.

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL,
  schedule_type TEXT NOT NULL DEFAULT 'interval', -- 'interval' | 'daily_time'
  interval_minutes INTEGER NOT NULL DEFAULT 15,
  daily_time TEXT,                                -- 'HH:MM' (24h) when schedule_type = 'daily_time'
  timezone TEXT NOT NULL DEFAULT 'UTC',
  cron_slot TEXT NOT NULL DEFAULT 'interval:15m', -- shared logical slot e.g. 'daily:14:30:UTC' or 'interval:15m'
  status TEXT NOT NULL DEFAULT 'active',          -- 'active' | 'paused' | 'flood_wait' | 'error'
  next_run_at TEXT NOT NULL,                      -- UTC 'YYYY-MM-DD HH:MM:SS'
  last_run_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_schedules_due
  ON schedules(status, next_run_at ASC);

CREATE INDEX IF NOT EXISTS idx_schedules_cron_slot
  ON schedules(cron_slot, status);

CREATE INDEX IF NOT EXISTS idx_schedules_user_id
  ON schedules(user_id);
