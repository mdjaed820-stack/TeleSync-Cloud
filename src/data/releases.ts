import releasesFeedJson from './releases.json';

export type ReleaseBadge = 'LATEST' | 'STABLE' | 'MAJOR' | 'BETA';

export interface ReleaseEntry {
  version: string;
  date: string;
  title: string;
  badge: ReleaseBadge;
  highlights: string[];
}

export interface ReleaseFeed {
  project: string;
  latest_version: string;
  updated_at: string;
  releases: ReleaseEntry[];
}

export const RELEASE_FEED: ReleaseFeed = releasesFeedJson as ReleaseFeed;
export const RELEASES: ReleaseEntry[] = RELEASE_FEED.releases;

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
