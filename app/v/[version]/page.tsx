import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ReleaseNotesView from '@/components/releases/ReleaseNotesView';
import {
  RELEASES,
  findReleaseByVersion,
  getActiveThemeVersion,
  getAllReleaseRouteParams,
} from '@/src/data/releases';

export const dynamicParams = false;

export function generateStaticParams(): Array<{ version: string }> {
  return getAllReleaseRouteParams();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ version: string }>;
}): Promise<Metadata> {
  const { version } = await params;
  const release = findReleaseByVersion(version);
  if (!release) {
    return { title: 'Release Not Found — TeleSync Cloud' };
  }
  return {
    title: `${release.version}: ${release.title} — TeleSync Cloud`,
    description: release.summary,
  };
}

export default async function ReleaseVersionDetailPage({
  params,
}: {
  params: Promise<{ version: string }>;
}) {
  const { version } = await params;
  const release = findReleaseByVersion(version);

  if (!release) {
    notFound();
  }

  return (
    <ReleaseNotesView
      releases={RELEASES}
      activeThemeVersion={getActiveThemeVersion()}
      focusedRelease={release}
    />
  );
}
