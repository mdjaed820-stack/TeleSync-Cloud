import type { Metadata } from 'next';
import ReleaseNotesView from '@/components/releases/ReleaseNotesView';
import { RELEASES, getActiveThemeVersion } from '@/src/data/releases';

export const metadata: Metadata = {
  title: 'Release Notes — TeleSync Cloud',
  description:
    'Versioned changelog, active theme version baseline, and production updates for TeleSync Cloud.',
};

export default function ReleaseNotesAliasPage() {
  return (
    <ReleaseNotesView
      releases={RELEASES}
      activeThemeVersion={getActiveThemeVersion()}
    />
  );
}
