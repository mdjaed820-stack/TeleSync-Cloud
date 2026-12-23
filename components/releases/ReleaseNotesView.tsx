import Link from 'next/link';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Layers,
  PlusCircle,
  Send,
  Sparkles,
  Tag,
  Wrench,
} from 'lucide-react';
import type { ReleaseBadge, ReleaseEntry } from '@/src/data/releases';

interface ReleaseNotesViewProps {
  releases: ReleaseEntry[];
  activeThemeVersion: string;
  focusedRelease?: ReleaseEntry | null;
}

function getBadgeStyle(badge: ReleaseBadge): string {
  if (badge === 'Latest') {
    return 'border-indigo-400/35 bg-indigo-500/15 text-indigo-200';
  }
  if (badge === 'Stable') {
    return 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200';
  }
  return 'border-amber-400/35 bg-amber-500/15 text-amber-200';
}

function ChangeCategoryBlock({
  label,
  items,
  tone,
}: {
  label: string;
  items: string[];
  tone: 'added' | 'improved' | 'fixed';
}) {
  if (!items.length) return null;

  const toneConfig = {
    added: {
      icon: PlusCircle,
      iconClass: 'text-emerald-400',
      headingClass: 'text-emerald-300',
      dotClass: 'bg-emerald-400/80',
    },
    improved: {
      icon: Sparkles,
      iconClass: 'text-cyan-400',
      headingClass: 'text-cyan-300',
      dotClass: 'bg-cyan-400/80',
    },
    fixed: {
      icon: Wrench,
      iconClass: 'text-amber-400',
      headingClass: 'text-amber-300',
      dotClass: 'bg-amber-400/80',
    },
  }[tone];

  const Icon = toneConfig.icon;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <Icon className={`w-4 h-4 shrink-0 ${toneConfig.iconClass}`} />
        <h3 className={`text-xs font-semibold uppercase tracking-wider ${toneConfig.headingClass}`}>
          {label}
        </h3>
      </div>
      <ul className="space-y-2 pl-1">
        {items.map((item, idx) => (
          <li key={`${tone}-${idx}`} className="flex items-start gap-2.5 text-xs sm:text-sm text-zinc-300 leading-relaxed">
            <span className={`mt-2 h-1.5 w-1.5 rounded-full shrink-0 ${toneConfig.dotClass}`} />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReleaseCard({
  release,
  isActiveBuild,
  isDetailView,
}: {
  release: ReleaseEntry;
  isActiveBuild: boolean;
  isDetailView: boolean;
}) {
  return (
    <article
      className={`relative rounded-2xl border p-5 sm:p-7 transition-colors ${
        isActiveBuild
          ? 'bg-[#10121b] border-indigo-400/45 shadow-xl shadow-indigo-950/35'
          : 'bg-[#10121b] border-white/10 hover:border-white/20'
      }`}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r ${
          isActiveBuild
            ? 'from-transparent via-indigo-400/80 to-transparent'
            : 'from-transparent via-white/20 to-transparent'
        }`}
      />

      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b border-white/10">
        <div className="space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            {isDetailView ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/15 font-mono text-xs font-bold text-white">
                <Tag className="w-3.5 h-3.5 text-indigo-300" />
                {release.version}
              </span>
            ) : (
              <Link
                href={`/v/${release.version}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-indigo-500/20 border border-white/15 hover:border-indigo-400/40 font-mono text-xs font-bold text-white transition-colors"
              >
                <Tag className="w-3.5 h-3.5 text-indigo-300" />
                {release.version}
              </Link>
            )}

            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${getBadgeStyle(
                release.badge
              )}`}
            >
              {release.badge}
            </span>

            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-white/10 bg-white/[0.03] text-[11px] font-mono text-zinc-300">
              <Layers className="w-3 h-3 text-cyan-300" />
              Theme v{release.theme_version}
            </span>

            {isActiveBuild && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 text-[11px] font-semibold text-emerald-200">
                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                Active Build
              </span>
            )}
          </div>

          <h2 className="text-lg sm:text-xl font-bold tracking-tight text-white">
            {release.title}
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-3xl">
            {release.summary}
          </p>
        </div>

        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 text-xs font-mono text-zinc-400 tabular-nums">
            <Calendar className="w-3.5 h-3.5 text-zinc-500" />
            {release.date}
          </span>
          {!isDetailView && (
            <Link
              href={`/v/${release.version}`}
              className="text-xs font-semibold text-indigo-300 hover:text-indigo-200 transition-colors whitespace-nowrap"
            >
              View Release →
            </Link>
          )}
        </div>
      </div>

      <div className="pt-5 space-y-5">
        <ChangeCategoryBlock label="Added" items={release.changes.added} tone="added" />
        <ChangeCategoryBlock label="Improved" items={release.changes.improved} tone="improved" />
        <ChangeCategoryBlock label="Fixed" items={release.changes.fixed} tone="fixed" />
      </div>
    </article>
  );
}

export default function ReleaseNotesView({
  releases,
  activeThemeVersion,
  focusedRelease,
}: ReleaseNotesViewProps) {
  const visibleReleases = focusedRelease ? [focusedRelease] : releases;

  return (
    <div className="min-h-screen bg-[#0b0c12] text-zinc-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#0b0c12]/90 backdrop-blur-xl">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-sm font-bold text-white hover:text-indigo-200 transition-colors min-w-0"
            >
              <span className="h-8 w-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </span>
              <span className="truncate">TeleSync Cloud</span>
            </Link>
            <span className="text-zinc-600 hidden sm:inline">/</span>
            <span className="text-xs font-semibold text-zinc-400 hidden sm:inline">
              Release Notes
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#09090b] border border-indigo-400/30 text-[11px] font-mono text-indigo-200">
              <Layers className="w-3.5 h-3.5 text-indigo-400" />
              Build Theme v{activeThemeVersion}
            </span>
            <Link
              href="/"
              className="h-9 px-3.5 rounded-xl border border-white/10 bg-[#0f111a] hover:bg-white/5 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-indigo-400" />
              Dashboard
            </Link>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Hero Header */}
        <section className="space-y-4">
          {focusedRelease && (
            <Link
              href="/v"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-300 hover:text-indigo-200 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All Releases
            </Link>
          )}
          <div className="space-y-2">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {focusedRelease
                ? `Release ${focusedRelease.version} — ${focusedRelease.title}`
                : 'Versioned Release Notes'}
            </h1>
            <p className="text-sm text-zinc-400 max-w-2xl leading-relaxed">
              {focusedRelease
                ? `Detailed changelog and build theme compatibility for TeleSync Cloud ${focusedRelease.version}.`
                : 'Track every TeleSync Cloud release, theme version baseline, and production improvement across builds.'}
            </p>
          </div>

          {/* Version Quick-Nav Pills */}
          {!focusedRelease && releases.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {releases.map((rel) => {
                const isActive = rel.theme_version === activeThemeVersion;
                return (
                  <Link
                    key={rel.version}
                    href={`/v/${rel.version}`}
                    className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-semibold inline-flex items-center gap-2 transition-colors ${
                      isActive
                        ? 'bg-indigo-500/15 border-indigo-400/40 text-indigo-100'
                        : 'bg-[#0b0c12] border-white/10 text-zinc-300 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    <span>{rel.version}</span>
                    <span className="text-[10px] text-zinc-400">Theme v{rel.theme_version}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* Timeline */}
        <section className="relative space-y-6">
          {!focusedRelease && visibleReleases.length > 1 && (
            <div
              aria-hidden="true"
              className="hidden sm:block absolute left-5 top-6 bottom-6 w-px bg-gradient-to-b from-indigo-500/50 via-white/10 to-transparent"
            />
          )}

          {visibleReleases.map((release) => (
            <div
              key={release.version}
              className={!focusedRelease && visibleReleases.length > 1 ? 'sm:pl-12 relative' : ''}
            >
              {!focusedRelease && visibleReleases.length > 1 && (
                <span
                  aria-hidden="true"
                  className={`hidden sm:block absolute left-3.5 top-8 h-3 w-3 rounded-full border-2 ${
                    release.theme_version === activeThemeVersion
                      ? 'bg-indigo-400 border-indigo-200 shadow-md shadow-indigo-500/60'
                      : 'bg-[#0b0c12] border-zinc-500'
                  }`}
                />
              )}
              <ReleaseCard
                release={release}
                isActiveBuild={release.theme_version === activeThemeVersion}
                isDetailView={Boolean(focusedRelease)}
              />
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
