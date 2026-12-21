import type { D1DatabaseLike, SystemLogCategory, SystemLogLevel } from './types';

export interface LogToDbEntry {
  level: SystemLogLevel;
  category: SystemLogCategory;
  message: string;
  meta?: Record<string, unknown> | null;
  userId?: string | null;
}

const REDACTED_KEY_PATTERN =
  /bridge_secret|session_string|temp_session|otp_code|two_factor|password|tg_api_hash|api_hash|bot_token|authorization|x-bridge-secret|client_secret|update_token|passcode|encryption_key|secret_enc/i;

function sanitizeMetaValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') {
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeMetaValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const clean: Record<string, unknown> = {};
    for (const [key, entryVal] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEY_PATTERN.test(key)) {
        clean[key] = '[REDACTED]';
      } else {
        clean[key] = sanitizeMetaValue(entryVal, depth + 1);
      }
    }
    return clean;
  }
  return String(value);
}

/**
 * Safely writes a structured event into Cloudflare D1 `system_logs`.
 * Strips sensitive secrets automatically and never throws so user requests never fail.
 */
export async function logToDb(db: D1DatabaseLike | undefined, entry: LogToDbEntry): Promise<void> {
  if (!db) return;
  try {
    const safeLevel: SystemLogLevel =
      entry.level === 'warn' || entry.level === 'error' ? entry.level : 'info';
    const safeCategory: SystemLogCategory =
      entry.category === 'auth' ||
      entry.category === 'dispatch' ||
      entry.category === 'bridge' ||
      entry.category === 'admin' ||
      entry.category === 'cron'
        ? entry.category
        : 'general';

    const safeMessage = String(entry.message || '').trim().slice(0, 1000) || '(no message)';
    let metaJson: string | null = null;
    if (entry.meta && typeof entry.meta === 'object') {
      const sanitized = sanitizeMetaValue(entry.meta);
      const serialized = JSON.stringify(sanitized);
      metaJson = serialized.length > 4000 ? `${serialized.slice(0, 3990)}…"}` : serialized;
    }

    await db
      .prepare(
        'INSERT INTO system_logs (level, category, message, meta_json, user_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(
        safeLevel,
        safeCategory,
        safeMessage,
        metaJson,
        entry.userId ?? null,
        new Date().toISOString()
      )
      .run();
  } catch {
    // Intentionally swallow logging failures so primary workflows are never disrupted.
  }
}
