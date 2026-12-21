-- Saved Telegram Chat Folders & Custom Group Folders for 1-click task targeting.

CREATE TABLE IF NOT EXISTS group_folders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'custom', -- 'telegram' | 'custom'
  group_ids_json TEXT NOT NULL DEFAULT '[]',  -- JSON array of { id, title, username, member_count }
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_group_folders_user_id
  ON group_folders(user_id);

CREATE INDEX IF NOT EXISTS idx_group_folders_account_id
  ON group_folders(account_id);
