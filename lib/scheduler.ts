import type {
  D1DatabaseLike,
  D1PreparedStatementLike,
  ScheduleType,
} from './types';

/**
 * Formats a Date into UTC SQLite datetime string ('YYYY-MM-DD HH:MM:SS').
 * Matching SQLite's `datetime('now')` format guarantees accurate string
 * comparison and index usage on `next_run_at <= datetime('now')`.
 */
export function toSqliteUtc(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
}

/**
 * Parses either a SQLite UTC datetime ('YYYY-MM-DD HH:MM:SS') or ISO-8601 string.
 */
export function parseDbUtc(value: string | null | undefined): Date {
  if (!value) return new Date();
  const normalized = value.includes('T')
    ? value
    : `${value.trim().replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export function normalizeDailyTime(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(raw.trim());
  if (!match) return null;
  return `${match[1]}:${match[2]}`;
}

export function normalizeTimezone(raw: string | null | undefined): string {
  const candidate = (raw || 'UTC').trim() || 'UTC';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function computeCronSlot(input: {
  scheduleType: ScheduleType;
  intervalMinutes: number;
  dailyTime?: string | null;
  timezone?: string | null;
}): string {
  if (input.scheduleType === 'daily_time') {
    const time = normalizeDailyTime(input.dailyTime) || '09:00';
    const tz = normalizeTimezone(input.timezone);
    return `daily:${time}:${tz}`;
  }
  const mins = Math.max(1, Math.min(10080, Math.round(input.intervalMinutes || 15)));
  return `interval:${mins}m`;
}

function getZonedClockParts(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: string) => Number(parts.find((p) => p.type === type)?.value || '0');
  const rawHour = pick('hour');
  return {
    year: pick('year'),
    month: pick('month'),
    day: pick('day'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: pick('minute'),
  };
}

function getTimezoneOffsetMs(date: Date, timeZone: string): number {
  const zoned = getZonedClockParts(date, timeZone);
  const asUtc = Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute, 0, 0);
  const baseMs = Math.floor(date.getTime() / 60_000) * 60_000;
  return asUtc - baseMs;
}

/**
 * Computes the next UTC execution timestamp for either:
 * - custom interval (e.g., every 5m, 7m, 15m, 1h)
 * - exact daily wall-clock time (e.g., 14:30 in the selected timezone)
 */
export function computeNextRunAt(input: {
  scheduleType: ScheduleType;
  intervalMinutes: number;
  dailyTime?: string | null;
  timezone?: string | null;
  fromDate?: Date;
}): Date {
  const from = input.fromDate ?? new Date();

  if (input.scheduleType === 'daily_time') {
    const time = normalizeDailyTime(input.dailyTime) || '09:00';
    const tz = normalizeTimezone(input.timezone);
    const [targetHour, targetMin] = time.split(':').map(Number);

    const nowParts = getZonedClockParts(from, tz);
    const buildCandidate = (dayOffset: number) => {
      const approxUtc = Date.UTC(
        nowParts.year,
        nowParts.month - 1,
        nowParts.day + dayOffset,
        targetHour,
        targetMin,
        0,
        0
      );
      const offsetMs = getTimezoneOffsetMs(new Date(approxUtc), tz);
      return new Date(approxUtc - offsetMs);
    };

    let candidate = buildCandidate(0);
    // Require strictly in the future (with a 5s buffer) so cron never re-runs the same minute
    if (candidate.getTime() <= from.getTime() + 5_000) {
      candidate = buildCandidate(1);
    }
    return candidate;
  }

  const mins = Math.max(1, Math.min(10080, Math.round(input.intervalMinutes || 15)));
  return new Date(from.getTime() + mins * 60_000);
}

/**
 * Executes multiple prepared D1 statements in a single network round-trip
 * using `db.batch()` when available, falling back to `Promise.all()`.
 */
export async function runDbBatch<T = Record<string, unknown>>(
  db: D1DatabaseLike,
  statements: D1PreparedStatementLike[]
): Promise<Array<{ results: T[]; success: boolean }>> {
  if (statements.length === 0) return [];
  if (typeof db.batch === 'function') {
    return db.batch<T>(statements);
  }
  const results = await Promise.all(statements.map((stmt) => stmt.all<T>()));
  return results;
}
