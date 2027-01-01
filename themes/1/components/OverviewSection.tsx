'use client';

import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  CreditCard,
  FileText,
  KeyRound,
  Repeat,
  ScrollText,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { formatIntervalLabel } from '@/lib/spintax';
import type {
  AutopostTask,
  Plan,
  PostLog,
  SubscriptionOrder,
  TgAccountPublic,
  UserProfile,
} from '@/lib/types';
import {
  LiveActivityTicker,
  ObsidianCard,
  ScrollReveal,
  StatusPulseDot,
  formatRelativeTime,
} from './ObsidianMotion';
import SubscriptionPlanCard from './SubscriptionPlanCard';

export type NavSectionId =
  | 'overview'
  | 'accounts'
  | 'inbox'
  | 'tasks'
  | 'templates'
  | 'logs'
  | 'billing'
  | 'admin';

interface OverviewSectionProps {
  token?: string;
  user: UserProfile;
  usage: {
    accounts: number;
    tasks: number;
    groups: number;
    sentTotal: number;
    failedTotal: number;
  };
  accounts: TgAccountPublic[];
  tasks: AutopostTask[];
  logs: PostLog[];
  plans?: Plan[];
  subscriptionOrders?: SubscriptionOrder[];
  summaryCopied?: boolean;
  onCopyStatusSummary?: () => void;
  onNavigate: (section: NavSectionId) => void;
  onCreateTaskClick: () => void;
  onRefresh?: () => Promise<void>;
}

export default function OverviewSection({
  token = '',
  user,
  usage,
  accounts,
  tasks,
  logs,
  plans = [],
  subscriptionOrders = [],
  summaryCopied = false,
  onCopyStatusSummary,
  onNavigate,
  onCreateTaskClick,
  onRefresh,
}: OverviewSectionProps) {
  const activeTasks = tasks.filter((t) => t.status === 'active').length;
  const floodWaitTasks = tasks.filter((t) => t.status === 'flood_wait').length;
  const totalAttempts = usage.sentTotal + usage.failedTotal;
  const deliveryRate =
    totalAttempts > 0 ? Math.round((usage.sentTotal / totalAttempts) * 100) : 100;

  const maxAccounts = user.plan?.max_accounts ?? 1;
  const maxTasks = user.plan?.max_tasks ?? 2;
  const maxGroupsPerTask = user.plan?.max_groups_per_task ?? 5;

  return (
    <div className="space-y-6">
      {/* Live Activity Ticker / Mini Pulse Feed */}
      <LiveActivityTicker logs={logs} onOpenLogs={() => onNavigate('logs')} />

      {/* Top Action Strip with One-Click Copy Status Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPulseDot
            variant={activeTasks > 0 ? 'active' : 'paused'}
            label={activeTasks > 0 ? `${activeTasks} Live Schedule${activeTasks === 1 ? '' : 's'}` : 'Standby Mode'}
          />
          <span className="text-xs text-zinc-500">·</span>
          <span className="text-xs text-zinc-400">
            {user.plan?.name ?? 'Starter Free'} Workspace
          </span>
        </div>

        {onCopyStatusSummary && (
          <button
            type="button"
            onClick={onCopyStatusSummary}
            className="px-3.5 py-2 min-h-[40px] rounded-xl bg-[#0f111a] hover:bg-white/[0.06] border border-white/10 text-xs font-semibold text-indigo-300 hover:text-indigo-200 inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98] whitespace-nowrap self-start sm:self-auto"
          >
            {summaryCopied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span className="text-emerald-300">Status Summary Copied</span>
              </>
            ) : (
              <>
                <ClipboardCopy className="w-3.5 h-3.5" />
                <span>Copy Status Summary</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* KPI Grid — Obsidian Glass Cards with 1px Top Accent + Icon Badges + Hover Lift */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <ScrollReveal delayMs={0}>
          <ObsidianCard accent="indigo" hoverable className="p-5 h-full">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-zinc-400">Active Auto-Posts</p>
              <span className="h-8 w-8 rounded-lg bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                <Repeat className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-3xl font-bold text-white font-mono tabular-nums">
              {activeTasks}
            </p>
            <p className="mt-1.5 text-xs text-zinc-400 tabular-nums">
              {tasks.length} total · {floodWaitTasks} cooldown
            </p>
          </ObsidianCard>
        </ScrollReveal>

        <ScrollReveal delayMs={50}>
          <ObsidianCard accent="cyan" hoverable className="p-5 h-full">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-zinc-400">Connected Accounts</p>
              <span className="h-8 w-8 rounded-lg bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-3xl font-bold text-white font-mono tabular-nums">
              {accounts.length}
              <span className="text-sm font-normal text-zinc-500"> / {maxAccounts}</span>
            </p>
            <p className="mt-1.5 text-xs text-zinc-400">Bot & Phone OTP slots</p>
          </ObsidianCard>
        </ScrollReveal>

        <ScrollReveal delayMs={100}>
          <ObsidianCard accent="emerald" hoverable className="p-5 h-full">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-zinc-400">Messages Delivered</p>
              <span className="h-8 w-8 rounded-lg bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-3xl font-bold text-white font-mono tabular-nums">
              {usage.sentTotal}
            </p>
            <p className="mt-1.5 text-xs text-zinc-400 tabular-nums">
              {usage.groups} target group{usage.groups === 1 ? '' : 's'} linked
            </p>
          </ObsidianCard>
        </ScrollReveal>

        <ScrollReveal delayMs={150}>
          <ObsidianCard accent="violet" hoverable className="p-5 h-full">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-zinc-400">Delivery Health</p>
              <span className="h-8 w-8 rounded-lg bg-violet-500/15 border border-violet-400/25 text-violet-300 flex items-center justify-center shrink-0">
                <Activity className="w-4 h-4" />
              </span>
            </div>
            <p className="mt-3 text-3xl font-bold text-white font-mono tabular-nums">
              {deliveryRate}%
            </p>
            <p className="mt-1.5 text-xs text-zinc-400 tabular-nums">
              {usage.failedTotal} failed · {user.plan?.name ?? 'Starter Free'}
            </p>
          </ObsidianCard>
        </ScrollReveal>
      </div>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Active Schedules & Recent Delivery Activity */}
        <div className="lg:col-span-7 space-y-6">
          <ScrollReveal>
            <ObsidianCard accent="indigo" className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-white">Scheduled Auto-Post Tasks</h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Continuous 24/7 cloud delivery across your Telegram groups
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onCreateTaskClick}
                  className="px-3.5 py-2 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-500 active:scale-[0.98] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  New Task
                </button>
              </div>

              {tasks.length === 0 ? (
                <div className="py-8 text-center space-y-3 border-t border-white/10">
                  <p className="text-sm font-medium text-zinc-200">
                    No auto-post schedules created yet
                  </p>
                  <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                    Connect a Telegram Bot or sign in with your Phone Number first, then launch
                    your first multi-group schedule with Spintax and Quiet Hours.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigate('accounts')}
                      className="px-4 py-2 min-h-[40px] rounded-xl border border-white/10 bg-[#0b0c12] hover:bg-white/5 text-xs font-semibold text-zinc-200 transition-colors active:scale-[0.98]"
                    >
                      Connect Account
                    </button>
                    <button
                      type="button"
                      onClick={onCreateTaskClick}
                      className="px-4 py-2 min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white transition-colors active:scale-[0.98]"
                    >
                      Create First Task
                    </button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-white/10 border-t border-white/10">
                  {tasks.slice(0, 5).map((task) => (
                    <div
                      key={task.id}
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{task.name}</p>
                        <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                          {task.mode === 'forward' ? 'Forward' : 'Copy'} · Every{' '}
                          {formatIntervalLabel(task.interval_minutes)} · {task.groups.length} group
                          {task.groups.length === 1 ? '' : 's'} · {task.anti_ban_min_sec}–
                          {task.anti_ban_max_sec}s delay
                        </p>
                      </div>
                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <StatusPulseDot
                          variant={
                            task.status === 'active'
                              ? 'active'
                              : task.status === 'flood_wait'
                                ? 'warning'
                                : 'paused'
                          }
                          label={
                            task.status === 'active'
                              ? 'Active'
                              : task.status === 'flood_wait'
                                ? 'Cooldown'
                                : 'Paused'
                          }
                        />
                        <button
                          type="button"
                          onClick={() => onNavigate('tasks')}
                          className="text-xs font-semibold text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1 active:scale-[0.98]"
                        >
                          Manage
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ObsidianCard>
          </ScrollReveal>

          {/* Recent Delivery Activity */}
          <ScrollReveal delayMs={60}>
            <ObsidianCard accent="cyan" className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-base font-semibold text-white">Recent Delivery Activity</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('logs')}
                  className="text-xs font-semibold text-indigo-300 hover:text-indigo-200 whitespace-nowrap"
                >
                  View all logs
                </button>
              </div>

              {logs.length === 0 ? (
                <p className="text-sm text-zinc-400 py-4 border-t border-white/10">
                  Delivery history will appear here as soon as your tasks send their first post.
                </p>
              ) : (
                <div className="divide-y divide-white/10 border-t border-white/10">
                  {logs.slice(0, 5).map((log) => (
                    <div key={log.id} className="py-3 flex items-start justify-between gap-4">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-white truncate">
                          {log.target_title}{' '}
                          <span className="font-mono text-xs text-zinc-500">
                            ({log.target_chat_id})
                          </span>
                        </p>
                        <p className="text-xs text-zinc-400 truncate mt-0.5">
                          {log.rendered_preview || log.error_message || 'Scheduled post'}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                            log.status === 'sent'
                              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                              : log.status === 'skipped'
                                ? 'border-indigo-500/25 bg-indigo-500/10 text-indigo-300'
                                : log.status === 'flood_wait'
                                  ? 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                                  : 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                          }`}
                        >
                          {log.status === 'sent' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : log.status === 'skipped' ? (
                            <Clock className="w-3 h-3" />
                          ) : (
                            <AlertTriangle className="w-3 h-3" />
                          )}
                          {log.status === 'sent'
                            ? 'Live'
                            : log.status === 'skipped'
                              ? 'Quiet'
                              : log.status === 'flood_wait'
                                ? 'Pending'
                                : 'Failed'}
                        </span>
                        <p className="text-[11px] font-mono text-zinc-500 tabular-nums mt-0.5">
                          {formatRelativeTime(log.created_at)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </ObsidianCard>
          </ScrollReveal>
        </div>

        {/* Right: 30-Day Subscription, Plan Capacity & Quick Shortcuts */}
        <div className="lg:col-span-5 space-y-6">
          {onRefresh && (
            <ScrollReveal delayMs={20}>
              <SubscriptionPlanCard
                token={token}
                user={user}
                plans={plans}
                subscriptionOrders={subscriptionOrders}
                onRefresh={onRefresh}
                onOpenBilling={() => onNavigate('billing')}
              />
            </ScrollReveal>
          )}

          <ScrollReveal delayMs={40}>
            <ObsidianCard accent="violet" className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-white">
                    {user.plan?.name ?? 'Starter Free'} Plan
                  </h2>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Dedicated Private Workspace quota
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('billing')}
                  className="px-3 py-1.5 min-h-[36px] rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 text-indigo-200 text-xs font-semibold transition-colors active:scale-[0.98] whitespace-nowrap"
                >
                  Upgrade Plan
                </button>
              </div>

              <div className="space-y-4 pt-3 border-t border-white/10">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-zinc-300">Account Slots</span>
                    <span className="font-mono tabular-nums text-indigo-300">
                      {accounts.length} / {maxAccounts}
                    </span>
                  </div>
                  <div className="h-2 bg-white/[0.06] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-indigo-500 to-violet-400 rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.round((accounts.length / Math.max(1, maxAccounts)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-zinc-300">Auto-Post Tasks</span>
                    <span className="font-mono tabular-nums text-emerald-300">
                      {tasks.length} / {maxTasks}
                    </span>
                  </div>
                  <div className="h-2 bg-white/[0.06] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-violet-500 to-emerald-400 rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.min(100, Math.round((tasks.length / Math.max(1, maxTasks)) * 100))}%`,
                      }}
                    />
                  </div>
                </div>

                <div className="pt-1 text-xs text-zinc-400 space-y-1 tabular-nums">
                  <p>Up to {maxGroupsPerTask} destination groups per task</p>
                  <p>
                    Minimum interval: {formatIntervalLabel(user.plan?.min_interval_minutes ?? 15)}{' '}
                    · Personal Sync: {user.plan?.allow_mtproto === 1 ? 'Enabled' : 'Pro & Agency'}
                  </p>
                </div>
              </div>
            </ObsidianCard>
          </ScrollReveal>

          <ScrollReveal delayMs={100}>
            <ObsidianCard accent="emerald" className="p-5 sm:p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Quick Shortcuts</h2>
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="divide-y divide-white/10">
                {(
                  [
                    {
                      section: 'accounts' as NavSectionId,
                      label: 'Connect Bot or Phone + OTP Account',
                      icon: KeyRound,
                      tone: 'text-indigo-400',
                    },
                    {
                      section: 'tasks' as NavSectionId,
                      label: 'Manage Auto-Post Schedules',
                      icon: Repeat,
                      tone: 'text-indigo-400',
                    },
                    {
                      section: 'templates' as NavSectionId,
                      label: 'Open Reusable Post Templates',
                      icon: FileText,
                      tone: 'text-emerald-400',
                    },
                    {
                      section: 'logs' as NavSectionId,
                      label: 'Inspect Live Delivery Logs',
                      icon: ScrollText,
                      tone: 'text-indigo-400',
                    },
                    {
                      section: 'billing' as NavSectionId,
                      label: 'Upgrade via TakaPulse',
                      icon: CreditCard,
                      tone: 'text-violet-400',
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.section}
                      type="button"
                      onClick={() => onNavigate(item.section)}
                      className="w-full py-3 min-h-[44px] flex items-center justify-between text-left group transition-colors active:scale-[0.99]"
                    >
                      <span className="flex items-center gap-2.5 text-sm font-medium text-zinc-300 group-hover:text-white transition-colors">
                        <Icon className={`w-4 h-4 ${item.tone} shrink-0`} />
                        {item.label}
                      </span>
                      <ArrowRight className="w-4 h-4 text-zinc-500 group-hover:text-indigo-300 group-hover:translate-x-0.5 transition-transform" />
                    </button>
                  );
                })}
              </div>
            </ObsidianCard>
          </ScrollReveal>
        </div>
      </div>
    </div>
  );
}
