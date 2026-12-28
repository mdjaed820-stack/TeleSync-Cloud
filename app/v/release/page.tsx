import type { Metadata } from 'next';
import ReleaseNotesView from '@/components/releases/ReleaseNotesView';
import { RELEASE_FEED } from '@/src/data/releases';

export const metadata: Metadata = {
  title: `Release Notes — ${RELEASE_FEED.project}`,
  description: `Latest product updates, new features, and improvements for ${RELEASE_FEED.project}.`,
};

export default function ReleaseNotesAliasPage() {
  return <ReleaseNotesView feed={RELEASE_FEED} />;
}
