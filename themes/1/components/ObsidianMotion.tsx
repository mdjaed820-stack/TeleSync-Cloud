'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowUp,
  ClipboardCopy,
  CreditCard,
  FileText,
  KeyRound,
  LayoutDashboard,
  MessageSquare,
  Plus,
  Repeat,
  ScrollText,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { AutopostTask, PostLog, PostTemplate, TgAccountPublic } from '@/lib/types';

export type ObsidianAccent = 'indigo' | 'cyan' | 'emerald' | 'violet' | 'amber' | 'rose';
export type PulseVariant = 'active' | 'quiet' | 'paused' | 'warning' | 'danger';
export type CommandNavTarget =
  | 'overview'
  | 'accounts'
  | 'inbox'
  | 'tasks'
  | 'templates'
  | 'logs'
  | 'billing'
  | 'admin';

const ACCENT_LINE: Record<ObsidianAccent, string> = {
  indigo: 'from-transparent via-indigo-400/75 to-transparent',
  cyan: 'from-transparent via-indigo-300/70 to-transparent',
  emerald: 'from-transparent via-emerald-400/75 to-transparent',
  violet: 'from-transparent via-violet-400/75 to-transparent',
  amber: 'from-transparent via-amber-400/75 to-transparent',
  rose: 'from-transparent via-rose-400/75 to-transparent',
};

interface ObsidianCardProps {
  id?: string;
  accent?: ObsidianAccent;
  hoverable?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function ObsidianCard({
  id,
  accent = 'indigo',
  hoverable = false,
  className = '',
  children,
}: ObsidianCardProps) {
  return (
    <div
      id={id}
      className={`relative rounded-2xl bg-white/[0.03] border border-white/10 sm:backdrop-blur-sm shadow-xl shadow-black/30 ${
        hoverable
          ? 'transition-[transform,border-color,background-color] duration-150 ease-out sm:hover:-translate-y-0.5 hover:bg-white/[0.05] hover:border-indigo-400/30'
          : ''
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r ${ACCENT_LINE[accent]}`}
      />
      {children}
    </div>
  );
}

interface ScrollRevealProps {
  delayMs?: number;
  className?: string;
  children: React.ReactNode;
}

export function ScrollReveal({ delayMs = 0, className = '', children }: ScrollRevealProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(
    () => typeof window === 'undefined' || typeof IntersectionObserver === 'undefined'
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.05, rootMargin: '40px 0px' }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: `${Math.min(delayMs, 80)}ms` } : undefined}
      className={`transition-[opacity,transform] duration-150 ease-out will-change-transform ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5'
      } ${className}`}
    >
      {children}
    </div>
  );
}

const PULSE_STYLES: Record<
  PulseVariant,
  { dot: string; ring: string; text: string; pill: string; animate: boolean }
> = {
  active: {
    dot: 'bg-emerald-400',
    ring: 'bg-emerald-400/50',
    text: 'text-emerald-300',
    pill: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300',
    animate: true,
  },
  quiet: {
    dot: 'bg-indigo-400',
    ring: 'bg-indigo-400/50',
    text: 'text-indigo-300',
    pill: 'bg-indigo-500/10 border-indigo-500/25 text-indigo-300',
    animate: false,
  },
  warning: {
    dot: 'bg-amber-400',
    ring: 'bg-amber-400/50',
    text: 'text-amber-300',
    pill: 'bg-amber-500/10 border-amber-500/25 text-amber-300',
    animate: true,
  },
  danger: {
    dot: 'bg-rose-400',
    ring: 'bg-rose-400/50',
    text: 'text-rose-300',
    pill: 'bg-rose-500/10 border-rose-500/25 text-rose-300',
    animate: false,
  },
  paused: {
    dot: 'bg-zinc-400',
    ring: 'bg-zinc-400/40',
    text: 'text-zinc-300',
    pill: 'bg-white/[0.04] border-white/10 text-zinc-300',
    animate: false,
  },
};

interface StatusPulseDotProps {
  variant?: PulseVariant;
  label?: string;
  className?: string;
}

export function StatusPulseDot({
  variant = 'active',
  label,
  className = '',
}: StatusPulseDotProps) {
  const style = PULSE_STYLES[variant];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight whitespace-nowrap ${style.pill} ${className}`}
    >
      <span className="relative flex h-1.5 w-1.5 shrink-0">
        {style.animate && (
          <span
            className={`absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping ${style.ring}`}
          />
        )}
        <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${style.dot}`} />
      </span>
      {label && <span className={`whitespace-nowrap ${style.text}`}>{label}</span>}
    </span>
  );
}

interface ObsidianSkeletonProps {
  rows?: number;
  className?: string;
}

export function ObsidianSkeleton({ rows = 3, className = '' }: ObsidianSkeletonProps) {
  return (
    <div className={`space-y-4 ${className}`} aria-busy="true" aria-label="Loading workspace">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, idx) => (
          <div
            key={`kpi-${idx}`}
            className="rounded-2xl bg-white/[0.03] border border-white/10 p-5 space-y-3 animate-pulse"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 rounded bg-white/[0.08]" />
              <div className="h-8 w-8 rounded-lg bg-white/[0.06]" />
            </div>
            <div className="h-7 w-16 rounded bg-white/[0.1]" />
            <div className="h-2.5 w-32 rounded bg-white/[0.05]" />
          </div>
        ))}
      </div>
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-white/[0.03] border border-white/10 p-5 space-y-3 animate-pulse"
        >
          <div className="h-3.5 w-1/3 rounded bg-white/[0.09]" />
          <div className="h-3 w-2/3 rounded bg-white/[0.06]" />
          <div className="h-3 w-1/2 rounded bg-white/[0.05]" />
        </div>
      ))}
    </div>
  );
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  const ts = date.getTime();
  if (!Number.isFinite(ts)) return iso;

  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 0) {
    const absSec = Math.abs(diffSec);
    if (absSec < 60) return `in ${absSec}s`;
    if (absSec < 3600) return `in ${Math.round(absSec / 60)}m`;
    if (absSec < 86400) return `in ${Math.round(absSec / 3600)}h`;
    return `in ${Math.round(absSec / 86400)}d`;
  }
  if (diffSec < 15) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

interface LiveActivityTickerProps {
  logs: PostLog[];
  onOpenLogs: () => void;
}

export function LiveActivityTicker({ logs, onOpenLogs }: LiveActivityTickerProps) {
  const latest = logs[0];
  return (
    <ObsidianCard accent="indigo" className="px-4 py-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <span className="h-8 w-8 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            {latest ? (
              <p className="text-xs text-zinc-200 truncate">
                <span className="font-semibold text-white">{latest.target_title}</span>
                <span className="mx-1.5 text-zinc-500">·</span>
                <span
                  className={
                    latest.status === 'sent'
                      ? 'text-emerald-300 font-semibold'
                      : latest.status === 'failed'
                        ? 'text-rose-300 font-semibold'
                        : 'text-amber-300 font-semibold'
                  }
                >
                  {latest.status === 'sent'
                    ? 'Delivered'
                    : latest.status === 'flood_wait'
                      ? 'Pending Cooldown'
                      : latest.status === 'skipped'
                        ? 'Quiet Hours'
                        : 'Failed'}
                </span>
                <span className="mx-1.5 text-zinc-500">·</span>
                <span className="text-zinc-400 font-mono text-[11px] tabular-nums">
                  {formatRelativeTime(latest.created_at)}
                </span>
              </p>
            ) : (
              <p className="text-xs text-zinc-400 truncate">
                Live activity feed ready — your latest automated deliveries will appear here.
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenLogs}
          className="text-xs font-semibold text-indigo-300 hover:text-indigo-200 whitespace-nowrap self-start sm:self-auto transition-colors"
        >
          Open Live Logs →
        </button>
      </div>
    </ObsidianCard>
  );
}

interface QuickCommandBarProps {
  open: boolean;
  onClose: () => void;
  tasks: AutopostTask[];
  templates: PostTemplate[];
  accounts: TgAccountPublic[];
  isAdmin?: boolean;
  onNavigate: (id: CommandNavTarget) => void;
  onNewTask: () => void;
  onCopySummary: () => void;
}

export function QuickCommandBar({
  open,
  onClose,
  tasks,
  templates,
  accounts,
  isAdmin = false,
  onNavigate,
  onNewTask,
  onCopySummary,
}: QuickCommandBarProps) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleClose = useCallback(() => {
    setQuery('');
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, handleClose]);

  const commands = useMemo(() => {
    const q = query.trim().toLowerCase();
    const baseItems: Array<{
      id: string;
      group: string;
      label: string;
      meta: string;
      icon: typeof LayoutDashboard;
      run: () => void;
    }> = [
      {
        id: 'act-new-task',
        group: 'Quick Actions',
        label: 'Create New Auto-Post Task',
        meta: 'Schedule & Spintax',
        icon: Plus,
        run: () => {
          onNewTask();
          handleClose();
        },
      },
      {
        id: 'act-copy-summary',
        group: 'Quick Actions',
        label: 'Copy Workspace Status Summary',
        meta: 'Clipboard',
        icon: ClipboardCopy,
        run: () => {
          onCopySummary();
          handleClose();
        },
      },
      {
        id: 'nav-overview',
        group: 'Navigation',
        label: 'Overview',
        meta: 'Dashboard home',
        icon: LayoutDashboard,
        run: () => {
          onNavigate('overview');
          handleClose();
        },
      },
      {
        id: 'nav-accounts',
        group: 'Navigation',
        label: 'Accounts',
        meta: `${accounts.length} connected`,
        icon: KeyRound,
        run: () => {
          onNavigate('accounts');
          handleClose();
        },
      },
      {
        id: 'nav-inbox',
        group: 'Navigation',
        label: 'Live Inbox / Web Access',
        meta: 'Live chats & sender',
        icon: MessageSquare,
        run: () => {
          onNavigate('inbox');
          handleClose();
        },
      },
      {
        id: 'nav-tasks',
        group: 'Navigation',
        label: 'Auto-Post Tasks',
        meta: `${tasks.length} total`,
        icon: Repeat,
        run: () => {
          onNavigate('tasks');
          handleClose();
        },
      },
      {
        id: 'nav-templates',
        group: 'Navigation',
        label: 'Templates',
        meta: `${templates.length} saved`,
        icon: FileText,
        run: () => {
          onNavigate('templates');
          handleClose();
        },
      },
      {
        id: 'nav-logs',
        group: 'Navigation',
        label: 'Live Logs',
        meta: 'Delivery history',
        icon: ScrollText,
        run: () => {
          onNavigate('logs');
          handleClose();
        },
      },
      {
        id: 'nav-billing',
        group: 'Navigation',
        label: 'Billing / Plans',
        meta: 'TakaPulse upgrades',
        icon: CreditCard,
        run: () => {
          onNavigate('billing');
          handleClose();
        },
      },
      ...(isAdmin
        ? [
            {
              id: 'nav-admin',
              group: 'Navigation',
              label: 'Admin Panel',
              meta: 'Settings & health',
              icon: ShieldCheck,
              run: () => {
                onNavigate('admin');
                handleClose();
              },
            },
          ]
        : []),
    ];

    for (const task of tasks.slice(0, 6)) {
      baseItems.push({
        id: `task-${task.id}`,
        group: 'Tasks',
        label: task.name,
        meta: `${task.status} · ${task.groups.length} group(s)`,
        icon: Repeat,
        run: () => {
          onNavigate('tasks');
          handleClose();
        },
      });
    }

    for (const tpl of templates.slice(0, 4)) {
      baseItems.push({
        id: `tpl-${tpl.id}`,
        group: 'Templates',
        label: tpl.name,
        meta: tpl.category,
        icon: FileText,
        run: () => {
          onNavigate('templates');
          handleClose();
        },
      });
    }

    if (!q) return baseItems;
    return baseItems.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.meta.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q)
    );
  }, [query, tasks, templates, accounts.length, isAdmin, onNavigate, onNewTask, onCopySummary, handleClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]"
          role="dialog"
          aria-modal="true"
          aria-label="Quick Command Bar"
        >
          <motion.button
            type="button"
            aria-label="Close command bar"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={handleClose}
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
          />

          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 w-full max-w-lg rounded-2xl bg-[#0f111a]/95 border border-white/10 backdrop-blur-xl shadow-2xl shadow-black/70 overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 h-13 border-b border-white/10">
              <Search className="w-4 h-4 text-indigo-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to sections, tasks, templates, or actions…"
                className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {commands.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500">
                  No matching commands or items.
                </p>
              ) : (
                commands.map((cmd) => {
                  const Icon = cmd.icon;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      onClick={cmd.run}
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.06] text-left flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="h-8 w-8 rounded-lg bg-indigo-500/10 border border-indigo-400/20 text-indigo-300 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{cmd.label}</p>
                          <p className="text-[11px] text-zinc-500 truncate">{cmd.group}</p>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-zinc-400 shrink-0 tabular-nums">
                        {cmd.meta}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function ScrollToTopButton() {
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const scrollTop = window.scrollY;
        const docHeight = document.documentElement.scrollHeight - window.innerHeight;
        const pct = docHeight > 0 ? Math.min(100, Math.max(0, (scrollTop / docHeight) * 100)) : 0;
        setVisible(scrollTop > 280);
        setProgress(pct);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          aria-label="Scroll to top"
          initial={{ opacity: 0, y: 12, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.9 }}
          transition={{ duration: 0.16 }}
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          style={{
            background: `conic-gradient(rgba(99, 102, 241, 0.95) ${progress}%, rgba(255, 255, 255, 0.12) ${progress}%)`,
          }}
          className="fixed bottom-5 right-5 z-40 h-11 w-11 rounded-full p-[2px] shadow-xl shadow-black/60 active:scale-95 transition-transform"
        >
          <span className="h-full w-full rounded-full bg-[#0f111a] text-indigo-300 hover:text-white flex items-center justify-center">
            <ArrowUp className="w-4 h-4" />
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
