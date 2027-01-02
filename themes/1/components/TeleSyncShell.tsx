'use client';

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  CreditCard,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Repeat,
  ScrollText,
  Search,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type {
  AutopostTask,
  PaymentOrder,
  Plan,
  PostLog,
  PostTemplate,
  SiteBranding,
  SubscriptionOrder,
  TgAccountPublic,
  UserProfile,
} from '@/lib/types';
import AccountsSection from './AccountsSection';
import AdminSection from './AdminSection';
import AuthView from './AuthView';
import BillingSection from './BillingSection';
import LiveInboxSection from './LiveInboxSection';
import LogsSection from './LogsSection';
import {
  ObsidianSkeleton,
  QuickCommandBar,
  ScrollToTopButton,
} from './ObsidianMotion';
import OverviewSection, { type NavSectionId } from './OverviewSection';
import TasksSection from './TasksSection';
import TemplatesSection from './TemplatesSection';

interface NavItem {
  id: NavSectionId;
  label: string;
  icon: typeof LayoutDashboard;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'accounts', label: 'Accounts', icon: KeyRound },
  { id: 'inbox', label: 'Live Inbox', icon: MessageSquare },
  { id: 'tasks', label: 'Auto-Post Tasks', icon: Repeat },
  { id: 'templates', label: 'Templates', icon: FileText },
  { id: 'logs', label: 'Live Logs', icon: ScrollText },
  { id: 'billing', label: 'Billing / Plans', icon: CreditCard },
  { id: 'admin', label: 'Admin Panel', icon: ShieldCheck },
];

const SECTION_META: Record<NavSectionId, { title: string; subtitle: string }> = {
  overview: {
    title: 'Overview',
    subtitle: 'Instant 24/7 Cloud Performance across your Telegram workspace',
  },
  accounts: {
    title: 'Accounts',
    subtitle: 'Connect Telegram Bots or sign in with Phone Number + OTP in seconds',
  },
  inbox: {
    title: 'Live Inbox / Web Access',
    subtitle: 'Browse live Telegram groups & channels, read recent messages, and send instant posts',
  },
  tasks: {
    title: 'Auto-Post Tasks',
    subtitle: 'Quiet Hours schedules, Spintax previews, and destination group health',
  },
  templates: {
    title: 'Templates',
    subtitle: 'Reusable captions, media layouts, and inline buttons for 1-click campaigns',
  },
  logs: {
    title: 'Live Logs',
    subtitle: 'Real-time message delivery history, Quiet Hours skips, and cooldown alerts',
  },
  billing: {
    title: 'Billing / Plans',
    subtitle: 'Upgrade workspace quotas instantly with TakaPulse',
  },
  admin: {
    title: 'Admin Panel',
    subtitle: 'Platform health, user quotas, server connection, and payment gateway settings',
  },
};

const DEFAULT_BRANDING: SiteBranding = {
  site_name: 'TeleSync Cloud',
  site_tagline: 'Automated Telegram Multi-Group Publishing',
  logo_url: '',
  favicon_url: '',
  site_url: '',
  google_login_enabled: false,
};

export interface TeleSyncShellProps {
  initialAuthModalOpen?: boolean;
  initialAuthMode?: 'login' | 'register' | string;
}

export default function TeleSyncShell({
  initialAuthModalOpen = false,
  initialAuthMode,
}: TeleSyncShellProps = {}) {
  // In-memory session token (never persisted in browser storage); Google OAuth uses HttpOnly session cookie
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [branding, setBranding] = useState<SiteBranding>(DEFAULT_BRANDING);
  const [authStatus, setAuthStatus] = useState<{
    loaded: boolean;
    hasAdmin: boolean;
    adminPasscodeConfigured: boolean;
  }>({ loaded: false, hasAdmin: true, adminPasscodeConfigured: false });

  const [activeNav, setActiveNav] = useState<NavSectionId>('overview');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [commandBarOpen, setCommandBarOpen] = useState(false);
  const [headerCompact, setHeaderCompact] = useState(false);
  const [summaryCopiedToast, setSummaryCopiedToast] = useState(false);

  const [openCreateTaskModal, setOpenCreateTaskModal] = useState(false);
  const [prefillTemplate, setPrefillTemplate] = useState<PostTemplate | null>(null);
  const [inboxAccountId, setInboxAccountId] = useState<string | null>(null);

  const [usage, setUsage] = useState({
    accounts: 0,
    tasks: 0,
    groups: 0,
    sentTotal: 0,
    failedTotal: 0,
  });
  const [accounts, setAccounts] = useState<TgAccountPublic[]>([]);
  const [tasks, setTasks] = useState<AutopostTask[]>([]);
  const [templates, setTemplates] = useState<PostTemplate[]>([]);
  const [logs, setLogs] = useState<PostLog[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [orders, setOrders] = useState<PaymentOrder[]>([]);
  const [subscriptionOrders, setSubscriptionOrders] = useState<SubscriptionOrder[]>([]);
  const [gatewayConfigured, setGatewayConfigured] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);

  // Dynamically inject uploaded favicon & white-label site name into <head>
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (branding.site_name) {
      document.title = branding.site_name;
    }
    if (branding.favicon_url) {
      let link = document.querySelector<HTMLLinkElement>("link[rel='icon'][data-brand-favicon='true']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        link.setAttribute('data-brand-favicon', 'true');
        document.head.appendChild(link);
      }
      link.href = branding.favicon_url;
    } else {
      const existing = document.querySelector<HTMLLinkElement>(
        "link[rel='icon'][data-brand-favicon='true']"
      );
      if (existing) existing.remove();
    }
  }, [branding.favicon_url, branding.site_name]);

  const refreshWorkspace = useCallback(async (activeToken: string | null) => {
    setRefreshing(true);
    try {
      const [meRes, accountsRes, tasksRes, templatesRes, logsRes, billingRes, brandRes] =
        await Promise.all([
          apiRequest<{
            user: UserProfile;
            usage: {
              accounts: number;
              tasks: number;
              groups: number;
              sentTotal: number;
              failedTotal: number;
            };
          }>('/api/auth/me', activeToken),
          apiRequest<{ accounts: TgAccountPublic[] }>('/api/accounts', activeToken),
          apiRequest<{ tasks: AutopostTask[] }>('/api/tasks', activeToken),
          apiRequest<{ templates: PostTemplate[] }>('/api/templates', activeToken),
          apiRequest<{ logs: PostLog[] }>('/api/logs', activeToken),
          apiRequest<{
            plans: Plan[];
            orders: PaymentOrder[];
            subscriptionOrders?: SubscriptionOrder[];
            gatewayConfigured: boolean;
          }>('/api/billing/plans', activeToken),
          apiRequest<{ branding?: SiteBranding }>('/api/public/branding', null).catch(() => ({
            branding: undefined,
          })),
        ]);

      setUser(meRes.user);
      setUsage(meRes.usage);
      setAccounts(accountsRes.accounts);
      setTasks(tasksRes.tasks);
      setTemplates(templatesRes.templates);
      setLogs(logsRes.logs);
      setPlans(billingRes.plans);
      setOrders(billingRes.orders);
      setSubscriptionOrders(billingRes.subscriptionOrders || []);
      setGatewayConfigured(billingRes.gatewayConfigured);
      if (brandRes.branding) {
        setBranding(brandRes.branding);
      }
      setWorkspaceLoaded(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiRequest<{
          hasAdmin: boolean;
          adminPasscodeConfigured: boolean;
          branding?: SiteBranding;
        }>('/api/auth/status', null);
        if (!active) return;
        if (res.branding) {
          setBranding(res.branding);
        }
        // Check if an HttpOnly session cookie (e.g. Google OAuth) is already active
        try {
          await refreshWorkspace(null);
        } catch {
          // Not authenticated via cookie yet
        }
        if (!active) return;
        setAuthStatus({
          loaded: true,
          hasAdmin: res.hasAdmin,
          adminPasscodeConfigured: res.adminPasscodeConfigured,
        });
      } catch {
        if (!active) return;
        setAuthStatus({ loaded: true, hasAdmin: false, adminPasscodeConfigured: false });
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshWorkspace]);

  // Smart Sticky Header scroll listener (rAF-throttled)
  useEffect(() => {
    let rafId = 0;
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        setHeaderCompact(window.scrollY > 28);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  // Ctrl+K / Cmd+K Quick Command Bar shortcut
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandBarOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user]);

  function handleAuthenticated(nextToken: string, nextUser: UserProfile) {
    setToken(nextToken);
    setUser(nextUser);
    setWorkspaceLoaded(false);
    setActiveNav('overview');
    void refreshWorkspace(nextToken);
  }

  const handleGoogleAuthenticated = useCallback(async () => {
    setToken(null);
    setWorkspaceLoaded(false);
    setActiveNav('overview');
    await refreshWorkspace(null);
  }, [refreshWorkspace]);

  function handleSignOut() {
    void apiRequest('/api/auth/logout', token, { method: 'POST' }).catch(() => {});
    setToken(null);
    setUser(null);
    setWorkspaceLoaded(false);
    setAccounts([]);
    setTasks([]);
    setTemplates([]);
    setLogs([]);
    setOrders([]);
    setSubscriptionOrders([]);
    setMobileDrawerOpen(false);
    setCommandBarOpen(false);
  }

  function handleSelectNav(id: NavSectionId) {
    if (id === 'admin' && user?.role !== 'admin') {
      setActiveNav('overview');
      setMobileDrawerOpen(false);
      return;
    }
    setActiveNav(id);
    setMobileDrawerOpen(false);
  }

  function handleUseTemplateInNewTask(tpl: PostTemplate) {
    setPrefillTemplate(tpl);
    setActiveNav('tasks');
    setOpenCreateTaskModal(true);
  }

  const handleCopyStatusSummary = useCallback(() => {
    if (!user) return;
    const activeTasks = tasks.filter((t) => t.status === 'active').length;
    const pausedTasks = tasks.filter((t) => t.status !== 'active').length;
    const totalAttempts = usage.sentTotal + usage.failedTotal;
    const healthRate =
      totalAttempts > 0 ? Math.round((usage.sentTotal / totalAttempts) * 100) : 100;
    const allGroups = tasks.flatMap((t) => t.groups);
    const healthyGroups = allGroups.filter(
      (g) => (g.health_status || 'healthy') === 'healthy' && g.auto_paused !== 1
    ).length;

    const lines = [
      `${branding.site_name || 'TeleSync Cloud'} Status Summary (${new Date().toLocaleString()})`,
      `Workspace: ${user.display_name} · Plan: ${user.plan?.name ?? 'Starter Free'}`,
      `Connected Accounts: ${accounts.length} / ${user.plan?.max_accounts ?? 1}`,
      `Auto-Post Tasks: ${activeTasks} active · ${pausedTasks} paused/cooldown (${tasks.length} total)`,
      `Destination Groups: ${healthyGroups}/${allGroups.length} healthy`,
      `Delivery Health: ${healthRate}% (${usage.sentTotal} delivered, ${usage.failedTotal} failed)`,
    ];

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    }
    setSummaryCopiedToast(true);
    setTimeout(() => setSummaryCopiedToast(false), 2400);
  }, [user, tasks, accounts.length, usage, branding.site_name]);

  const brandName = branding.site_name || 'TeleSync Cloud';
  const activeTokenStr = token ?? '';

  if (!authStatus.loaded) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-5">
          <div className="flex items-center justify-center gap-3 text-sm font-semibold text-white">
            {branding.logo_url ? (
              <img
                src={branding.logo_url}
                alt={`${brandName} logo`}
                className="h-9 w-9 rounded-xl object-contain bg-[#0f111a] border border-white/10 p-1"
              />
            ) : (
              <span className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white flex items-center justify-center">
                <Send className="w-4 h-4" />
              </span>
            )}
            <span>Loading {brandName}…</span>
          </div>
          <ObsidianSkeleton rows={2} />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthView
        hasAdmin={authStatus.hasAdmin}
        adminPasscodeConfigured={authStatus.adminPasscodeConfigured}
        branding={branding}
        defaultModalOpen={initialAuthModalOpen}
        defaultMode={initialAuthMode}
        onAuthenticated={handleAuthenticated}
        onGoogleAuthenticated={handleGoogleAuthenticated}
      />
    );
  }

  const isAdmin = user.role === 'admin';
  const visibleNavItems = isAdmin
    ? NAV_ITEMS
    : NAV_ITEMS.filter((item) => item.id !== 'admin');
  const effectiveNav: NavSectionId = activeNav === 'admin' && !isAdmin ? 'overview' : activeNav;
  const currentMeta = SECTION_META[effectiveNav];

  return (
    <div className="min-h-screen bg-[#09090b] flex text-zinc-100 relative overflow-x-clip">
      {/* Subtle lightweight ambient radial indigo/cyan glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] opacity-85"
        style={{
          background:
            'radial-gradient(50% 45% at 32% 0%, rgba(99, 102, 241, 0.14) 0%, rgba(5, 5, 7, 0) 75%), radial-gradient(45% 45% at 85% 5%, rgba(34, 211, 238, 0.09) 0%, rgba(5, 5, 7, 0) 75%)',
        }}
      />

      {/* Desktop Collapsible Left Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-[#08090D] border-r border-white/10 sticky top-0 h-screen z-20 transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[76px]' : 'w-64'
        }`}
      >
        <div className="h-16 px-4 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {branding.logo_url ? (
              <img
                src={branding.logo_url}
                alt={`${brandName} logo`}
                className="h-8 w-8 rounded-xl object-contain bg-[#0f111a] border border-white/10 p-0.5 shrink-0"
              />
            ) : (
              <span className="h-8 w-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white flex items-center justify-center shrink-0">
                <Send className="w-4 h-4" />
              </span>
            )}
            {!sidebarCollapsed && (
              <span className="text-base font-bold tracking-tight text-white whitespace-nowrap truncate">
                {brandName}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Workspace navigation">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const isActive = effectiveNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`relative w-full min-h-[44px] px-3 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap active:scale-[0.98] ${
                  isActive
                    ? 'text-white font-semibold'
                    : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
                } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
              >
                {isActive && (
                  <motion.span
                    layoutId="desktop-sidebar-active"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-xl bg-gradient-to-r from-indigo-500/20 to-cyan-500/10 border border-indigo-400/35"
                  />
                )}
                <Icon
                  className={`relative z-10 w-4 h-4 shrink-0 ${
                    isActive ? 'text-indigo-300' : 'text-zinc-500'
                  }`}
                />
                {!sidebarCollapsed && <span className="relative z-10 truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10 space-y-2">
          {!sidebarCollapsed && (
            <div className="px-3 py-2.5 rounded-xl bg-[#0f111a] border border-white/10">
              <p className="text-xs font-semibold text-white truncate">{user.display_name}</p>
              <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                {user.plan?.name ?? 'Starter Free'} · {user.role === 'admin' ? 'Admin' : 'Member'}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={handleSignOut}
            title={sidebarCollapsed ? 'Sign Out' : undefined}
            className={`w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 flex items-center gap-2.5 transition-colors active:scale-[0.98] whitespace-nowrap ${
              sidebarCollapsed ? 'justify-center px-0' : ''
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Out Drawer */}
      <AnimatePresence>
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.button
              type="button"
              aria-label="Close navigation menu"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileDrawerOpen(false)}
              className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-72 max-w-[84vw] h-full bg-[#08090D] border-r border-white/10 flex flex-col"
            >
              <div className="h-14 px-4 border-b border-white/10 flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  {branding.logo_url ? (
                    <img
                      src={branding.logo_url}
                      alt={`${brandName} logo`}
                      className="h-8 w-8 rounded-xl object-contain bg-[#0f111a] border border-white/10 p-0.5 shrink-0"
                    />
                  ) : (
                    <span className="h-8 w-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-white flex items-center justify-center shrink-0">
                      <Send className="w-4 h-4" />
                    </span>
                  )}
                  <span className="text-base font-bold tracking-tight text-white truncate">
                    {brandName}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close drawer"
                  className="p-2 min-h-[44px] min-w-[44px] rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Mobile navigation">
                {visibleNavItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = effectiveNav === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectNav(item.id)}
                      className={`w-full min-h-[46px] px-3.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors active:scale-[0.98] ${
                        isActive
                          ? 'bg-indigo-500/20 border border-indigo-400/35 text-white font-semibold'
                          : 'text-zinc-300 hover:bg-white/5'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-indigo-300' : 'text-zinc-500'
                        }`}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>

              <div className="p-4 border-t border-white/10 space-y-3">
                <div>
                  <p className="text-xs font-semibold text-white truncate">{user.display_name}</p>
                  <p className="text-[11px] text-zinc-400 truncate">{user.email}</p>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-white/10 text-xs font-semibold text-rose-300 hover:bg-rose-500/10 flex items-center justify-center gap-2"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Viewport */}
      <div className="flex-1 min-w-0 flex flex-col relative z-10">
        {/* Smart Sticky Header (compacts and adds frosted obsidian glass on scroll) */}
        <header
          className={`sticky top-0 z-30 border-b px-4 sm:px-6 flex items-center justify-between gap-3 transition-[height,background-color,border-color] duration-200 ${
            headerCompact
              ? 'h-14 bg-[#0b0c12]/90 backdrop-blur-xl border-white/10 shadow-lg shadow-black/40'
              : 'h-16 bg-[#09090b]/80 backdrop-blur-sm border-white/10'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden -ml-2 p-2 min-h-[44px] min-w-[44px] rounded-xl text-zinc-300 hover:text-white hover:bg-white/5 flex items-center justify-center shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            {branding.logo_url && (
              <img
                src={branding.logo_url}
                alt={`${brandName} logo`}
                className="lg:hidden h-7 w-7 rounded-lg object-contain bg-[#0f111a] border border-white/10 p-0.5 shrink-0"
              />
            )}
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-white truncate">
                {currentMeta.title}
              </h1>
              {!headerCompact && (
                <p className="hidden sm:block text-xs text-zinc-400 truncate">
                  {currentMeta.subtitle}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Command Bar Trigger */}
            <button
              type="button"
              onClick={() => setCommandBarOpen(true)}
              aria-label="Open Quick Command Bar (Ctrl+K)"
              className="h-10 px-2.5 sm:px-3 rounded-xl bg-[#0f111a] hover:bg-white/[0.06] border border-white/10 text-zinc-300 hover:text-white text-xs font-medium inline-flex items-center gap-2 transition-colors active:scale-[0.98]"
            >
              <Search className="w-4 h-4 text-indigo-400 shrink-0" />
              <span className="hidden md:inline text-zinc-400">Jump to…</span>
              <kbd className="hidden sm:inline font-mono text-[10px] text-zinc-400 px-1.5 py-0.5 rounded bg-[#09090b] border border-white/10">
                Ctrl K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveNav('tasks');
                setOpenCreateTaskModal(true);
              }}
              className="px-3.5 sm:px-4 h-10 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-transform whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>New Auto-Post</span>
            </button>
          </div>
        </header>

        {/* Copy Status Summary Confirmation Toast */}
        <AnimatePresence>
          {summaryCopiedToast && (
            <motion.div
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.18 }}
              role="status"
              className="fixed top-20 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#0f111a] border border-emerald-400/40 text-emerald-300 text-xs font-semibold shadow-xl shadow-black/60 inline-flex items-center gap-2"
            >
              <Check className="w-4 h-4 text-emerald-400" />
              <span>Workspace status summary copied to clipboard</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Active View Content */}
        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6">
          {!workspaceLoaded ? (
            <ObsidianSkeleton rows={4} />
          ) : (
            <motion.div
              key={effectiveNav}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
            >
              {effectiveNav === 'overview' && (
                <OverviewSection
                  token={activeTokenStr}
                  user={user}
                  usage={usage}
                  accounts={accounts}
                  tasks={tasks}
                  logs={logs}
                  plans={plans}
                  subscriptionOrders={subscriptionOrders}
                  summaryCopied={summaryCopiedToast}
                  onCopyStatusSummary={handleCopyStatusSummary}
                  onNavigate={handleSelectNav}
                  onCreateTaskClick={() => {
                    setActiveNav('tasks');
                    setOpenCreateTaskModal(true);
                  }}
                  onRefresh={() => refreshWorkspace(token)}
                />
              )}

              {effectiveNav === 'accounts' && (
                <AccountsSection
                  token={activeTokenStr}
                  user={user}
                  accounts={accounts}
                  onRefresh={() => refreshWorkspace(token)}
                  onOpenLiveInbox={(accountId) => {
                    setInboxAccountId(accountId);
                    setActiveNav('inbox');
                  }}
                />
              )}

              {effectiveNav === 'inbox' && (
                <LiveInboxSection
                  token={activeTokenStr}
                  accounts={accounts}
                  initialAccountId={inboxAccountId}
                  onNavigateAccounts={() => setActiveNav('accounts')}
                />
              )}

              {effectiveNav === 'tasks' && (
                <TasksSection
                  token={activeTokenStr}
                  user={user}
                  accounts={accounts}
                  tasks={tasks}
                  templates={templates}
                  openCreateModal={openCreateTaskModal}
                  prefillTemplate={prefillTemplate}
                  onCloseCreateModal={() => setOpenCreateTaskModal(false)}
                  onOpenCreateModal={() => setOpenCreateTaskModal(true)}
                  onClearPrefillTemplate={() => setPrefillTemplate(null)}
                  onRefresh={() => refreshWorkspace(token)}
                />
              )}

              {effectiveNav === 'templates' && (
                <TemplatesSection
                  token={activeTokenStr}
                  templates={templates}
                  tasks={tasks}
                  onRefresh={() => refreshWorkspace(token)}
                  onUseTemplateInNewTask={handleUseTemplateInNewTask}
                />
              )}

              {effectiveNav === 'logs' && (
                <LogsSection
                  logs={logs}
                  refreshing={refreshing}
                  onRefresh={() => refreshWorkspace(token)}
                />
              )}

              {effectiveNav === 'billing' && (
                <BillingSection
                  token={activeTokenStr}
                  user={user}
                  branding={branding}
                  plans={plans}
                  orders={orders}
                  subscriptionOrders={subscriptionOrders}
                  gatewayConfigured={gatewayConfigured}
                  onRefresh={() => refreshWorkspace(token)}
                />
              )}

              {effectiveNav === 'admin' && isAdmin && (
                <AdminSection
                  token={activeTokenStr}
                  user={user}
                  onRefreshParent={() => refreshWorkspace(token)}
                />
              )}
            </motion.div>
          )}
        </main>

        {/* Clean Customer-Friendly Footer */}
        <footer className="border-t border-white/10 bg-[#0b0c12] px-4 sm:px-6 py-4">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-zinc-500">
            <div className="flex items-center gap-2">
              {branding.logo_url && (
                <img
                  src={branding.logo_url}
                  alt={`${brandName} emblem`}
                  className="h-4 w-4 rounded object-contain"
                />
              )}
              <span>{brandName} · Dedicated Private Workspace</span>
            </div>
            <span>Ultra-Fast Global Hosting · Enterprise-Grade Security · TakaPulse Billing</span>
          </div>
        </footer>
      </div>

      {/* Quick Command Bar Modal (Ctrl+K) */}
      <QuickCommandBar
        open={commandBarOpen}
        onClose={() => setCommandBarOpen(false)}
        tasks={tasks}
        templates={templates}
        accounts={accounts}
        isAdmin={isAdmin}
        onNavigate={handleSelectNav}
        onNewTask={() => {
          setActiveNav('tasks');
          setOpenCreateTaskModal(true);
        }}
        onCopySummary={handleCopyStatusSummary}
      />

      {/* Floating Scroll-to-Top Button with Conic Progress Ring */}
      <ScrollToTopButton />
    </div>
  );
}
