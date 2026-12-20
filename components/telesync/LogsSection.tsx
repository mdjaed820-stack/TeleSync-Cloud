'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import type { PostLog } from '@/lib/types';
import { ObsidianCard, ScrollReveal, formatRelativeTime } from './ObsidianMotion';

interface LogsSectionProps {
  logs: PostLog[];
  refreshing: boolean;
  onRefresh: () => Promise<void>;
}

type LogFilter = 'all' | 'sent' | 'skipped' | 'flood_wait' | 'failed';

export default function LogsSection({ logs, refreshing, onRefresh }: LogsSectionProps) {
  const [filter, setFilter] = useState<LogFilter>('all');
  const [search, setSearch] = useState('');

  const filteredLogs = logs.filter((log) => {
    if (filter !== 'all' && log.status !== filter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      (log.task_name || '').toLowerCase().includes(q) ||
      log.target_title.toLowerCase().includes(q) ||
      log.target_chat_id.toLowerCase().includes(q) ||
      log.rendered_preview.toLowerCase().includes(q) ||
      (log.error_message || '').toLowerCase().includes(q)
    );
  });

  function renderStatus(status: PostLog['status']) {
    if (status === 'sent') {
      return (
        <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
          <CheckCircle2 className="w-3.5 h-3.5" />
          Delivered
        </span>
      );
    }
    if (status === 'skipped') {
      return (
        <span className="inline-flex items-center gap-1.5 font-semibold text-cyan-300">
          <Clock className="w-3.5 h-3.5" />
          Quiet Hours
        </span>
      );
    }
    if (status === 'flood_wait') {
      return (
        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5" />
          Slow Mode
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 font-semibold text-rose-300">
        <XCircle className="w-3.5 h-3.5" />
        Failed
      </span>
    );
  }

  return (
    <div className="space-y-5">
      {/* Controls Bar */}
      <ObsidianCard
        accent="cyan"
        className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
      >
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#07080C] border border-[#1F2230] rounded-xl">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'sent', label: 'Delivered' },
              { id: 'skipped', label: 'Quiet Hours' },
              { id: 'flood_wait', label: 'Slow Mode' },
              { id: 'failed', label: 'Failed' },
            ] as const
          ).map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`relative px-3 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="logs-filter-tab"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-indigo-600/90 border border-indigo-400/40"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <div className="relative flex-1 md:w-64">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search group, task, or text..."
              aria-label="Search delivery logs"
              className="w-full h-10 pl-9 pr-3 text-xs bg-[#07080C] border border-[#242838] text-white placeholder:text-slate-500 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="button"
            onClick={() => onRefresh()}
            disabled={refreshing}
            className="h-10 px-3.5 rounded-xl border border-[#242838] bg-[#07080C] hover:bg-white/5 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 active:scale-[0.98] shrink-0 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </ObsidianCard>

      {/* Results */}
      <ScrollReveal>
        <ObsidianCard accent="indigo" className="overflow-hidden">
          {filteredLogs.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-white">No matching delivery logs</p>
              <p className="text-xs text-slate-400">
                Run any scheduled task or adjust your status filter to inspect recent posts.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#1F2230] bg-[#090A0F] text-[11px] font-semibold text-slate-400">
                      <th className="py-3 px-4">Time</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Task & Target</th>
                      <th className="py-3 px-4">Message Preview</th>
                      <th className="py-3 px-4 text-right">Delay / Speed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1F2230] text-xs">
                    {filteredLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-white/[0.025] transition-colors">
                        <td className="py-3.5 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          <span className="text-slate-200">{formatRelativeTime(log.created_at)}</span>
                          <span className="block text-[10px] text-slate-500">
                            {new Date(log.created_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">{renderStatus(log.status)}</td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-white">{log.task_name}</p>
                          <p className="text-slate-400 font-mono text-[11px]">
                            {log.target_title} ·{' '}
                            {log.dispatch_mode === 'forward' ? 'Forward' : 'Copy'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 max-w-sm">
                          <p className="text-slate-300 truncate">
                            {log.rendered_preview || 'Scheduled message'}
                          </p>
                          {log.error_message && (
                            <p className="text-rose-300 text-[11px] truncate mt-0.5">
                              {log.error_message}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          +{log.anti_ban_delay_sec}s · {log.duration_ms}ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Card Rows */}
              <div className="md:hidden divide-y divide-[#1F2230]">
                {filteredLogs.map((log) => (
                  <div key={log.id} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      {renderStatus(log.status)}
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {formatRelativeTime(log.created_at)} · +{log.anti_ban_delay_sec}s
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-white">
                      {log.task_name} → {log.target_title}
                    </p>
                    <p className="text-xs text-slate-400 line-clamp-2">{log.rendered_preview}</p>
                    {log.error_message && (
                      <p className="text-xs text-rose-300">{log.error_message}</p>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </ObsidianCard>
      </ScrollReveal>
    </div>
  );
}
