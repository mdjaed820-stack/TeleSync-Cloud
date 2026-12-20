/**
 * Spintax parser, Quiet Hours window evaluator, Anti-Ban jitter calculator,
 * and URL/Token validators compatible with both Edge runtimes and browsers.
 */

import type { WeekdayKey } from './types';

const MAX_SPINTAX_PASSES = 64;
const BOT_TOKEN_PATTERN = /^\d{6,15}:[A-Za-z0-9_-]{20,80}$/;

export const ALL_WEEKDAYS: WeekdayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

export const WEEKDAY_LABELS: Record<WeekdayKey, string> = {
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
  sun: 'Sun',
};

export const TIMEZONE_OPTIONS: Array<{ value: string; label: string; shortTag: string }> = [
  { value: 'Asia/Dhaka', label: 'Dhaka (BST, UTC+6)', shortTag: 'BST' },
  { value: 'Asia/Kolkata', label: 'Kolkata (IST, UTC+5:30)', shortTag: 'IST' },
  { value: 'Asia/Dubai', label: 'Dubai (GST, UTC+4)', shortTag: 'GST' },
  { value: 'Asia/Singapore', label: 'Singapore (SGT, UTC+8)', shortTag: 'SGT' },
  { value: 'Europe/London', label: 'London (GMT/BST)', shortTag: 'LON' },
  { value: 'America/New_York', label: 'New York (EST/EDT)', shortTag: 'ET' },
  { value: 'UTC', label: 'UTC (Coordinated)', shortTag: 'UTC' },
];

export function getShortTimezoneTag(timezone?: string): string {
  const match = TIMEZONE_OPTIONS.find((t) => t.value === timezone);
  return match?.shortTag ?? 'BST';
}

export function formatTime12h(hhmm?: string): string {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return '09:00 AM';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour12).padStart(2, '0')}:${mStr} ${suffix}`;
}

function parseMinutesOfDay(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Math.max(0, Math.min(23, Number(hStr) || 0));
  const m = Math.max(0, Math.min(59, Number(mStr) || 0));
  return h * 60 + m;
}

export function evaluateQuietHoursWindow(config: {
  enabled: boolean;
  startTime: string;
  endTime: string;
  timezone: string;
  activeDays: WeekdayKey[];
  now?: Date;
}): { allowed: boolean; reason: string } {
  if (!config.enabled) {
    return { allowed: true, reason: '' };
  }

  const now = config.now ?? new Date();
  let weekdayShort = 'mon';
  let currentMinutes = 0;

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: config.timezone || 'Asia/Dhaka',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(now);
    const wd = parts.find((p) => p.type === 'weekday')?.value?.toLowerCase().slice(0, 3) || 'mon';
    const hr = Number(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const min = Number(parts.find((p) => p.type === 'minute')?.value ?? 0);
    weekdayShort = wd;
    currentMinutes = (hr % 24) * 60 + min;
  } catch {
    const utcDayMap: WeekdayKey[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    weekdayShort = utcDayMap[now.getUTCDay()];
    currentMinutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  }

  const days = config.activeDays.length > 0 ? config.activeDays : ALL_WEEKDAYS;
  if (!days.includes(weekdayShort as WeekdayKey)) {
    return {
      allowed: false,
      reason: `Quiet Hours: paused on ${weekdayShort.charAt(0).toUpperCase() + weekdayShort.slice(1)}`,
    };
  }

  const startMin = parseMinutesOfDay(config.startTime || '09:00');
  const endMin = parseMinutesOfDay(config.endTime || '23:30');
  const tzTag = getShortTimezoneTag(config.timezone);

  const within =
    startMin <= endMin
      ? currentMinutes >= startMin && currentMinutes <= endMin
      : currentMinutes >= startMin || currentMinutes <= endMin;

  if (!within) {
    return {
      allowed: false,
      reason: `Quiet Hours active (window ${formatTime12h(config.startTime)} – ${formatTime12h(config.endTime)} ${tzTag})`,
    };
  }

  return { allowed: true, reason: '' };
}

function pickRandomIndex(length: number): number {
  if (length <= 1) return 0;
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] % length;
}

/**
 * Recursively resolves innermost Spintax blocks like "{Hi|Hello|{Hey|Yo}}".
 */
export function expandSpintax(template: string): string {
  if (!template || !template.includes('{')) return template;
  let result = template;
  const innermostRegex = /\{([^{}]+)\}/g;

  for (let pass = 0; pass < MAX_SPINTAX_PASSES; pass += 1) {
    let replaced = false;
    result = result.replace(innermostRegex, (_match, group: string) => {
      replaced = true;
      const options = group.split('|');
      return options[pickRandomIndex(options.length)] ?? '';
    });
    if (!replaced) break;
  }

  return result;
}

export function countSpintaxVariants(template: string): number {
  if (!template || !template.includes('{')) return 1;
  let total = 1;
  const innermostRegex = /\{([^{}]+)\}/g;
  let working = template;

  for (let pass = 0; pass < 12; pass += 1) {
    let found = false;
    working = working.replace(innermostRegex, (_m, group: string) => {
      found = true;
      const choices = Math.max(1, group.split('|').length);
      total = Math.min(999_999, total * choices);
      return 'X';
    });
    if (!found) break;
  }

  return total;
}

export function computeAntiBanDelaySec(minSec: number, maxSec: number): number {
  const safeMin = Math.max(0, Math.min(300, Math.floor(minSec)));
  const safeMax = Math.max(safeMin, Math.min(300, Math.floor(maxSec)));
  if (safeMin === safeMax) return safeMin;
  return safeMin + pickRandomIndex(safeMax - safeMin + 1);
}

export function validateTelegramBotToken(token: string): boolean {
  return BOT_TOKEN_PATTERN.test(token.trim());
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '169.254.169.254' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }

  return false;
}

/**
 * Validates external webhook/bridge URLs to prevent SSRF against loopback,
 * private RFC1918 networks, or cloud metadata IPs.
 */
export function validateExternalServiceUrl(
  rawUrl: string
): { ok: true; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: true, normalizedUrl: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Must be a valid URL starting with https://' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only https:// (or http://) URLs are supported' };
  }

  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return {
      ok: false,
      error: 'Private, loopback, and cloud metadata addresses are blocked for security',
    };
  }

  return { ok: true, normalizedUrl: parsed.toString().replace(/\/+$/, '') };
}

export function sanitizeHttpUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function formatIntervalLabel(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes % 60 === 0) {
    const hrs = minutes / 60;
    return hrs === 24 ? '24h' : `${hrs}h`;
  }
  return `${minutes}m`;
}
