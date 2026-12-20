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
  | 'tasks'
  | 'templates'
  | 'logs'
  | 'billing'
  | 'admin';

const ACCENT_LINE: Record<ObsidianAccent, string> = {
  indigo: 'from-transparent via-indigo-400/70 to-transparent',
  cyan: 'from-transparent via-cyan-400/75 to-transparent',
  emerald: 'from-transparent via-emerald-400/70 to-transparent',
  violet: 'from-transparent via-violet-400/70 to-transparent',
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
      className={`relative rounded-2xl bg-[#0E0F14] border border-[#1F2230] shadow-lg shadow-black/35 ${
        hoverable
          ? 'transition-transform duration-200 will-change-transform hover:-translate-y-0.5 hover:border-[#2C3147]'
          : ''
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-4 top-0 h-px bg-gradient-to-r ${ACCENT_LINE[accent]}`}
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
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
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
      style={delayMs > 0 ? { transitionDelay: `${Math.min(delayMs, 240)}ms` } : undefined}
      className={`transition-[opacity,transform] duration-300 ease-out will-change-transform ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2'
      } ${className}`}
    >
      {children}
    </div>
  );
}

const PULSE_STYLES: Record<
  PulseVariant,
  { dot: string; ring: string; text: string; animate: boolean }
> = {
  active: {
    dot: 'bg-emerald-400',
    ring: 'bg-emerald-400/50',
    text: 'text-emerald-300',
    animate: true,
  },
  quiet: {
    dot: 'bg-cyan-400',
    ring: 'bg-cyan-400/50',
    text: 'text-cyan-300',
    animate: true,
  },
  warning: {
    dot: 'bg-amber-400',
    ring: 'bg-amber-400/50',
    text: 'text-amber-300',
    animate: true,
  },
  danger: {
    dot: 'bg-rose-400',
    ring: 'bg-rose-400/50',
    text: 'text-rose-300',
    animate: false,
  },
  paused: {
    dot: 'bg-slate-500',
    ring: 'bg-slate-500/40',
    text: 'text-slate-400',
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
    <span className={`inline-flex items-center gap-2 text-xs font-semibold ${className}`}>
      <span className="relative flex h-2 w-2 shrink-0">
        {style.animate && (
          <span
            className={`absolute inline-flex h-full w-full rounded-full opacity-75 animate-ping ${style.ring}`}
          />
        )}
        <span className={`relative inline-flex rounded-full h-2 w-2 ${style.dot}`} />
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
      {Array.from({ length: rows }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl bg-[#0E0F14] border border-[#1F2230] p-5 space-y-3 animate-pulse"
        >
          <div className="h-3.5 w-1/3 rounded bg-[#1A1E2D]" />
          <div className="h-3 w-2/3 rounded bg-[#141724]" />
          <div className="h-3 w-1/2 rounded bg-[#141724]" />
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
    <ObsidianCard accent="cyan" className="px-4 py-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <span className="h-8 w-8 rounded-xl bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            {latest ? (
              <p className="text-xs text-slate-200 truncate">
                <span className="font-semibold text-white">{latest.target_title}</span>
                <span className="mx-1.5 text-slate-500">·</span>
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
                      ? 'Cooldown'
                      : latest.status === 'skipped'
                        ? 'Quiet Hours'
                        : 'Failed'}
                </span>
                <span className="mx-1.5 text-slate-500">·</span>
                <span className="text-slate-400 font-mono text-[11px]">
                  {formatRelativeTime(latest.created_at)}
                </span>
              </p>
            ) : (
              <p className="text-xs text-slate-400 truncate">
                Live activity feed ready — your latest automated deliveries will appear here.
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenLogs}
          className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 whitespace-nowrap self-start sm:self-auto"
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
  }, [query, tasks, templates, accounts.length, onNavigate, onNewTask, onCopySummary, handleClose]);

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
            className="relative z-10 w-full max-w-lg rounded-2xl bg-[#0E0F14] border border-[#242838] shadow-2xl shadow-black/70 overflow-hidden"
          >
            <div className="flex items-center gap-3 px-4 h-13 border-b border-[#1F2230]">
              <Search className="w-4 h-4 text-cyan-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to sections, tasks, templates, or actions…"
                className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleClose}
                aria-label="Close"
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/5"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-1">
              {commands.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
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
                      className="w-full px-3 py-2.5 rounded-xl hover:bg-white/[0.05] text-left flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="h-8 w-8 rounded-lg bg-[#07080C] border border-[#1F2230] text-cyan-300 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{cmd.label}</p>
                          <p className="text-[11px] text-slate-500 truncate">{cmd.group}</p>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-slate-400 shrink-0">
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
            background: `conic-gradient(rgba(34, 211, 238, 0.9) ${progress}%, rgba(31, 34, 48, 0.9) ${progress}%)`,
          }}
          className="fixed bottom-5 right-5 z-40 h-11 w-11 rounded-full p-[2px] shadow-xl shadow-black/60 active:scale-95 transition-transform"
        >
          <span className="h-full w-full rounded-full bg-[#0E0F14] text-cyan-300 hover:text-white flex items-center justify-center">
            <ArrowUp className="w-4 h-4" />
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
}
