import { Hono, type Context } from 'hono';
import { z } from 'zod';
import {
  MissingEncryptionKeyError,
  decryptSecret,
  describeEncryptionSecretSource,
  encryptSecret,
  generateId,
  hashPassword,
  hmacSha256Hex,
  maskCredential,
  resolveSessionSecret,
  sha256Hex,
  signSessionToken,
  timingSafeEqualStrings,
  verifyHmacSha256Hex,
  verifyPassword,
  verifySessionToken,
} from '../lib/crypto';
import { logToDb } from '../lib/logger';
import { computePlanAssignmentState } from '../lib/admin-users';
import { parseTelegramSourceInput } from '../lib/telegram-source';
import {
  computeCronSlot,
  computeNextRunAt,
  normalizeDailyTime,
  normalizeTimezone,
  runDbBatch,
  toSqliteUtc,
} from '../lib/scheduler';
import {
  ALL_WEEKDAYS,
  sanitizeHttpUrl,
  validateExternalServiceUrl,
  validateTelegramBotToken,
} from '../lib/spintax';
import type {
  AutopostTask,
  GroupFolder,
  HonoAppEnv,
  LiveDialog,
  LiveMessage,
  LiveTelegramGroup,
  MediaType,
  PaymentOrder,
  Plan,
  PlanStatus,
  PostLog,
  PostTemplate,
  ScheduleRow,
  ScheduleType,
  SiteBranding,
  SubscriptionOrder,
  SystemLog,
  TargetGroup,
  TelegramChatFolder,
  TemplateCategory,
  TgAccountPublic,
  UserProfile,
} from '../lib/types';
import {
  DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS,
  MAX_BRIDGE_TIMEOUT_MS,
  checkBridgeHealthPublic,
  dispatchSingleTask,
  parseActiveDaysJson,
  parseButtonsJson,
  resolveBridgeConnection,
  resolveConfiguredBridgeTimeoutMs,
  runScheduledCronDispatch,
} from './dispatcher';
import releasesFeed from '../src/data/releases.json';

const registerSchema = z.object({
  email: z.string().trim().email().max(160),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(1).max(128),
});

const bootstrapAdminSchema = z.object({
  email: z.string().trim().email().max(160),
  displayName: z.string().trim().min(2).max(80),
  password: z.string().min(8).max(128),
  passcode: z.string().max(128).optional(),
});

const createAccountSchema = z.object({
  accountType: z.enum(['bot', 'mtproto']),
  label: z.string().trim().min(2).max(80),
  botToken: z.string().trim().optional(),
  telegramUsername: z.string().trim().max(64).optional(),
  phoneNumber: z.string().trim().max(32).optional(),
  apiId: z.string().trim().max(32).optional(),
  apiHash: z.string().trim().max(128).optional(),
  sessionString: z.string().trim().max(4096).optional(),
});

const otpRequestSchema = z.object({
  label: z.string().trim().min(2).max(80),
  phoneNumber: z.string().trim().min(7).max(24),
});

const otpVerifySchema = z.object({
  label: z.string().trim().min(2).max(80),
  phoneNumber: z.string().trim().min(7).max(24),
  phoneCodeHash: z.string().trim().min(4).max(160),
  otpCode: z.string().trim().min(4).max(12),
  tempSession: z.string().max(4096).optional(),
  twoFactorPassword: z.string().max(128).optional(),
});

const postButtonSchema = z.object({
  label: z.string().trim().min(1).max(64),
  url: z.string().trim().min(8).max(400),
});

const templateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  category: z.enum(['promo', 'announcement', 'digest', 'alert']).default('promo'),
  bodyTemplate: z.string().max(3500).default(''),
  mediaType: z.enum(['none', 'image', 'video']).default('none'),
  mediaUrl: z.string().max(500).default(''),
  buttons: z.array(postButtonSchema).max(6).default([]),
});

const targetGroupInputSchema = z.object({
  chatId: z.string().trim().min(2).max(100),
  title: z.string().trim().min(1).max(120),
});

const folderGroupInputSchema = z.object({
  id: z.string().trim().min(1).max(100),
  title: z.string().trim().min(1).max(160),
  username: z.string().trim().max(100).optional().default(''),
  member_count: z.number().int().min(0).max(50_000_000).optional().default(0),
  is_channel: z.boolean().optional(),
});

const createFolderSchema = z.object({
  accountId: z.string().trim().min(2).max(80),
  name: z.string().trim().min(1).max(80),
  sourceType: z.enum(['telegram', 'custom']).default('custom'),
  groups: z.array(folderGroupInputSchema).min(1).max(500),
});

const accountDialogsSchema = z.object({
  limit: z.number().int().min(1).max(100).optional().default(50),
});

const accountMessagesSchema = z.object({
  chatId: z.string().trim().min(1).max(120),
  limit: z.number().int().min(1).max(50).optional().default(20),
});

const accountSendSchema = z.object({
  chatId: z.string().trim().min(1).max(120),
  text: z.string().trim().min(1).max(4096),
});

const weekdayEnum = z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']);

const createTaskSchema = z.object({
  accountId: z.string().trim().min(3).max(80),
  templateId: z.string().trim().max(80).nullable().optional(),
  name: z.string().trim().min(2).max(100),
  sourceType: z.enum(['channel', 'bot', 'saved_messages']),
  sourceRef: z.string().trim().min(1).max(200),
  sourceMessageId: z
    .union([z.number().int().positive(), z.string().trim().max(200)])
    .nullable()
    .optional(),
  mode: z.enum(['forward', 'copy']),
  messageTemplate: z.string().max(3500).default(''),
  mediaType: z.enum(['none', 'image', 'video']).default('none'),
  mediaUrl: z.string().max(500).default(''),
  buttons: z.array(postButtonSchema).max(6).default([]),
  spintaxEnabled: z.boolean().default(true),
  scheduleType: z.enum(['interval', 'daily_time']).default('interval'),
  intervalMinutes: z.number().int().min(5).max(1440),
  dailyTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  antiBanMinSec: z.number().int().min(0).max(180).default(3),
  antiBanMaxSec: z.number().int().min(0).max(300).default(12),
  quietHoursEnabled: z.boolean().default(false),
  activeStartTime: z.string().regex(/^\d{2}:\d{2}$/).default('09:00'),
  activeEndTime: z.string().regex(/^\d{2}:\d{2}$/).default('23:30'),
  scheduleTimezone: z.string().trim().min(2).max(64).default('Asia/Dhaka'),
  activeDays: z.array(weekdayEnum).min(1).max(7).default(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
  floodWaitPause: z.boolean().default(true),
  sandboxMode: z.boolean().default(false),
  groups: z.array(targetGroupInputSchema).min(1).max(100),
});

const updateTaskSchema = createTaskSchema.omit({ accountId: true }).extend({
  accountId: z.string().trim().max(80).optional(),
});

const checkoutSchema = z.object({
  planId: z.string().trim().min(2).max(64),
});

const bulkTasksSchema = z.object({
  action: z.enum(['pause', 'resume', 'delete']),
  taskIds: z.array(z.string().trim().min(2).max(80)).min(1).max(100),
});

const subscriptionRequestSchema = z.object({
  planId: z.string().trim().min(2).max(64).default('plan_pro'),
  planName: z.string().trim().min(2).max(80).default('30-Day Pro Plan'),
  amount: z.number().int().min(1).max(1_000_000),
  trxId: z.string().trim().min(3).max(120),
  note: z.string().trim().max(240).optional().default(''),
});

const adminUserSubscriptionSchema = z.object({
  action: z.enum(['extend_30d', 'activate', 'expire']),
  planId: z.string().trim().min(2).max(64).optional(),
  planName: z.string().trim().min(2).max(80).optional(),
});

const adminUpdateUserSchema = z.object({
  planId: z.string().trim().min(2).max(64),
  role: z.enum(['user', 'admin']),
  status: z.enum(['active', 'suspended']),
});

const adminBulkPlanSchema = z.object({
  userIds: z.array(z.string().trim().min(2).max(80)).min(1).max(200),
  planId: z.string().trim().min(2).max(64),
});

const adminUpdatePlanSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(240),
  priceBdt: z.number().int().min(0).max(1_000_000),
  maxAccounts: z.number().int().min(1).max(500),
  maxTasks: z.number().int().min(1).max(1000),
  maxGroupsPerTask: z.number().int().min(1).max(1000),
  allowMtproto: z.boolean(),
  minIntervalMinutes: z.number().int().min(5).max(1440),
});

const adminSettingsSchema = z.object({
  site_url: z.string().max(300).optional(),
  site_name: z.string().trim().min(1).max(80).optional(),
  site_tagline: z.string().trim().max(160).optional(),
  google_login_enabled: z.enum(['0', '1']).optional(),
  google_client_id: z.string().trim().max(240).optional(),
  google_client_secret: z.string().max(256).optional(),
  mtproto_bridge_timeout_ms: z
    .string()
    .regex(/^\d{3,5}$/)
    .refine((val) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 500 && n <= MAX_BRIDGE_TIMEOUT_MS;
    }, 'Timeout must be between 500 and 15000 ms.')
    .default('3000'),
  payment_gateway_url: z.string().max(300).default(''),
  default_flood_wait_pause: z.enum(['0', '1']).default('1'),
  max_cron_batch_size: z.string().regex(/^\d{1,2}$/).default('25'),
  maintenance_mode: z.enum(['0', '1']).default('0'),
});

const adminPaymentSettingsSchema = z.object({
  takapulse_enabled: z.union([z.enum(['0', '1']), z.boolean()]),
  takapulse_base_url: z.string().max(300).default(''),
  takapulse_brand_key: z.string().max(256).optional(),
});

const userbotSettingsSchema = z.object({
  offline_channel_id: z.string().trim().max(120).optional().default(''),
  offline_post_ids: z
    .union([z.array(z.union([z.number().int(), z.string().trim()])), z.string()])
    .optional()
    .default([]),
  offline_minutes: z.coerce.number().int().min(1).max(1440).optional().default(30),
  autopilot: z.boolean().optional().default(false),
});

const userbotPlanAssignSchema = z.object({
  email: z.string().trim().email().max(160),
  plan_name: z.string().trim().min(1).max(80).optional().default('Growth Pro'),
  days: z.coerce.number().int().min(1).max(3650).optional().default(30),
});

const userbotRequestActionSchema = z.object({
  id: z.string().trim().min(2).max(120),
});

const SESSION_COOKIE_NAME = 'telesync_session';
const OAUTH_NONCE_COOKIE_NAME = 'oauth_state_nonce';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const MAX_BRAND_UPLOAD_BYTES = 512 * 1024;

const LOGO_MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
};

const FAVICON_MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
  'image/svg+xml': 'svg',
};

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
};

const globalOAuthStateStore = globalThis as unknown as {
  __telesyncConsumedOAuthStates?: Map<string, number>;
};

function getConsumedOAuthStateMap(): Map<string, number> {
  if (!globalOAuthStateStore.__telesyncConsumedOAuthStates) {
    globalOAuthStateStore.__telesyncConsumedOAuthStates = new Map<string, number>();
  }
  return globalOAuthStateStore.__telesyncConsumedOAuthStates;
}

function parseCookie(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      const val = part.slice(idx + 1).trim();
      try {
        return decodeURIComponent(val);
      } catch {
        return val;
      }
    }
  }
  return null;
}

function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local')
  );
}

function isPlainLocalHttp(origin: string): boolean {
  try {
    const u = new URL(origin);
    return u.protocol === 'http:' && isLocalHostname(u.hostname);
  } catch {
    return false;
  }
}

function buildCookieHeader(options: {
  name: string;
  value: string;
  path: string;
  maxAge: number;
  origin: string;
}): string {
  const localHttp = isPlainLocalHttp(options.origin);
  const parts = [
    `${options.name}=${encodeURIComponent(options.value)}`,
    `Path=${options.path}`,
    `Max-Age=${options.maxAge}`,
    'HttpOnly',
    localHttp ? 'SameSite=Lax' : 'SameSite=None',
  ];
  if (!localHttp) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function normalizeOriginCandidate(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

async function resolveSiteOrigin(c: Context<HonoAppEnv>): Promise<string> {
  const overrideRaw = (await getSetting(c, 'site_url', '')).trim();
  const overrideOrigin = normalizeOriginCandidate(overrideRaw);
  if (overrideOrigin) {
    return overrideOrigin;
  }

  const forwardedHost = (c.req.header('x-forwarded-host') || '').split(',')[0].trim();
  const forwardedProto = (c.req.header('x-forwarded-proto') || 'https').split(',')[0].trim();
  if (forwardedHost) {
    const hostWithoutPort = forwardedHost.split(':')[0];
    if (hostWithoutPort && !isLocalHostname(hostWithoutPort)) {
      const proto = forwardedProto === 'http' ? 'http' : 'https';
      const candidate = normalizeOriginCandidate(`${proto}://${forwardedHost}`);
      if (candidate) return candidate;
    }
  }

  let reqOrigin = '';
  try {
    const reqUrl = new URL(c.req.url);
    reqOrigin = reqUrl.origin;
    if (!isLocalHostname(reqUrl.hostname)) {
      return reqOrigin;
    }
  } catch {
    // fall through
  }

  const envOrigin = normalizeOriginCandidate(c.env.APP_URL);
  if (envOrigin) {
    try {
      if (!isLocalHostname(new URL(envOrigin).hostname)) {
        return envOrigin;
      }
    } catch {
      // fall through
    }
  }

  return reqOrigin || envOrigin || '';
}

function isSafeSvgContent(svgText: string): boolean {
  const lower = svgText.toLowerCase();
  if (!lower.includes('<svg')) return false;
  if (/<script[\s>]/i.test(svgText)) return false;
  if (/\son[a-z]+\s*=/i.test(svgText)) return false;
  if (/javascript\s*:/i.test(svgText)) return false;
  if (/<(foreignobject|iframe|object|embed)[\s>]/i.test(svgText)) return false;
  return true;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    for (let j = 0; j < slice.length; j += 1) {
      binary += String.fromCharCode(slice[j]);
    }
  }
  return btoa(binary);
}

function sanitizeBrandAssetUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/api/media/branding/')) {
    return trimmed;
  }
  if (
    /^data:image\/(png|jpeg|webp|x-icon|vnd\.microsoft\.icon|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(
      trimmed
    )
  ) {
    return trimmed;
  }
  return sanitizeHttpUrl(trimmed);
}

async function resolveGoogleOAuthConfig(c: Context<HonoAppEnv>): Promise<{
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  secretConfigured: boolean;
  secretPreview: string;
}> {
  const rows = await c.env.DB.prepare('SELECT key, value FROM settings').all<{
    key: string;
    value: string;
  }>();
  const map: Record<string, string> = {};
  for (const r of rows.results || []) {
    map[r.key] = r.value;
  }

  const clientId = (map.google_client_id || c.env.GOOGLE_CLIENT_ID || '').trim();
  let clientSecret = (c.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (map.google_client_secret_enc) {
    try {
      clientSecret = await decryptSecret(map.google_client_secret_enc, c.env);
    } catch {
      // Keep env fallback if stored ciphertext cannot be decrypted
    }
  }

  const secretConfigured = Boolean(map.google_client_secret_enc || c.env.GOOGLE_CLIENT_SECRET);
  const secretPreview =
    map.google_client_secret_preview || (c.env.GOOGLE_CLIENT_SECRET ? 'env ••••' : '');
  const enabledFlag = map.google_login_enabled === '1';

  return {
    enabled: enabledFlag && Boolean(clientId) && Boolean(clientSecret),
    clientId,
    clientSecret,
    secretConfigured,
    secretPreview,
  };
}

async function loadSiteBranding(c: Context<HonoAppEnv>): Promise<SiteBranding> {
  const rows = await c.env.DB.prepare('SELECT key, value FROM settings').all<{
    key: string;
    value: string;
  }>();
  const map: Record<string, string> = {};
  for (const r of rows.results || []) {
    map[r.key] = r.value;
  }

  const clientId = (map.google_client_id || c.env.GOOGLE_CLIENT_ID || '').trim();
  const secretPresent = Boolean(map.google_client_secret_enc || c.env.GOOGLE_CLIENT_SECRET);

  return {
    site_name: (map.site_name || 'TeleSync Cloud').trim() || 'TeleSync Cloud',
    site_tagline:
      (map.site_tagline || 'Automated Telegram Multi-Group Publishing').trim() ||
      'Automated Telegram Multi-Group Publishing',
    logo_url: sanitizeBrandAssetUrl(map.logo_url || ''),
    favicon_url: sanitizeBrandAssetUrl(map.favicon_url || ''),
    site_url: normalizeOriginCandidate(map.site_url || '') || '',
    google_login_enabled: map.google_login_enabled === '1' && Boolean(clientId) && secretPresent,
  };
}

async function createGoogleOAuthState(
  cookieNonce: string,
  envSessionSecret?: string
): Promise<string> {
  const issuedAt = String(Date.now());
  const stateId = generateId('st');
  const nonceHash = await sha256Hex(cookieNonce);
  const sig = await hmacSha256Hex(
    `${issuedAt}.${stateId}.${nonceHash}`,
    resolveSessionSecret(envSessionSecret)
  );
  return `${issuedAt}.${stateId}.${sig}`;
}

async function consumeGoogleOAuthState(
  state: string,
  cookieNonce: string,
  envSessionSecret?: string
): Promise<boolean> {
  const parts = state.split('.');
  if (parts.length !== 3) return false;
  const [issuedAtRaw, stateId, providedSig] = parts;
  const issuedAt = Number(issuedAtRaw);
  if (!Number.isFinite(issuedAt) || !stateId || !providedSig) return false;

  const now = Date.now();
  if (now - issuedAt > OAUTH_STATE_TTL_MS || issuedAt - now > 60_000) {
    return false;
  }

  const nonceHash = await sha256Hex(cookieNonce);
  const expectedSig = await hmacSha256Hex(
    `${issuedAtRaw}.${stateId}.${nonceHash}`,
    resolveSessionSecret(envSessionSecret)
  );
  if (!timingSafeEqualStrings(expectedSig, providedSig)) {
    return false;
  }

  const consumed = getConsumedOAuthStateMap();
  // Prune expired state entries to keep memory strictly bounded
  for (const [key, exp] of consumed.entries()) {
    if (exp <= now) {
      consumed.delete(key);
    }
  }
  if (consumed.has(stateId)) {
    return false;
  }
  if (consumed.size >= 1000) {
    const oldestKey = consumed.keys().next().value;
    if (oldestKey) consumed.delete(oldestKey);
  }
  consumed.set(stateId, now + OAUTH_STATE_TTL_MS);
  return true;
}

function escapeHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderOAuthCallbackHtml(opts: { ok: boolean; errorMessage?: string }): string {
  const safeMsg = escapeHtmlText(
    opts.ok
      ? 'Sign-in complete. Returning to your workspace…'
      : opts.errorMessage || 'Google sign-in could not be completed.'
  );
  const payloadJson = JSON.stringify(
    opts.ok
      ? { type: 'OAUTH_AUTH_SUCCESS' }
      : { type: 'OAUTH_AUTH_ERROR', error: opts.errorMessage || 'Google sign-in failed.' }
  ).replace(/</g, '\\u003c');
  const fallbackHref = opts.ok
    ? '/'
    : `/?auth_error=${encodeURIComponent(opts.errorMessage || 'Google sign-in failed.')}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Authentication</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #050507; color: #f8fafc; display: flex; min-height: 100vh; align-items: center; justify-content: center; padding: 24px; }
    .card { max-width: 380px; width: 100%; background: #0e0f14; border: 1px solid #1f2230; border-radius: 16px; padding: 24px; text-align: center; }
    p { margin: 0; font-size: 14px; color: #cbd5e1; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card"><p>${safeMsg}</p></div>
  <script>
    (function () {
      var payload = ${payloadJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
          window.close();
          return;
        }
      } catch (e) {}
      window.location.replace(${JSON.stringify(fallbackHref)});
    })();
  </script>
</body>
</html>`;
}

interface UserDbRow extends UserProfile {
  password_hash: string;
}

async function getSetting(c: Context<HonoAppEnv>, key: string, fallback = ''): Promise<string> {
  const row = await c.env.DB.prepare('SELECT value FROM settings WHERE key = ?')
    .bind(key)
    .first<{ value: string }>();
  return row?.value ?? fallback;
}

async function loadTakaPulseRuntimeConfig(c: Context<HonoAppEnv>): Promise<{
  enabled: boolean;
  baseUrl: string;
  brandKey: string;
  hasBrandKey: boolean;
}> {
  const [enabledRes, baseUrlRes, legacyUrlRes, brandKeyRes] = await runDbBatch(c.env.DB, [
    c.env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('takapulse_enabled'),
    c.env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('takapulse_base_url'),
    c.env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('payment_gateway_url'),
    c.env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('takapulse_brand_key'),
  ]);

  const rawEnabled = String(enabledRes?.results?.[0]?.value ?? '').trim();
  const dbBaseUrl = String(baseUrlRes?.results?.[0]?.value ?? '').trim().replace(/\/+$/, '');
  const legacyBaseUrl = String(legacyUrlRes?.results?.[0]?.value ?? '').trim().replace(/\/+$/, '');
  const rawDbKey = String(brandKeyRes?.results?.[0]?.value ?? '').trim();

  let dbBrandKey = rawDbKey;
  if (rawDbKey.startsWith('v1:')) {
    try {
      dbBrandKey = await decryptSecret(rawDbKey, c.env);
    } catch {
      dbBrandKey = '';
    }
  }

  const baseUrl = (dbBaseUrl || legacyBaseUrl || c.env.PAYMENT_GATEWAY_URL || '')
    .trim()
    .replace(/\/+$/, '');
  const brandKey = (dbBrandKey || c.env.PAYMENT_GATEWAY_API_KEY || '').trim();
  const hasBrandKey = Boolean(brandKey);
  const enabled = rawEnabled === '1' || (!rawEnabled && Boolean(baseUrl && brandKey));

  return {
    enabled,
    baseUrl,
    brandKey,
    hasBrandKey,
  };
}

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function computeDaysRemaining(planExpiresAt: string | null | undefined): number {
  if (!planExpiresAt) return 0;
  const expiresMs = Date.parse(planExpiresAt);
  if (!Number.isFinite(expiresMs)) return 0;
  const diff = expiresMs - Date.now();
  if (diff <= 0) return 0;
  return Math.max(1, Math.ceil(diff / 86_400_000));
}

function computeExtendedExpiryIso(currentExpiresAt: string | null | undefined, days = 30): string {
  const nowMs = Date.now();
  const currentMs = currentExpiresAt ? Date.parse(currentExpiresAt) : NaN;
  const baseMs = Number.isFinite(currentMs) && currentMs > nowMs ? currentMs : nowMs;
  return new Date(baseMs + Math.max(1, days) * 86_400_000).toISOString();
}

function resolveEffectivePlanStatus(user: {
  plan_status?: string | null;
  plan_expires_at?: string | null;
}): PlanStatus {
  const raw = user.plan_status;
  const expiresMs = user.plan_expires_at ? Date.parse(user.plan_expires_at) : NaN;
  const hasFutureExpiry = Number.isFinite(expiresMs) && expiresMs > Date.now();
  if (raw === 'active' && hasFutureExpiry) return 'active';
  if (raw === 'pending') return 'pending';
  return 'expired';
}

async function syncUserSubscriptionState(
  db: HonoAppEnv['Bindings']['DB'],
  userRow: UserDbRow
): Promise<PlanStatus> {
  const effectiveStatus = resolveEffectivePlanStatus(userRow);
  const nowIso = new Date().toISOString();

  if (userRow.plan_status === 'active' && effectiveStatus === 'expired') {
    const expiredReason =
      '30-day subscription expired — renew your 30-day plan to resume auto-posting.';
    const nowSqlite = toSqliteUtc();
    await runDbBatch(db, [
      db.prepare('UPDATE users SET plan_status = ?, updated_at = ? WHERE id = ?').bind(
        'expired',
        nowIso,
        userRow.id
      ),
      db.prepare(
        "UPDATE autopost_tasks SET status = 'paused', last_error = ?, updated_at = ? WHERE user_id = ? AND status = 'active'"
      ).bind(expiredReason, nowIso, userRow.id),
      db.prepare(
        "UPDATE schedules SET status = 'paused', updated_at = ? WHERE user_id = ? AND status = 'active'"
      ).bind(nowSqlite, userRow.id),
    ]);
  }
  return effectiveStatus;
}

async function loadUserWithPlan(c: Context<HonoAppEnv>, userId: string): Promise<UserProfile | null> {
  const user = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
    .bind(userId)
    .first<UserDbRow>();
  if (!user) return null;

  const effectiveStatus = await syncUserSubscriptionState(c.env.DB, user);
  const plan = await c.env.DB.prepare('SELECT * FROM plans WHERE id = ?')
    .bind(user.plan_id)
    .first<Plan>();

  const daysRemaining =
    effectiveStatus === 'active' ? computeDaysRemaining(user.plan_expires_at) : 0;

  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    role: user.role,
    plan_id: user.plan_id,
    plan_name: user.plan_name || plan?.name || 'Free',
    plan_status: effectiveStatus,
    plan_started_at: user.plan_started_at ?? null,
    last_payment_ref: user.last_payment_ref ?? null,
    days_remaining: daysRemaining,
    status: user.status,
    plan_expires_at: user.plan_expires_at,
    created_at: user.created_at,
    plan: plan ?? undefined,
  };
}

async function isTrustedSameOriginRequest(c: Context<HonoAppEnv>): Promise<boolean> {
  const originHeader = c.req.header('origin');
  const refererHeader = c.req.header('referer');
  const candidate =
    normalizeOriginCandidate(originHeader) ||
    (refererHeader ? normalizeOriginCandidate(refererHeader) : null);
  if (!candidate) return false;

  const allowedOrigins = new Set<string>();
  const resolved = await resolveSiteOrigin(c);
  if (resolved) allowedOrigins.add(resolved);
  const reqOrigin = normalizeOriginCandidate(c.req.url);
  if (reqOrigin) allowedOrigins.add(reqOrigin);
  const envOrigin = normalizeOriginCandidate(c.env.APP_URL);
  if (envOrigin) allowedOrigins.add(envOrigin);

  return allowedOrigins.has(candidate);
}

async function requireAuth(c: Context<HonoAppEnv>): Promise<UserProfile | Response> {
  const header = c.req.header('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  let rawToken = match ? match[1].trim() : '';
  let authenticatedViaCookie = false;

  if (!rawToken) {
    const cookieToken = parseCookie(c.req.header('cookie'), SESSION_COOKIE_NAME);
    if (cookieToken) {
      rawToken = cookieToken;
      authenticatedViaCookie = true;
    }
  }

  if (!rawToken) {
    return c.json({ error: 'Authentication required' }, 401);
  }

  // Enforce strict same-origin CSRF check for cookie-authenticated state-changing requests
  const method = c.req.method.toUpperCase();
  if (
    authenticatedViaCookie &&
    (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE')
  ) {
    const trusted = await isTrustedSameOriginRequest(c);
    if (!trusted) {
      return c.json({ error: 'Cross-origin request rejected.' }, 403);
    }
  }

  const payload = await verifySessionToken(rawToken, c.env.SESSION_SECRET);
  if (!payload) {
    return c.json({ error: 'Session expired or invalid. Please sign in again.' }, 401);
  }
  const user = await loadUserWithPlan(c, payload.sub);
  if (!user) {
    return c.json({ error: 'Account not found' }, 401);
  }
  if (user.status === 'suspended') {
    return c.json({ error: 'Account is suspended. Contact support.' }, 403);
  }
  c.set('authUser', user);
  c.set('sessionPayload', payload);
  return user;
}

async function requireAdmin(c: Context<HonoAppEnv>): Promise<UserProfile | Response> {
  const auth = await requireAuth(c);
  if (auth instanceof Response) return auth;
  if (auth.role !== 'admin') {
    return c.json({ error: 'Administrator privileges required' }, 403);
  }
  return auth;
}

function maskPhone(phone: string): string {
  const clean = phone.trim();
  if (!clean) return '';
  if (clean.length <= 5) return '••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-3)}`;
}

export function createHonoApp() {
  const app = new Hono<HonoAppEnv>();

  // Enforce Cache-Control: no-store across dynamic API/user/group routes; allow lightweight caching only on public/static assets
  app.use('/api/*', async (c: Context<HonoAppEnv>, next) => {
    await next();
    const path = c.req.path;
    const isCacheable =
      path.startsWith('/api/media/branding/') ||
      path === '/api/public/branding' ||
      path === '/api/releases' ||
      path === '/api/health';
    if (!isCacheable) {
      c.header('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      c.header('Pragma', 'no-cache');
    }
  });

  app.options('/api/releases', (c: Context<HonoAppEnv>) => {
    c.header('Access-Control-Allow-Origin', '*');
    c.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type');
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return c.body(null, 204);
  });

  app.get('/api/releases', (c: Context<HonoAppEnv>) => {
    c.header('Access-Control-Allow-Origin', '*');
    c.header('Access-Control-Allow-Methods', 'GET, OPTIONS');
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return c.json(releasesFeed);
  });

  app.get('/api/health', (c: Context<HonoAppEnv>) => {
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return c.json({ ok: true, service: 'TeleSync Cloud', timestamp: new Date().toISOString() });
  });

  app.get('/api/public/branding', async (c: Context<HonoAppEnv>) => {
    const [branding, detectedOrigin] = await Promise.all([
      loadSiteBranding(c),
      resolveSiteOrigin(c),
    ]);
    c.header('Cache-Control', 'public, max-age=60, stale-while-revalidate=120');
    return c.json({ branding, detectedOrigin });
  });

  app.get('/api/media/branding/:key', async (c: Context<HonoAppEnv>) => {
    const rawKey = c.req.param('key') || '';
    if (!/^[a-zA-Z0-9._-]{4,120}$/.test(rawKey)) {
      return c.json({ error: 'Invalid asset key.' }, 400);
    }
    if (!c.env.MEDIA_BUCKET) {
      return c.json({ error: 'Asset not found.' }, 404);
    }
    const prefix = (c.env.R2_MEDIA_PREFIX || c.env.R2_PREFIX || 'telesync')
      .trim()
      .replace(/^\/+|\/+$/g, '');
    const objectKey = `${prefix}/branding/${rawKey}`;
    const obj = await c.env.MEDIA_BUCKET.get(objectKey);
    if (!obj) {
      return c.json({ error: 'Asset not found.' }, 404);
    }
    const ext = rawKey.split('.').pop()?.toLowerCase() || '';
    const contentType = obj.httpMetadata?.contentType || EXT_TO_CONTENT_TYPE[ext] || 'application/octet-stream';
    const body = await obj.arrayBuffer();
    const headers: Record<string, string> = {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'public, max-age=60, stale-while-revalidate=120',
    };
    if (contentType === 'image/svg+xml') {
      headers['Content-Security-Policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'";
    }
    return c.body(body, 200, headers);
  });

  // ==================== USERBOT OFFLINE SETTINGS SYNC ====================

  function generateUserbotApiKey(): string {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    return `tsub_live_${hex}`;
  }

  async function ensureUserbotApiKey(
    c: Context<HonoAppEnv>,
    fallbackOwnerId = 'default'
  ): Promise<{ apiKey: string; ownerId: string; updatedAt: string }> {
    const row = await c.env.DB.prepare('SELECT value, updated_at FROM settings WHERE key = ?')
      .bind('userbot_api_key')
      .first<{ value: string; updated_at: string }>();
    const existingOwner = (await getSetting(c, 'userbot_api_key_owner_id', '')).trim();
    if (row?.value && row.value.trim()) {
      const ownerId = existingOwner || fallbackOwnerId || 'default';
      if (!existingOwner && ownerId) {
        const now = new Date().toISOString();
        await c.env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        )
          .bind('userbot_api_key_owner_id', ownerId, now)
          .run();
      }
      return {
        apiKey: row.value.trim(),
        ownerId,
        updatedAt: row.updated_at || new Date().toISOString(),
      };
    }

    const newKey = generateUserbotApiKey();
    const ownerId = fallbackOwnerId || 'default';
    const now = new Date().toISOString();
    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      ).bind('userbot_api_key', newKey, now),
      c.env.DB.prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      ).bind('userbot_api_key_owner_id', ownerId, now),
    ]);
    return { apiKey: newKey, ownerId, updatedAt: now };
  }

  async function resolveUserbotKeyOwner(
    c: Context<HonoAppEnv>
  ): Promise<{ userId: string } | Response> {
    const authHeader = c.req.header('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const xApiKey = (c.req.header('x-api-key') || '').trim();
    const rawKey = (bearerMatch ? bearerMatch[1].trim() : '') || xApiKey;

    if (rawKey) {
      // 1. D1-stored Admin/Workspace Userbot API Key (tsub_live_...)
      const storedKey = (await getSetting(c, 'userbot_api_key', '')).trim();
      if (storedKey && timingSafeEqualStrings(rawKey, storedKey)) {
        const storedOwnerId = (await getSetting(c, 'userbot_api_key_owner_id', '')).trim();
        if (storedOwnerId && storedOwnerId !== 'default') {
          const user = await loadUserWithPlan(c, storedOwnerId);
          if (user && user.status !== 'suspended') {
            return { userId: user.id };
          }
        }
        return { userId: storedOwnerId || 'default' };
      }

      // 2. Per-user HMAC-signed userbot key: tsub.<userId>.<hmacHex>
      if (rawKey.startsWith('tsub.')) {
        const parts = rawKey.split('.');
        if (parts.length === 3 && parts[1] && parts[2]) {
          const userId = parts[1];
          const providedSig = parts[2];
          const expectedSig = await hmacSha256Hex(
            `userbot:${userId}`,
            resolveSessionSecret(c.env.SESSION_SECRET)
          );
          if (timingSafeEqualStrings(providedSig, expectedSig)) {
            const user = await loadUserWithPlan(c, userId);
            if (user && user.status !== 'suspended') {
              return { userId: user.id };
            }
          }
        }
        return c.json({ error: 'Invalid userbot API key.' }, 401);
      }

      // 3. Standard Bearer JWT session token
      const jwtPayload = await verifySessionToken(rawKey, c.env.SESSION_SECRET);
      if (jwtPayload) {
        const user = await loadUserWithPlan(c, jwtPayload.sub);
        if (user && user.status !== 'suspended') {
          return { userId: user.id };
        }
      }

      // 4. Configured instance secrets (ADMIN_PASSCODE / CRON_SECRET)
      const adminPass = (c.env.ADMIN_PASSCODE || '').trim();
      const cronSecret = (c.env.CRON_SECRET || '').trim();
      if (
        (adminPass && timingSafeEqualStrings(rawKey, adminPass)) ||
        (cronSecret && timingSafeEqualStrings(rawKey, cronSecret))
      ) {
        return { userId: 'default' };
      }

      return c.json({ error: 'Invalid userbot API key or expired token.' }, 401);
    }

    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;
    return { userId: auth.id };
  }

  function parseOfflinePostIds(raw: unknown): Array<number | string> {
    if (Array.isArray(raw)) {
      return raw
        .map((item) => {
          if (typeof item === 'number' && Number.isFinite(item)) return Math.trunc(item);
          const s = String(item ?? '').trim();
          if (!s) return null;
          return /^-?\d+$/.test(s) ? Number(s) : s;
        })
        .filter((v): v is number | string => v !== null);
    }
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (!trimmed) return [];
      if (trimmed.startsWith('[')) {
        try {
          return parseOfflinePostIds(JSON.parse(trimmed));
        } catch {
          // fall through to comma-separated parse
        }
      }
      return parseOfflinePostIds(trimmed.split(','));
    }
    return [];
  }

  async function readUserbotSettings(
    c: Context<HonoAppEnv>,
    userId: string
  ): Promise<{
    offline_channel_id: string;
    offline_post_ids: Array<number | string>;
    offline_minutes: number;
    autopilot: boolean;
    updated_at: string | null;
  }> {
    const specificKey = `userbot_settings:${userId}`;
    const rawSpecific = await getSetting(c, specificKey, '');
    const rawFallback = !rawSpecific && userId !== 'default'
      ? await getSetting(c, 'userbot_settings:default', '')
      : '';
    const raw = rawSpecific || rawFallback;
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        return {
          offline_channel_id: String(parsed.offline_channel_id ?? '').trim(),
          offline_post_ids: parseOfflinePostIds(parsed.offline_post_ids),
          offline_minutes: Math.max(
            1,
            Math.min(1440, Math.round(Number(parsed.offline_minutes ?? 30) || 30))
          ),
          autopilot: Boolean(parsed.autopilot),
          updated_at: parsed.updated_at ? String(parsed.updated_at) : null,
        };
      } catch {
        // fall through to defaults
      }
    }
    return {
      offline_channel_id: '',
      offline_post_ids: [],
      offline_minutes: 30,
      autopilot: false,
      updated_at: null,
    };
  }

  app.get('/api/userbot/token', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    if (auth.role === 'admin') {
      const keyInfo = await ensureUserbotApiKey(c, auth.id);
      return c.json({ ok: true, apiKey: keyInfo.apiKey, updatedAt: keyInfo.updatedAt });
    }

    const sig = await hmacSha256Hex(
      `userbot:${auth.id}`,
      resolveSessionSecret(c.env.SESSION_SECRET)
    );
    const apiKey = `tsub.${auth.id}.${sig}`;
    return c.json({ ok: true, apiKey });
  });

  app.get('/api/admin/userbot-key', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const keyInfo = await ensureUserbotApiKey(c, admin.id);
    const settings = await readUserbotSettings(c, keyInfo.ownerId);
    return c.json({
      ok: true,
      apiKey: keyInfo.apiKey,
      updatedAt: keyInfo.updatedAt,
      settings,
    });
  });

  app.post('/api/admin/userbot-key/regenerate', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const existingOwner = (await getSetting(c, 'userbot_api_key_owner_id', '')).trim();
    const ownerId = existingOwner || admin.id;
    const apiKey = generateUserbotApiKey();
    const now = new Date().toISOString();

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      ).bind('userbot_api_key', apiKey, now),
      c.env.DB.prepare(
        'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      ).bind('userbot_api_key_owner_id', ownerId, now),
    ]);

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: admin.id,
      message: 'Admin regenerated the Userbot API key',
    });

    return c.json({ ok: true, apiKey, updatedAt: now });
  });

  app.put('/api/admin/userbot-settings', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const body = await c.req.json().catch(() => null);
    const parsed = userbotSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid userbot offline settings payload.' }, 400);
    }

    const keyInfo = await ensureUserbotApiKey(c, admin.id);
    const now = new Date().toISOString();
    const nextSettings = {
      offline_channel_id: parsed.data.offline_channel_id,
      offline_post_ids: parseOfflinePostIds(parsed.data.offline_post_ids),
      offline_minutes: parsed.data.offline_minutes,
      autopilot: parsed.data.autopilot,
      updated_at: now,
    };

    await c.env.DB.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind(`userbot_settings:${keyInfo.ownerId}`, JSON.stringify(nextSettings), now)
      .run();

    return c.json({
      ok: true,
      ...nextSettings,
    });
  });

  app.get('/api/userbot', async (c: Context<HonoAppEnv>) => {
    const owner = await resolveUserbotKeyOwner(c);
    if (owner instanceof Response) return owner;

    const settings = await readUserbotSettings(c, owner.userId);
    return c.json({
      ok: true,
      status: 'connected',
      ...settings,
    });
  });

  app.get('/api/userbot/settings', async (c: Context<HonoAppEnv>) => {
    const owner = await resolveUserbotKeyOwner(c);
    if (owner instanceof Response) return owner;

    const settings = await readUserbotSettings(c, owner.userId);
    return c.json({
      ok: true,
      ...settings,
    });
  });

  const handleSaveUserbotSettings = async (c: Context<HonoAppEnv>) => {
    const owner = await resolveUserbotKeyOwner(c);
    if (owner instanceof Response) return owner;

    const body = await c.req.json().catch(() => null);
    const parsed = userbotSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid userbot offline settings payload.' }, 400);
    }

    const now = new Date().toISOString();
    const nextSettings = {
      offline_channel_id: parsed.data.offline_channel_id,
      offline_post_ids: parseOfflinePostIds(parsed.data.offline_post_ids),
      offline_minutes: parsed.data.offline_minutes,
      autopilot: parsed.data.autopilot,
      updated_at: now,
    };

    await c.env.DB.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind(`userbot_settings:${owner.userId}`, JSON.stringify(nextSettings), now)
      .run();

    return c.json({
      ok: true,
      ...nextSettings,
    });
  };

  app.put('/api/userbot/settings', handleSaveUserbotSettings);
  app.post('/api/userbot/settings', handleSaveUserbotSettings);

  async function requireUserbotAdmin(
    c: Context<HonoAppEnv>
  ): Promise<{ actorId: string } | Response> {
    const authHeader = c.req.header('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    const xApiKey = (c.req.header('x-api-key') || '').trim();
    const rawKey = (bearerMatch ? bearerMatch[1].trim() : '') || xApiKey;

    if (rawKey) {
      // 1. D1-stored Admin Userbot API Key (tsub_live_...)
      const storedKey = (await getSetting(c, 'userbot_api_key', '')).trim();
      if (storedKey && timingSafeEqualStrings(rawKey, storedKey)) {
        const storedOwnerId = (await getSetting(c, 'userbot_api_key_owner_id', '')).trim();
        return { actorId: storedOwnerId || 'admin_userbot' };
      }

      // 2. Configured admin instance secrets
      const adminPass = (c.env.ADMIN_PASSCODE || '').trim();
      const cronSecret = (c.env.CRON_SECRET || '').trim();
      if (
        (adminPass && timingSafeEqualStrings(rawKey, adminPass)) ||
        (cronSecret && timingSafeEqualStrings(rawKey, cronSecret))
      ) {
        return { actorId: 'admin_secret' };
      }

      // 3. Per-user HMAC key ONLY if user is an active admin
      if (rawKey.startsWith('tsub.')) {
        const parts = rawKey.split('.');
        if (parts.length === 3 && parts[1] && parts[2]) {
          const userId = parts[1];
          const providedSig = parts[2];
          const expectedSig = await hmacSha256Hex(
            `userbot:${userId}`,
            resolveSessionSecret(c.env.SESSION_SECRET)
          );
          if (timingSafeEqualStrings(providedSig, expectedSig)) {
            const user = await loadUserWithPlan(c, userId);
            if (!user || user.status === 'suspended') {
              return c.json({ error: 'Invalid userbot API key.' }, 401);
            }
            if (user.role !== 'admin') {
              return c.json({ error: 'Administrator Userbot API key required.' }, 403);
            }
            return { actorId: user.id };
          }
        }
        return c.json({ error: 'Invalid userbot API key.' }, 401);
      }

      // 4. Standard Bearer JWT ONLY if user is an active admin
      const jwtPayload = await verifySessionToken(rawKey, c.env.SESSION_SECRET);
      if (jwtPayload) {
        const user = await loadUserWithPlan(c, jwtPayload.sub);
        if (user && user.status !== 'suspended') {
          if (user.role !== 'admin') {
            return c.json({ error: 'Administrator privileges required.' }, 403);
          }
          return { actorId: user.id };
        }
      }

      return c.json({ error: 'Invalid userbot API key or expired token.' }, 401);
    }

    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;
    return { actorId: admin.id };
  }

  async function findSubscriptionOrderByIdOrPrefix(
    db: HonoAppEnv['Bindings']['DB'],
    rawId: string
  ): Promise<{ order: SubscriptionOrder | null; ambiguous?: boolean }> {
    const cleanId = rawId.trim();
    const exact = await db
      .prepare('SELECT * FROM subscription_orders WHERE id = ?')
      .bind(cleanId)
      .first<SubscriptionOrder>();
    if (exact) return { order: exact };

    if (cleanId.length >= 6) {
      const escaped = cleanId.replace(/[%_\\]/g, '\\$&');
      const matches = await db
        .prepare("SELECT * FROM subscription_orders WHERE id LIKE ? ESCAPE '\\' LIMIT 3")
        .bind(`${escaped}%`)
        .all<SubscriptionOrder>();
      const rows = matches.results || [];
      if (rows.length === 1) return { order: rows[0] };
      if (rows.length > 1) return { order: null, ambiguous: true };
    }
    return { order: null };
  }

  app.get('/api/userbot/stats', async (c: Context<HonoAppEnv>) => {
    const auth = await requireUserbotAdmin(c);
    if (auth instanceof Response) return auth;

    const [usersRes, pendingReqsRes, activeJobsRes, totalJobsRes, accountsRes] = await runDbBatch(
      c.env.DB,
      [
        c.env.DB.prepare('SELECT plan_status, plan_expires_at FROM users'),
        c.env.DB.prepare(
          "SELECT COUNT(*) as count FROM subscription_orders WHERE status = 'pending'"
        ),
        c.env.DB.prepare("SELECT COUNT(*) as count FROM autopost_tasks WHERE status = 'active'"),
        c.env.DB.prepare('SELECT COUNT(*) as count FROM autopost_tasks'),
        c.env.DB.prepare('SELECT COUNT(*) as count FROM tg_accounts'),
      ]
    );

    const userRows = (usersRes?.results || []) as Array<{
      plan_status?: string | null;
      plan_expires_at?: string | null;
    }>;
    const totalUsers = userRows.length;
    const activePlans = userRows.filter(
      (u) => resolveEffectivePlanStatus(u) === 'active'
    ).length;
    const pendingRequests = Number(pendingReqsRes?.results?.[0]?.count ?? 0);
    const activeJobs = Number(activeJobsRes?.results?.[0]?.count ?? 0);
    const totalJobs = Number(totalJobsRes?.results?.[0]?.count ?? 0);
    const totalAccounts = Number(accountsRes?.results?.[0]?.count ?? 0);

    return c.json({
      ok: true,
      total_users: totalUsers,
      active_plans: activePlans,
      pending_requests: pendingRequests,
      active_jobs: activeJobs,
      total_jobs: totalJobs,
      total_accounts: totalAccounts,
      generated_at: new Date().toISOString(),
    });
  });

  app.get('/api/userbot/users', async (c: Context<HonoAppEnv>) => {
    const auth = await requireUserbotAdmin(c);
    if (auth instanceof Response) return auth;

    const rawLimit = Number(c.req.query('limit') || 25);
    const limit = Number.isFinite(rawLimit)
      ? Math.max(1, Math.min(100, Math.trunc(rawLimit)))
      : 25;

    const [usersRes, plansRes] = await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'SELECT id, email, display_name, role, plan_id, plan_name, plan_status, plan_expires_at, status, created_at FROM users ORDER BY created_at DESC LIMIT ?'
      ).bind(limit),
      c.env.DB.prepare('SELECT id, name FROM plans'),
    ]);

    const planNameMap = new Map(
      ((plansRes?.results || []) as Array<{ id: string; name: string }>).map((p) => [p.id, p.name])
    );

    const users = ((usersRes?.results || []) as unknown as UserProfile[]).map((u) => {
      const effectiveStatus = resolveEffectivePlanStatus(u);
      return {
        id: u.id,
        email: u.email,
        display_name: u.display_name,
        plan_id: u.plan_id,
        plan_name: u.plan_name || planNameMap.get(u.plan_id) || u.plan_id,
        plan_status: effectiveStatus,
        plan_expires_at: u.plan_expires_at || null,
        days_remaining:
          effectiveStatus === 'active' ? computeDaysRemaining(u.plan_expires_at) : 0,
        status: u.status,
      };
    });

    return c.json({
      ok: true,
      count: users.length,
      users,
    });
  });

  app.post('/api/userbot/plan', async (c: Context<HonoAppEnv>) => {
    const auth = await requireUserbotAdmin(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = userbotPlanAssignSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: 'Invalid payload. Expected { email, plan_name, days }.' },
        400
      );
    }

    const emailNormalized = parsed.data.email.toLowerCase();
    const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE LOWER(email) = ?')
      .bind(emailNormalized)
      .first<UserDbRow>();
    if (!userRow) {
      return c.json({ error: `User not found: ${parsed.data.email}` }, 404);
    }

    const requestedPlanName = parsed.data.plan_name.trim();
    const matchedPlan = await c.env.DB.prepare(
      'SELECT * FROM plans WHERE LOWER(name) = LOWER(?) OR LOWER(slug) = LOWER(?) OR id = ? LIMIT 1'
    )
      .bind(requestedPlanName, requestedPlanName, requestedPlanName)
      .first<Plan>();

    let targetPlanId = matchedPlan?.id || '';
    if (!targetPlanId) {
      const proFallback = await c.env.DB.prepare(
        "SELECT id FROM plans WHERE id = 'plan_pro' OR price_bdt > 0 ORDER BY price_bdt ASC LIMIT 1"
      ).first<{ id: string }>();
      targetPlanId = proFallback?.id || (userRow.plan_id === 'plan_free' ? 'plan_pro' : userRow.plan_id);
    }
    const targetPlanName = matchedPlan?.name || requestedPlanName;
    const days = parsed.data.days;
    const now = new Date().toISOString();
    const expiresAt = computeExtendedExpiryIso(userRow.plan_expires_at, days);
    const startedAt =
      userRow.plan_status === 'active' && userRow.plan_started_at
        ? userRow.plan_started_at
        : now;

    await c.env.DB.prepare(
      'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?'
    )
      .bind(targetPlanId, targetPlanName, 'active', startedAt, expiresAt, now, userRow.id)
      .run();

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: auth.actorId,
      message: `Userbot assigned ${targetPlanName} (+${days} days) to ${userRow.email}`,
      meta: { targetUserId: userRow.id, planId: targetPlanId, days, expiresAt },
    });

    return c.json({
      ok: true,
      email: userRow.email,
      plan_id: targetPlanId,
      plan_name: targetPlanName,
      plan_status: 'active',
      plan_expires_at: expiresAt,
      days_added: days,
      days_remaining: computeDaysRemaining(expiresAt),
    });
  });

  app.get('/api/userbot/requests', async (c: Context<HonoAppEnv>) => {
    const auth = await requireUserbotAdmin(c);
    if (auth instanceof Response) return auth;

    const statusFilter = (c.req.query('status') || 'pending').trim().toLowerCase();
    const showAll = statusFilter === 'all';

    const ordersQuery = showAll
      ? c.env.DB.prepare('SELECT * FROM subscription_orders ORDER BY created_at DESC LIMIT 50')
      : c.env.DB.prepare(
          "SELECT * FROM subscription_orders WHERE status = 'pending' ORDER BY created_at DESC LIMIT 50"
        );

    const [ordersRes, usersRes] = await runDbBatch(c.env.DB, [
      ordersQuery,
      c.env.DB.prepare('SELECT id, email, display_name FROM users'),
    ]);

    const userMap = new Map(
      ((usersRes?.results || []) as Array<{ id: string; email: string; display_name: string }>).map(
        (u) => [u.id, u]
      )
    );

    const requests = ((ordersRes?.results || []) as unknown as SubscriptionOrder[]).map((ord) => {
      const owner = userMap.get(ord.user_id);
      return {
        id: ord.id,
        email: owner?.email || ord.user_id,
        display_name: owner?.display_name || 'Member',
        plan_name: ord.plan_name,
        trx_id: ord.trx_id,
        amount: ord.amount,
        duration_days: Number(ord.duration_days || 30),
        status: ord.status,
        note: ord.note || '',
        created_at: ord.created_at,
      };
    });

    return c.json({
      ok: true,
      count: requests.length,
      requests,
    });
  });

  app.post('/api/userbot/requests/approve', async (c: Context<HonoAppEnv>) => {
    const auth = await requireUserbotAdmin(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = userbotRequestActionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid request id.' }, 400);
    }

    const found = await findSubscriptionOrderByIdOrPrefix(c.env.DB, parsed.data.id);
    if (found.ambiguous) {
      return c.json({ error: 'Request ID prefix matches multiple requests. Provide full ID.' }, 400);
    }
    const order = found.order;
    if (!order) {
      return c.json({ error: 'Subscription request not found.' }, 404);
    }

    const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(order.user_id)
      .first<UserDbRow>();
    if (!userRow) {
      return c.json({ error: 'User for this request was not found.' }, 404);
    }

    if (order.status === 'approved') {
      return c.json({
        ok: true,
        already_approved: true,
        id: order.id,
        email: userRow.email,
        plan_name: order.plan_name,
        plan_expires_at: userRow.plan_expires_at,
      });
    }

    const now = new Date().toISOString();
    const durationDays = Math.max(1, Number(order.duration_days || 30));
    const expiresAt = computeExtendedExpiryIso(userRow.plan_expires_at, durationDays);
    const targetPlanId = order.plan_id || 'plan_pro';
    const targetPlanName = order.plan_name || '30-Day Pro Plan';

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'UPDATE subscription_orders SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?'
      ).bind('approved', auth.actorId, now, order.id),
      c.env.DB.prepare(
        'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, last_payment_ref = ?, updated_at = ? WHERE id = ?'
      ).bind(
        targetPlanId,
        targetPlanName,
        'active',
        userRow.plan_started_at || now,
        expiresAt,
        order.trx_id,
        now,
        order.user_id
      ),
    ]);

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: auth.actorId,
      message: `Userbot approved +${durationDays} days for ${userRow.email}`,
      meta: { orderId: order.id, targetUserId: order.user_id, expiresAt, trxId: order.trx_id },
    });

    return c.json({
      ok: true,
      id: order.id,
      email: userRow.email,
      plan_name: targetPlanName,
      duration_days: durationDays,
      plan_expires_at: expiresAt,
      days_remaining: computeDaysRemaining(expiresAt),
    });
  });

  app.post('/api/userbot/requests/reject', async (c: Context<HonoAppEnv>) => {
    const auth = await requireUserbotAdmin(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = userbotRequestActionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid request id.' }, 400);
    }

    const found = await findSubscriptionOrderByIdOrPrefix(c.env.DB, parsed.data.id);
    if (found.ambiguous) {
      return c.json({ error: 'Request ID prefix matches multiple requests. Provide full ID.' }, 400);
    }
    const order = found.order;
    if (!order) {
      return c.json({ error: 'Subscription request not found.' }, 404);
    }

    const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(order.user_id)
      .first<UserDbRow>();

    const now = new Date().toISOString();
    const fallbackStatus: PlanStatus =
      userRow?.plan_expires_at && Date.parse(userRow.plan_expires_at) > Date.now()
        ? 'active'
        : 'expired';

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'UPDATE subscription_orders SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?'
      ).bind('rejected', auth.actorId, now, order.id),
      ...(userRow && userRow.plan_status === 'pending'
        ? [
            c.env.DB.prepare('UPDATE users SET plan_status = ?, updated_at = ? WHERE id = ?').bind(
              fallbackStatus,
              now,
              order.user_id
            ),
          ]
        : []),
    ]);

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: auth.actorId,
      message: `Userbot rejected subscription request ${order.id}`,
      meta: { orderId: order.id, targetUserId: order.user_id },
    });

    return c.json({
      ok: true,
      id: order.id,
      email: userRow?.email || order.user_id,
      status: 'rejected',
    });
  });

  // ==================== AUTH ROUTES ====================

  app.get('/api/auth/status', async (c: Context<HonoAppEnv>) => {
    const [adminCount, totalUsers, branding, detectedOrigin] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").first<{
        count: number;
      }>(),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM users').first<{ count: number }>(),
      loadSiteBranding(c),
      resolveSiteOrigin(c),
    ]);
    return c.json({
      hasAdmin: Number(adminCount?.count ?? 0) > 0,
      adminPasscodeConfigured: Boolean(c.env.ADMIN_PASSCODE && c.env.ADMIN_PASSCODE.trim().length > 0),
      totalUsers: Number(totalUsers?.count ?? 0),
      branding,
      detectedOrigin,
    });
  });

  app.post('/api/auth/logout', async (c: Context<HonoAppEnv>) => {
    const hasCookie = Boolean(parseCookie(c.req.header('cookie'), SESSION_COOKIE_NAME));
    if (hasCookie) {
      const trusted = await isTrustedSameOriginRequest(c);
      if (!trusted) {
        return c.json({ error: 'Cross-origin request rejected.' }, 403);
      }
    }
    const origin = await resolveSiteOrigin(c);
    c.header(
      'Set-Cookie',
      buildCookieHeader({
        name: SESSION_COOKIE_NAME,
        value: '',
        path: '/',
        maxAge: 0,
        origin,
      })
    );
    return c.json({ ok: true });
  });

  const handleGoogleOAuthStart = async (c: Context<HonoAppEnv>, forceJson: boolean) => {
    const oauthConfig = await resolveGoogleOAuthConfig(c);
    if (!oauthConfig.enabled) {
      if (forceJson || c.req.query('mode') === 'json' || c.req.query('format') === 'json') {
        return c.json(
          { error: 'Google Login is not enabled yet. Configure credentials in Admin Settings.' },
          400
        );
      }
      return c.html(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: 'Google Login is currently disabled.',
        }),
        400
      );
    }

    const origin = await resolveSiteOrigin(c);
    const redirectUri = `${origin}/api/auth/google/callback`;
    const cookieNonce = generateId('gn');
    const state = await createGoogleOAuthState(cookieNonce, c.env.SESSION_SECRET);

    const params = new URLSearchParams({
      client_id: oauthConfig.clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
      access_type: 'online',
    });
    const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

    c.header(
      'Set-Cookie',
      buildCookieHeader({
        name: OAUTH_NONCE_COOKIE_NAME,
        value: cookieNonce,
        path: '/api/auth/google/callback',
        maxAge: 600,
        origin,
      })
    );

    if (forceJson || c.req.query('mode') === 'json' || c.req.query('format') === 'json') {
      return c.json({ url: authUrl, redirectUri });
    }

    return c.redirect(authUrl, 302);
  };

  app.get('/api/auth/google', (c: Context<HonoAppEnv>) => handleGoogleOAuthStart(c, false));
  app.get('/api/auth/google/url', (c: Context<HonoAppEnv>) => handleGoogleOAuthStart(c, true));

  const handleGoogleOAuthCallback = async (c: Context<HonoAppEnv>) => {
    const origin = await resolveSiteOrigin(c);
    const clearNonceCookie = buildCookieHeader({
      name: OAUTH_NONCE_COOKIE_NAME,
      value: '',
      path: '/api/auth/google/callback',
      maxAge: 0,
      origin,
    });

    const oauthError = c.req.query('error');
    if (oauthError) {
      c.header('Set-Cookie', clearNonceCookie);
      return c.html(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: 'Google sign-in was cancelled or denied.',
        }),
        400
      );
    }

    const code = (c.req.query('code') || '').trim();
    const state = (c.req.query('state') || '').trim();
    const cookieNonce = parseCookie(c.req.header('cookie'), OAUTH_NONCE_COOKIE_NAME);

    c.header('Set-Cookie', clearNonceCookie);

    if (!code || !state || !cookieNonce) {
      return c.html(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: 'Sign-in verification expired. Please try again.',
        }),
        400
      );
    }

    const stateValid = await consumeGoogleOAuthState(state, cookieNonce, c.env.SESSION_SECRET);
    if (!stateValid) {
      return c.html(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: 'Security verification failed. Please start Google sign-in again.',
        }),
        400
      );
    }

    const oauthConfig = await resolveGoogleOAuthConfig(c);
    if (!oauthConfig.enabled) {
      return c.html(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: 'Google Login is not configured.',
        }),
        400
      );
    }

    const redirectUri = `${origin}/api/auth/google/callback`;

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: oauthConfig.clientId,
          client_secret: oauthConfig.clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
        signal: AbortSignal.timeout(8000),
      });

      const tokenData = (await tokenRes.json().catch(() => ({}))) as {
        access_token?: string;
        error?: string;
      };

      if (!tokenRes.ok || !tokenData.access_token) {
        return c.html(
          renderOAuthCallbackHtml({
            ok: false,
            errorMessage: 'Could not verify authorization code with Google. Check your Redirect URI.',
          }),
          400
        );
      }

      const profileRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
        signal: AbortSignal.timeout(8000),
      });

      const profile = (await profileRes.json().catch(() => ({}))) as {
        email?: string;
        email_verified?: boolean;
        name?: string;
      };

      if (!profileRes.ok || !profile.email || profile.email_verified === false) {
        return c.html(
          renderOAuthCallbackHtml({
            ok: false,
            errorMessage: 'A verified Google email address is required to sign in.',
          }),
          400
        );
      }

      const emailLower = profile.email.trim().toLowerCase();
      const displayName =
        (profile.name || '').trim().slice(0, 80) || emailLower.split('@')[0] || 'Member';

      let userRow = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?')
        .bind(emailLower)
        .first<UserDbRow>();

      if (userRow && userRow.status === 'suspended') {
        return c.html(
          renderOAuthCallbackHtml({
            ok: false,
            errorMessage: 'This account is suspended. Contact your administrator.',
          }),
          403
        );
      }

      let userId: string;
      let role: 'user' | 'admin' = 'user';

      if (!userRow) {
        const now = new Date().toISOString();
        userId = generateId('usr');
        const randomPasswordHash = await hashPassword(`${generateId('gp')}${generateId('gp')}`);
        await c.env.DB.prepare(
          'INSERT INTO users (id, email, display_name, password_hash, role, plan_id, plan_name, plan_status, plan_started_at, plan_expires_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
          .bind(
            userId,
            emailLower,
            displayName,
            randomPasswordHash,
            'user',
            'plan_free',
            'Free',
            'expired',
            null,
            null,
            'active',
            now,
            now
          )
          .run();
      } else {
        userId = userRow.id;
        role = userRow.role;
      }

      const sessionJwt = await signSessionToken(
        { sub: userId, email: emailLower, role },
        c.env.SESSION_SECRET
      );

      c.header(
        'Set-Cookie',
        buildCookieHeader({
          name: SESSION_COOKIE_NAME,
          value: sessionJwt,
          path: '/',
          maxAge: 60 * 60 * 24 * 7,
          origin,
        }),
        { append: true }
      );

      return c.html(renderOAuthCallbackHtml({ ok: true }), 200);
    } catch {
      return c.html(
        renderOAuthCallbackHtml({
          ok: false,
          errorMessage: 'Unable to complete Google sign-in right now. Please try again.',
        }),
        500
      );
    }
  };

  app.get('/api/auth/google/callback', handleGoogleOAuthCallback);
  app.get('/api/auth/google/callback/', handleGoogleOAuthCallback);

  app.post('/api/auth/register', async (c: Context<HonoAppEnv>) => {
    const body = await c.req.json().catch(() => null);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Please provide a valid email, name, and 8+ character password.' }, 400);
    }

    const emailLower = parsed.data.email.toLowerCase();
    const existing = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?')
      .bind(emailLower)
      .first<UserDbRow>();
    if (existing) {
      return c.json({ error: 'An account with this email already exists.' }, 409);
    }

    const now = new Date().toISOString();
    const userId = generateId('usr');
    const passwordHash = await hashPassword(parsed.data.password);

    await c.env.DB.prepare(
      'INSERT INTO users (id, email, display_name, password_hash, role, plan_id, plan_name, plan_status, plan_started_at, plan_expires_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(
        userId,
        emailLower,
        parsed.data.displayName,
        passwordHash,
        'user',
        'plan_free',
        'Free',
        'expired',
        null,
        null,
        'active',
        now,
        now
      )
      .run();

    const user = await loadUserWithPlan(c, userId);
    const token = await signSessionToken(
      { sub: userId, email: emailLower, role: 'user' },
      c.env.SESSION_SECRET
    );

    return c.json({ token, user }, 201);
  });

  app.post('/api/auth/bootstrap-admin', async (c: Context<HonoAppEnv>) => {
    const body = await c.req.json().catch(() => null);
    const parsed = bootstrapAdminSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Enter a valid admin email, name, and 8+ character password.' }, 400);
    }

    const adminCount = await c.env.DB.prepare(
      "SELECT COUNT(*) as count FROM users WHERE role = 'admin'"
    ).first<{ count: number }>();

    const envPasscode = c.env.ADMIN_PASSCODE?.trim();
    if (Number(adminCount?.count ?? 0) > 0) {
      return c.json({ error: 'Admin access has already been claimed. Please sign in.' }, 409);
    }
    if (envPasscode && parsed.data.passcode !== envPasscode) {
      return c.json({ error: 'Invalid admin setup passcode.' }, 403);
    }

    const emailLower = parsed.data.email.toLowerCase();
    const existing = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?')
      .bind(emailLower)
      .first<UserDbRow>();
    if (existing) {
      return c.json({ error: 'This email is already registered.' }, 409);
    }

    const now = new Date().toISOString();
    const adminExpiresAt = new Date(Date.now() + 365 * 86_400_000).toISOString();
    const userId = generateId('adm');
    const passwordHash = await hashPassword(parsed.data.password);

    await c.env.DB.prepare(
      'INSERT INTO users (id, email, display_name, password_hash, role, plan_id, plan_name, plan_status, plan_started_at, plan_expires_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(
        userId,
        emailLower,
        parsed.data.displayName,
        passwordHash,
        'admin',
        'plan_agency',
        'Agency Scale',
        'active',
        now,
        adminExpiresAt,
        'active',
        now,
        now
      )
      .run();

    const user = await loadUserWithPlan(c, userId);
    const token = await signSessionToken(
      { sub: userId, email: emailLower, role: 'admin' },
      c.env.SESSION_SECRET
    );

    return c.json({ token, user }, 201);
  });

  app.post('/api/auth/login', async (c: Context<HonoAppEnv>) => {
    const body = await c.req.json().catch(() => null);
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Enter a valid email and password.' }, 400);
    }

    const emailLower = parsed.data.email.toLowerCase();
    const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?')
      .bind(emailLower)
      .first<UserDbRow>();

    if (!userRow) {
      return c.json({ error: 'Invalid email or password.' }, 401);
    }
    if (userRow.status === 'suspended') {
      return c.json({ error: 'Account is suspended. Contact your administrator.' }, 403);
    }

    const envPasscode = c.env.ADMIN_PASSCODE?.trim();
    const passcodeMatch = Boolean(
      userRow.role === 'admin' && envPasscode && parsed.data.password === envPasscode
    );
    const passwordMatch = passcodeMatch || (await verifyPassword(parsed.data.password, userRow.password_hash));

    if (!passwordMatch) {
      return c.json({ error: 'Invalid email or password.' }, 401);
    }

    const user = await loadUserWithPlan(c, userRow.id);
    const token = await signSessionToken(
      { sub: userRow.id, email: userRow.email, role: userRow.role },
      c.env.SESSION_SECRET
    );

    return c.json({ token, user });
  });

  app.get('/api/auth/me', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const [accountsCount, tasksCount, groupsCount, sentCount, failedCount] = await Promise.all([
      c.env.DB.prepare('SELECT COUNT(*) as count FROM tg_accounts WHERE user_id = ?')
        .bind(auth.id)
        .first<{ count: number }>(),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM autopost_tasks WHERE user_id = ?')
        .bind(auth.id)
        .first<{ count: number }>(),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM target_groups WHERE user_id = ?')
        .bind(auth.id)
        .first<{ count: number }>(),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM post_logs WHERE user_id = ? AND status = ?')
        .bind(auth.id, 'sent')
        .first<{ count: number }>(),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM post_logs WHERE user_id = ? AND status = ?')
        .bind(auth.id, 'failed')
        .first<{ count: number }>(),
    ]);

    return c.json({
      user: auth,
      usage: {
        accounts: Number(accountsCount?.count ?? 0),
        tasks: Number(tasksCount?.count ?? 0),
        groups: Number(groupsCount?.count ?? 0),
        sentTotal: Number(sentCount?.count ?? 0),
        failedTotal: Number(failedCount?.count ?? 0),
      },
    });
  });

  // ==================== TELEGRAM ACCOUNTS ====================

  app.get('/api/accounts', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const res = await c.env.DB.prepare(
      'SELECT id, user_id, account_type, label, telegram_username, phone_masked, api_id, credential_preview, status, flood_wait_until, last_checked_at, created_at FROM tg_accounts WHERE user_id = ? ORDER BY created_at DESC'
    )
      .bind(auth.id)
      .all<TgAccountPublic>();

    return c.json({ accounts: res.results || [] });
  });

  app.post('/api/accounts', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = createAccountSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Please complete all required account fields.' }, 400);
    }

    const plan = auth.plan;
    const countRow = await c.env.DB.prepare(
      'SELECT COUNT(*) as count FROM tg_accounts WHERE user_id = ?'
    )
      .bind(auth.id)
      .first<{ count: number }>();
    const currentCount = Number(countRow?.count ?? 0);

    if (plan && currentCount >= plan.max_accounts) {
      return c.json(
        {
          error: `Your ${plan.name} plan allows up to ${plan.max_accounts} connected account slot(s). Upgrade to add more.`,
        },
        403
      );
    }

    if (parsed.data.accountType === 'mtproto' && plan && plan.allow_mtproto !== 1 && auth.role !== 'admin') {
      return c.json(
        { error: 'Personal Account sync is available on Growth Pro and Agency Scale plans.' },
        403
      );
    }

    const now = new Date().toISOString();
    const id = generateId('acc');
    let botTokenEnc: string | null = null;
    let apiHashEnc: string | null = null;
    let sessionEnc: string | null = null;
    let credentialPreview = '';
    let telegramUsername = parsed.data.telegramUsername || '';

    try {
      if (parsed.data.accountType === 'bot') {
        const token = (parsed.data.botToken || '').trim();
        if (!validateTelegramBotToken(token)) {
          return c.json(
            { error: 'Invalid Telegram Bot Token format (expected digits:secret_string).' },
            400
          );
        }
        botTokenEnc = await encryptSecret(token, c.env);
        credentialPreview = maskCredential(token);
        if (!telegramUsername) {
          telegramUsername = `@${parsed.data.label.toLowerCase().replace(/[^a-z0-9_]/g, '')}_bot`;
        }
      } else {
        const apiId = (parsed.data.apiId || '').trim();
        const apiHash = (parsed.data.apiHash || '').trim();
        const sessionStr = (parsed.data.sessionString || '').trim();
        if (!apiId || !/^\d{4,12}$/.test(apiId)) {
          return c.json({ error: 'Valid numeric Telegram App ID is required.' }, 400);
        }
        if (apiHash.length < 16 || sessionStr.length < 16) {
          return c.json({ error: 'Valid App Hash and Session String are required.' }, 400);
        }
        apiHashEnc = await encryptSecret(apiHash, c.env);
        sessionEnc = await encryptSecret(sessionStr, c.env);
        credentialPreview = maskCredential(sessionStr);
      }
    } catch (err) {
      if (err instanceof MissingEncryptionKeyError) {
        console.error('[accounts/create] Encryption key missing in Worker environment');
        return c.json({ error: err.message }, 500);
      }
      throw err;
    }

    await c.env.DB.prepare(
      `INSERT INTO tg_accounts (
        id, user_id, account_type, label, telegram_username, phone_masked, api_id,
        bot_token_enc, api_hash_enc, session_string_enc, credential_preview,
        status, last_checked_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        auth.id,
        parsed.data.accountType,
        parsed.data.label,
        telegramUsername,
        maskPhone(parsed.data.phoneNumber || ''),
        parsed.data.apiId || '',
        botTokenEnc,
        apiHashEnc,
        sessionEnc,
        credentialPreview,
        'connected',
        now,
        now,
        now
      )
      .run();

    return c.json(
      {
        account: {
          id,
          user_id: auth.id,
          account_type: parsed.data.accountType,
          label: parsed.data.label,
          telegram_username: telegramUsername,
          phone_masked: maskPhone(parsed.data.phoneNumber || ''),
          api_id: parsed.data.apiId || '',
          credential_preview: credentialPreview,
          status: 'connected',
          flood_wait_until: null,
          last_checked_at: now,
          created_at: now,
        } satisfies TgAccountPublic,
      },
      201
    );
  });

  app.post('/api/accounts/otp/request', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    if (auth.plan && auth.plan.allow_mtproto !== 1 && auth.role !== 'admin') {
      return c.json(
        { error: 'Personal Account sync is available on Growth Pro and Agency Scale plans.' },
        403
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = otpRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Enter a slot label and a valid international phone number.' }, 400);
    }

    const normalizedPhone = parsed.data.phoneNumber.replace(/\s+/g, '');
    if (!/^\+?\d{7,18}$/.test(normalizedPhone)) {
      return c.json({ error: 'Use international format such as +8801712345678.' }, 400);
    }

    const conn = await resolveBridgeConnection(c.env);
    if (!conn.baseUrl) {
      return c.json({
        ok: true,
        phoneCodeHash: `preview_${generateId('otp')}`,
        phoneNumber: normalizedPhone,
        previewMode: true,
        message: 'Verification ready (preview mode). Enter any 5-digit code (e.g. 12345) to connect.',
      });
    }

    const checked = validateExternalServiceUrl(conn.baseUrl);
    if (!checked.ok || !checked.normalizedUrl) {
      return c.json({ error: 'Personal account verification service is temporarily unavailable.' }, 503);
    }

    const interactiveTimeoutMs = Math.max(
      DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS,
      await resolveConfiguredBridgeTimeoutMs(c.env, DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS)
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), interactiveTimeoutMs);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (conn.secret) headers['X-Bridge-Secret'] = conn.secret;

      const res = await fetch(`${checked.normalizedUrl}/auth/send-code`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ phone_number: normalizedPhone }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        phone_code_hash?: string;
        temp_session?: string;
        error_code?: string;
        retry_after?: number;
        detail?: string;
        error?: string;
      };
      if (res.status === 429 || data.error_code === 'FLOOD_WAIT') {
        await logToDb(c.env.DB, {
          level: 'warn',
          category: 'bridge',
          userId: auth.id,
          message: 'Bridge /auth/send-code hit FLOOD_WAIT',
          meta: { retryAfter: data.retry_after ?? null, phoneMasked: maskPhone(normalizedPhone) },
        });
        return c.json(
          { error: data.detail || data.error || 'Telegram rate limit active. Please wait and retry.' },
          429
        );
      }
      if (!res.ok || !data.phone_code_hash) {
        await logToDb(c.env.DB, {
          level: 'error',
          category: 'bridge',
          userId: auth.id,
          message: `Bridge /auth/send-code failed (HTTP ${res.status})`,
          meta: { detail: data.detail || data.error || null, phoneMasked: maskPhone(normalizedPhone) },
        });
        return c.json(
          { error: data.detail || data.error || 'Could not request Telegram verification code.' },
          400
        );
      }
      await logToDb(c.env.DB, {
        level: 'info',
        category: 'bridge',
        userId: auth.id,
        message: 'Bridge /auth/send-code succeeded',
        meta: { stateless: Boolean(data.temp_session), phoneMasked: maskPhone(normalizedPhone) },
      });
      return c.json({
        ok: true,
        phoneCodeHash: data.phone_code_hash,
        tempSession: data.temp_session || '',
        phoneNumber: normalizedPhone,
        message: 'Verification code sent to your Telegram app. Enter the code below to finish.',
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      await logToDb(c.env.DB, {
        level: 'error',
        category: 'bridge',
        userId: auth.id,
        message: isTimeout ? 'Bridge /auth/send-code timed out' : 'Bridge /auth/send-code error',
        meta: { isTimeout, phoneMasked: maskPhone(normalizedPhone) },
      });
      return c.json(
        { error: 'Verification service took too long to respond. Please try again in a moment.' },
        504
      );
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/accounts/otp/verify', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    if (auth.plan && auth.plan.allow_mtproto !== 1 && auth.role !== 'admin') {
      return c.json(
        { error: 'Personal Account sync is available on Growth Pro and Agency Scale plans.' },
        403
      );
    }

    const body = await c.req.json().catch(() => null);
    const parsed = otpVerifySchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Enter the verification code sent to your Telegram app.' }, 400);
    }

    const countRow = await c.env.DB.prepare(
      'SELECT COUNT(*) as count FROM tg_accounts WHERE user_id = ?'
    )
      .bind(auth.id)
      .first<{ count: number }>();
    if (auth.plan && Number(countRow?.count ?? 0) >= auth.plan.max_accounts) {
      return c.json(
        { error: `Your ${auth.plan.name} plan allows up to ${auth.plan.max_accounts} account slot(s).` },
        403
      );
    }

    const normalizedPhone = parsed.data.phoneNumber.replace(/\s+/g, '');
    const conn = await resolveBridgeConnection(c.env);
    let sessionString = '';
    let username = '';

    if (!conn.baseUrl && parsed.data.phoneCodeHash.startsWith('preview_')) {
      sessionString = `preview_session_${generateId('sess')}_${normalizedPhone.slice(-4)}`;
      username = `@${parsed.data.label.toLowerCase().replace(/[^a-z0-9_]/g, '') || 'personal'}`;
    } else {
      const checked = validateExternalServiceUrl(conn.baseUrl);
      if (!checked.ok || !checked.normalizedUrl) {
        return c.json({ error: 'Personal account verification service is not configured.' }, 503);
      }

      const interactiveTimeoutMs = Math.max(
        DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS,
        await resolveConfiguredBridgeTimeoutMs(c.env, DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS)
      );
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), interactiveTimeoutMs);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (conn.secret) headers['X-Bridge-Secret'] = conn.secret;

        const res = await fetch(`${checked.normalizedUrl}/auth/verify-code`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            phone_number: normalizedPhone,
            phone_code_hash: parsed.data.phoneCodeHash,
            otp_code: parsed.data.otpCode,
            temp_session: parsed.data.tempSession || undefined,
            two_factor_password: parsed.data.twoFactorPassword || undefined,
            password: parsed.data.twoFactorPassword || undefined,
          }),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          session_string?: string;
          temp_session?: string;
          username?: string;
          error_code?: string;
          retry_after?: number;
          detail?: string;
          error?: string;
        };

        if (res.status === 428) {
          await logToDb(c.env.DB, {
            level: 'info',
            category: 'bridge',
            userId: auth.id,
            message: 'Bridge /auth/verify-code requires 2FA password',
            meta: {
              phoneMasked: maskPhone(normalizedPhone),
              hasUpdatedTempSession: Boolean(data.temp_session),
            },
          });
          return c.json(
            {
              requires2FA: true,
              tempSession: data.temp_session || parsed.data.tempSession || '',
              error: data.detail || 'Enter your Telegram Two-Step Verification password to finish.',
            },
            428
          );
        }
        if (res.status === 429 || data.error_code === 'FLOOD_WAIT') {
          await logToDb(c.env.DB, {
            level: 'warn',
            category: 'bridge',
            userId: auth.id,
            message: 'Bridge /auth/verify-code hit FLOOD_WAIT',
            meta: { retryAfter: data.retry_after ?? null, phoneMasked: maskPhone(normalizedPhone) },
          });
          return c.json(
            { error: data.detail || data.error || 'Telegram rate limit active. Please wait and retry.' },
            429
          );
        }
        if (!res.ok || !data.session_string) {
          await logToDb(c.env.DB, {
            level: 'error',
            category: 'bridge',
            userId: auth.id,
            message: `Bridge /auth/verify-code failed (HTTP ${res.status})`,
            meta: { detail: data.detail || data.error || null, phoneMasked: maskPhone(normalizedPhone) },
          });
          return c.json(
            { error: data.detail || data.error || 'Verification failed. Check the code and retry.' },
            400
          );
        }
        await logToDb(c.env.DB, {
          level: 'info',
          category: 'bridge',
          userId: auth.id,
          message: 'Bridge /auth/verify-code connected personal account',
          meta: { username: data.username || null, phoneMasked: maskPhone(normalizedPhone) },
        });
        sessionString = data.session_string;
        username = data.username || '';
      } catch (err) {
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        await logToDb(c.env.DB, {
          level: 'error',
          category: 'bridge',
          userId: auth.id,
          message: isTimeout ? 'Bridge /auth/verify-code timed out' : 'Bridge /auth/verify-code error',
          meta: { isTimeout, phoneMasked: maskPhone(normalizedPhone) },
        });
        return c.json(
          { error: 'Verification service timed out. Please request a fresh code and retry.' },
          504
        );
      } finally {
        clearTimeout(timer);
      }
    }

    const now = new Date().toISOString();
    const id = generateId('acc');
    let sessionEnc = '';
    try {
      sessionEnc = await encryptSecret(sessionString, c.env);
    } catch (err) {
      if (err instanceof MissingEncryptionKeyError) {
        console.error('[otp/verify] Encryption key missing in Worker environment');
        await logToDb(c.env.DB, {
          level: 'error',
          category: 'auth',
          userId: auth.id,
          message: 'Refused to save Telegram session because server encryption key is not configured',
        });
        return c.json({ error: err.message }, 500);
      }
      throw err;
    }
    const credentialPreview = maskCredential(sessionString);
    const maskedPhone = maskPhone(normalizedPhone);

    await c.env.DB.prepare(
      `INSERT INTO tg_accounts (
        id, user_id, account_type, label, telegram_username, phone_masked, api_id,
        bot_token_enc, api_hash_enc, session_string_enc, credential_preview,
        status, last_checked_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        auth.id,
        'mtproto',
        parsed.data.label,
        username,
        maskedPhone,
        '',
        null,
        null,
        sessionEnc,
        credentialPreview,
        'connected',
        now,
        now,
        now
      )
      .run();

    return c.json(
      {
        account: {
          id,
          user_id: auth.id,
          account_type: 'mtproto',
          label: parsed.data.label,
          telegram_username: username,
          phone_masked: maskedPhone,
          api_id: '',
          credential_preview: credentialPreview,
          status: 'connected',
          flood_wait_until: null,
          last_checked_at: now,
          created_at: now,
        } satisfies TgAccountPublic,
      },
      201
    );
  });

  app.post('/api/accounts/:id/verify', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    const account = await c.env.DB.prepare('SELECT * FROM tg_accounts WHERE id = ? AND user_id = ?')
      .bind(id, auth.id)
      .first<Record<string, unknown>>();

    if (!account) {
      return c.json({ error: 'Account slot not found' }, 404);
    }

    const now = new Date().toISOString();
    let status = 'connected';
    const username = String(account.telegram_username || '');
    let message = 'Account slot is protected and ready.';

    if (account.account_type === 'mtproto') {
      const conn = await resolveBridgeConnection(c.env);
      if (!conn.baseUrl) {
        message = 'Personal account is saved securely in your Dedicated Private Workspace.';
      } else {
        const checked = validateExternalServiceUrl(conn.baseUrl);
        if (!checked.ok || !checked.normalizedUrl) {
          status = 'error';
          message = 'Personal account connection check is temporarily unavailable.';
        } else {
          const controller = new AbortController();
          const timer = setTimeout(
            () => controller.abort(),
            Math.max(5000, Math.min(MAX_BRIDGE_TIMEOUT_MS, conn.timeoutMs))
          );
          try {
            const headers: Record<string, string> = {};
            if (conn.secret) headers['X-Bridge-Secret'] = conn.secret;
            const ping = await fetch(`${checked.normalizedUrl}/keep-alive`, {
              method: 'POST',
              headers,
              signal: controller.signal,
            });
            status = ping.ok ? 'connected' : 'error';
            message = ping.ok
              ? 'Personal account connection is healthy and ready to post.'
              : 'Personal account service returned an unexpected status. Please retry shortly.';
          } catch {
            status = 'error';
            message = 'Personal account service did not respond in time. Please retry shortly.';
          } finally {
            clearTimeout(timer);
          }
        }
      }
    }

    await c.env.DB.prepare(
      'UPDATE tg_accounts SET status = ?, telegram_username = ?, last_checked_at = ?, updated_at = ? WHERE id = ?'
    )
      .bind(status, username, now, now, id)
      .run();

    return c.json({ ok: status === 'connected', status, message, checkedAt: now });
  });

  app.delete('/api/accounts/:id', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    await c.env.DB.prepare('DELETE FROM tg_accounts WHERE id = ? AND user_id = ?')
      .bind(id, auth.id)
      .run();

    return c.json({ ok: true });
  });

  function parseFolderGroupsJson(raw: unknown): LiveTelegramGroup[] {
    if (typeof raw !== 'string' || !raw.trim()) return [];
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      const out: LiveTelegramGroup[] = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Record<string, unknown>;
        const id = String(rec.id ?? rec.chatId ?? '').trim();
        if (!id) continue;
        out.push({
          id,
          title: String(rec.title ?? id).trim() || id,
          username: String(rec.username ?? '').trim(),
          member_count: Math.max(0, Number(rec.member_count ?? 0) || 0),
          is_channel: Boolean(rec.is_channel),
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  app.post('/api/accounts/:id/sync-folders', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    const account = await c.env.DB.prepare('SELECT * FROM tg_accounts WHERE id = ? AND user_id = ?')
      .bind(id, auth.id)
      .first<Record<string, unknown>>();

    if (!account) {
      return c.json({ error: 'Account slot not found.' }, 404);
    }

    if (account.account_type !== 'mtproto') {
      return c.json(
        {
          error:
            'Live Chat Folder sync requires a connected Personal Account (Phone + OTP). Bot slots can target groups added manually or from saved folders.',
        },
        400
      );
    }

    const sessionEnc = String(account.session_string_enc || '').trim();
    if (!sessionEnc) {
      return c.json(
        { error: 'Account session is missing. Please reconnect this Phone + OTP account.' },
        400
      );
    }

    let sessionString = '';
    try {
      sessionString = await decryptSecret(sessionEnc, c.env);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const keySource = describeEncryptionSecretSource(c.env);
      console.error('[sync-folders] Failed to decrypt stored Telegram session', {
        accountId: id,
        userId: auth.id,
        keySource,
        reason,
      });
      await logToDb(c.env.DB, {
        level: 'error',
        category: 'auth',
        userId: auth.id,
        message: 'Failed to decrypt stored Telegram session during folder sync',
        meta: { accountId: id, keySource, reason },
      });
      if (err instanceof MissingEncryptionKeyError) {
        return c.json({ error: err.message }, 500);
      }
      return c.json(
        {
          error:
            'This account session could not be decrypted (for example, after an encryption secret update). Please remove and reconnect this Phone + OTP account.',
        },
        422
      );
    }

    const conn = await resolveBridgeConnection(c.env);
    if (!conn.baseUrl || sessionString.startsWith('preview_session_')) {
      const sampleGroups: LiveTelegramGroup[] = [
        {
          id: '-1002145982011',
          title: 'Bangladesh Crypto & Deals',
          username: '@bd_crypto_deals',
          member_count: 14280,
          is_channel: false,
        },
        {
          id: '-1001928374650',
          title: 'Community Deals Group',
          username: '@community_deals_hub',
          member_count: 8420,
          is_channel: false,
        },
        {
          id: '-1002088123499',
          title: 'SaaS Founders Network',
          username: '@saas_founders_tg',
          member_count: 5190,
          is_channel: false,
        },
        {
          id: '-1001776234812',
          title: 'Flash Promo Alerts',
          username: '@flash_promo_alerts',
          member_count: 23650,
          is_channel: true,
        },
      ];
      const sampleFolders: TelegramChatFolder[] = [
        {
          id: '10',
          title: 'Top Promo Groups',
          group_ids: ['-1002145982011', '-1001928374650'],
          groups: sampleGroups.slice(0, 2),
        },
        {
          id: '11',
          title: 'Founders & Alerts',
          group_ids: ['-1002088123499', '-1001776234812'],
          groups: sampleGroups.slice(2, 4),
        },
      ];
      return c.json({
        ok: true,
        previewMode: true,
        groups: sampleGroups,
        folders: sampleFolders,
        message: 'Loaded preview live groups and chat folders.',
      });
    }

    const checked = validateExternalServiceUrl(conn.baseUrl);
    if (!checked.ok || !checked.normalizedUrl) {
      return c.json({ error: 'Live sync service is temporarily unavailable.' }, 503);
    }

    const syncTimeoutMs = Math.max(
      DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS,
      await resolveConfiguredBridgeTimeoutMs(c.env, DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS)
    );
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), syncTimeoutMs);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (conn.secret) headers['X-Bridge-Secret'] = conn.secret;

      const res = await fetch(`${checked.normalizedUrl}/groups/sync`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ session_string: sessionString }),
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        groups?: LiveTelegramGroup[];
        folders?: TelegramChatFolder[];
        error_code?: string;
        retry_after?: number;
        detail?: string;
        error?: string;
      };

      if (res.status === 429 || data.error_code === 'FLOOD_WAIT') {
        await logToDb(c.env.DB, {
          level: 'warn',
          category: 'bridge',
          userId: auth.id,
          message: 'Bridge /groups/sync hit FLOOD_WAIT',
          meta: { accountId: id, retryAfter: data.retry_after ?? null },
        });
        return c.json(
          { error: data.detail || data.error || 'Telegram rate limit active. Please wait and retry.' },
          429
        );
      }

      if (!res.ok || data.ok === false) {
        await logToDb(c.env.DB, {
          level: 'error',
          category: 'bridge',
          userId: auth.id,
          message: `Bridge /groups/sync failed (HTTP ${res.status})`,
          meta: { accountId: id, detail: data.detail || data.error || null },
        });
        return c.json(
          { error: data.detail || data.error || 'Unable to fetch live groups and folders.' },
          res.status >= 400 && res.status < 600 ? (res.status as 400 | 401 | 500 | 502) : 502
        );
      }

      const groups: LiveTelegramGroup[] = Array.isArray(data.groups)
        ? data.groups
            .filter((g) => g && g.id)
            .map((g) => ({
              id: String(g.id),
              title: String(g.title || g.id),
              username: String(g.username || ''),
              member_count: Math.max(0, Number(g.member_count) || 0),
              is_channel: Boolean(g.is_channel),
            }))
        : [];
      const folders: TelegramChatFolder[] = Array.isArray(data.folders)
        ? data.folders
            .filter((f) => f && f.title)
            .map((f) => ({
              id: String(f.id),
              title: String(f.title),
              group_ids: Array.isArray(f.group_ids) ? f.group_ids.map(String) : [],
              groups: Array.isArray(f.groups) ? f.groups : [],
            }))
        : [];

      await logToDb(c.env.DB, {
        level: 'info',
        category: 'bridge',
        userId: auth.id,
        message: 'Synced live Telegram groups and chat folders',
        meta: { accountId: id, groupCount: groups.length, folderCount: folders.length },
      });

      return c.json({
        ok: true,
        groups,
        folders,
        message: `Synced ${groups.length} live group(s) and ${folders.length} Telegram folder(s).`,
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      await logToDb(c.env.DB, {
        level: 'error',
        category: 'bridge',
        userId: auth.id,
        message: isTimeout ? 'Bridge /groups/sync timed out' : 'Bridge /groups/sync error',
        meta: { accountId: id, isTimeout },
      });
      return c.json(
        {
          error: isTimeout
            ? 'Syncing live folders took too long. Please retry in a moment.'
            : 'Unable to reach Telegram live sync service right now.',
        },
        504
      );
    } finally {
      clearTimeout(timer);
    }
  });

  // ==================== LIVE WEB TELEGRAM ACCOUNT ACCESS ====================

  async function resolveLiveAccountSession(
    c: Context<HonoAppEnv>,
    auth: UserProfile,
    accountId: string,
    actionLabel: string
  ): Promise<
    | {
        ok: true;
        account: Record<string, unknown>;
        sessionString: string;
        bridgeUrl: string;
        bridgeSecret: string;
        timeoutMs: number;
      }
    | { ok: false; response: Response }
  > {
    const account = await c.env.DB.prepare('SELECT * FROM tg_accounts WHERE id = ? AND user_id = ?')
      .bind(accountId, auth.id)
      .first<Record<string, unknown>>();

    if (!account) {
      return { ok: false, response: c.json({ error: 'Account slot not found.' }, 404) };
    }

    if (account.account_type !== 'mtproto') {
      return {
        ok: false,
        response: c.json(
          {
            error:
              'Live Web Telegram inbox requires a connected Personal Account (Phone + OTP).',
          },
          400
        ),
      };
    }

    const sessionEnc = String(account.session_string_enc || '').trim();
    if (!sessionEnc) {
      return {
        ok: false,
        response: c.json(
          { error: 'Account session is missing. Please reconnect this Phone + OTP account.' },
          400
        ),
      };
    }

    let sessionString = '';
    try {
      sessionString = await decryptSecret(sessionEnc, c.env);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      const keySource = describeEncryptionSecretSource(c.env);
      console.error(`[${actionLabel}] Failed to decrypt stored Telegram session`, {
        accountId,
        userId: auth.id,
        keySource,
        reason,
      });
      await logToDb(c.env.DB, {
        level: 'error',
        category: 'auth',
        userId: auth.id,
        message: `Failed to decrypt stored Telegram session during ${actionLabel}`,
        meta: { accountId, keySource, reason },
      });
      if (err instanceof MissingEncryptionKeyError) {
        return { ok: false, response: c.json({ error: err.message }, 500) };
      }
      return {
        ok: false,
        response: c.json(
          {
            error:
              'This account session could not be decrypted (for example, after an encryption secret update). Please remove and reconnect this Phone + OTP account.',
          },
          422
        ),
      };
    }

    if (sessionString.startsWith('preview_session_')) {
      return {
        ok: false,
        response: c.json(
          {
            error:
              'This account uses an unverified preview session. Please remove and reconnect it with Phone + OTP.',
          },
          422
        ),
      };
    }

    const conn = await resolveBridgeConnection(c.env);
    const checked = validateExternalServiceUrl(conn.baseUrl);
    if (!conn.baseUrl || !checked.ok || !checked.normalizedUrl) {
      return {
        ok: false,
        response: c.json(
          { error: 'Telegram live bridge service is not configured or unavailable.' },
          503
        ),
      };
    }

    const timeoutMs = Math.max(
      DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS,
      await resolveConfiguredBridgeTimeoutMs(c.env, DEFAULT_BRIDGE_INTERACTIVE_TIMEOUT_MS)
    );

    return {
      ok: true,
      account,
      sessionString,
      bridgeUrl: checked.normalizedUrl,
      bridgeSecret: conn.secret,
      timeoutMs,
    };
  }

  app.post('/api/accounts/:id/dialogs', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    if (!id) {
      return c.json({ error: 'Account ID is required.' }, 400);
    }
    const rawBody = await c.req.json().catch(() => ({}));
    const parsed = accountDialogsSchema.safeParse(rawBody || {});
    if (!parsed.success) {
      return c.json({ error: 'Invalid dialog fetch parameters.' }, 400);
    }

    const resolved = await resolveLiveAccountSession(c, auth, id, 'account-dialogs');
    if (!resolved.ok) return resolved.response;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), resolved.timeoutMs);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (resolved.bridgeSecret) {
        headers['X-Bridge-Secret'] = resolved.bridgeSecret;
        headers['Authorization'] = `Bearer ${resolved.bridgeSecret}`;
      }

      const res = await fetch(`${resolved.bridgeUrl}/account/dialogs`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          session_string: resolved.sessionString,
          limit: parsed.data.limit,
        }),
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        dialogs?: LiveDialog[];
        error_code?: string;
        retry_after?: number;
        detail?: string;
        error?: string;
      };

      if (res.status === 429 || data.error_code === 'FLOOD_WAIT') {
        return c.json(
          { error: data.detail || data.error || 'Telegram rate limit active. Please wait and retry.' },
          429
        );
      }

      if (res.status !== 200 || data.ok !== true) {
        await logToDb(c.env.DB, {
          level: 'error',
          category: 'bridge',
          userId: auth.id,
          message: `Bridge /account/dialogs failed (HTTP ${res.status})`,
          meta: { accountId: id, detail: data.detail || data.error || null },
        });
        return c.json(
          { error: data.detail || data.error || `Unable to load live dialogs (HTTP ${res.status}).` },
          res.status >= 400 && res.status < 600 ? (res.status as 400 | 401 | 500 | 502) : 502
        );
      }

      const dialogs: LiveDialog[] = Array.isArray(data.dialogs)
        ? data.dialogs
            .filter((d) => d && d.id)
            .map((d) => ({
              id: String(d.id),
              title: String(d.title || d.id),
              type: d.type === 'channel' || d.type === 'group' ? d.type : 'user',
              username: typeof d.username === 'string' ? d.username : '',
              unread_count: Math.max(0, Number(d.unread_count) || 0),
              last_message: typeof d.last_message === 'string' ? d.last_message : '',
              last_message_date: typeof d.last_message_date === 'string' ? d.last_message_date : '',
            }))
        : [];

      return c.json({ ok: true, dialogs });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      await logToDb(c.env.DB, {
        level: 'error',
        category: 'bridge',
        userId: auth.id,
        message: isTimeout ? 'Bridge /account/dialogs timed out' : 'Bridge /account/dialogs error',
        meta: { accountId: id, isTimeout },
      });
      return c.json(
        {
          error: isTimeout
            ? 'Loading live Telegram chats took too long. Please retry.'
            : 'Unable to reach Telegram live service right now.',
        },
        504
      );
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/accounts/:id/messages', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    if (!id) {
      return c.json({ error: 'Account ID is required.' }, 400);
    }
    const rawBody = await c.req.json().catch(() => null);
    const parsed = accountMessagesSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'A valid chatId is required to load messages.' }, 400);
    }

    const resolved = await resolveLiveAccountSession(c, auth, id, 'account-messages');
    if (!resolved.ok) return resolved.response;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), resolved.timeoutMs);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (resolved.bridgeSecret) {
        headers['X-Bridge-Secret'] = resolved.bridgeSecret;
        headers['Authorization'] = `Bearer ${resolved.bridgeSecret}`;
      }

      const res = await fetch(`${resolved.bridgeUrl}/account/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          session_string: resolved.sessionString,
          chat_id: parsed.data.chatId,
          limit: parsed.data.limit,
        }),
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        chat_id?: string;
        messages?: LiveMessage[];
        error_code?: string;
        retry_after?: number;
        detail?: string;
        error?: string;
      };

      if (res.status === 429 || data.error_code === 'FLOOD_WAIT') {
        return c.json(
          { error: data.detail || data.error || 'Telegram rate limit active. Please wait and retry.' },
          429
        );
      }

      if (res.status !== 200 || data.ok !== true) {
        await logToDb(c.env.DB, {
          level: 'error',
          category: 'bridge',
          userId: auth.id,
          message: `Bridge /account/messages failed (HTTP ${res.status})`,
          meta: { accountId: id, chatId: parsed.data.chatId, detail: data.detail || data.error || null },
        });
        return c.json(
          { error: data.detail || data.error || `Unable to load chat messages (HTTP ${res.status}).` },
          res.status >= 400 && res.status < 600 ? (res.status as 400 | 401 | 500 | 502) : 502
        );
      }

      const messages: LiveMessage[] = Array.isArray(data.messages)
        ? data.messages
            .filter((m) => m && m.id)
            .map((m) => ({
              id: String(m.id),
              sender: String(m.sender || 'Unknown'),
              is_outgoing: Boolean(m.is_outgoing),
              text: String(m.text || ''),
              date: String(m.date || ''),
            }))
        : [];

      return c.json({ ok: true, chat_id: parsed.data.chatId, messages });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      await logToDb(c.env.DB, {
        level: 'error',
        category: 'bridge',
        userId: auth.id,
        message: isTimeout ? 'Bridge /account/messages timed out' : 'Bridge /account/messages error',
        meta: { accountId: id, chatId: parsed.data.chatId, isTimeout },
      });
      return c.json(
        {
          error: isTimeout
            ? 'Loading live messages took too long. Please retry.'
            : 'Unable to reach Telegram live service right now.',
        },
        504
      );
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/accounts/:id/send', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    if (!id) {
      return c.json({ error: 'Account ID is required.' }, 400);
    }
    const rawBody = await c.req.json().catch(() => null);
    const parsed = accountSendSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: 'Provide both a target chatId and non-empty message text.' }, 400);
    }

    const account = await c.env.DB.prepare('SELECT * FROM tg_accounts WHERE id = ? AND user_id = ?')
      .bind(id, auth.id)
      .first<Record<string, unknown>>();
    if (!account) {
      return c.json({ error: 'Account slot not found.' }, 404);
    }

    // Support direct Bot API instant sending when a Telegram Bot slot is chosen
    if (account.account_type === 'bot') {
      const tokenEnc = String(account.bot_token_enc || '').trim();
      if (!tokenEnc) {
        return c.json({ error: 'Bot token is missing. Please reconnect this Telegram Bot.' }, 400);
      }
      let botToken = '';
      try {
        botToken = await decryptSecret(tokenEnc, c.env);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        const keySource = describeEncryptionSecretSource(c.env);
        console.error('[account-send] Failed to decrypt stored Bot token', {
          accountId: id,
          userId: auth.id,
          keySource,
          reason,
        });
        if (err instanceof MissingEncryptionKeyError) {
          return c.json({ error: err.message }, 500);
        }
        return c.json(
          {
            error:
              'Stored Bot credentials could not be decrypted. Please remove and reconnect this Telegram Bot.',
          },
          422
        );
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch(
          `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: parsed.data.chatId,
              text: parsed.data.text,
            }),
            signal: controller.signal,
          }
        );
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          description?: string;
          result?: { message_id?: number; date?: number };
        };
        const realMessageId =
          data.result?.message_id !== undefined && data.result?.message_id !== null
            ? String(data.result.message_id).trim()
            : '';
        if (res.status !== 200 || data.ok !== true || !realMessageId) {
          return c.json(
            {
              error:
                data.description ||
                `Telegram Bot API did not confirm delivery (HTTP ${res.status}).`,
            },
            res.status >= 400 && res.status < 600 ? (res.status as 400 | 401 | 429 | 502) : 502
          );
        }

        await logToDb(c.env.DB, {
          level: 'info',
          category: 'dispatch',
          userId: auth.id,
          message: 'Instant message sent via Live Web Access (Bot API)',
          meta: { accountId: id, chatId: parsed.data.chatId, telegramMessageId: realMessageId },
        });
        return c.json({
          ok: true,
          chat_id: parsed.data.chatId,
          telegram_message_id: realMessageId,
          date: data.result?.date ? new Date(data.result.date * 1000).toISOString() : new Date().toISOString(),
        });
      } catch (err) {
        const isTimeout = err instanceof Error && err.name === 'AbortError';
        return c.json(
          {
            error: isTimeout
              ? 'Telegram Bot API request timed out.'
              : 'Unable to reach Telegram Bot API right now.',
          },
          504
        );
      } finally {
        clearTimeout(timer);
      }
    }

    const resolved = await resolveLiveAccountSession(c, auth, id, 'account-send');
    if (!resolved.ok) return resolved.response;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), resolved.timeoutMs);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (resolved.bridgeSecret) {
        headers['X-Bridge-Secret'] = resolved.bridgeSecret;
        headers['Authorization'] = `Bearer ${resolved.bridgeSecret}`;
      }

      const res = await fetch(`${resolved.bridgeUrl}/account/send`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          session_string: resolved.sessionString,
          chat_id: parsed.data.chatId,
          text: parsed.data.text,
        }),
        signal: controller.signal,
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        chat_id?: string;
        telegram_message_id?: string | number;
        message_id?: string | number;
        date?: string;
        error_code?: string;
        retry_after?: number;
        detail?: string;
        error?: string;
      };

      if (res.status === 429 || data.error_code === 'FLOOD_WAIT') {
        return c.json(
          { error: data.detail || data.error || 'Telegram rate limit active. Please wait and retry.' },
          429
        );
      }

      const rawMsgId = data.telegram_message_id ?? data.message_id;
      const realMessageId =
        rawMsgId !== undefined && rawMsgId !== null ? String(rawMsgId).trim() : '';

      if (res.status !== 200 || data.ok !== true || !realMessageId) {
        await logToDb(c.env.DB, {
          level: 'error',
          category: 'dispatch',
          userId: auth.id,
          message: `Bridge /account/send failed (HTTP ${res.status})`,
          meta: {
            accountId: id,
            chatId: parsed.data.chatId,
            detail: data.detail || data.error || 'Missing telegram_message_id',
          },
        });
        return c.json(
          {
            error:
              data.detail ||
              data.error ||
              'Telegram bridge did not confirm delivery with a message ID.',
          },
          res.status >= 400 && res.status < 600 ? (res.status as 400 | 401 | 500 | 502) : 502
        );
      }

      await logToDb(c.env.DB, {
        level: 'info',
        category: 'dispatch',
        userId: auth.id,
        message: 'Instant message sent via Live Web Access',
        meta: {
          accountId: id,
          chatId: parsed.data.chatId,
          telegramMessageId: realMessageId,
        },
      });

      return c.json({
        ok: true,
        chat_id: parsed.data.chatId,
        telegram_message_id: realMessageId,
        date: data.date || new Date().toISOString(),
      });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      await logToDb(c.env.DB, {
        level: 'error',
        category: 'dispatch',
        userId: auth.id,
        message: isTimeout ? 'Bridge /account/send timed out' : 'Bridge /account/send error',
        meta: { accountId: id, chatId: parsed.data.chatId, isTimeout },
      });
      return c.json(
        {
          error: isTimeout
            ? 'Sending the message timed out waiting for Telegram. Please check the chat before retrying.'
            : 'Unable to reach Telegram live service right now.',
        },
        504
      );
    } finally {
      clearTimeout(timer);
    }
  });

  // ==================== GROUP FOLDERS (TELEGRAM & CUSTOM) ====================

  app.get('/api/folders', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const accountId = (c.req.query('accountId') || '').trim();
    const res = accountId
      ? await c.env.DB.prepare(
          'SELECT * FROM group_folders WHERE user_id = ? AND account_id = ? ORDER BY created_at DESC'
        )
          .bind(auth.id, accountId)
          .all<Record<string, unknown>>()
      : await c.env.DB.prepare(
          'SELECT * FROM group_folders WHERE user_id = ? ORDER BY created_at DESC'
        )
          .bind(auth.id)
          .all<Record<string, unknown>>();

    const folders: GroupFolder[] = (res.results || []).map((row) => ({
      id: String(row.id),
      user_id: String(row.user_id),
      account_id: String(row.account_id),
      name: String(row.name),
      source_type: row.source_type === 'telegram' ? 'telegram' : 'custom',
      groups: parseFolderGroupsJson(row.group_ids_json),
      created_at: String(row.created_at || ''),
    }));

    return c.json({ folders });
  });

  app.post('/api/folders', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = createFolderSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Enter a folder name and select at least one group.' }, 400);
    }

    const account = await c.env.DB.prepare(
      'SELECT id FROM tg_accounts WHERE id = ? AND user_id = ?'
    )
      .bind(parsed.data.accountId, auth.id)
      .first<{ id: string }>();
    if (!account) {
      return c.json({ error: 'Selected Telegram account slot was not found.' }, 404);
    }

    // Deduplicate groups by ID
    const deduped = new Map<string, LiveTelegramGroup>();
    for (const g of parsed.data.groups) {
      if (!deduped.has(g.id)) {
        deduped.set(g.id, {
          id: g.id,
          title: g.title,
          username: g.username || '',
          member_count: Math.max(0, Number(g.member_count) || 0),
          is_channel: Boolean(g.is_channel),
        });
      }
    }
    const groups = Array.from(deduped.values());
    const id = generateId('fld');
    const now = new Date().toISOString();

    await c.env.DB.prepare(
      'INSERT INTO group_folders (id, user_id, account_id, name, source_type, group_ids_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(id, auth.id, account.id, parsed.data.name, parsed.data.sourceType, JSON.stringify(groups), now)
      .run();

    const folder: GroupFolder = {
      id,
      user_id: auth.id,
      account_id: account.id,
      name: parsed.data.name,
      source_type: parsed.data.sourceType,
      groups,
      created_at: now,
    };
    return c.json({ folder }, 201);
  });

  app.delete('/api/folders/:id', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    await c.env.DB.prepare('DELETE FROM group_folders WHERE id = ? AND user_id = ?')
      .bind(id, auth.id)
      .run();

    return c.json({ ok: true });
  });

  // ==================== REUSABLE POST TEMPLATES ====================

  app.get('/api/templates', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const res = await c.env.DB.prepare(
      'SELECT * FROM post_templates WHERE user_id = ? ORDER BY updated_at DESC'
    )
      .bind(auth.id)
      .all<Record<string, unknown>>();

    const templates: PostTemplate[] = (res.results || []).map((row) => ({
      id: String(row.id),
      user_id: String(row.user_id),
      name: String(row.name),
      category: (String(row.category || 'promo') as TemplateCategory),
      body_template: String(row.body_template || ''),
      media_type: (String(row.media_type || 'none') as MediaType),
      media_url: String(row.media_url || ''),
      buttons: parseButtonsJson(row.buttons_json ? String(row.buttons_json) : '[]'),
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    }));

    return c.json({ templates });
  });

  app.post('/api/templates', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = templateSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Please complete all required template fields.' }, 400);
    }

    const cleanButtons = parsed.data.buttons
      .map((b) => ({ label: b.label.trim(), url: sanitizeHttpUrl(b.url) }))
      .filter((b) => b.label && b.url);
    const now = new Date().toISOString();
    const id = generateId('tpl');

    await c.env.DB.prepare(
      'INSERT INTO post_templates (id, user_id, name, category, body_template, media_type, media_url, buttons_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
      .bind(
        id,
        auth.id,
        parsed.data.name,
        parsed.data.category,
        parsed.data.bodyTemplate,
        parsed.data.mediaType,
        parsed.data.mediaType === 'none' ? '' : sanitizeHttpUrl(parsed.data.mediaUrl),
        JSON.stringify(cleanButtons),
        now,
        now
      )
      .run();

    return c.json({ id }, 201);
  });

  app.patch('/api/templates/:id', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = templateSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid template fields.' }, 400);
    }

    const cleanButtons = parsed.data.buttons
      .map((b) => ({ label: b.label.trim(), url: sanitizeHttpUrl(b.url) }))
      .filter((b) => b.label && b.url);
    const now = new Date().toISOString();

    await c.env.DB.prepare(
      'UPDATE post_templates SET name = ?, category = ?, body_template = ?, media_type = ?, media_url = ?, buttons_json = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    )
      .bind(
        parsed.data.name,
        parsed.data.category,
        parsed.data.bodyTemplate,
        parsed.data.mediaType,
        parsed.data.mediaType === 'none' ? '' : sanitizeHttpUrl(parsed.data.mediaUrl),
        JSON.stringify(cleanButtons),
        now,
        id,
        auth.id
      )
      .run();

    return c.json({ ok: true });
  });

  app.post('/api/templates/:id/attach', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => null)) as { taskId?: string } | null;
    if (!body?.taskId) {
      return c.json({ error: 'Select a target task to attach this template.' }, 400);
    }

    const tpl = await c.env.DB.prepare(
      'SELECT * FROM post_templates WHERE id = ? AND user_id = ?'
    )
      .bind(id, auth.id)
      .first<Record<string, unknown>>();
    if (!tpl) {
      return c.json({ error: 'Template not found.' }, 404);
    }

    const now = new Date().toISOString();
    await c.env.DB.prepare(
      'UPDATE autopost_tasks SET template_id = ?, message_template = ?, media_type = ?, media_url = ?, buttons_json = ?, updated_at = ? WHERE id = ? AND user_id = ?'
    )
      .bind(
        id,
        String(tpl.body_template || ''),
        String(tpl.media_type || 'none'),
        String(tpl.media_url || ''),
        String(tpl.buttons_json || '[]'),
        now,
        body.taskId,
        auth.id
      )
      .run();

    return c.json({ ok: true });
  });

  app.delete('/api/templates/:id', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    await c.env.DB.prepare('DELETE FROM post_templates WHERE id = ? AND user_id = ?')
      .bind(id, auth.id)
      .run();

    return c.json({ ok: true });
  });

  // ==================== AUTO-POST TASKS ====================

  app.get('/api/tasks', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const [tasksBatch, groupsBatch, accountsBatch, schedulesBatch] = await runDbBatch(c.env.DB, [
      c.env.DB.prepare('SELECT * FROM autopost_tasks WHERE user_id = ? ORDER BY created_at DESC').bind(auth.id),
      c.env.DB.prepare('SELECT * FROM target_groups WHERE user_id = ? ORDER BY created_at ASC').bind(auth.id),
      c.env.DB.prepare(
        'SELECT id, user_id, account_type, label, telegram_username, phone_masked, api_id, credential_preview, status, flood_wait_until, last_checked_at, created_at FROM tg_accounts WHERE user_id = ? ORDER BY created_at DESC'
      ).bind(auth.id),
      c.env.DB.prepare('SELECT * FROM schedules WHERE user_id = ?').bind(auth.id),
    ]);

    const taskRows = (tasksBatch?.results || []) as Record<string, unknown>[];
    const groupRows = (groupsBatch?.results || []) as unknown as TargetGroup[];
    const accountRows = (accountsBatch?.results || []) as unknown as TgAccountPublic[];
    const scheduleRows = (schedulesBatch?.results || []) as unknown as ScheduleRow[];

    const accountMap = new Map(accountRows.map((a) => [a.id, a]));
    const scheduleMap = new Map(scheduleRows.map((s) => [s.task_id, s]));
    const groupsByTask = new Map<string, TargetGroup[]>();
    for (const grp of groupRows) {
      const list = groupsByTask.get(grp.task_id) || [];
      list.push(grp);
      groupsByTask.set(grp.task_id, list);
    }

    const tasks: AutopostTask[] = taskRows.map((t) => {
      const id = String(t.id);
      const acc = accountMap.get(String(t.account_id));
      const sched = scheduleMap.get(id);
      return {
        ...(t as unknown as AutopostTask),
        media_type: String(t.media_type || 'none') as MediaType,
        media_url: String(t.media_url || ''),
        buttons: parseButtonsJson(t.buttons_json ? String(t.buttons_json) : '[]'),
        active_days: parseActiveDaysJson(t.active_days_json ? String(t.active_days_json) : null),
        quiet_hours_enabled: Number(t.quiet_hours_enabled ?? 0),
        active_start_time: String(t.active_start_time || '09:00'),
        active_end_time: String(t.active_end_time || '23:30'),
        schedule_timezone: String(t.schedule_timezone || 'Asia/Dhaka'),
        schedule_type: (sched?.schedule_type || 'interval') as ScheduleType,
        daily_time: sched?.daily_time ?? null,
        cron_slot: sched?.cron_slot || `interval:${Number(t.interval_minutes || 15)}m`,
        account_label: acc?.label ?? 'Removed slot',
        account_type: acc?.account_type ?? 'bot',
        groups: groupsByTask.get(id) || [],
      };
    });

    return c.json({ tasks });
  });

  app.post('/api/tasks', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid task configuration. Check source, interval, and target groups.' }, 400);
    }

    const data = parsed.data;
    if (data.antiBanMaxSec < data.antiBanMinSec) {
      return c.json({ error: 'Maximum anti-ban delay must be greater than or equal to minimum delay.' }, 400);
    }

    const parsedSource =
      data.sourceType === 'saved_messages'
        ? { sourceRef: 'me', sourceMessageId: parseTelegramSourceInput('me', data.sourceMessageId).sourceMessageId, parsedFromLink: false, isPrivateChannel: false }
        : parseTelegramSourceInput(data.sourceRef, data.sourceMessageId);
    const normalizedSourceRef = parsedSource.sourceRef || data.sourceRef.trim();
    const normalizedSourceMessageId = parsedSource.sourceMessageId;

    if (
      data.sourceType !== 'saved_messages' &&
      !normalizedSourceMessageId &&
      !data.messageTemplate.trim() &&
      !(data.mediaType !== 'none' && sanitizeHttpUrl(data.mediaUrl))
    ) {
      return c.json(
        {
          error:
            'Provide a valid Message ID / Telegram post link (e.g. https://t.me/c/4398589004/12) or enter custom message text.',
        },
        400
      );
    }

    const account = await c.env.DB.prepare('SELECT * FROM tg_accounts WHERE id = ? AND user_id = ?')
      .bind(data.accountId, auth.id)
      .first<Record<string, unknown>>();
    if (!account) {
      return c.json({ error: 'Selected Telegram account slot was not found.' }, 404);
    }

    const plan = auth.plan;
    const taskCountRow = await c.env.DB.prepare(
      'SELECT COUNT(*) as count FROM autopost_tasks WHERE user_id = ?'
    )
      .bind(auth.id)
      .first<{ count: number }>();

    if (plan && Number(taskCountRow?.count ?? 0) >= plan.max_tasks) {
      return c.json(
        { error: `Your ${plan.name} plan allows up to ${plan.max_tasks} auto-post tasks.` },
        403
      );
    }
    if (plan && data.groups.length > plan.max_groups_per_task) {
      return c.json(
        {
          error: `Your ${plan.name} plan allows up to ${plan.max_groups_per_task} target groups per task.`,
        },
        403
      );
    }
    if (plan && data.intervalMinutes < plan.min_interval_minutes && auth.role !== 'admin') {
      return c.json(
        {
          error: `Your ${plan.name} plan supports a minimum posting interval of ${plan.min_interval_minutes} minutes.`,
        },
        403
      );
    }

    const cleanButtons = data.buttons
      .map((b) => ({ label: b.label.trim(), url: sanitizeHttpUrl(b.url) }))
      .filter((b) => b.label && b.url);
    const now = new Date().toISOString();
    const nowSqlite = toSqliteUtc();
    const scheduleType: ScheduleType = data.scheduleType || 'interval';
    const dailyTime = scheduleType === 'daily_time' ? normalizeDailyTime(data.dailyTime) || '09:00' : null;
    const timezone = normalizeTimezone(data.scheduleTimezone);
    const cronSlot = computeCronSlot({
      scheduleType,
      intervalMinutes: data.intervalMinutes,
      dailyTime,
      timezone,
    });
    const nextRunDate = computeNextRunAt({
      scheduleType,
      intervalMinutes: data.intervalMinutes,
      dailyTime,
      timezone,
    });
    const nextRun = nextRunDate.toISOString();
    const nextRunSqlite = toSqliteUtc(nextRunDate);
    const taskId = generateId('tsk');

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO autopost_tasks (
          id, user_id, account_id, template_id, name, source_type, source_ref, source_message_id,
          mode, message_template, media_type, media_url, buttons_json, spintax_enabled, interval_minutes,
          anti_ban_min_sec, anti_ban_max_sec, quiet_hours_enabled, active_start_time, active_end_time,
          schedule_timezone, active_days_json, flood_wait_pause, sandbox_mode,
          status, next_run_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        taskId,
        auth.id,
        data.accountId,
        data.templateId ?? null,
        data.name,
        data.sourceType,
        normalizedSourceRef,
        normalizedSourceMessageId,
        data.mode,
        data.messageTemplate,
        data.mediaType,
        data.mediaType === 'none' ? '' : sanitizeHttpUrl(data.mediaUrl),
        JSON.stringify(cleanButtons),
        data.spintaxEnabled ? 1 : 0,
        data.intervalMinutes,
        data.antiBanMinSec,
        data.antiBanMaxSec,
        data.quietHoursEnabled ? 1 : 0,
        data.activeStartTime,
        data.activeEndTime,
        timezone,
        JSON.stringify(data.activeDays.length ? data.activeDays : ALL_WEEKDAYS),
        data.floodWaitPause ? 1 : 0,
        data.sandboxMode ? 1 : 0,
        'active',
        nextRun,
        now,
        now
      ),
      c.env.DB.prepare(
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
        generateId('sch'),
        taskId,
        auth.id,
        scheduleType,
        data.intervalMinutes,
        dailyTime,
        timezone,
        cronSlot,
        'active',
        nextRunSqlite,
        nowSqlite
      ),
      ...data.groups.map((grp) =>
        c.env.DB.prepare(
          'INSERT INTO target_groups (id, task_id, user_id, chat_id, title, is_active, last_status, health_status, consecutive_failures, auto_paused, last_error_tip, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 0, 0, NULL, ?)'
        ).bind(generateId('grp'), taskId, auth.id, grp.chatId, grp.title, 'idle', 'healthy', now)
      ),
    ]);

    return c.json({ id: taskId, status: 'active', cron_slot: cronSlot }, 201);
  });

  app.patch('/api/tasks/:id', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    const existing = await c.env.DB.prepare(
      'SELECT * FROM autopost_tasks WHERE id = ? AND user_id = ?'
    )
      .bind(id, auth.id)
      .first<Record<string, unknown>>();
    if (!existing) {
      return c.json({ error: 'Task not found' }, 404);
    }

    const body = await c.req.json().catch(() => null);
    const parsed = updateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid task updates provided.' }, 400);
    }

    const data = parsed.data;
    if (data.antiBanMaxSec < data.antiBanMinSec) {
      return c.json({ error: 'Maximum anti-ban delay must be >= minimum delay.' }, 400);
    }

    const parsedSource =
      data.sourceType === 'saved_messages'
        ? { sourceRef: 'me', sourceMessageId: parseTelegramSourceInput('me', data.sourceMessageId).sourceMessageId, parsedFromLink: false, isPrivateChannel: false }
        : parseTelegramSourceInput(data.sourceRef, data.sourceMessageId);
    const normalizedSourceRef = parsedSource.sourceRef || data.sourceRef.trim();
    const normalizedSourceMessageId = parsedSource.sourceMessageId;

    if (
      data.sourceType !== 'saved_messages' &&
      !normalizedSourceMessageId &&
      !data.messageTemplate.trim() &&
      !(data.mediaType !== 'none' && sanitizeHttpUrl(data.mediaUrl))
    ) {
      return c.json(
        {
          error:
            'Provide a valid Message ID / Telegram post link (e.g. https://t.me/c/4398589004/12) or enter custom message text.',
        },
        400
      );
    }

    if (auth.plan && data.groups.length > auth.plan.max_groups_per_task) {
      return c.json(
        { error: `Maximum ${auth.plan.max_groups_per_task} target groups allowed on your plan.` },
        403
      );
    }

    const cleanButtons = data.buttons
      .map((b) => ({ label: b.label.trim(), url: sanitizeHttpUrl(b.url) }))
      .filter((b) => b.label && b.url);
    const now = new Date().toISOString();
    const nowSqlite = toSqliteUtc();
    const scheduleType: ScheduleType = data.scheduleType || 'interval';
    const dailyTime = scheduleType === 'daily_time' ? normalizeDailyTime(data.dailyTime) || '09:00' : null;
    const timezone = normalizeTimezone(data.scheduleTimezone);
    const cronSlot = computeCronSlot({
      scheduleType,
      intervalMinutes: data.intervalMinutes,
      dailyTime,
      timezone,
    });
    const nextRunDate = computeNextRunAt({
      scheduleType,
      intervalMinutes: data.intervalMinutes,
      dailyTime,
      timezone,
    });
    const nextRun = nextRunDate.toISOString();
    const nextRunSqlite = toSqliteUtc(nextRunDate);

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        `UPDATE autopost_tasks SET template_id = ?, name = ?, source_type = ?, source_ref = ?, source_message_id = ?,
         mode = ?, message_template = ?, media_type = ?, media_url = ?, buttons_json = ?,
         spintax_enabled = ?, interval_minutes = ?, anti_ban_min_sec = ?, anti_ban_max_sec = ?,
         quiet_hours_enabled = ?, active_start_time = ?, active_end_time = ?, schedule_timezone = ?,
         active_days_json = ?, flood_wait_pause = ?, sandbox_mode = ?, next_run_at = ?, updated_at = ? WHERE id = ? AND user_id = ?`
      ).bind(
        data.templateId ?? null,
        data.name,
        data.sourceType,
        normalizedSourceRef,
        normalizedSourceMessageId,
        data.mode,
        data.messageTemplate,
        data.mediaType,
        data.mediaType === 'none' ? '' : sanitizeHttpUrl(data.mediaUrl),
        JSON.stringify(cleanButtons),
        data.spintaxEnabled ? 1 : 0,
        data.intervalMinutes,
        data.antiBanMinSec,
        data.antiBanMaxSec,
        data.quietHoursEnabled ? 1 : 0,
        data.activeStartTime,
        data.activeEndTime,
        timezone,
        JSON.stringify(data.activeDays.length ? data.activeDays : ALL_WEEKDAYS),
        data.floodWaitPause ? 1 : 0,
        data.sandboxMode ? 1 : 0,
        nextRun,
        now,
        id,
        auth.id
      ),
      c.env.DB.prepare(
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
        generateId('sch'),
        id,
        auth.id,
        scheduleType,
        data.intervalMinutes,
        dailyTime,
        timezone,
        cronSlot,
        String(existing.status || 'active'),
        nextRunSqlite,
        nowSqlite
      ),
      c.env.DB.prepare('DELETE FROM target_groups WHERE task_id = ? AND user_id = ?').bind(id, auth.id),
      ...data.groups.map((grp) =>
        c.env.DB.prepare(
          'INSERT INTO target_groups (id, task_id, user_id, chat_id, title, is_active, last_status, health_status, consecutive_failures, auto_paused, last_error_tip, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, 0, 0, NULL, ?)'
        ).bind(generateId('grp'), id, auth.id, grp.chatId, grp.title, 'idle', 'healthy', now)
      ),
    ]);

    return c.json({ ok: true, cron_slot: cronSlot });
  });

  app.post('/api/tasks/:id/toggle', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    const task =
      auth.role === 'admin'
        ? await c.env.DB.prepare('SELECT * FROM autopost_tasks WHERE id = ?')
            .bind(id)
            .first<Record<string, unknown>>()
        : await c.env.DB.prepare('SELECT * FROM autopost_tasks WHERE id = ? AND user_id = ?')
            .bind(id, auth.id)
            .first<Record<string, unknown>>();

    if (!task) {
      return c.json({ error: 'Task not found' }, 404);
    }

    const nextStatus = task.status === 'active' ? 'paused' : 'active';
    const now = new Date().toISOString();
    const nowSqlite = toSqliteUtc();
    const existingSchedule = await c.env.DB.prepare('SELECT * FROM schedules WHERE task_id = ?')
      .bind(id)
      .first<ScheduleRow>();
    const toggleScheduleType: ScheduleType = existingSchedule?.schedule_type || 'interval';
    const toggleIntervalMinutes =
      existingSchedule?.interval_minutes || Math.max(1, Number(task.interval_minutes || 15));
    const toggleDailyTime = existingSchedule?.daily_time ?? null;
    const toggleTimezone =
      existingSchedule?.timezone || normalizeTimezone(String(task.schedule_timezone || 'UTC'));
    const toggleCronSlot =
      existingSchedule?.cron_slot ||
      computeCronSlot({
        scheduleType: toggleScheduleType,
        intervalMinutes: toggleIntervalMinutes,
        dailyTime: toggleDailyTime,
        timezone: toggleTimezone,
      });
    const nextDate = computeNextRunAt({
      scheduleType: toggleScheduleType,
      intervalMinutes: toggleIntervalMinutes,
      dailyTime: toggleDailyTime,
      timezone: toggleTimezone,
    });
    const nextRun = nextDate.toISOString();
    const nextRunSqlite = toSqliteUtc(nextDate);

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'UPDATE autopost_tasks SET status = ?, last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?'
      ).bind(nextStatus, nextStatus === 'active' ? null : task.last_error ?? null, nextRun, now, id),
      c.env.DB.prepare(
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
        existingSchedule?.id || generateId('sch'),
        id,
        String(task.user_id || auth.id),
        toggleScheduleType,
        toggleIntervalMinutes,
        toggleDailyTime,
        toggleTimezone,
        toggleCronSlot,
        nextStatus,
        nextRunSqlite,
        nowSqlite
      ),
    ]);

    return c.json({ ok: true, status: nextStatus });
  });

  app.post('/api/tasks/:id/run', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    if (!id) {
      return c.json({ error: 'Task not found' }, 404);
    }

    const task =
      auth.role === 'admin'
        ? await c.env.DB.prepare('SELECT * FROM autopost_tasks WHERE id = ?')
            .bind(id)
            .first<Record<string, unknown>>()
        : await c.env.DB.prepare('SELECT * FROM autopost_tasks WHERE id = ? AND user_id = ?')
            .bind(id, auth.id)
            .first<Record<string, unknown>>();

    if (!task) {
      return c.json({ error: 'Task not found' }, 404);
    }

    const outcome = await dispatchSingleTask(c.env, id, { ignoreQuietHours: true });
    return c.json({ outcome });
  });

  app.post('/api/tasks/:id/groups/:groupId/retry', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const taskId = c.req.param('id');
    const groupId = c.req.param('groupId');
    if (!taskId || !groupId) {
      return c.json({ error: 'Target group not found.' }, 404);
    }

    const group = await c.env.DB.prepare(
      'SELECT * FROM target_groups WHERE id = ? AND task_id = ? AND user_id = ?'
    )
      .bind(groupId, taskId, auth.id)
      .first<TargetGroup>();

    if (!group) {
      return c.json({ error: 'Target group not found.' }, 404);
    }

    await c.env.DB.prepare(
      'UPDATE target_groups SET is_active = 1, auto_paused = 0, consecutive_failures = 0, health_status = ?, last_error_tip = NULL WHERE id = ?'
    )
      .bind('healthy', groupId)
      .run();

    const outcome = await dispatchSingleTask(c.env, taskId, {
      onlyGroupId: groupId,
      ignoreQuietHours: true,
    });
    return c.json({ outcome });
  });

  app.post('/api/tasks/bulk', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = bulkTasksSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Select at least one task and a valid bulk action.' }, 400);
    }

    const uniqueIds = Array.from(new Set(parsed.data.taskIds));
    const action = parsed.data.action;
    const now = new Date().toISOString();
    const nowSqlite = toSqliteUtc();
    const stmts: ReturnType<HonoAppEnv['Bindings']['DB']['prepare']>[] = [];
    let affected = 0;

    for (const taskId of uniqueIds) {
      const task =
        auth.role === 'admin'
          ? await c.env.DB.prepare('SELECT * FROM autopost_tasks WHERE id = ?')
              .bind(taskId)
              .first<Record<string, unknown>>()
          : await c.env.DB.prepare('SELECT * FROM autopost_tasks WHERE id = ? AND user_id = ?')
              .bind(taskId, auth.id)
              .first<Record<string, unknown>>();

      if (!task) continue;
      affected += 1;

      if (action === 'delete') {
        stmts.push(
          c.env.DB.prepare('DELETE FROM schedules WHERE task_id = ? AND user_id = ?').bind(
            taskId,
            String(task.user_id)
          ),
          c.env.DB.prepare('DELETE FROM autopost_tasks WHERE id = ? AND user_id = ?').bind(
            taskId,
            String(task.user_id)
          )
        );
        continue;
      }

      const nextStatus = action === 'pause' ? 'paused' : 'active';
      const existingSchedule = await c.env.DB.prepare('SELECT * FROM schedules WHERE task_id = ?')
        .bind(taskId)
        .first<ScheduleRow>();
      const schedType: ScheduleType = existingSchedule?.schedule_type || 'interval';
      const intervalMins =
        existingSchedule?.interval_minutes || Math.max(1, Number(task.interval_minutes || 15));
      const dailyTime = existingSchedule?.daily_time ?? null;
      const tz =
        existingSchedule?.timezone || normalizeTimezone(String(task.schedule_timezone || 'UTC'));
      const cronSlot =
        existingSchedule?.cron_slot ||
        computeCronSlot({
          scheduleType: schedType,
          intervalMinutes: intervalMins,
          dailyTime,
          timezone: tz,
        });
      const nextDate = computeNextRunAt({
        scheduleType: schedType,
        intervalMinutes: intervalMins,
        dailyTime,
        timezone: tz,
      });
      const nextRunIso = nextDate.toISOString();
      const nextRunSqlite = toSqliteUtc(nextDate);

      stmts.push(
        c.env.DB.prepare(
          'UPDATE autopost_tasks SET status = ?, last_error = ?, next_run_at = ?, updated_at = ? WHERE id = ?'
        ).bind(
          nextStatus,
          nextStatus === 'active' ? null : task.last_error ?? null,
          nextRunIso,
          now,
          taskId
        ),
        c.env.DB.prepare(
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
          existingSchedule?.id || generateId('sch'),
          taskId,
          String(task.user_id || auth.id),
          schedType,
          intervalMins,
          dailyTime,
          tz,
          cronSlot,
          nextStatus,
          nextRunSqlite,
          nowSqlite
        )
      );
    }

    if (stmts.length > 0) {
      await runDbBatch(c.env.DB, stmts);
    }

    return c.json({ ok: true, action, affected });
  });

  app.delete('/api/tasks/:id', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const id = c.req.param('id');
    await runDbBatch(c.env.DB, [
      c.env.DB.prepare('DELETE FROM schedules WHERE task_id = ? AND user_id = ?').bind(id, auth.id),
      c.env.DB.prepare('DELETE FROM autopost_tasks WHERE id = ? AND user_id = ?').bind(id, auth.id),
    ]);

    return c.json({ ok: true });
  });

  // ==================== LIVE LOGS ====================

  app.get('/api/logs', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const scope = c.req.query('scope');
    const statusFilter = c.req.query('status') || 'all';
    const search = (c.req.query('search') || '').trim().toLowerCase();

    const isGlobal = scope === 'global' && auth.role === 'admin';
    const [logsRes, tasksRes] = await Promise.all([
      isGlobal
        ? c.env.DB.prepare('SELECT * FROM post_logs ORDER BY created_at DESC LIMIT 100').all<PostLog>()
        : c.env.DB.prepare(
            'SELECT * FROM post_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 100'
          )
            .bind(auth.id)
            .all<PostLog>(),
      isGlobal
        ? c.env.DB.prepare('SELECT * FROM autopost_tasks ORDER BY updated_at DESC LIMIT 40').all<{
            id: string;
            name: string;
          }>()
        : c.env.DB.prepare('SELECT * FROM autopost_tasks WHERE user_id = ? ORDER BY created_at DESC')
            .bind(auth.id)
            .all<{ id: string; name: string }>(),
    ]);

    const taskNameMap = new Map((tasksRes.results || []).map((t) => [t.id, t.name]));

    let logs = (logsRes.results || []).map((log) => ({
      ...log,
      task_name: taskNameMap.get(log.task_id) || 'Deleted task',
    }));

    if (statusFilter !== 'all') {
      logs = logs.filter((l) => l.status === statusFilter);
    }
    if (search) {
      logs = logs.filter(
        (l) =>
          l.target_title.toLowerCase().includes(search) ||
          l.target_chat_id.toLowerCase().includes(search) ||
          l.rendered_preview.toLowerCase().includes(search) ||
          (l.task_name || '').toLowerCase().includes(search) ||
          (l.error_message || '').toLowerCase().includes(search)
      );
    }

    return c.json({ logs });
  });

  // ==================== DIRECT 30-DAY SUBSCRIPTION & SUPPORT REQUESTS ====================

  app.get('/api/subscription', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const ordersRes = await c.env.DB.prepare(
      'SELECT * FROM subscription_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20'
    )
      .bind(auth.id)
      .all<SubscriptionOrder>();

    return c.json({
      subscription: {
        plan_id: auth.plan_id,
        plan_name: auth.plan_name || auth.plan?.name || 'Free',
        plan_status: auth.plan_status || 'expired',
        plan_started_at: auth.plan_started_at ?? null,
        plan_expires_at: auth.plan_expires_at ?? null,
        last_payment_ref: auth.last_payment_ref ?? null,
        days_remaining: auth.days_remaining ?? 0,
      },
      orders: ordersRes.results || [],
    });
  });

  app.post('/api/subscription/request', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = subscriptionRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json(
        { error: 'Please enter a valid payment/donation amount and Transaction ID (TrxID).' },
        400
      );
    }

    const planRow = await c.env.DB.prepare('SELECT * FROM plans WHERE id = ? OR slug = ?')
      .bind(parsed.data.planId, parsed.data.planId)
      .first<Plan>();
    const resolvedPlanId = planRow?.id || 'plan_pro';
    const resolvedPlanName = parsed.data.planName || planRow?.name || '30-Day Pro Plan';

    const orderId = generateId('sub');
    const now = new Date().toISOString();
    const keepActiveIfActive = auth.plan_status === 'active' && (auth.days_remaining ?? 0) > 0;

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO subscription_orders (
          id, user_id, plan_id, plan_name, duration_days, amount, trx_id, note, status, reviewed_by, reviewed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)`
      ).bind(
        orderId,
        auth.id,
        resolvedPlanId,
        resolvedPlanName,
        30,
        parsed.data.amount,
        parsed.data.trxId,
        parsed.data.note || '',
        'pending',
        now
      ),
      c.env.DB.prepare(
        'UPDATE users SET plan_status = ?, last_payment_ref = ?, updated_at = ? WHERE id = ?'
      ).bind(keepActiveIfActive ? 'active' : 'pending', parsed.data.trxId, now, auth.id),
    ]);

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: auth.id,
      message: 'User submitted 30-day plan / support request',
      meta: {
        orderId,
        planId: resolvedPlanId,
        amount: parsed.data.amount,
        trxId: parsed.data.trxId,
      },
    });

    const updatedUser = await loadUserWithPlan(c, auth.id);
    const createdOrder: SubscriptionOrder = {
      id: orderId,
      user_id: auth.id,
      plan_id: resolvedPlanId,
      plan_name: resolvedPlanName,
      duration_days: 30,
      amount: parsed.data.amount,
      trx_id: parsed.data.trxId,
      note: parsed.data.note || '',
      status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
      created_at: now,
    };

    return c.json({ ok: true, order: createdOrder, user: updatedUser }, 201);
  });

  // ==================== CENTRAL TAKAPULSE PAYMENT GATEWAY ====================

  app.get('/api/billing/plans', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const [plansRes, ordersRes, subOrdersRes, tp] = await Promise.all([
      c.env.DB.prepare('SELECT * FROM plans WHERE is_active = 1 ORDER BY price_bdt ASC').all<Plan>(),
      c.env.DB.prepare('SELECT * FROM payment_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 30')
        .bind(auth.id)
        .all<PaymentOrder>(),
      c.env.DB.prepare(
        'SELECT * FROM subscription_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 20'
      )
        .bind(auth.id)
        .all<SubscriptionOrder>(),
      loadTakaPulseRuntimeConfig(c),
    ]);

    const plans = plansRes.results || [];
    const planMap = new Map(plans.map((p) => [p.id, p.name]));

    return c.json({
      plans,
      orders: (ordersRes.results || []).map((o) => ({
        ...o,
        plan_name: planMap.get(o.plan_id) || o.plan_id,
      })),
      subscriptionOrders: subOrdersRes.results || [],
      gatewayConfigured: Boolean(tp.enabled && tp.baseUrl && tp.brandKey),
    });
  });

  app.post('/api/billing/checkout', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const body = await c.req.json().catch(() => null);
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Select a valid plan to upgrade.' }, 400);
    }

    const plan = await c.env.DB.prepare('SELECT * FROM plans WHERE id = ? OR slug = ?')
      .bind(parsed.data.planId, parsed.data.planId)
      .first<Plan>();

    if (!plan) {
      return c.json({ error: 'Selected plan was not found.' }, 404);
    }

    if (plan.price_bdt <= 0) {
      const now = new Date().toISOString();
      await c.env.DB.prepare(
        'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?'
      )
        .bind(plan.id, plan.name, 'expired', null, now, auth.id)
        .run();
      return c.json({ mode: 'switched_free', plan });
    }

    const orderId = generateId('ord');
    const now = new Date().toISOString();
    const [appBaseUrl, branding, tp] = await Promise.all([
      resolveSiteOrigin(c),
      loadSiteBranding(c),
      loadTakaPulseRuntimeConfig(c),
    ]);
    const gatewayUrl = tp.baseUrl;
    const apiKey = tp.brandKey;

    const requestPayload = {
      order_id: orderId,
      amount: plan.price_bdt,
      currency: 'BDT',
      customer_email: auth.email,
      customer_name: auth.display_name,
      plan_slug: plan.slug,
      description: `${branding.site_name} — ${plan.name} (30 Days)`,
      success_url: `${appBaseUrl}/?tab=billing&payment=success&order=${orderId}`,
      cancel_url: `${appBaseUrl}/?tab=billing&payment=cancelled&order=${orderId}`,
      webhook_url: `${appBaseUrl}/api/webhooks/takapulse`,
    };

    let checkoutUrl = '';
    let gatewayPaymentId = '';
    let note = '';
    let mode: 'live' | 'preview_sandbox' = 'preview_sandbox';

    if (tp.enabled && gatewayUrl && apiKey) {
      const checked = validateExternalServiceUrl(gatewayUrl);
      if (!checked.ok) {
        return c.json({ error: checked.error }, 400);
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${checked.normalizedUrl}/api/v1/payment/create`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-Key': apiKey,
          },
          body: JSON.stringify(requestPayload),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => ({}))) as {
          payment_id?: string;
          id?: string;
          payment_url?: string;
          checkout_url?: string;
          url?: string;
          message?: string;
          error?: string;
        };

        if (!res.ok) {
          return c.json(
            {
              error: data.error || data.message || `TakaPulse checkout creation failed (HTTP ${res.status})`,
            },
            502
          );
        }

        checkoutUrl = data.payment_url || data.checkout_url || data.url || '';
        gatewayPaymentId = data.payment_id || data.id || `tp_${orderId}`;
        note = 'TakaPulse checkout session created';
        mode = 'live';
      } catch (err) {
        return c.json(
          {
            error:
              err instanceof Error && err.name === 'AbortError'
                ? 'TakaPulse payment gateway timed out. Please retry.'
                : 'Unable to reach TakaPulse payment gateway.',
          },
          502
        );
      } finally {
        clearTimeout(timer);
      }
    } else {
      gatewayPaymentId = `tp_demo_${orderId.slice(-6)}`;
      checkoutUrl = `${appBaseUrl}/?tab=billing&order=${orderId}`;
      note = 'Pending TakaPulse confirmation (preview checkout ready)';
      mode = 'preview_sandbox';
    }

    await c.env.DB.prepare(
      `INSERT INTO payment_orders (
        id, user_id, plan_id, gateway, gateway_payment_id, checkout_url,
        amount_bdt, status, gateway_response_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        orderId,
        auth.id,
        plan.id,
        'takapulse',
        gatewayPaymentId,
        checkoutUrl,
        plan.price_bdt,
        'pending',
        note,
        now,
        now
      )
      .run();

    return c.json(
      {
        mode,
        order: {
          id: orderId,
          user_id: auth.id,
          plan_id: plan.id,
          plan_name: plan.name,
          gateway: 'takapulse',
          gateway_payment_id: gatewayPaymentId,
          checkout_url: checkoutUrl,
          amount_bdt: plan.price_bdt,
          status: 'pending',
          gateway_response_note: note,
          created_at: now,
          updated_at: now,
        } satisfies PaymentOrder,
      },
      201
    );
  });

  app.post('/api/billing/orders/:id/simulate-paid', async (c: Context<HonoAppEnv>) => {
    const auth = await requireAuth(c);
    if (auth instanceof Response) return auth;

    const tp = await loadTakaPulseRuntimeConfig(c);
    if (tp.enabled && tp.baseUrl && tp.brandKey) {
      return c.json(
        { error: 'Live TakaPulse payments are confirmed automatically via signed callback.' },
        403
      );
    }

    const orderId = c.req.param('id');
    const order = await c.env.DB.prepare(
      'SELECT * FROM payment_orders WHERE id = ? AND user_id = ?'
    )
      .bind(orderId, auth.id)
      .first<PaymentOrder>();

    if (!order) {
      return c.json({ error: 'Order not found' }, 404);
    }
    if (order.status === 'paid') {
      return c.json({ ok: true, alreadyPaid: true });
    }

    const [planRow, userRow] = await Promise.all([
      c.env.DB.prepare('SELECT * FROM plans WHERE id = ?').bind(order.plan_id).first<Plan>(),
      c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(auth.id).first<UserDbRow>(),
    ]);
    const now = new Date().toISOString();
    const expiresAt = computeExtendedExpiryIso(userRow?.plan_expires_at, 30);

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'UPDATE payment_orders SET status = ?, gateway_response_note = ?, updated_at = ? WHERE id = ?'
      ).bind('paid', 'Confirmed via TakaPulse instant verification', now, order.id),
      c.env.DB.prepare(
        'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, last_payment_ref = ?, updated_at = ? WHERE id = ?'
      ).bind(
        order.plan_id,
        planRow?.name || order.plan_name || '30-Day Pro Plan',
        'active',
        userRow?.plan_started_at || now,
        expiresAt,
        order.gateway_payment_id || order.id,
        now,
        auth.id
      ),
    ]);

    const updatedUser = await loadUserWithPlan(c, auth.id);
    return c.json({ ok: true, user: updatedUser });
  });

  const handleTakaPulseWebhook = async (c: Context<HonoAppEnv>) => {
    const rawBody = await c.req.text();
    const tp = await loadTakaPulseRuntimeConfig(c);
    const envWebhookSecret = (c.env.PAYMENT_GATEWAY_WEBHOOK_SECRET || '').trim();
    const effectiveSecret = (envWebhookSecret || tp.brandKey || '').trim();

    if (effectiveSecret) {
      const signature = (c.req.header('x-takapulse-signature') || '').trim();
      const headerKey = (
        c.req.header('x-brand-key') ||
        c.req.header('x-api-key') ||
        c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ||
        ''
      ).trim();

      let verified = false;
      if (signature) {
        if (envWebhookSecret && (await verifyHmacSha256Hex(rawBody, signature, envWebhookSecret))) {
          verified = true;
        } else if (tp.brandKey && (await verifyHmacSha256Hex(rawBody, signature, tp.brandKey))) {
          verified = true;
        }
      } else if (headerKey && tp.brandKey && timingSafeEqualStrings(headerKey, tp.brandKey)) {
        verified = true;
      }

      if (!verified) {
        await logToDb(c.env.DB, {
          level: 'warn',
          category: 'admin',
          message: 'Rejected TakaPulse webhook with invalid signature or key',
        });
        return c.json({ error: 'Invalid webhook signature' }, 401);
      }
    }

    let payload: { order_id?: string; status?: string; transaction_id?: string } = {};
    try {
      payload = JSON.parse(rawBody || '{}') as {
        order_id?: string;
        status?: string;
        transaction_id?: string;
      };
    } catch {
      return c.json({ error: 'Invalid JSON payload' }, 400);
    }

    if (!payload.order_id) {
      return c.json({ error: 'Missing order_id' }, 400);
    }

    const order = await c.env.DB.prepare('SELECT * FROM payment_orders WHERE id = ?')
      .bind(payload.order_id)
      .first<PaymentOrder>();
    if (!order) {
      return c.json({ error: 'Order not found' }, 404);
    }

    const now = new Date().toISOString();
    if (payload.status === 'paid' || payload.status === 'completed' || payload.status === 'success') {
      if (order.status !== 'paid') {
        const [planRow, userRow] = await Promise.all([
          c.env.DB.prepare('SELECT * FROM plans WHERE id = ?').bind(order.plan_id).first<Plan>(),
          c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(order.user_id).first<UserDbRow>(),
        ]);
        const expiresAt = computeExtendedExpiryIso(userRow?.plan_expires_at, 30);
        await runDbBatch(c.env.DB, [
          c.env.DB.prepare(
            'UPDATE payment_orders SET status = ?, gateway_response_note = ?, updated_at = ? WHERE id = ?'
          ).bind(
            'paid',
            payload.transaction_id
              ? `Verified by TakaPulse (${payload.transaction_id})`
              : 'Verified by TakaPulse',
            now,
            order.id
          ),
          c.env.DB.prepare(
            'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, last_payment_ref = ?, updated_at = ? WHERE id = ?'
          ).bind(
            order.plan_id,
            planRow?.name || order.plan_name || '30-Day Pro Plan',
            'active',
            userRow?.plan_started_at || now,
            expiresAt,
            payload.transaction_id || order.gateway_payment_id || order.id,
            now,
            order.user_id
          ),
        ]);
      }
    } else if (payload.status === 'failed' || payload.status === 'cancelled') {
      await c.env.DB.prepare(
        'UPDATE payment_orders SET status = ?, gateway_response_note = ?, updated_at = ? WHERE id = ?'
      )
        .bind(payload.status, 'Payment did not complete', now, order.id)
        .run();
    }

    return c.json({ ok: true });
  };

  app.post('/api/webhooks/takapulse', handleTakaPulseWebhook);
  app.post('/api/billing/webhook/takapulse', handleTakaPulseWebhook);

  // ==================== ADMIN CONTROL PANEL ====================

  app.get('/api/admin/overview', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    // Single round-trip D1 batch for ultra-fast admin dashboard loads
    const [
      usersCountRes,
      accountsCountRes,
      tasksCountRes,
      activeTasksCountRes,
      floodWaitTasksCountRes,
      sentLogsCountRes,
      failedLogsCountRes,
      recentTasksRes,
      ordersRes,
      plansRes,
      usersRes,
      subOrdersRes,
    ] = await runDbBatch(c.env.DB, [
      c.env.DB.prepare('SELECT COUNT(*) as count FROM users'),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM tg_accounts'),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM autopost_tasks'),
      c.env.DB.prepare("SELECT COUNT(*) as count FROM autopost_tasks WHERE status = 'active'"),
      c.env.DB.prepare("SELECT COUNT(*) as count FROM autopost_tasks WHERE status = 'flood_wait'"),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM post_logs WHERE status = ?').bind('sent'),
      c.env.DB.prepare('SELECT COUNT(*) as count FROM post_logs WHERE status = ?').bind('failed'),
      c.env.DB.prepare('SELECT * FROM autopost_tasks ORDER BY updated_at DESC LIMIT 40'),
      c.env.DB.prepare('SELECT * FROM payment_orders ORDER BY created_at DESC LIMIT 50'),
      c.env.DB.prepare('SELECT * FROM plans ORDER BY price_bdt ASC'),
      c.env.DB.prepare(
        'SELECT id, email, display_name, role, plan_id, plan_name, plan_status, plan_started_at, last_payment_ref, status, plan_expires_at, created_at FROM users ORDER BY created_at DESC'
      ),
      c.env.DB.prepare('SELECT * FROM subscription_orders ORDER BY created_at DESC LIMIT 80'),
    ]);

    const firstCount = (batchRes?: { results: Record<string, unknown>[] }) =>
      Number(batchRes?.results?.[0]?.count ?? 0);

    const userRows = (usersRes?.results || []) as unknown as UserProfile[];
    const planRows = (plansRes?.results || []) as unknown as Plan[];
    const orderRows = (ordersRes?.results || []) as unknown as PaymentOrder[];
    const subOrderRows = (subOrdersRes?.results || []) as unknown as SubscriptionOrder[];
    const taskRows = (recentTasksRes?.results || []) as Record<string, unknown>[];

    const userEmailMap = new Map(userRows.map((u) => [u.id, u.email]));
    const userNameMap = new Map(userRows.map((u) => [u.id, u.display_name]));
    const planNameMap = new Map(planRows.map((p) => [p.id, p.name]));

    const paidRevenueBdt = orderRows
      .filter((o) => o.status === 'paid')
      .reduce((acc, o) => acc + Number(o.amount_bdt || 0), 0);

    return c.json({
      metrics: {
        totalUsers: firstCount(usersCountRes),
        totalAccounts: firstCount(accountsCountRes),
        totalTasks: firstCount(tasksCountRes),
        activeTasks: firstCount(activeTasksCountRes),
        floodWaitTasks: firstCount(floodWaitTasksCountRes),
        totalSent: firstCount(sentLogsCountRes),
        totalFailed: firstCount(failedLogsCountRes),
        paidRevenueBdt,
      },
      tasks: taskRows.map((t) => ({
        ...t,
        owner_email: userEmailMap.get(String(t.user_id)) || 'unknown',
      })),
      orders: orderRows.map((o) => ({
        ...o,
        user_email: userEmailMap.get(o.user_id) || 'unknown',
        plan_name: planNameMap.get(o.plan_id) || o.plan_id,
      })),
      subscriptionOrders: subOrderRows.map((so) => ({
        ...so,
        user_email: userEmailMap.get(so.user_id) || 'unknown',
        user_display_name: userNameMap.get(so.user_id) || 'Member',
      })),
      plans: planRows,
      users: userRows.map((u) => {
        const effectivePlanStatus = resolveEffectivePlanStatus(u);
        return {
          ...u,
          plan_name: u.plan_name || planNameMap.get(u.plan_id) || u.plan_id,
          plan_status: effectivePlanStatus,
          days_remaining:
            effectivePlanStatus === 'active' ? computeDaysRemaining(u.plan_expires_at) : 0,
        };
      }),
    });
  });

  app.post('/api/admin/subscriptions/:id/approve', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const id = c.req.param('id');
    const order = await c.env.DB.prepare('SELECT * FROM subscription_orders WHERE id = ?')
      .bind(id)
      .first<SubscriptionOrder>();
    if (!order) {
      return c.json({ error: 'Subscription request not found.' }, 404);
    }
    if (order.status === 'approved') {
      return c.json({ ok: true, alreadyApproved: true });
    }

    const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(order.user_id)
      .first<UserDbRow>();
    if (!userRow) {
      return c.json({ error: 'User not found.' }, 404);
    }

    const now = new Date().toISOString();
    const durationDays = Math.max(1, Number(order.duration_days || 30));
    const expiresAt = computeExtendedExpiryIso(userRow.plan_expires_at, durationDays);
    const targetPlanId = order.plan_id || 'plan_pro';
    const targetPlanName = order.plan_name || '30-Day Pro Plan';

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'UPDATE subscription_orders SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?'
      ).bind('approved', admin.id, now, order.id),
      c.env.DB.prepare(
        'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, last_payment_ref = ?, updated_at = ? WHERE id = ?'
      ).bind(
        targetPlanId,
        targetPlanName,
        'active',
        userRow.plan_started_at || now,
        expiresAt,
        order.trx_id,
        now,
        order.user_id
      ),
    ]);

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: admin.id,
      message: `Admin approved +${durationDays} days for user ${userRow.email}`,
      meta: { orderId: order.id, targetUserId: order.user_id, expiresAt, trxId: order.trx_id },
    });

    return c.json({ ok: true, expiresAt });
  });

  app.post('/api/admin/subscriptions/:id/reject', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const id = c.req.param('id');
    const order = await c.env.DB.prepare('SELECT * FROM subscription_orders WHERE id = ?')
      .bind(id)
      .first<SubscriptionOrder>();
    if (!order) {
      return c.json({ error: 'Subscription request not found.' }, 404);
    }

    const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(order.user_id)
      .first<UserDbRow>();

    const now = new Date().toISOString();
    const fallbackStatus: PlanStatus =
      userRow?.plan_expires_at && Date.parse(userRow.plan_expires_at) > Date.now()
        ? 'active'
        : 'expired';

    await runDbBatch(c.env.DB, [
      c.env.DB.prepare(
        'UPDATE subscription_orders SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?'
      ).bind('rejected', admin.id, now, order.id),
      ...(userRow && userRow.plan_status === 'pending'
        ? [
            c.env.DB.prepare('UPDATE users SET plan_status = ?, updated_at = ? WHERE id = ?').bind(
              fallbackStatus,
              now,
              order.user_id
            ),
          ]
        : []),
    ]);

    return c.json({ ok: true });
  });

  app.post('/api/admin/users/:id/subscription', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = adminUserSubscriptionSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid subscription update action.' }, 400);
    }

    const userRow = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(id)
      .first<UserDbRow>();
    if (!userRow) {
      return c.json({ error: 'User not found.' }, 404);
    }

    const now = new Date().toISOString();
    const nowSqlite = toSqliteUtc();
    const action = parsed.data.action;

    if (action === 'expire') {
      const expiredReason = 'Subscription expired by administrator.';
      await runDbBatch(c.env.DB, [
        c.env.DB.prepare(
          'UPDATE users SET plan_status = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?'
        ).bind('expired', now, now, id),
        c.env.DB.prepare(
          "UPDATE autopost_tasks SET status = 'paused', last_error = ?, updated_at = ? WHERE user_id = ? AND status = 'active'"
        ).bind(expiredReason, now, id),
        c.env.DB.prepare(
          "UPDATE schedules SET status = 'paused', updated_at = ? WHERE user_id = ? AND status = 'active'"
        ).bind(nowSqlite, id),
      ]);
      return c.json({ ok: true, plan_status: 'expired', plan_expires_at: now });
    }

    const targetPlanId =
      parsed.data.planId || (userRow.plan_id === 'plan_free' ? 'plan_pro' : userRow.plan_id);
    const planRow = await c.env.DB.prepare('SELECT * FROM plans WHERE id = ?')
      .bind(targetPlanId)
      .first<Plan>();
    const targetPlanName =
      parsed.data.planName || planRow?.name || userRow.plan_name || '30-Day Pro Plan';

    const expiresAt =
      action === 'extend_30d'
        ? computeExtendedExpiryIso(userRow.plan_expires_at, 30)
        : userRow.plan_expires_at && Date.parse(userRow.plan_expires_at) > Date.now()
          ? userRow.plan_expires_at
          : new Date(Date.now() + THIRTY_DAYS_MS).toISOString();

    await c.env.DB.prepare(
      'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?'
    )
      .bind(
        targetPlanId,
        targetPlanName,
        'active',
        userRow.plan_started_at || now,
        expiresAt,
        now,
        id
      )
      .run();

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: admin.id,
      message: `Admin updated subscription (${action}) for ${userRow.email}`,
      meta: { targetUserId: id, planId: targetPlanId, expiresAt },
    });

    return c.json({ ok: true, plan_status: 'active', plan_expires_at: expiresAt });
  });

  app.post('/api/admin/users/bulk-plan', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const body = await c.req.json().catch(() => null);
    const parsed = adminBulkPlanSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Select at least one user and a valid plan.' }, 400);
    }

    const uniqueUserIds = Array.from(new Set(parsed.data.userIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueUserIds.length === 0) {
      return c.json({ error: 'Select at least one valid user.' }, 400);
    }

    const planRow = await c.env.DB.prepare('SELECT * FROM plans WHERE id = ?')
      .bind(parsed.data.planId)
      .first<Plan>();
    if (!planRow) {
      return c.json({ error: 'Selected plan not found.' }, 404);
    }

    const placeholders = uniqueUserIds.map(() => '?').join(', ');
    const matchedUsersRes = await c.env.DB.prepare(
      `SELECT * FROM users WHERE id IN (${placeholders})`
    )
      .bind(...uniqueUserIds)
      .all<UserDbRow>();
    const targetUsers = matchedUsersRes.results || [];
    if (targetUsers.length === 0) {
      return c.json({ error: 'No matching users found for bulk assignment.' }, 404);
    }

    const isPaidPlan = planRow.price_bdt > 0 || planRow.id !== 'plan_free';
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();

    const statements = targetUsers.map((existingUser) => {
      const assigned = computePlanAssignmentState({
        existingPlanStatus: existingUser.plan_status,
        existingStartedAt: existingUser.plan_started_at,
        existingExpiresAt: existingUser.plan_expires_at,
        isPaidPlan,
        nowMs,
      });
      return c.env.DB.prepare(
        'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, updated_at = ? WHERE id = ?'
      ).bind(
        planRow.id,
        planRow.name,
        assigned.planStatus,
        assigned.planStartedAt,
        assigned.planExpiresAt,
        now,
        existingUser.id
      );
    });

    await runDbBatch(c.env.DB, statements);

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: admin.id,
      message: `Admin bulk-assigned ${planRow.name} to ${targetUsers.length} user(s)`,
      meta: {
        planId: planRow.id,
        planName: planRow.name,
        affected: targetUsers.length,
        userIds: targetUsers.map((u) => u.id),
      },
    });

    return c.json({
      ok: true,
      affected: targetUsers.length,
      planId: planRow.id,
      planName: planRow.name,
    });
  });

  app.patch('/api/admin/users/:id', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = adminUpdateUserSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid user update fields.' }, 400);
    }

    const existingUser = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?')
      .bind(id)
      .first<UserDbRow>();
    if (!existingUser) {
      return c.json({ error: 'User not found.' }, 404);
    }

    const planRow = await c.env.DB.prepare('SELECT * FROM plans WHERE id = ?')
      .bind(parsed.data.planId)
      .first<Plan>();
    const targetPlanName = planRow?.name || parsed.data.planId;
    const isPaidPlan = Boolean(
      planRow ? planRow.price_bdt > 0 : parsed.data.planId !== 'plan_free'
    );

    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const assigned = computePlanAssignmentState({
      existingPlanStatus: existingUser.plan_status,
      existingStartedAt: existingUser.plan_started_at,
      existingExpiresAt: existingUser.plan_expires_at,
      isPaidPlan,
      nowMs,
    });

    await c.env.DB.prepare(
      'UPDATE users SET plan_id = ?, plan_name = ?, plan_status = ?, plan_started_at = ?, plan_expires_at = ?, role = ?, status = ?, updated_at = ? WHERE id = ?'
    )
      .bind(
        parsed.data.planId,
        targetPlanName,
        assigned.planStatus,
        assigned.planStartedAt,
        assigned.planExpiresAt,
        parsed.data.role,
        parsed.data.status,
        now,
        id
      )
      .run();

    if (isPaidPlan && existingUser.plan_id !== parsed.data.planId) {
      await logToDb(c.env.DB, {
        level: 'info',
        category: 'admin',
        userId: admin.id,
        message: `Admin assigned ${targetPlanName} with active 30-day cycle to ${existingUser.email}`,
        meta: { targetUserId: id, planId: parsed.data.planId, expiresAt: assigned.planExpiresAt },
      });
    }

    return c.json({
      ok: true,
      plan_status: assigned.planStatus,
      plan_started_at: assigned.planStartedAt,
      plan_expires_at: assigned.planExpiresAt,
    });
  });

  app.patch('/api/admin/plans/:id', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const id = c.req.param('id');
    const body = await c.req.json().catch(() => null);
    const parsed = adminUpdatePlanSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid plan configuration values.' }, 400);
    }

    const now = new Date().toISOString();
    await c.env.DB.prepare(
      `UPDATE plans SET name = ?, description = ?, price_bdt = ?, max_accounts = ?, max_tasks = ?,
       max_groups_per_task = ?, allow_mtproto = ?, min_interval_minutes = ?, updated_at = ? WHERE id = ?`
    )
      .bind(
        parsed.data.name,
        parsed.data.description,
        parsed.data.priceBdt,
        parsed.data.maxAccounts,
        parsed.data.maxTasks,
        parsed.data.maxGroupsPerTask,
        parsed.data.allowMtproto ? 1 : 0,
        parsed.data.minIntervalMinutes,
        now,
        id
      )
      .run();

    return c.json({ ok: true });
  });

  app.get('/api/admin/settings', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const [rows, detectedOrigin] = await Promise.all([
      c.env.DB.prepare('SELECT key, value FROM settings').all<{
        key: string;
        value: string;
      }>(),
      resolveSiteOrigin(c),
    ]);
    const map: Record<string, string> = {};
    for (const r of rows.results || []) {
      map[r.key] = r.value;
    }

    const googleSecretConfigured = Boolean(
      map.google_client_secret_enc || c.env.GOOGLE_CLIENT_SECRET
    );
    const googleSecretPreview =
      map.google_client_secret_preview || (c.env.GOOGLE_CLIENT_SECRET ? 'env ••••' : '');

    // Never expose BRIDGE_URL, BRIDGE_SECRET, or any bridge source details to the frontend
    return c.json({
      settings: {
        site_url: map.site_url ?? '',
        detected_origin: detectedOrigin,
        site_name: map.site_name || 'TeleSync Cloud',
        site_tagline: map.site_tagline || 'Automated Telegram Multi-Group Publishing',
        logo_url: sanitizeBrandAssetUrl(map.logo_url || ''),
        favicon_url: sanitizeBrandAssetUrl(map.favicon_url || ''),
        google_login_enabled: map.google_login_enabled === '1' ? '1' : '0',
        google_client_id: map.google_client_id || c.env.GOOGLE_CLIENT_ID || '',
        google_client_secret_configured: googleSecretConfigured,
        google_client_secret_preview: googleSecretPreview,
        bridge_last_status: map.bridge_last_status === 'connected' || map.bridge_last_status === 'online' ? 'connected' : 'offline',
        bridge_last_latency_ms: map.bridge_last_latency_ms || '',
        bridge_last_ping_at: map.bridge_last_ping_at || '',
        mtproto_bridge_timeout_ms: map.mtproto_bridge_timeout_ms ?? '3000',
        payment_gateway_url: map.payment_gateway_url ?? c.env.PAYMENT_GATEWAY_URL ?? '',
        default_flood_wait_pause: map.default_flood_wait_pause ?? '1',
        max_cron_batch_size: map.max_cron_batch_size ?? '25',
        maintenance_mode: map.maintenance_mode ?? '0',
      },
      gatewayApiKeyConfigured: Boolean(c.env.PAYMENT_GATEWAY_API_KEY),
    });
  });

  app.put('/api/admin/settings', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const body = await c.req.json().catch(() => null);
    const parsed = adminSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid settings payload.' }, 400);
    }

    const gatewayCheck = validateExternalServiceUrl(parsed.data.payment_gateway_url);
    if (!gatewayCheck.ok) {
      return c.json({ error: `Payment Gateway URL: ${gatewayCheck.error}` }, 400);
    }

    const rawSiteUrl = (parsed.data.site_url ?? '').trim();
    let normalizedSiteUrl = '';
    if (rawSiteUrl) {
      const siteOrigin = normalizeOriginCandidate(rawSiteUrl);
      if (!siteOrigin) {
        return c.json({ error: 'Site URL override must be a valid https:// or http:// origin.' }, 400);
      }
      normalizedSiteUrl = siteOrigin;
    }

    const now = new Date().toISOString();
    const pairs: Array<[string, string]> = [
      ['mtproto_bridge_timeout_ms', parsed.data.mtproto_bridge_timeout_ms],
      ['payment_gateway_url', gatewayCheck.normalizedUrl],
      ['default_flood_wait_pause', parsed.data.default_flood_wait_pause],
      ['max_cron_batch_size', parsed.data.max_cron_batch_size],
      ['maintenance_mode', parsed.data.maintenance_mode],
    ];

    if (parsed.data.site_url !== undefined) {
      pairs.push(['site_url', normalizedSiteUrl]);
    }
    if (parsed.data.site_name !== undefined) {
      pairs.push(['site_name', parsed.data.site_name.trim() || 'TeleSync Cloud']);
    }
    if (parsed.data.site_tagline !== undefined) {
      pairs.push(['site_tagline', parsed.data.site_tagline.trim()]);
    }
    if (parsed.data.google_login_enabled !== undefined) {
      pairs.push(['google_login_enabled', parsed.data.google_login_enabled]);
    }
    if (parsed.data.google_client_id !== undefined) {
      pairs.push(['google_client_id', parsed.data.google_client_id.trim()]);
    }

    const newGoogleSecret = (parsed.data.google_client_secret || '').trim();
    if (newGoogleSecret) {
      if (newGoogleSecret.length < 8) {
        return c.json({ error: 'Google Client Secret looks too short.' }, 400);
      }
      const encGoogle = await encryptSecret(newGoogleSecret, c.env);
      pairs.push(['google_client_secret_enc', encGoogle]);
      pairs.push(['google_client_secret_preview', maskCredential(newGoogleSecret)]);
    }

    await runDbBatch(
      c.env.DB,
      pairs.map(([key, value]) =>
        c.env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        ).bind(key, value, now)
      )
    );

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: admin.id,
      message: 'Admin updated platform settings',
      meta: {
        googleSecretRotated: Boolean(newGoogleSecret),
        updatedKeys: pairs.map(([k]) => k),
      },
    });

    return c.json({
      ok: true,
      detectedOrigin: await resolveSiteOrigin(c),
    });
  });

  app.get('/api/admin/payment-settings', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const [tp, detectedOrigin, enabledRow, baseUrlRow] = await Promise.all([
      loadTakaPulseRuntimeConfig(c),
      resolveSiteOrigin(c),
      c.env.DB.prepare('SELECT value FROM settings WHERE key = ?')
        .bind('takapulse_enabled')
        .first<{ value: string }>(),
      c.env.DB.prepare('SELECT value FROM settings WHERE key = ?')
        .bind('takapulse_base_url')
        .first<{ value: string }>(),
    ]);

    const storedEnabled = enabledRow?.value;
    const takapulseEnabled =
      storedEnabled === '1' || storedEnabled === '0'
        ? storedEnabled
        : tp.enabled
          ? '1'
          : '0';

    return c.json({
      takapulse_enabled: takapulseEnabled,
      takapulse_base_url: (baseUrlRow?.value ?? tp.baseUrl ?? '').trim().replace(/\/+$/, ''),
      has_brand_key: tp.hasBrandKey,
      brand_key_preview: tp.brandKey ? maskCredential(tp.brandKey) : '',
      detected_origin: detectedOrigin,
    });
  });

  app.post('/api/admin/payment-settings', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const body = await c.req.json().catch(() => null);
    const parsed = adminPaymentSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid TakaPulse settings payload.' }, 400);
    }

    const takapulseEnabled =
      parsed.data.takapulse_enabled === true || parsed.data.takapulse_enabled === '1' ? '1' : '0';
    const rawBaseUrl = parsed.data.takapulse_base_url.trim().replace(/\/+$/, '');
    const urlCheck = validateExternalServiceUrl(rawBaseUrl);
    if (!urlCheck.ok) {
      return c.json({ error: `App Base URL: ${urlCheck.error}` }, 400);
    }

    if (takapulseEnabled === '1' && !urlCheck.normalizedUrl) {
      return c.json({ error: 'Enter a valid TakaPulse App Base URL before enabling TakaPulse.' }, 400);
    }

    const now = new Date().toISOString();
    const pairs: Array<[string, string]> = [
      ['takapulse_enabled', takapulseEnabled],
      ['takapulse_base_url', urlCheck.normalizedUrl],
      ['payment_gateway_url', urlCheck.normalizedUrl],
    ];

    const newBrandKey = (parsed.data.takapulse_brand_key || '').trim();
    if (newBrandKey) {
      if (newBrandKey.length < 6) {
        return c.json({ error: 'Brand Key must be at least 6 characters long.' }, 400);
      }
      pairs.push(['takapulse_brand_key', newBrandKey]);
    }

    await runDbBatch(
      c.env.DB,
      pairs.map(([key, value]) =>
        c.env.DB.prepare(
          'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
        ).bind(key, value, now)
      )
    );

    const updatedConfig = await loadTakaPulseRuntimeConfig(c);

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: admin.id,
      message: 'Admin updated TakaPulse payment settings',
      meta: {
        takapulse_enabled: takapulseEnabled,
        takapulse_base_url: urlCheck.normalizedUrl || null,
        brand_key_updated: Boolean(newBrandKey),
      },
    });

    return c.json({
      ok: true,
      takapulse_enabled: takapulseEnabled,
      takapulse_base_url: urlCheck.normalizedUrl,
      has_brand_key: updatedConfig.hasBrandKey,
      brand_key_preview: updatedConfig.brandKey ? maskCredential(updatedConfig.brandKey) : '',
    });
  });

  app.post('/api/admin/branding/upload', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const formData = await c.req.formData().catch(() => null);
    if (!formData) {
      return c.json({ error: 'Invalid upload payload.' }, 400);
    }

    const kindRaw = String(formData.get('kind') || '').trim();
    if (kindRaw !== 'logo' && kindRaw !== 'favicon') {
      return c.json({ error: 'Asset type must be logo or favicon.' }, 400);
    }

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return c.json({ error: 'Select an image file to upload.' }, 400);
    }

    if (fileEntry.size <= 0 || fileEntry.size > MAX_BRAND_UPLOAD_BYTES) {
      return c.json({ error: 'Image must be smaller than 512 KB.' }, 400);
    }

    const allowedMap = kindRaw === 'logo' ? LOGO_MIME_EXT : FAVICON_MIME_EXT;
    let mime = (fileEntry.type || '').toLowerCase().trim();
    if (!mime && fileEntry.name.toLowerCase().endsWith('.ico')) {
      mime = 'image/x-icon';
    }
    const ext = allowedMap[mime];
    if (!ext) {
      return c.json(
        {
          error:
            kindRaw === 'logo'
              ? 'Supported logo formats: PNG, JPG, SVG, or WebP.'
              : 'Supported favicon formats: PNG, ICO, or SVG.',
        },
        400
      );
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    if (mime === 'image/svg+xml') {
      const svgText = new TextDecoder().decode(arrayBuffer);
      if (!isSafeSvgContent(svgText)) {
        return c.json(
          { error: 'SVG contains unsupported scripting or embedded elements.' },
          400
        );
      }
    }

    let assetUrl = '';
    if (c.env.MEDIA_BUCKET) {
      const prefix = (c.env.R2_MEDIA_PREFIX || c.env.R2_PREFIX || 'telesync')
        .trim()
        .replace(/^\/+|\/+$/g, '');
      const fileName = `${kindRaw}-${generateId('br')}.${ext}`;
      const objectKey = `${prefix}/branding/${fileName}`;
      await c.env.MEDIA_BUCKET.put(objectKey, arrayBuffer, {
        httpMetadata: { contentType: mime },
      });
      assetUrl = `/api/media/branding/${fileName}`;
    } else {
      assetUrl = `data:${mime};base64,${arrayBufferToBase64(arrayBuffer)}`;
    }

    const settingKey = kindRaw === 'logo' ? 'logo_url' : 'favicon_url';
    const now = new Date().toISOString();
    await c.env.DB.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind(settingKey, assetUrl, now)
      .run();

    return c.json({ ok: true, kind: kindRaw, url: assetUrl });
  });

  app.delete('/api/admin/branding/:kind', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const kind = c.req.param('kind');
    if (kind !== 'logo' && kind !== 'favicon') {
      return c.json({ error: 'Invalid branding asset type.' }, 400);
    }

    const settingKey = kind === 'logo' ? 'logo_url' : 'favicon_url';
    const now = new Date().toISOString();
    await c.env.DB.prepare(
      'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    )
      .bind(settingKey, '', now)
      .run();

    return c.json({ ok: true, kind });
  });

  app.get('/api/admin/bridge-health', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const health = await checkBridgeHealthPublic(c.env);
    return c.json(health);
  });

  app.post('/api/admin/bridge-health', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const health = await checkBridgeHealthPublic(c.env);
    return c.json(health);
  });

  app.post('/api/admin/bridge/probe', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const health = await checkBridgeHealthPublic(c.env);
    return c.json(health);
  });

  app.get('/api/admin/check-update', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const currentVersion = (c.env.APP_VERSION || '1.0.0').trim() || '1.0.0';
    const packageSlug = (c.env.PACKAGE_SLUG || '').trim();
    const masterPanelUrl = (c.env.MASTER_PANEL_URL || '').trim();
    const updateToken = (c.env.DEPLOYMENT_UPDATE_TOKEN || '').trim();
    const checkedAt = new Date().toISOString();

    if (!masterPanelUrl || !packageSlug) {
      return c.json({
        configured: false,
        update_available: false,
        current_version: currentVersion,
        latest_version: currentVersion,
        release_notes: '',
        checked_at: checkedAt,
        can_trigger_update: false,
      });
    }

    const checkedUrl = validateExternalServiceUrl(masterPanelUrl);
    if (!checkedUrl.ok || !checkedUrl.normalizedUrl) {
      return c.json({
        configured: false,
        update_available: false,
        current_version: currentVersion,
        latest_version: currentVersion,
        release_notes: '',
        checked_at: checkedAt,
        can_trigger_update: false,
      });
    }

    const versionUrl = `${checkedUrl.normalizedUrl}/api/public/version?slug=${encodeURIComponent(
      packageSlug
    )}&current=${encodeURIComponent(currentVersion)}`;

    try {
      const res = await fetch(versionUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(3000),
      });

      if (!res.ok) {
        return c.json({
          configured: true,
          update_available: false,
          current_version: currentVersion,
          latest_version: currentVersion,
          release_notes: '',
          checked_at: checkedAt,
          can_trigger_update: Boolean(updateToken),
        });
      }

      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      const rawLatest =
        (typeof data.latest_version === 'string' && data.latest_version) ||
        (typeof data.latestVersion === 'string' && data.latestVersion) ||
        (typeof data.version === 'string' && data.version) ||
        currentVersion;
      const latestVersion = rawLatest.trim() || currentVersion;

      const updateAvailable =
        typeof data.update_available === 'boolean'
          ? data.update_available
          : typeof data.updateAvailable === 'boolean'
            ? data.updateAvailable
            : latestVersion.replace(/^v/i, '') !== currentVersion.replace(/^v/i, '');

      const rawNotes =
        (typeof data.release_notes === 'string' && data.release_notes) ||
        (typeof data.releaseNotes === 'string' && data.releaseNotes) ||
        (typeof data.notes === 'string' && data.notes) ||
        '';
      const releaseNotes = rawNotes.trim().slice(0, 280);

      return c.json({
        configured: true,
        update_available: updateAvailable,
        current_version: currentVersion,
        latest_version: latestVersion,
        release_notes: releaseNotes,
        checked_at: checkedAt,
        can_trigger_update: Boolean(updateToken),
      });
    } catch {
      return c.json({
        configured: true,
        update_available: false,
        current_version: currentVersion,
        latest_version: currentVersion,
        release_notes: '',
        checked_at: checkedAt,
        can_trigger_update: Boolean(updateToken),
      });
    }
  });

  app.post('/api/admin/trigger-update', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const currentVersion = (c.env.APP_VERSION || '1.0.0').trim() || '1.0.0';
    const packageSlug = (c.env.PACKAGE_SLUG || '').trim();
    const masterPanelUrl = (c.env.MASTER_PANEL_URL || '').trim();
    const updateToken = (c.env.DEPLOYMENT_UPDATE_TOKEN || '').trim();

    if (!masterPanelUrl || !packageSlug || !updateToken) {
      return c.json(
        { error: 'Automatic site updates are not enabled for this workspace yet.' },
        400
      );
    }

    const checkedUrl = validateExternalServiceUrl(masterPanelUrl);
    if (!checkedUrl.ok || !checkedUrl.normalizedUrl) {
      return c.json({ error: 'Update service address is not valid.' }, 400);
    }

    try {
      const res = await fetch(`${checkedUrl.normalizedUrl}/api/client/request-update`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${updateToken}`,
          'X-Deployment-Token': updateToken,
        },
        body: JSON.stringify({
          slug: packageSlug,
          current_version: currentVersion,
        }),
        signal: AbortSignal.timeout(8000),
      });

      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string };
      if (!res.ok || data.ok === false) {
        return c.json(
          { error: 'Unable to start the update right now. Please try again in a few moments.' },
          502
        );
      }

      return c.json({
        ok: true,
        message: 'Updating your site... Your data stays completely safe.',
      });
    } catch (err) {
      const isTimeout =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      return c.json(
        {
          error: isTimeout
            ? 'The update request timed out. Please try again in a moment.'
            : 'Could not reach the update service. Please try again shortly.',
        },
        isTimeout ? 504 : 502
      );
    }
  });

  app.post('/api/admin/cron/dispatch', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: admin.id,
      message: 'Admin manually triggered scheduled dispatch cycle',
      meta: { trigger: 'manual-admin-trigger' },
    });

    const summary = await runScheduledCronDispatch(c.env, 'manual-admin-trigger');
    return c.json({ summary });
  });

  app.get('/api/admin/logs', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const rawLevel = (c.req.query('level') || '').trim().toLowerCase();
    const rawCategory = (c.req.query('category') || '').trim().toLowerCase();
    const rawLimit = Number(c.req.query('limit') || '100');
    const limit = Number.isFinite(rawLimit) ? Math.max(1, Math.min(500, Math.floor(rawLimit))) : 100;

    const clauses: string[] = [];
    const params: unknown[] = [];

    if (rawLevel === 'info' || rawLevel === 'warn' || rawLevel === 'error') {
      clauses.push('level = ?');
      params.push(rawLevel);
    }
    if (
      rawCategory === 'general' ||
      rawCategory === 'auth' ||
      rawCategory === 'dispatch' ||
      rawCategory === 'bridge' ||
      rawCategory === 'admin' ||
      rawCategory === 'cron'
    ) {
      clauses.push('category = ?');
      params.push(rawCategory);
    }

    const whereSql = clauses.length > 0 ? ` WHERE ${clauses.join(' AND ')}` : '';
    params.push(limit);

    const res = await c.env.DB.prepare(
      `SELECT * FROM system_logs${whereSql} ORDER BY created_at DESC LIMIT ?`
    )
      .bind(...params)
      .all<SystemLog>();

    return c.json({ logs: res.results || [] });
  });

  app.delete('/api/admin/logs', async (c: Context<HonoAppEnv>) => {
    const admin = await requireAdmin(c);
    if (admin instanceof Response) return admin;

    const rawDays = c.req.query('days');
    const days = rawDays !== undefined ? Number(rawDays) : NaN;
    if (Number.isFinite(days) && days > 0) {
      const cutoff = new Date(Date.now() - Math.floor(days) * 24 * 60 * 60 * 1000).toISOString();
      await c.env.DB.prepare('DELETE FROM system_logs WHERE created_at < ?').bind(cutoff).run();
      await logToDb(c.env.DB, {
        level: 'info',
        category: 'admin',
        userId: admin.id,
        message: `Admin pruned system logs older than ${Math.floor(days)} day(s)`,
        meta: { cutoff },
      });
      return c.json({ ok: true, prunedOlderThanDays: Math.floor(days) });
    }

    await c.env.DB.prepare('DELETE FROM system_logs').run();
    await logToDb(c.env.DB, {
      level: 'info',
      category: 'admin',
      userId: admin.id,
      message: 'Admin cleared all system logs',
    });
    return c.json({ ok: true, cleared: true });
  });

  app.notFound(async (c: Context<HonoAppEnv>) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: 'Not Found' }, 404);
    }
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text('Not Found', 404);
  });

  return app;
}
