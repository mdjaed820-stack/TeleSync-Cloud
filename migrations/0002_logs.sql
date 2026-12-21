-- TeleSync Cloud D1 System Logs Migration (migrations/0002_logs.sql)
-- Idempotent migration: zero runtime DDL inside API routes.

CREATE TABLE IF NOT EXISTS system_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level TEXT NOT NULL DEFAULT 'info',        -- 'info' | 'warn' | 'error'
  category TEXT NOT NULL DEFAULT 'general',  -- 'auth' | 'dispatch' | 'bridge' | 'admin' | 'cron'
  message TEXT NOT NULL,
  meta_json TEXT,
  user_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_system_logs_created_at ON system_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_system_logs_level_cat ON system_logs(level, category);
