import type { ThemeDefinition } from './types';
import { themeV1 } from './1';

export type {
  TeleSyncShellProps,
  ThemeDefinition,
  ThemeLayoutProps,
  ThemeVersion,
} from './types';

// WORKFLOW RULE: Whenever adding a new theme version (e.g. `themes/2/`) or shipping
// a major release, append a matching ReleaseEntry to `src/data/releases.ts` so `/v`,
// `/v/release`, and `/v/[version]` always reflect the new release and theme version.
const THEME_REGISTRY: Record<string, ThemeDefinition> = {
  '1': themeV1,
};

const rawThemeVersion = (process.env.NEXT_PUBLIC_THEME_VERSION || '1').trim();

export const ACTIVE_THEME_VERSION: string =
  rawThemeVersion && THEME_REGISTRY[rawThemeVersion] ? rawThemeVersion : '1';

export const AVAILABLE_THEME_VERSIONS: string[] = Object.keys(THEME_REGISTRY);

export function getTheme(version?: string): ThemeDefinition {
  const normalized = (version || ACTIVE_THEME_VERSION || '1').trim();
  return THEME_REGISTRY[normalized] ?? themeV1;
}

export const ACTIVE_THEME: ThemeDefinition = getTheme(ACTIVE_THEME_VERSION);

export const ThemeLayout = ACTIVE_THEME.ThemeLayout;
export const TeleSyncShell = ACTIVE_THEME.TeleSyncShell;
export const ThemeComponents = ACTIVE_THEME.components;

export {
  RELEASE_FEED,
  RELEASES,
  findReleaseByVersion,
  getActiveThemeVersion,
  getAllReleaseRouteParams,
  type ReleaseBadge,
  type ReleaseEntry,
  type ReleaseFeed,
} from '@/src/data/releases';

export default ACTIVE_THEME;
