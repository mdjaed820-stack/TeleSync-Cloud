import {
  MissingEncryptionKeyError,
  decryptSecret,
  describeEncryptionSecretSource,
  generateId,
} from '../lib/crypto';
import { logToDb } from '../lib/logger';
import { computeCronSlot, computeNextRunAt, runDbBatch, toSqliteUtc } from '../lib/scheduler';
import {
  ALL_WEEKDAYS,
  computeAntiBanDelaySec,
  evaluateQuietHoursWindow,
  expandSpintax,
  sanitizeHttpUrl,
  validateExternalServiceUrl,
} from '../lib/spintax';
import {
  normalizeTelegramChatId,
  parseTelegramSourceInput,
  toTelegramChatIdValue,
} from '../lib/telegram-source';
import type {
  AccountType,
  BridgeHealthPublic,
  D1DatabaseLike,
  DispatchMode,
  GroupHealthStatus,
  KeepAlivePingResult,
  LogStatus,
  MediaType,
  PostButton,
  ScheduleRow,
  SourceType,
  TargetGroup,
  TransportType,
  WeekdayKey,
  WorkerBindings,
} from '../lib/types';

interface TaskDbRow {
  id: string;
  user_id: string;
  account_id: string;
  template_id?: string | null;
  name: string;
  source_type: SourceType;
  source_ref: string;
  source_message_id: number | null;
  mode: DispatchMode;
  message_template: string;
  media_type?: MediaType;
  media_url?: string;
  buttons_json?: string;
  spintax_enabled: number;
  interval_minutes: number;
  anti_ban_min_sec: number;
  anti_ban_max_sec: number;
  quiet_hours_enabled?: number;
  active_start_time?: string;
  active_end_time?: string;
  schedule_timezone?: string;
  active_days_json?: string;
  flood_wait_pause: number;
  sandbox_mode: number;
  status: string;
  total_sent: number;
  total_failed: number;
}

interface AccountDbRow {
  id: string;
  user_id: string;
  account_type: AccountType;
  label: string;
  api_id: string;
  bot_token_enc: string | null;
  api_hash_enc: string | null;
  session_string_enc: string | null;
  status: string;
}

export interface DispatchOutcome {
  taskId: string;
  taskName: string;
  attempted: number;
  sent: number;
  failed: number;
  skippedQuietHours?: boolean;
  subscriptionExpired?: boolean;
  floodWaitTriggered: boolean;
  logsCreated: number;
  lastError?: string | null;
}

export interface CronDispatchSummary {
  cron: string;
  executedAt: string;
  dueTasksFound: number;
  totalSent: number;
  totalFailed: number;
  floodWaits: number;
  keepAlive?: KeepAlivePingResult;
  outcomes: DispatchOutcome[];
}

export interface BridgeConnectionConfig {
  baseUrl: string;
  secret: string;
  timeoutMs: number;
}

async function getSettingValue(
  env: WorkerBindings,
  key: string,
  fallback = ''
): Promise<string> {
  const row = await env.DB.prepare('SELECT value FROM settings WHERE key = ?')
    .bind(key)
    .first<{ value: string }>();
  return row?.value ?? fallback;
}

async function upsertSetting(env: WorkerBindings, key: string, value: string): Promise<void> {
  await env.DB.prepare(
    'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
  )
    .bind(key, value, new Date().toISOString())
    .run();
}

export function parseButtonsJson(raw?: string | null): PostButton[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.label === 'string' && typeof item.url === 'string')
      .map((item) => ({ label: item.label.trim().slice(0, 64), url: sanitizeHttpUrl(item.url) }))
      .filter((item) => item.label && item.url)
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function parseActiveDaysJson(raw?: string | null): WeekdayKey[] {
  if (!raw) return [...ALL_WEEKDAYS];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...ALL_WEEKDAYS];
    const valid = parsed.filter((d): d is WeekdayKey => ALL_WEEKDAYS.includes(d as WeekdayKey));
    return valid.length > 0 ? valid : [...ALL_WEEKDAYS];
  } catch {
    return [...ALL_WEEKDAYS];
  }
}

const DEFAULT_BRIDGE_URL = 'https://bridge-five-blue.vercel.app';
export const DEFAULT_BRIDGE_DISPATCH_TIMEOUT_MS = 12000;
export const DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS = 15000;
export const MAX_BRIDGE_TIMEOUT_MS = 15000;

/**
 * Resolves the internal MTProto bridge strictly from backend Worker env vars.
 * Never reads editable D1 settings and never exposes values to the frontend.
 */
export async function resolveBridgeConnection(
  env: WorkerBindings
): Promise<BridgeConnectionConfig> {
  const baseUrl = (env.BRIDGE_URL || env.MTPROTO_BRIDGE_URL || DEFAULT_BRIDGE_URL)
    .trim()
    .replace(/\/+$/, '');
  const secret = (
    env.BRIDGE_SECRET ||
    env.MASTER_BRIDGE_SECRET ||
    env.MTPROTO_BRIDGE_SECRET ||
    ''
  ).trim();
  const timeoutMs = Math.max(
    500,
    Math.min(MAX_BRIDGE_TIMEOUT_MS, Number(env.MTPROTO_BRIDGE_TIMEOUT_MS) || DEFAULT_BRIDGE_DISPATCH_TIMEOUT_MS)
  );

  return { baseUrl, secret, timeoutMs };
}

/**
 * Reads optional admin-configured bridge timeout from D1 settings (clamped 500..15000ms),
 * falling back to the provided default.
 */
async function resolveConfiguredBridgeTimeoutMsFromDb(
  db: D1DatabaseLike,
  fallbackMs: number = DEFAULT_BRIDGE_DISPATCH_TIMEOUT_MS
): Promise<number> {
  try {
    const row = await db.prepare('SELECT value FROM settings WHERE key = ?')
      .bind('mtproto_bridge_timeout_ms')
      .first<{ value: string }>();
    const parsed = Number(row?.value);
    if (Number.isFinite(parsed) && parsed >= 500) {
      return Math.max(500, Math.min(MAX_BRIDGE_TIMEOUT_MS, Math.round(parsed)));
    }
  } catch {
    // Fall back safely if settings table read fails
  }
  return Math.max(500, Math.min(MAX_BRIDGE_TIMEOUT_MS, Math.round(fallbackMs)));
}

export async function resolveConfiguredBridgeTimeoutMs(
  env: WorkerBindings,
  fallbackMs: number = DEFAULT_BRIDGE_DISPATCH_TIMEOUT_MS
): Promise<number> {
  return resolveConfiguredBridgeTimeoutMsFromDb(env.DB, fallbackMs);
}

/**
 * Checks internal MTProto bridge connectivity and returns ONLY sanitized status + latency.
 */
export async function checkBridgeHealthPublic(
  env: WorkerBindings
): Promise<BridgeHealthPublic> {
  const res = await pingPythonBridgeKeepAlive(env, 'admin-test');
  return {
    ok: res.ok,
    status: res.ok ? 'connected' : 'offline',
    latencyMs: res.latencyMs,
    lastCheckedAt: res.lastPingAt,
  };
}

/**
 * Sends POST {BRIDGE_URL}/keep-alive with X-Bridge-Secret and stores live status + latency.
 */
export async function pingPythonBridgeKeepAlive(
  env: WorkerBindings,
  source: 'admin-test' | 'cron' = 'admin-test'
): Promise<KeepAlivePingResult> {
  const lastPingAt = new Date().toISOString();
  const conn = await resolveBridgeConnection(env);

  if (!conn.baseUrl) {
    const result: KeepAlivePingResult = {
      ok: false,
      status: 'offline',
      latencyMs: 0,
      lastPingAt,
      message: 'Bridge service is offline.',
    };
    await upsertSetting(env, 'bridge_last_status', 'offline');
    await upsertSetting(env, 'bridge_last_ping_at', lastPingAt);
    return result;
  }

  const checked = validateExternalServiceUrl(conn.baseUrl);
  if (!checked.ok || !checked.normalizedUrl) {
    const result: KeepAlivePingResult = {
      ok: false,
      status: 'offline',
      latencyMs: 0,
      lastPingAt,
      message: 'Bridge service is offline.',
    };
    await upsertSetting(env, 'bridge_last_status', 'offline');
    await upsertSetting(env, 'bridge_last_ping_at', lastPingAt);
    return result;
  }

  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), conn.timeoutMs);

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (conn.secret) {
      headers['X-Bridge-Secret'] = conn.secret;
      headers['Authorization'] = `Bearer ${conn.secret}`;
    }

    const res = await fetch(`${checked.normalizedUrl}/keep-alive`, {
      method: 'POST',
      headers,
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    const ok = res.ok;
    const status = ok ? 'connected' : 'offline';
    const message = ok
      ? `Connected (${latencyMs}ms)`
      : `Offline (${latencyMs}ms)`;

    await Promise.all([
      runDbBatch(env.DB, [
        env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        ).bind('bridge_last_status', status, lastPingAt),
        env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        ).bind('bridge_last_latency_ms', String(latencyMs), lastPingAt),
        env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        ).bind('bridge_last_ping_at', lastPingAt, lastPingAt),
      ]),
      logToDb(env.DB, {
        level: ok ? 'info' : 'warn',
        category: 'bridge',
        message: `Bridge health check ${ok ? 'connected' : 'offline'} (${source})`,
        meta: { httpStatus: res.status, latencyMs, source },
      }),
    ]);

    return { ok, status, httpStatus: res.status, latencyMs, lastPingAt, message };
  } catch (err) {
    const latencyMs = Math.max(1, Date.now() - started);
    const isAbort = err instanceof Error && err.name === 'AbortError';

    await Promise.all([
      runDbBatch(env.DB, [
        env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        ).bind('bridge_last_status', 'offline', lastPingAt),
        env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        ).bind('bridge_last_latency_ms', String(latencyMs), lastPingAt),
        env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        ).bind('bridge_last_ping_at', lastPingAt, lastPingAt),
      ]),
      logToDb(env.DB, {
        level: 'error',
        category: 'bridge',
        message: `Bridge health check failed (${isAbort ? 'timeout' : 'unreachable'})`,
        meta: { isTimeout: isAbort, latencyMs, source },
      }),
    ]);

    return { ok: false, status: 'offline', latencyMs, lastPingAt, message: 'Offline' };
  } finally {
    clearTimeout(timer);
  }
}

function buildHumanErrorTip(errorCode: string | null, errorMessage: string | null): string {
  const msg = (errorMessage || '').toLowerCase();
  if (errorCode === 'FLOOD_WAIT' || errorCode === 'FLOOD_WAIT_429' || msg.includes('slow mode')) {
    return 'This group has Slow Mode active. Try increasing the task interval or anti-ban delay.';
  }
  if (
    msg.includes('bot must be added as admin') ||
    msg.includes('message to copy not found') ||
    msg.includes('message to forward not found') ||
    msg.includes('message_id_invalid')
  ) {
    return 'Bot must be added as Admin in the private source channel, and a valid post ID must be provided.';
  }
  if (msg.includes('chat not found') || msg.includes('peer')) {
    return 'Double-check the group @username or numeric chat ID and confirm Bot/Account membership.';
  }
  if (msg.includes('right') || msg.includes('muted') || msg.includes('forbidden') || msg.includes('banned')) {
    return 'Posting permission is restricted in this group. Verify you can send messages there.';
  }
  return 'Delivery paused after repeated errors. Confirm group access and click Retry to test again.';
}

async function callTelegramBotApi(
  botToken: string,
  task: TaskDbRow,
  targetChatId: string,
  renderedText: string,
  buttons: PostButton[]
): Promise<{
  ok: boolean;
  status: LogStatus;
  messageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  retryAfterSec?: number;
}> {
  const baseUrl = `https://api.telegram.org/bot${encodeURIComponent(botToken)}`;
  const mediaType = task.media_type || 'none';
  const mediaUrl = sanitizeHttpUrl(task.media_url || '');
  const parsedSource = parseTelegramSourceInput(task.source_ref, task.source_message_id);
  const fromChatParam = toTelegramChatIdValue(parsedSource.sourceRef);
  const targetChatParam = toTelegramChatIdValue(targetChatId);
  const sourceMsgId = parsedSource.sourceMessageId;
  const replyMarkup =
    buttons.length > 0
      ? {
          inline_keyboard: buttons.map((b) => [{ text: b.label, url: b.url }]),
        }
      : undefined;

  let endpoint = '';
  let body: Record<string, unknown> = {};

  if (task.mode === 'forward' && sourceMsgId) {
    endpoint = 'forwardMessage';
    body = {
      chat_id: targetChatParam,
      from_chat_id: fromChatParam,
      message_id: sourceMsgId,
    };
  } else if (task.mode === 'copy' && sourceMsgId && !renderedText.trim() && !(mediaType !== 'none' && mediaUrl)) {
    endpoint = 'copyMessage';
    body = {
      chat_id: targetChatParam,
      from_chat_id: fromChatParam,
      message_id: sourceMsgId,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    };
  } else if (mediaType === 'image' && mediaUrl) {
    endpoint = 'sendPhoto';
    body = {
      chat_id: targetChatParam,
      photo: mediaUrl,
      caption: renderedText || undefined,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    };
  } else if (mediaType === 'video' && mediaUrl) {
    endpoint = 'sendVideo';
    body = {
      chat_id: targetChatParam,
      video: mediaUrl,
      caption: renderedText || undefined,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    };
  } else if (renderedText.trim()) {
    endpoint = 'sendMessage';
    body = {
      chat_id: targetChatParam,
      text: renderedText,
      disable_web_page_preview: false,
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    };
  } else {
    return {
      ok: false,
      status: 'failed',
      messageId: null,
      errorCode: 'MISSING_SOURCE_MESSAGE_ID',
      errorMessage:
        'Bot must be added as Admin in the private source channel, and a valid post ID must be provided.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(`${baseUrl}/${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error_code?: number;
      description?: string;
      result?: { message_id?: number };
      parameters?: { retry_after?: number };
    };

    if (res.status === 200 && data.ok === true) {
      const realMessageId =
        data.result?.message_id !== undefined && data.result?.message_id !== null
          ? String(data.result.message_id).trim()
          : '';
      if (!realMessageId) {
        return {
          ok: false,
          status: 'failed',
          messageId: null,
          errorCode: 'MISSING_MESSAGE_ID',
          errorMessage: 'Telegram Bot API returned 200 OK without a valid telegram_message_id.',
        };
      }
      return {
        ok: true,
        status: 'sent',
        messageId: realMessageId,
        errorCode: null,
        errorMessage: null,
      };
    }

    if (res.status === 429 || data.error_code === 429) {
      const retryAfter = data.parameters?.retry_after ?? 60;
      return {
        ok: false,
        status: 'flood_wait',
        messageId: null,
        errorCode: 'FLOOD_WAIT_429',
        errorMessage: data.description || `Telegram Flood-Wait (${retryAfter}s)`,
        retryAfterSec: retryAfter,
      };
    }

    const rawCode = String(data.error_code ?? res.status);
    const rawDesc = data.description || 'Telegram Bot API rejected the request';
    const lowerDesc = rawDesc.toLowerCase();
    const isSourceCopyError =
      (endpoint === 'copyMessage' || endpoint === 'forwardMessage') &&
      (lowerDesc.includes('chat not found') ||
        lowerDesc.includes('message to copy not found') ||
        lowerDesc.includes('message to forward not found') ||
        lowerDesc.includes('message_id_invalid') ||
        lowerDesc.includes('chat_admin_required') ||
        lowerDesc.includes('not a member'));

    const formattedError = isSourceCopyError
      ? `Bot must be added as Admin in the private source channel, and a valid post ID must be provided. (Telegram ${rawCode}: ${rawDesc})`
      : `Telegram ${rawCode}: ${rawDesc}`;

    return {
      ok: false,
      status: 'failed',
      messageId: null,
      errorCode: rawCode,
      errorMessage: formattedError,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      messageId: null,
      errorCode: 'NETWORK_ERROR',
      errorMessage: err instanceof Error ? err.message : 'Telegram request timed out',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function callMtprotoBridge(
  db: D1DatabaseLike,
  conn: BridgeConnectionConfig,
  payload: Record<string, unknown>
): Promise<{
  ok: boolean;
  status: LogStatus;
  messageId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  retryAfterSec?: number;
}> {
  const checked = validateExternalServiceUrl(conn.baseUrl);
  if (!checked.ok || !checked.normalizedUrl) {
    return {
      ok: false,
      status: 'failed',
      messageId: null,
      errorCode: 'RELAY_UNAVAILABLE',
      errorMessage: checked.ok
        ? 'Personal account delivery service is not yet configured by your administrator.'
        : checked.error,
    };
  }

  const controller = new AbortController();
  const clampedTimeout = await resolveConfiguredBridgeTimeoutMsFromDb(db, conn.timeoutMs);
  const timer = setTimeout(() => controller.abort(), clampedTimeout);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (conn.secret) {
      headers['X-Bridge-Secret'] = conn.secret;
      headers['Authorization'] = `Bearer ${conn.secret}`;
    }

    const res = await fetch(`${checked.normalizedUrl}/dispatch`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      telegram_message_id?: string | number;
      message_id?: string | number;
      error_code?: string;
      error?: string;
      detail?: string;
      retry_after?: number;
    };

    if (res.status === 200 && data.ok === true) {
      const rawMsgId = data.telegram_message_id ?? data.message_id;
      const realMessageId =
        rawMsgId !== undefined && rawMsgId !== null ? String(rawMsgId).trim() : '';

      if (!realMessageId || realMessageId.startsWith('sbx_') || realMessageId.startsWith('ps_')) {
        await logToDb(db, {
          level: 'error',
          category: 'dispatch',
          message: 'Bridge /dispatch returned 200 OK without a valid telegram_message_id',
          meta: { targetChatId: payload.target_chat_id, mode: payload.mode },
        });
        return {
          ok: false,
          status: 'failed',
          messageId: null,
          errorCode: 'MISSING_MESSAGE_ID',
          errorMessage:
            data.error ||
            data.detail ||
            'Delivery bridge did not return a confirmed telegram_message_id.',
        };
      }

      await logToDb(db, {
        level: 'info',
        category: 'dispatch',
        message: 'Bridge /dispatch delivered message',
        meta: {
          targetChatId: payload.target_chat_id,
          telegramMessageId: realMessageId,
          mode: payload.mode,
          httpStatus: res.status,
        },
      });
      return {
        ok: true,
        status: 'sent',
        messageId: realMessageId,
        errorCode: null,
        errorMessage: null,
      };
    }

    if (res.status === 429 || data.error_code === 'FLOOD_WAIT') {
      await logToDb(db, {
        level: 'warn',
        category: 'dispatch',
        message: 'Bridge /dispatch triggered FLOOD_WAIT cooldown',
        meta: {
          targetChatId: payload.target_chat_id,
          retryAfterSec: data.retry_after ?? 120,
          httpStatus: res.status,
        },
      });
      return {
        ok: false,
        status: 'flood_wait',
        messageId: null,
        errorCode: 'FLOOD_WAIT',
        errorMessage: data.error || 'Cooldown triggered by Telegram rate limits',
        retryAfterSec: data.retry_after ?? 120,
      };
    }

    await logToDb(db, {
      level: 'error',
      category: 'dispatch',
      message: `Bridge /dispatch failed (HTTP ${res.status})`,
      meta: {
        targetChatId: payload.target_chat_id,
        errorCode: data.error_code || `RELAY_${res.status}`,
        error: data.error || null,
      },
    });
    return {
      ok: false,
      status: 'failed',
      messageId: null,
      errorCode: data.error_code || `RELAY_${res.status}`,
      errorMessage: data.error || data.detail || `Delivery relay returned HTTP ${res.status}`,
    };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    await logToDb(db, {
      level: 'error',
      category: 'dispatch',
      message: isAbort ? 'Bridge /dispatch timed out' : 'Bridge /dispatch request error',
      meta: { targetChatId: payload.target_chat_id, isTimeout: isAbort },
    });
    return {
      ok: false,
      status: 'failed',
      messageId: null,
      errorCode: isAbort ? 'RELAY_TIMEOUT' : 'RELAY_ERROR',
      errorMessage: isAbort
        ? 'Delivery relay exceeded its safety timeout. Will retry next cycle.'
        : err instanceof Error
          ? err.message
          : 'Unable to reach personal account delivery service.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchSingleTask(
  env: WorkerBindings,
  taskId: string,
  options?: { onlyGroupId?: string; ignoreQuietHours?: boolean }
): Promise<DispatchOutcome> {
  const task = await env.DB.prepare('SELECT * FROM autopost_tasks WHERE id = ?')
    .bind(taskId)
    .first<TaskDbRow>();

  if (!task) {
    throw new Error('Task not found');
  }

  const account = await env.DB.prepare('SELECT * FROM tg_accounts WHERE id = ?')
    .bind(task.account_id)
    .first<AccountDbRow>();

  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  const nextRunIso = new Date(
    nowMs + Math.max(5, task.interval_minutes) * 60_000
  ).toISOString();

  // Verify user's 30-day subscription is active and unexpired before forwarding or copying posts
  const owner = await env.DB.prepare(
    'SELECT id, role, plan_status, plan_expires_at FROM users WHERE id = ?'
  )
    .bind(task.user_id)
    .first<{
      id: string;
      role?: string;
      plan_status?: string;
      plan_expires_at?: string | null;
    }>();

  const expiresMs = owner?.plan_expires_at ? Date.parse(owner.plan_expires_at) : NaN;
  const hasValidExpiry = Number.isFinite(expiresMs) && expiresMs > nowMs;
  const isSubscriptionActive = Boolean(owner && owner.plan_status === 'active' && hasValidExpiry);

  if (!isSubscriptionActive) {
    const expiredReason =
      '30-day subscription expired or inactive. Submit a 30-day renewal or ask admin to approve your plan to resume auto-posting.';
    const nowSqlite = toSqliteUtc(new Date(nowMs));

    await runDbBatch(env.DB, [
      ...(owner && owner.plan_status === 'active'
        ? [
            env.DB.prepare('UPDATE users SET plan_status = ?, updated_at = ? WHERE id = ?').bind(
              'expired',
              nowIso,
              task.user_id
            ),
          ]
        : []),
      env.DB.prepare(
        "UPDATE autopost_tasks SET status = 'paused', last_error = ?, updated_at = ? WHERE user_id = ? AND status = 'active'"
      ).bind(expiredReason, nowIso, task.user_id),
      env.DB.prepare(
        "UPDATE schedules SET status = 'paused', updated_at = ? WHERE user_id = ? AND status = 'active'"
      ).bind(nowSqlite, task.user_id),
    ]);

    if (account) {
      await env.DB.prepare(
        `INSERT INTO post_logs (
          id, user_id, task_id, account_id, target_chat_id, target_title,
          dispatch_mode, transport, status, rendered_preview, anti_ban_delay_sec,
          telegram_message_id, error_code, error_message, duration_ms, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          generateId('log'),
          task.user_id,
          task.id,
          account.id,
          'subscription',
          'Plan Verification',
          task.mode,
          account.account_type === 'bot' ? 'bot_api' : 'mtproto_bridge',
          'skipped',
          expiredReason,
          0,
          null,
          'PLAN_EXPIRED',
          expiredReason,
          1,
          nowIso
        )
        .run();
    }

    await logToDb(env.DB, {
      level: 'warn',
      category: 'dispatch',
      userId: task.user_id,
      message: 'Blocked auto-post dispatch because user 30-day subscription is inactive/expired',
      meta: {
        taskId: task.id,
        planStatus: owner?.plan_status ?? 'missing',
        planExpiresAt: owner?.plan_expires_at ?? null,
      },
    });

    return {
      taskId: task.id,
      taskName: task.name,
      attempted: 0,
      sent: 0,
      failed: 0,
      subscriptionExpired: true,
      floodWaitTriggered: false,
      logsCreated: account ? 1 : 0,
      lastError: expiredReason,
    };
  }

  // Respect Smart Quiet Hours window during scheduled runs
  if (!options?.ignoreQuietHours && task.quiet_hours_enabled === 1) {
    const activeDays = parseActiveDaysJson(task.active_days_json);
    const windowCheck = evaluateQuietHoursWindow({
      enabled: true,
      startTime: task.active_start_time || '09:00',
      endTime: task.active_end_time || '23:30',
      timezone: task.schedule_timezone || 'Asia/Dhaka',
      activeDays,
    });

    if (!windowCheck.allowed) {
      if (account) {
        await env.DB.prepare(
          `INSERT INTO post_logs (
            id, user_id, task_id, account_id, target_chat_id, target_title,
            dispatch_mode, transport, status, rendered_preview, anti_ban_delay_sec,
            telegram_message_id, error_code, error_message, duration_ms, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
          .bind(
            generateId('log'),
            task.user_id,
            task.id,
            account.id,
            'schedule',
            'Quiet Hours Schedule',
            task.mode,
            account.account_type === 'bot' ? 'bot_api' : 'mtproto_bridge',
            'skipped',
            windowCheck.reason,
            0,
            null,
            'QUIET_HOURS',
            windowCheck.reason,
            1,
            nowIso
          )
          .run();
      }
      await env.DB.prepare(
        'UPDATE autopost_tasks SET last_run_at = ?, next_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?'
      )
        .bind(nowIso, nextRunIso, windowCheck.reason, nowIso, task.id)
        .run();

      return {
        taskId: task.id,
        taskName: task.name,
        attempted: 0,
        sent: 0,
        failed: 0,
        skippedQuietHours: true,
        floodWaitTriggered: false,
        logsCreated: account ? 1 : 0,
      };
    }
  }

  let groups: TargetGroup[] = [];
  if (options?.onlyGroupId) {
    const grp = await env.DB.prepare(
      'SELECT * FROM target_groups WHERE id = ? AND task_id = ? AND user_id = ?'
    )
      .bind(options.onlyGroupId, task.id, task.user_id)
      .first<TargetGroup>();
    if (grp) groups = [grp];
  } else {
    const groupsRes = await env.DB.prepare(
      'SELECT * FROM target_groups WHERE task_id = ? AND is_active = 1 ORDER BY created_at ASC'
    )
      .bind(task.id)
      .all<TargetGroup>();
    groups = groupsRes.results || [];
  }

  let sent = 0;
  let failed = 0;
  let floodWaitTriggered = false;
  let lastError: string | null = null;
  let logsCreated = 0;

  if (!account || groups.length === 0) {
    await env.DB.prepare(
      'UPDATE autopost_tasks SET last_run_at = ?, next_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?'
    )
      .bind(
        nowIso,
        nextRunIso,
        !account
          ? 'Connected Telegram account slot not found'
          : 'No active target groups configured',
        nowIso,
        task.id
      )
      .run();

    return {
      taskId: task.id,
      taskName: task.name,
      attempted: 0,
      sent: 0,
      failed: 0,
      floodWaitTriggered: false,
      logsCreated: 0,
    };
  }

  const bridgeConn = await resolveBridgeConnection(env);
  const buttons = parseButtonsJson(task.buttons_json);

  let decryptedBotToken: string | null = null;
  let decryptedApiHash: string | null = null;
  let decryptedSession: string | null = null;
  let credentialDecryptError: string | null = null;

  try {
    if (account.account_type === 'bot' && account.bot_token_enc) {
      decryptedBotToken = await decryptSecret(account.bot_token_enc, env);
    } else if (account.account_type === 'mtproto') {
      if (account.api_hash_enc) {
        decryptedApiHash = await decryptSecret(account.api_hash_enc, env);
      }
      if (account.session_string_enc) {
        decryptedSession = await decryptSecret(account.session_string_enc, env);
      }
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const keySource = describeEncryptionSecretSource(env);
    console.error('[dispatcher] Failed to decrypt stored Telegram credentials', {
      taskId: task.id,
      accountId: account.id,
      accountType: account.account_type,
      keySource,
      reason,
    });
    credentialDecryptError =
      err instanceof MissingEncryptionKeyError
        ? err.message
        : 'Stored credentials for this Telegram account could not be decrypted. Please remove and reconnect this account in the Accounts tab.';
    lastError = credentialDecryptError;
  }

  if (
    !credentialDecryptError &&
    account.account_type === 'mtproto' &&
    decryptedSession &&
    decryptedSession.startsWith('preview_session_')
  ) {
    credentialDecryptError =
      'This account uses an unverified preview session. Please remove and reconnect it with Phone + OTP.';
    decryptedSession = null;
    lastError = credentialDecryptError;
  }

  const parsedTaskSource = parseTelegramSourceInput(task.source_ref, task.source_message_id);
  const normalizedTask: TaskDbRow = {
    ...task,
    source_ref: parsedTaskSource.sourceRef || normalizeTelegramChatId(task.source_ref),
    source_message_id: parsedTaskSource.sourceMessageId,
  };

  for (const group of groups) {
    const startMs = Date.now();
    const delaySec = computeAntiBanDelaySec(task.anti_ban_min_sec, task.anti_ban_max_sec);
    const baseText = task.message_template.trim();
    const rendered = baseText
      ? task.spintax_enabled === 1
        ? expandSpintax(baseText)
        : baseText
      : '';
    const hasSourcePost = Boolean(
      normalizedTask.source_message_id && normalizedTask.source_ref
    );
    const hasCustomMedia = Boolean(
      (task.media_type === 'image' || task.media_type === 'video') &&
        sanitizeHttpUrl(task.media_url || '')
    );

    const transport: TransportType =
      account.account_type === 'bot' ? 'bot_api' : 'mtproto_bridge';

    let status: LogStatus = 'failed';
    let messageId: string | null = null;
    let errorCode: string | null = null;
    let errorMessage: string | null = null;
    let retryAfterSec: number | undefined;

    if (!rendered && !hasSourcePost && !hasCustomMedia) {
      status = 'failed';
      errorCode = 'MISSING_SOURCE_MESSAGE_ID';
      errorMessage =
        'No source post Message ID or message text is configured. Provide a valid Message ID or Telegram post link (e.g. https://t.me/c/4398589004/12).';
    } else if (account.account_type === 'bot') {
      if (!decryptedBotToken) {
        status = 'failed';
        errorCode = credentialDecryptError ? 'CREDENTIAL_DECRYPT_ERROR' : 'CREDENTIAL_ERROR';
        errorMessage = credentialDecryptError || lastError || 'Bot token unavailable';
      } else {
        const res = await callTelegramBotApi(
          decryptedBotToken,
          normalizedTask,
          group.chat_id,
          rendered,
          buttons
        );
        status = res.ok && res.messageId ? 'sent' : res.status === 'flood_wait' ? 'flood_wait' : 'failed';
        messageId = status === 'sent' ? res.messageId : null;
        errorCode = res.errorCode;
        errorMessage = res.errorMessage;
        retryAfterSec = res.retryAfterSec;
      }
    } else if (credentialDecryptError || !decryptedSession) {
      status = 'failed';
      errorCode = 'CREDENTIAL_DECRYPT_ERROR';
      errorMessage =
        credentialDecryptError ||
        'Stored credentials for this Telegram account could not be decrypted. Please remove and reconnect this account in the Accounts tab.';
    } else {
      const res = await callMtprotoBridge(env.DB, bridgeConn, {
        account_id: account.id,
        api_id: account.api_id,
        api_hash: decryptedApiHash,
        session_string: decryptedSession,
        source_type: task.source_type,
        source_ref: normalizedTask.source_ref,
        source_message_id: normalizedTask.source_message_id,
        target_chat_id: group.chat_id,
        mode: task.mode,
        text: rendered,
        media_type: task.media_type || 'none',
        media_url: task.media_url || '',
        buttons,
        anti_ban_delay_sec: delaySec,
      });
      status = res.ok && res.messageId ? 'sent' : res.status === 'flood_wait' ? 'flood_wait' : 'failed';
      messageId = status === 'sent' ? res.messageId : null;
      errorCode = res.errorCode;
      errorMessage = res.errorMessage;
      retryAfterSec = res.retryAfterSec;
    }

    const durationMs = Math.max(12, Date.now() - startMs);
    const logId = generateId('log');
    const logCreatedAt = new Date().toISOString();
    const logPreview = rendered
      ? rendered.slice(0, 280)
      : hasSourcePost
        ? `${task.mode === 'forward' ? 'Forward' : 'Copy'} post #${normalizedTask.source_message_id} (${normalizedTask.source_ref})`.slice(0, 280)
        : (errorMessage || 'Dispatch missing source message').slice(0, 280);

    await env.DB.prepare(
      `INSERT INTO post_logs (
        id, user_id, task_id, account_id, target_chat_id, target_title,
        dispatch_mode, transport, status, rendered_preview, anti_ban_delay_sec,
        telegram_message_id, error_code, error_message, duration_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        logId,
        task.user_id,
        task.id,
        account.id,
        group.chat_id,
        group.title,
        task.mode,
        transport,
        status,
        logPreview,
        delaySec,
        messageId,
        errorCode,
        errorMessage,
        durationMs,
        logCreatedAt
      )
      .run();

    logsCreated += 1;

    if (status === 'sent') {
      sent += 1;
      await env.DB.prepare(
        'UPDATE target_groups SET is_active = ?, last_post_at = ?, last_status = ?, health_status = ?, consecutive_failures = ?, auto_paused = ?, last_error_tip = ? WHERE id = ?'
      )
        .bind(1, logCreatedAt, 'sent', 'healthy' satisfies GroupHealthStatus, 0, 0, null, group.id)
        .run();
    } else {
      failed += 1;
      lastError = errorMessage || errorCode || 'Dispatch error';
      await logToDb(env.DB, {
        level: status === 'flood_wait' ? 'warn' : 'error',
        category: 'dispatch',
        userId: task.user_id,
        message: `Task "${task.name}" failed for ${group.title || group.chat_id}: ${lastError}`,
        meta: {
          taskId: task.id,
          targetChatId: group.chat_id,
          sourceRef: normalizedTask.source_ref,
          sourceMessageId: normalizedTask.source_message_id,
          transport,
          errorCode,
          errorMessage,
        },
      });
      const nextConsecutive = Number(group.consecutive_failures ?? 0) + 1;
      const shouldAutoPause = nextConsecutive >= 3 && status !== 'flood_wait';
      const nextHealth: GroupHealthStatus =
        status === 'flood_wait'
          ? 'slow_mode'
          : shouldAutoPause
            ? 'muted_failed'
            : 'slow_mode';
      const tip = buildHumanErrorTip(errorCode, errorMessage);

      await env.DB.prepare(
        'UPDATE target_groups SET is_active = ?, last_post_at = ?, last_status = ?, health_status = ?, consecutive_failures = ?, auto_paused = ?, last_error_tip = ? WHERE id = ?'
      )
        .bind(
          shouldAutoPause ? 0 : 1,
          logCreatedAt,
          status,
          nextHealth,
          nextConsecutive,
          shouldAutoPause ? 1 : 0,
          tip,
          group.id
        )
        .run();

      if (status === 'flood_wait') {
        floodWaitTriggered = true;
        const cooldownIso = new Date(Date.now() + (retryAfterSec ?? 90) * 1000).toISOString();
        await env.DB.prepare(
          'UPDATE tg_accounts SET status = ?, flood_wait_until = ?, updated_at = ? WHERE id = ?'
        )
          .bind('flood_wait', cooldownIso, logCreatedAt, account.id)
          .run();
        if (task.flood_wait_pause === 1) {
          break;
        }
      }
    }
  }

  const nextStatus =
    floodWaitTriggered && task.flood_wait_pause === 1 ? 'flood_wait' : task.status;

  await env.DB.prepare(
    `UPDATE autopost_tasks
     SET status = ?, last_run_at = ?, next_run_at = ?,
         total_sent = total_sent + ?, total_failed = total_failed + ?,
         last_error = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(
      nextStatus,
      nowIso,
      nextRunIso,
      sent,
      failed,
      lastError,
      nowIso,
      task.id
    )
    .run();

  return {
    taskId: task.id,
    taskName: task.name,
    attempted: sent + failed,
    sent,
    failed,
    floodWaitTriggered,
    logsCreated,
    lastError,
  };
}

/**
 * Shared Cloudflare Cron Trigger (every 5 minutes) for all users.
 * Queries due jobs via composite indexes on `schedules` and `autopost_tasks`
 * (automatically backfilling any active tasks missing a `schedules` row),
 * applies a 45s grace window + minute-anchored next_run_at so 5-minute tasks
 * never miss a tick due to HTTP latency drift, and isolates per-task errors.
 */
export async function runScheduledCronDispatch(
  env: WorkerBindings,
  cronExpression = '*/5 * * * *'
): Promise<CronDispatchSummary> {
  const tickStartMs = Date.now();
  const tickStartDate = new Date(tickStartMs);
  const tickMinuteAnchor = new Date(Math.floor(tickStartMs / 60_000) * 60_000);
  const executedAt = tickStartDate.toISOString();
  const nowSqlite = toSqliteUtc(tickStartDate);

  // 45-second grace window prevents 5-minute tasks from skipping a */5 tick
  // when a previous run finished a few seconds after the minute boundary.
  const dueCutoffDate = new Date(tickStartMs + 45_000);
  const dueCutoffSqlite = toSqliteUtc(dueCutoffDate);
  const dueCutoffIso = dueCutoffDate.toISOString();

  const [dueSchedRes, dueTaskRes] = await Promise.all([
    env.DB.prepare(
      `SELECT * FROM schedules
       WHERE status = 'active' AND next_run_at <= ?
       ORDER BY next_run_at ASC
       LIMIT ?`
    )
      .bind(dueCutoffSqlite, 25)
      .all<ScheduleRow>(),
    env.DB.prepare(
      `SELECT id FROM autopost_tasks
       WHERE status = 'active' AND next_run_at <= ?
       ORDER BY next_run_at ASC
       LIMIT ?`
    )
      .bind(dueCutoffIso, 25)
      .all<{ id: string }>(),
  ]);

  const dueSchedules: ScheduleRow[] = [...(dueSchedRes.results || [])];
  const seenTaskIds = new Set(dueSchedules.map((s) => s.task_id));

  // Self-heal any active autopost_tasks due now that are missing a synced schedules row
  for (const row of dueTaskRes.results || []) {
    if (!row?.id || seenTaskIds.has(row.id) || dueSchedules.length >= 25) continue;

    const existingSched = await env.DB.prepare('SELECT * FROM schedules WHERE task_id = ?')
      .bind(row.id)
      .first<ScheduleRow>();

    if (existingSched) {
      // If schedule row exists and is already active for a future time (e.g. daily_time), respect it.
      if (existingSched.status === 'active' && existingSched.next_run_at > dueCutoffSqlite) {
        continue;
      }
      // Re-sync drifted schedule row if autopost_tasks is active and due
      dueSchedules.push({
        ...existingSched,
        status: 'active',
        next_run_at: nowSqlite,
      });
      seenTaskIds.add(row.id);
      continue;
    }

    const taskRow = await env.DB.prepare('SELECT * FROM autopost_tasks WHERE id = ?')
      .bind(row.id)
      .first<TaskDbRow>();
    if (!taskRow || taskRow.status !== 'active') continue;

    const intervalMinutes = Math.max(1, Number(taskRow.interval_minutes || 15));
    const timezone = taskRow.schedule_timezone || 'UTC';
    const synthesized: ScheduleRow = {
      id: generateId('sch'),
      task_id: taskRow.id,
      user_id: taskRow.user_id,
      schedule_type: 'interval',
      interval_minutes: intervalMinutes,
      daily_time: null,
      timezone,
      cron_slot: computeCronSlot({
        scheduleType: 'interval',
        intervalMinutes,
        timezone,
      }),
      status: 'active',
      next_run_at: nowSqlite,
      last_run_at: null,
      updated_at: nowSqlite,
    };
    dueSchedules.push(synthesized);
    seenTaskIds.add(row.id);
  }

  // Idle tick fast exit (<2ms): do NOT ping keep-alive or read extra settings
  if (dueSchedules.length === 0) {
    return {
      cron: cronExpression,
      executedAt,
      dueTasksFound: 0,
      totalSent: 0,
      totalFailed: 0,
      floodWaits: 0,
      outcomes: [],
    };
  }

  const maintenance = await getSettingValue(env, 'maintenance_mode', '0');
  if (maintenance === '1') {
    return {
      cron: cronExpression,
      executedAt,
      dueTasksFound: 0,
      totalSent: 0,
      totalFailed: 0,
      floodWaits: 0,
      outcomes: [],
    };
  }

  const outcomes: DispatchOutcome[] = [];
  const batchUpdates = [];
  let totalSent = 0;
  let totalFailed = 0;
  let floodWaits = 0;

  for (const sched of dueSchedules) {
    const taskCheck = await env.DB.prepare('SELECT id, status, name FROM autopost_tasks WHERE id = ?')
      .bind(sched.task_id)
      .first<{ id: string; status: string; name: string }>();

    if (!taskCheck) {
      // Remove orphaned schedule so it never blocks or crashes future cron ticks
      batchUpdates.push(
        env.DB.prepare('DELETE FROM schedules WHERE task_id = ?').bind(sched.task_id)
      );
      continue;
    }

    if (taskCheck.status !== 'active') {
      batchUpdates.push(
        env.DB.prepare('UPDATE schedules SET status = ?, next_run_at = ?, updated_at = ? WHERE task_id = ?')
          .bind(taskCheck.status, sched.next_run_at, nowSqlite, sched.task_id)
      );
      continue;
    }

    let outcome: DispatchOutcome;
    try {
      outcome = await dispatchSingleTask(env, sched.task_id);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('[cron] dispatchSingleTask failed for task', {
        taskId: sched.task_id,
        error: errMsg,
      });
      outcome = {
        taskId: sched.task_id,
        taskName: taskCheck.name || sched.task_id,
        attempted: 0,
        sent: 0,
        failed: 1,
        floodWaitTriggered: false,
        logsCreated: 0,
        lastError: errMsg,
      };
    }

    outcomes.push(outcome);
    totalSent += outcome.sent;
    totalFailed += outcome.failed;
    if (outcome.floodWaitTriggered) floodWaits += 1;

    const scheduleType = sched.schedule_type || 'interval';
    const intervalMinutes = Math.max(1, Number(sched.interval_minutes || 15));
    const timezone = sched.timezone || 'UTC';
    const cronSlot =
      sched.cron_slot ||
      computeCronSlot({
        scheduleType,
        intervalMinutes,
        dailyTime: sched.daily_time,
        timezone,
      });

    // Anchor interval schedules to the cron tick minute boundary (e.g. 12:05:00 + 5m = 12:10:00)
    // so HTTP dispatch latency never pushes a 5-minute task past the next */5 trigger.
    let nextDate = computeNextRunAt({
      scheduleType,
      intervalMinutes,
      dailyTime: sched.daily_time,
      timezone,
      fromDate: scheduleType === 'daily_time' ? tickStartDate : tickMinuteAnchor,
    });
    if (nextDate.getTime() <= Date.now() + 15_000) {
      nextDate = computeNextRunAt({
        scheduleType,
        intervalMinutes,
        dailyTime: sched.daily_time,
        timezone,
        fromDate: new Date(),
      });
    }

    const nextSqlite = toSqliteUtc(nextDate);
    const nextIso = nextDate.toISOString();
    const nextStatus = outcome.subscriptionExpired
      ? 'paused'
      : outcome.floodWaitTriggered
        ? 'flood_wait'
        : 'active';

    batchUpdates.push(
      env.DB.prepare(
        `INSERT INTO schedules (
          id, task_id, user_id, schedule_type, interval_minutes, daily_time, timezone, cron_slot, status, next_run_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(task_id) DO UPDATE SET
          schedule_type = excluded.schedule_type,
          interval_minutes = excluded.interval_minutes,
          daily_time = excluded.daily_time,
          timezone = excluded.timezone,
          cron_slot = excluded.cron_slot,
          status = excluded.status,
          next_run_at = excluded.next_run_at,
          updated_at = excluded.updated_at`
      ).bind(
        sched.id || generateId('sch'),
        sched.task_id,
        sched.user_id,
        scheduleType,
        intervalMinutes,
        sched.daily_time ?? null,
        timezone,
        cronSlot,
        nextStatus,
        nextSqlite,
        nowSqlite
      )
    );
    batchUpdates.push(
      env.DB.prepare(
        'UPDATE schedules SET status = ?, next_run_at = ?, last_run_at = ?, updated_at = ? WHERE task_id = ?'
      ).bind(nextStatus, nextSqlite, nowSqlite, nowSqlite, sched.task_id)
    );
    batchUpdates.push(
      env.DB.prepare(
        'UPDATE autopost_tasks SET status = ?, last_run_at = ?, next_run_at = ?, last_error = ?, updated_at = ? WHERE id = ?'
      ).bind(
        nextStatus,
        executedAt,
        nextIso,
        outcome.lastError ?? (outcome.floodWaitTriggered ? 'Cooldown triggered' : null),
        executedAt,
        sched.task_id
      )
    );
  }

  if (batchUpdates.length > 0) {
    await runDbBatch(env.DB, batchUpdates);
  }

  await logToDb(env.DB, {
    level: totalFailed > 0 || floodWaits > 0 ? 'warn' : 'info',
    category: 'cron',
    message: `Shared cron dispatched ${outcomes.length} due job(s) (${totalSent} sent, ${totalFailed} failed, ${floodWaits} flood waits)`,
    meta: {
      cron: cronExpression,
      dueTasksFound: outcomes.length,
      slots: [...new Set(dueSchedules.map((s) => s.cron_slot))],
      totalSent,
      totalFailed,
      floodWaits,
    },
  });

  return {
    cron: cronExpression,
    executedAt,
    dueTasksFound: outcomes.length,
    totalSent,
    totalFailed,
    floodWaits,
    outcomes,
  };
}
