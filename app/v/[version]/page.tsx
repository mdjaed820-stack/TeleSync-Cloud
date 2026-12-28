import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import ReleaseNotesView from '@/components/releases/ReleaseNotesView';
import {
  RELEASE_FEED,
  findReleaseByVersion,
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
    return { title: `Release Not Found — ${RELEASE_FEED.project}` };
  }
  return {
    title: `${release.version}: ${release.title} — ${RELEASE_FEED.project}`,
    description:
      release.highlights[0] ||
      `Release highlights for ${RELEASE_FEED.project} ${release.version}.`,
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

  return <ReleaseNotesView feed={RELEASE_FEED} focusedRelease={release} />;
}
