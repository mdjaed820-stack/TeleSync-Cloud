/**
 * TeleSync Cloud — Build-Time Theme Resolver Bridge (`@/src/themes`)
 *
 * Canonical immutable theme baselines live in `themes/<version>/` (starting with `themes/1/`),
 * and the active theme is resolved via `process.env.NEXT_PUBLIC_THEME_VERSION || '1'` in `themes/index.ts`.
 *
 * WORKFLOW RULE: Whenever adding a new theme version (e.g. `themes/2/`) or shipping
 * a major update, append a matching ReleaseEntry to `src/data/releases.ts`.
 */

export * from '@/themes';
export { default } from '@/themes';
