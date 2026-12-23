/**
 * TeleSync Cloud — Versioned Release Notes Registry
 *
 * WORKFLOW RULE FOR FUTURE RELEASES & THEMES:
 * Whenever shipping a new major/minor update or introducing a new build-time theme
 * (e.g. `themes/2/`, `themes/3/`), add a new structured `ReleaseEntry` to `RELEASES`
 * below so `/v`, `/v/release`, and `/v/[version]` stay automatically in sync.
 */

export type ReleaseBadge = 'Stable' | 'Legacy / Open-Source' | 'Latest';

export interface ReleaseChanges {
  added: string[];
  improved: string[];
  fixed: string[];
}

export interface ReleaseEntry {
  version: string;
  date: string;
  theme_version: string;
  badge: ReleaseBadge;
  title: string;
  summary: string;
  changes: ReleaseChanges;
}

export const RELEASES: ReleaseEntry[] = [
  {
    version: 'v1.0.0',
    date: '2026-12-23',
    theme_version: '1',
    badge: 'Latest',
    title: 'Obsidian Cloud Foundation & Live Web Telegram Access',
    summary:
      'Initial production release of TeleSync Cloud featuring the Dark Obsidian & Indigo dashboard (Theme v1), unified Cloudflare Workers + D1 scheduling, stateless Python MTProto bridge, TakaPulse billing, and Live Web Telegram Inbox.',
    changes: {
      added: [
        'Multi-Version Theme Architecture (`themes/1/`) with build-time `NEXT_PUBLIC_THEME_VERSION` selection.',
        'Live Inbox / Web Access tab to browse live Telegram groups, channels, recent messages, and send instant verified posts directly from the dashboard.',
        'Live Groups & Chat Folders sync with 1-click Telegram folder import and custom group folder builder.',
        'Dynamic TakaPulse Payment Gateway Settings in Admin Panel with encrypted Brand Key storage and verified webhook activation.',
        'Single shared 1-minute Cloudflare Cron Trigger with indexed D1 `schedules` slots for custom per-user intervals and exact daily posting times.',
        'Centralized Cloudflare D1 `system_logs` audit trail with automatic secret redaction and Admin Logs viewer.',
      ],
      improved: [
        'Backend-only MTProto bridge protection: hides bridge source code and credentials from the frontend while exposing clean Connected/Offline status and latency.',
        'Interactive 15-second timeout window for Phone + OTP verification, Live Folder sync, and Live Inbox requests to handle serverless cold starts cleanly.',
        'Live delivery logs now display verified Telegram message IDs (`Msg #...`) alongside target chat IDs.',
      ],
      fixed: [
        'Removed silent mock/dry-run delivery fallbacks so posts are only logged as Live / Delivered after receiving a real HTTP 200 OK and `telegram_message_id`.',
        'Unified AES-256-GCM session key derivation (`SESSION_ENCRYPTION_KEY || ENCRYPTION_KEY || MASTER_BRIDGE_SECRET || JWT_SECRET`) with key-version tagging and zero ephemeral key fallback.',
        'Hardened GitHub Actions provisioning to preserve existing Worker encryption and session secrets across re-deployments.',
      ],
    },
  },
];

export function getActiveThemeVersion(): string {
  const raw = (process.env.NEXT_PUBLIC_THEME_VERSION || '1').trim();
  return raw || '1';
}

export function normalizeVersionSlug(raw: string): string {
  const clean = decodeURIComponent(raw || '').trim().toLowerCase();
  if (!clean) return '';
  return clean.startsWith('v') ? clean : `v${clean}`;
}

export function findReleaseByVersion(versionParam: string): ReleaseEntry | undefined {
  const target = normalizeVersionSlug(versionParam);
  if (!target) return undefined;
  return RELEASES.find((entry) => normalizeVersionSlug(entry.version) === target);
}

export function getAllReleaseRouteParams(): Array<{ version: string }> {
  const seen = new Set<string>();
  const params: Array<{ version: string }> = [];
  for (const entry of RELEASES) {
    const withV = entry.version.startsWith('v') ? entry.version : `v${entry.version}`;
    const withoutV = withV.replace(/^v/i, '');
    for (const candidate of [withV, withoutV]) {
      if (candidate && !seen.has(candidate)) {
        seen.add(candidate);
        params.push({ version: candidate });
      }
    }
  }
  return params;
}
