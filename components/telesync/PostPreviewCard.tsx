'use client';

import { useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import { countSpintaxVariants, expandSpintax } from '@/lib/spintax';
import type { DispatchMode, MediaType, PostButton } from '@/lib/types';

interface PostPreviewCardProps {
  templateText: string;
  spintaxEnabled: boolean;
  mode?: DispatchMode;
  sourceLabel?: string;
  mediaType: MediaType;
  mediaUrl: string;
  buttons: PostButton[];
  scheduleSummary?: string;
}

export default function PostPreviewCard({
  templateText,
  spintaxEnabled,
  mode = 'copy',
  sourceLabel = '@channel',
  mediaType,
  mediaUrl,
  buttons,
  scheduleSummary,
}: PostPreviewCardProps) {
  const [shuffleTick, setShuffleTick] = useState(0);

  const variants = useMemo(() => countSpintaxVariants(templateText), [templateText]);

  const renderedBody = useMemo(() => {
    void shuffleTick;
    const raw = templateText.trim();
    if (!raw) {
      return mode === 'forward'
        ? `Forwarded post from ${sourceLabel}`
        : 'Type your message or caption above to preview how subscribers will see it.';
    }
    return spintaxEnabled ? expandSpintax(raw) : raw;
  }, [templateText, spintaxEnabled, mode, sourceLabel, shuffleTick]);

  const trimmedMediaUrl = mediaUrl.trim();
  const hasSafeMediaUrl =
    trimmedMediaUrl.startsWith('https://') || trimmedMediaUrl.startsWith('http://');

  return (
    <div className="relative overflow-hidden rounded-2xl border border-[#1F2230] bg-[#07080C] p-4 space-y-3">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-indigo-500/70 via-cyan-400/70 to-transparent"
      />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="h-7 w-7 rounded-lg bg-indigo-500/15 border border-indigo-400/25 text-cyan-300 flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white">Preview Post</p>
            <p className="text-[11px] text-slate-400 tabular-nums truncate">
              {spintaxEnabled
                ? `${variants.toLocaleString()} Spintax variation${variants === 1 ? '' : 's'}`
                : 'Spintax disabled'}
              {mediaType !== 'none' ? ` · ${mediaType} caption` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShuffleTick((t) => t + 1)}
          className="px-3 py-1.5 min-h-[34px] rounded-xl border border-[#242838] bg-[#0E0F14] hover:bg-white/5 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5 transition-colors active:scale-[0.97] whitespace-nowrap shrink-0"
        >
          <Shuffle className="w-3.5 h-3.5" />
          Shuffle
        </button>
      </div>

      {/* Dark Telegram-style Message Bubble */}
      <div className="max-w-md bg-[#0E1118] border border-[#242838] rounded-xl overflow-hidden">
        {/* Channel/Forward header */}
        <div className="px-3.5 pt-3 pb-1 flex items-center justify-between gap-2 text-[11px]">
          <span className="font-semibold text-cyan-300 truncate">
            {mode === 'forward' ? `Forwarded from ${sourceLabel}` : 'TeleSync Channel Post'}
          </span>
          <span className="font-mono text-slate-500 tabular-nums shrink-0">Now</span>
        </div>

        {/* Optional Media Preview Area */}
        {mediaType !== 'none' && (
          <div className="px-3.5 pt-2">
            <div className="rounded-lg border border-[#242838] bg-[#07080C] overflow-hidden">
              {mediaType === 'photo' && hasSafeMediaUrl ? (
                <div className="relative h-36 w-full bg-[#121520] flex items-center justify-center overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={trimmedMediaUrl}
                    alt="Post media preview"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                </div>
              ) : (
                <div className="px-3.5 py-4 flex items-center gap-3 text-slate-300">
                  <span className="h-9 w-9 rounded-lg bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                    {mediaType === 'photo' ? (
                      <ImageIcon className="w-4 h-4" />
                    ) : mediaType === 'video' ? (
                      <Film className="w-4 h-4" />
                    ) : (
                      <FileText className="w-4 h-4" />
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white capitalize">
                      {mediaType} attachment
                    </p>
                    <p className="text-[11px] font-mono text-slate-400 truncate">
                      {trimmedMediaUrl || 'Add a media link to attach visual preview'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Message / Caption Body */}
        <div className="px-3.5 py-3 text-sm text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
          {renderedBody}
        </div>

        {/* Inline Buttons Layout */}
        {buttons.length > 0 && (
          <div className="px-3.5 pb-3.5 space-y-1.5">
            {buttons.map((btn, idx) => (
              <div
                key={`${btn.label}-${idx}`}
                className="w-full py-2 px-3 rounded-lg bg-indigo-500/15 border border-indigo-400/30 text-xs font-semibold text-indigo-200 flex items-center justify-center gap-1.5"
              >
                <span className="truncate">{btn.label}</span>
                <ExternalLink className="w-3 h-3 shrink-0 text-cyan-300" />
              </div>
            ))}
          </div>
        )}
      </div>

      {scheduleSummary && (
        <p className="flex items-center gap-1.5 text-[11px] text-slate-400">
          <Clock className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <span>{scheduleSummary}</span>
        </p>
      )}
    </div>
  );
}
