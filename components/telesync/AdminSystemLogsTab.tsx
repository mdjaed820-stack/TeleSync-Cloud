'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Info,
  Loader2,
  RefreshCw,
  ScrollText,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { SystemLog, SystemLogCategory, SystemLogLevel } from '@/lib/types';
import { ObsidianCard, ScrollReveal, formatRelativeTime } from './ObsidianMotion';

interface AdminSystemLogsTabProps {
  token: string;
}

const LEVEL_STYLES: Record<
  SystemLogLevel,
  { badge: string; icon: typeof Info; label: string }
> = {
  info: {
    badge: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-300',
    icon: Info,
    label: 'INFO',
  },
  warn: {
    badge: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
    icon: AlertTriangle,
    label: 'WARN',
  },
  error: {
    badge: 'border-rose-500/25 bg-rose-500/10 text-rose-300',
    icon: XCircle,
    label: 'ERROR',
  },
};

function formatMetaJson(raw: string | null): string {
  if (!raw) return '';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export default function AdminSystemLogsTab({ token }: AdminSystemLogsTabProps) {
  const [logs, setLogs] = useState<SystemLog[]>([]);
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (levelFilter !== 'all') params.set('level', levelFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);
      const res = await apiRequest<{ logs: SystemLog[] }>(
        `/api/admin/logs?${params.toString()}`,
        token
      );
      setLogs(res.logs || []);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load system logs.',
      });
    } finally {
      setLoading(false);
    }
  }, [token, levelFilter, categoryFilter]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadLogs();
    });
    return () => {
      active = false;
    };
  }, [loadLogs]);

  async function handleClearLogs() {
    setClearing(true);
    setFeedback(null);
    try {
      await apiRequest('/api/admin/logs', token, { method: 'DELETE' });
      setExpandedId(null);
      setFeedback({ type: 'ok', text: 'System logs cleared.' });
      await loadLogs();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to clear system logs.',
      });
    } finally {
      setClearing(false);
    }
  }

  return (
    <ScrollReveal>
      <ObsidianCard accent="indigo" className="overflow-hidden">
        {/* Header & Filters */}
        <div className="p-5 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="h-10 w-10 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
              <ScrollText className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-semibold text-white">System Logs</h3>
              <p className="text-xs text-zinc-400 mt-0.5">
                Structured events for Bridge calls, dispatch cycles, cron jobs, and admin actions
                with secrets redacted.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter logs by level"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
              className="h-10 px-3 text-xs font-medium bg-[#0b0c12] border border-white/10 text-zinc-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
            >
              <option value="all">All Levels</option>
              <option value="info">INFO</option>
              <option value="warn">WARN</option>
              <option value="error">ERROR</option>
            </select>

            <select
              aria-label="Filter logs by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-10 px-3 text-xs font-medium bg-[#0b0c12] border border-white/10 text-zinc-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
            >
              <option value="all">All Categories</option>
              {(
                ['bridge', 'dispatch', 'cron', 'admin', 'auth', 'general'] as SystemLogCategory[]
              ).map((cat) => (
                <option key={cat} value={cat}>
                  {cat.charAt(0).toUpperCase() + cat.slice(1)}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadLogs()}
              disabled={loading}
              className="h-10 px-3.5 rounded-xl border border-white/10 bg-[#0b0c12] hover:bg-white/[0.06] text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-indigo-400 ${loading ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={handleClearLogs}
              disabled={clearing || logs.length === 0}
              className="h-10 px-3.5 rounded-xl border border-rose-500/25 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-xs font-semibold text-rose-300 inline-flex items-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
            >
              {clearing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5" />
              )}
              {clearing ? 'Clearing…' : 'Clear Logs'}
            </button>
          </div>
        </div>

        {feedback && (
          <div
            role="status"
            className={`mx-5 mt-4 p-3 rounded-xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
              feedback.type === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/25 text-rose-300'
            }`}
          >
            <span>{feedback.text}</span>
            {feedback.type === 'err' && (
              <button
                type="button"
                onClick={() => {
                  setFeedback(null);
                  void loadLogs();
                }}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1 shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                Retry
              </button>
            )}
          </div>
        )}

        {/* Log Rows */}
        {loading && logs.length === 0 ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-12 rounded-xl bg-white/[0.03] border border-white/10 animate-pulse"
              />
            ))}
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <p className="text-sm font-semibold text-white">No system logs yet</p>
            <p className="text-xs text-zinc-400">
              Bridge requests, cron runs, and admin changes will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {logs.map((log) => {
              const lvl = LEVEL_STYLES[log.level] || LEVEL_STYLES.info;
              const LevelIcon = lvl.icon;
              const hasMeta = Boolean(log.meta_json);
              const isExpanded = expandedId === log.id;

              return (
                <div key={log.id} className="hover:bg-white/[0.025] transition-colors">
                  <button
                    type="button"
                    disabled={!hasMeta}
                    onClick={() => hasMeta && setExpandedId(isExpanded ? null : log.id)}
                    className={`w-full px-5 py-3.5 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      hasMeta ? 'cursor-pointer' : 'cursor-default'
                    }`}
                  >
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                      {hasMeta ? (
                        isExpanded ? (
                          <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5 sm:mt-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-zinc-500 shrink-0 mt-0.5 sm:mt-0" />
                        )
                      ) : (
                        <span className="w-4 shrink-0" />
                      )}

                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide shrink-0 ${lvl.badge}`}
                      >
                        <LevelIcon className="w-3 h-3" />
                        {lvl.label}
                      </span>

                      <span className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-300 shrink-0">
                        {log.category}
                      </span>

                      <span className="text-xs text-zinc-100 font-medium break-words min-w-0">
                        {log.message}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0 font-mono text-[11px] text-zinc-400 tabular-nums">
                      <span>{formatRelativeTime(log.created_at)}</span>
                      <span className="text-zinc-600">·</span>
                      <span className="text-zinc-500">
                        {new Date(log.created_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                  </button>

                  {hasMeta && isExpanded && (
                    <div className="px-5 pb-4 pl-11">
                      <pre className="p-3.5 rounded-xl bg-[#09090b] border border-white/10 text-[11px] font-mono text-zinc-300 overflow-x-auto leading-relaxed">
                        <code>{formatMetaJson(log.meta_json)}</code>
                      </pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </ObsidianCard>
    </ScrollReveal>
  );
}
