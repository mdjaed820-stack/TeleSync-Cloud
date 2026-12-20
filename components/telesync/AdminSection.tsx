'use client';

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowUpCircle,
  Check,
  Code2,
  Copy,
  Globe,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Loader2,
  Palette,
  Pause,
  Play,
  RefreshCw,
  Save,
  Server,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import {
  generatePythonMainPy,
  generateRenderYaml,
  generateRequirementsTxt,
} from '@/lib/python-bridge-templates';
import { formatIntervalLabel } from '@/lib/spintax';
import type {
  AdminUpdateStatus,
  KeepAlivePingResult,
  PaymentOrder,
  Plan,
  PlatformSettings,
  UserProfile,
} from '@/lib/types';
import {
  ObsidianCard,
  ObsidianSkeleton,
  ScrollReveal,
  StatusPulseDot,
  formatRelativeTime,
} from './ObsidianMotion';

interface AdminSectionProps {
  token: string;
  user: UserProfile;
  onRefreshParent: () => Promise<void>;
}

interface AdminOverviewData {
  metrics: {
    totalUsers: number;
    totalAccounts: number;
    totalTasks: number;
    activeTasks: number;
    floodWaitTasks: number;
    totalSent: number;
    totalFailed: number;
    paidRevenueBdt: number;
  };
  tasks: Array<{
    id: string;
    name: string;
    owner_email: string;
    mode: string;
    interval_minutes: number;
    status: string;
    total_sent: number;
    total_failed: number;
    last_error: string | null;
  }>;
  orders: PaymentOrder[];
  plans: Plan[];
  users: Array<UserProfile & { plan_name: string }>;
}

type AdminTab = 'health' | 'users' | 'plans' | 'orders' | 'settings' | 'bridge_code';
type SettingsSubTab = 'branding' | 'google_login' | 'webhooks_api' | 'server_connection';
type BridgeFileKey = 'main_py' | 'requirements_txt' | 'render_yaml';

function generateRandomSecret(length = 40): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[buf[i] % alphabet.length];
  }
  return out;
}

function formatVersionTag(version: string): string {
  const clean = version.trim().replace(/^v/i, '');
  return clean ? `v${clean}` : 'v1.0.0';
}

export default function AdminSection({ token, user, onRefreshParent }: AdminSectionProps) {
  const [tab, setTab] = useState<AdminTab>('health');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('branding');
  const [bridgeFile, setBridgeFile] = useState<BridgeFileKey>('main_py');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<AdminUpdateStatus | null>(null);
  const [triggeringUpdate, setTriggeringUpdate] = useState(false);
  const [updateStarted, setUpdateStarted] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const runtimeOrigin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';

  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [settings, setSettings] = useState<PlatformSettings>({
    site_url: '',
    detected_origin: '',
    site_name: 'TeleSync Cloud',
    site_tagline: 'Automated Telegram Multi-Group Publishing',
    logo_url: '',
    favicon_url: '',
    google_login_enabled: '0',
    google_client_id: '',
    google_client_secret_configured: false,
    google_client_secret_preview: '',
    app_base_url: '',
    mtproto_bridge_url: '',
    bridge_secret_configured: false,
    bridge_secret_preview: '',
    bridge_last_status: 'unconfigured',
    bridge_last_latency_ms: '',
    bridge_last_ping_at: '',
    bridge_last_cron_result: '',
    mtproto_bridge_timeout_ms: '3000',
    payment_gateway_url: '',
    default_flood_wait_pause: '1',
    max_cron_batch_size: '25',
    maintenance_mode: '0',
  });
  const [bridgeSecretInput, setBridgeSecretInput] = useState('');
  const [googleSecretInput, setGoogleSecretInput] = useState('');
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'favicon' | null>(null);
  const [removingAsset, setRemovingAsset] = useState<'logo' | 'favicon' | null>(null);
  const [gatewayKeyConfigured, setGatewayKeyConfigured] = useState(false);

  const [loading, setLoading] = useState(true);
  const [runningCron, setRunningCron] = useState(false);
  const [probingBridge, setProbingBridge] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAdmin = useCallback(async () => {
    if (user.role !== 'admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [overviewRes, settingsRes, updateRes] = await Promise.all([
        apiRequest<AdminOverviewData>('/api/admin/overview', token),
        apiRequest<{ settings: PlatformSettings; gatewayApiKeyConfigured: boolean }>(
          '/api/admin/settings',
          token
        ),
        apiRequest<AdminUpdateStatus>('/api/admin/check-update', token).catch(() => null),
      ]);
      setData(overviewRes);
      setSettings((prev) => ({
        ...prev,
        ...settingsRes.settings,
        app_base_url:
          settingsRes.settings.app_base_url || settingsRes.settings.mtproto_bridge_url || '',
      }));
      setGatewayKeyConfigured(settingsRes.gatewayApiKeyConfigured);
      if (updateRes) {
        setUpdateStatus(updateRes);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load admin workspace.',
      });
    } finally {
      setLoading(false);
    }
  }, [token, user.role]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        void loadAdmin();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadAdmin]);

  if (user.role !== 'admin') {
    return (
      <ObsidianCard accent="amber" className="p-8 text-center space-y-3">
        <div className="mx-auto h-12 w-12 rounded-xl bg-amber-500/15 border border-amber-400/25 text-amber-300 flex items-center justify-center">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <h2 className="text-base font-bold text-white">Administrator Access Required</h2>
        <p className="text-xs text-zinc-400 max-w-md mx-auto">
          This workspace is restricted to platform administrators. Sign in with an admin account to
          manage global queues, user plans, server connections, and bridge code.
        </p>
      </ObsidianCard>
    );
  }

  async function handleCopyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2000);
    } catch {
      setFeedback({ type: 'err', text: 'Clipboard access blocked. Please copy manually.' });
    }
  }

  async function handleRunCronDispatch() {
    setRunningCron(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        summary: { dueTasksFound: number; totalSent: number; totalFailed: number };
      }>('/api/admin/cron/dispatch', token, { method: 'POST' });
      setFeedback({
        type: 'ok',
        text: `Queue cycle completed: ${res.summary.dueTasksFound} due task(s), ${res.summary.totalSent} sent, ${res.summary.totalFailed} failed.`,
      });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to trigger queue dispatch.',
      });
    } finally {
      setRunningCron(false);
    }
  }

  async function handleToggleTask(taskId: string) {
    setFeedback(null);
    try {
      await apiRequest(`/api/tasks/${taskId}/toggle`, token, { method: 'POST' });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to toggle task.',
      });
    }
  }

  async function handleUpdateUser(
    targetUser: UserProfile,
    updates: { planId?: string; role?: 'user' | 'admin'; status?: 'active' | 'suspended' }
  ) {
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/users/${targetUser.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          planId: updates.planId ?? targetUser.plan_id,
          role: updates.role ?? targetUser.role,
          status: updates.status ?? targetUser.status,
        }),
      });
      setFeedback({ type: 'ok', text: `Updated ${targetUser.email}.` });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update user.',
      });
    }
  }

  async function handleSavePlan(plan: Plan) {
    setSavingPlanId(plan.id);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/plans/${plan.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          name: plan.name,
          description: plan.description,
          priceBdt: Number(plan.price_bdt),
          maxAccounts: Number(plan.max_accounts),
          maxTasks: Number(plan.max_tasks),
          maxGroupsPerTask: Number(plan.max_groups_per_task),
          allowMtproto: plan.allow_mtproto === 1,
          minIntervalMinutes: Number(plan.min_interval_minutes),
        }),
      });
      setFeedback({ type: 'ok', text: `Saved ${plan.name} limits.` });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save plan.',
      });
    } finally {
      setSavingPlanId(null);
    }
  }

  async function handleSaveSettings(e?: React.FormEvent, successMsg?: string) {
    if (e) e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    try {
      const normalized = settings.app_base_url.trim().replace(/\/+$/, '');
      const normalizedSiteUrl = settings.site_url.trim().replace(/\/+$/, '');
      await apiRequest<{ ok: boolean; normalizedAppBaseUrl?: string; detectedOrigin?: string }>(
        '/api/admin/settings',
        token,
        {
          method: 'PUT',
          body: JSON.stringify({
            site_url: normalizedSiteUrl,
            site_name: settings.site_name.trim() || 'TeleSync Cloud',
            site_tagline: settings.site_tagline.trim(),
            google_login_enabled: settings.google_login_enabled === '1' ? '1' : '0',
            google_client_id: settings.google_client_id.trim(),
            google_client_secret: googleSecretInput.trim() || undefined,
            app_base_url: normalized,
            mtproto_bridge_url: normalized,
            bridge_secret: bridgeSecretInput.trim() || undefined,
            mtproto_bridge_timeout_ms: settings.mtproto_bridge_timeout_ms,
            payment_gateway_url: settings.payment_gateway_url.trim().replace(/\/+$/, ''),
            default_flood_wait_pause: settings.default_flood_wait_pause,
            max_cron_batch_size: settings.max_cron_batch_size,
            maintenance_mode: settings.maintenance_mode,
          }),
        }
      );
      setBridgeSecretInput('');
      setGoogleSecretInput('');
      setFeedback({
        type: 'ok',
        text: successMsg || 'Settings saved securely.',
      });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleUploadBrandAsset(kind: 'logo' | 'favicon', file: File | null) {
    if (!file) return;
    setUploadingAsset(kind);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append('kind', kind);
      formData.append('file', file);
      const res = await apiRequest<{ ok: boolean; url: string }>(
        '/api/admin/branding/upload',
        token,
        {
          method: 'POST',
          body: formData,
        }
      );
      setSettings((prev) => ({
        ...prev,
        ...(kind === 'logo' ? { logo_url: res.url } : { favicon_url: res.url }),
      }));
      setFeedback({
        type: 'ok',
        text:
          kind === 'logo'
            ? 'Site logo uploaded and applied across your workspace.'
            : 'Favicon uploaded and updated across your browser tab.',
      });
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : `Unable to upload ${kind}.`,
      });
    } finally {
      setUploadingAsset(null);
    }
  }

  async function handleRemoveBrandAsset(kind: 'logo' | 'favicon') {
    setRemovingAsset(kind);
    setFeedback(null);
    try {
      await apiRequest<{ ok: boolean }>(`/api/admin/branding/${kind}`, token, {
        method: 'DELETE',
      });
      setSettings((prev) => ({
        ...prev,
        ...(kind === 'logo' ? { logo_url: '' } : { favicon_url: '' }),
      }));
      setFeedback({
        type: 'ok',
        text: kind === 'logo' ? 'Custom logo removed.' : 'Custom favicon removed.',
      });
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : `Unable to remove ${kind}.`,
      });
    } finally {
      setRemovingAsset(null);
    }
  }

  async function handleProbeBridge() {
    setProbingBridge(true);
    setFeedback(null);
    try {
      const res = await apiRequest<KeepAlivePingResult>('/api/admin/bridge/probe', token, {
        method: 'POST',
      });
      setSettings((prev) => ({
        ...prev,
        bridge_last_status: res.status,
        bridge_last_latency_ms: String(res.latencyMs),
        bridge_last_ping_at: res.lastPingAt,
      }));
      setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Keep-alive ping failed.',
      });
    } finally {
      setProbingBridge(false);
    }
  }

  async function handleTriggerUpdate() {
    setTriggeringUpdate(true);
    setUpdateError(null);
    try {
      await apiRequest<{ ok: boolean; message: string }>('/api/admin/trigger-update', token, {
        method: 'POST',
      });
      setUpdateStarted(true);
    } catch (err) {
      setUpdateError(
        err instanceof Error
          ? err.message
          : 'Unable to start the update right now. Please try again shortly.'
      );
    } finally {
      setTriggeringUpdate(false);
    }
  }

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'health', label: 'Global Health' },
    { id: 'users', label: 'Users' },
    { id: 'plans', label: 'Plans' },
    { id: 'orders', label: 'TakaPulse Orders' },
    { id: 'settings', label: 'Settings' },
    { id: 'bridge_code', label: 'Bridge Code' },
  ];

  const effectiveOrigin = (
    settings.site_url.trim().replace(/\/+$/, '') ||
    runtimeOrigin ||
    settings.detected_origin ||
    ''
  ).replace(/\/+$/, '');
  const googleRedirectUri = `${effectiveOrigin}/api/auth/google/callback`;
  const takapulseWebhookUrl = `${effectiveOrigin}/api/billing/webhook/takapulse`;
  const healthEndpointUrl = `${effectiveOrigin}/api/health`;
  const curlHealthSnippet = `curl -s "${healthEndpointUrl}"`;
  const curlMeSnippet = `curl -s "${effectiveOrigin}/api/auth/me" \\\n  -H "Authorization: Bearer YOUR_SESSION_TOKEN"`;
  const curlCronSnippet = `curl -X POST "${effectiveOrigin}/api/admin/cron/dispatch" \\\n  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"`;

  const bridgeFiles: Record<
    BridgeFileKey,
    { filename: string; subtitle: string; code: string }
  > = {
    main_py: {
      filename: 'main.py',
      subtitle: 'FastAPI + Telethon worker (/health, /keep-alive, /auth/send-code, /auth/verify-code, /dispatch)',
      code: generatePythonMainPy(),
    },
    requirements_txt: {
      filename: 'requirements.txt',
      subtitle: 'Pinned Python dependencies for Render / VPS deployment',
      code: generateRequirementsTxt(),
    },
    render_yaml: {
      filename: 'render.yaml',
      subtitle: '1-click Render Web Service blueprint with health check & env var placeholders',
      code: generateRenderYaml(settings.app_base_url || undefined),
    },
  };

  const activeBridgeFile = bridgeFiles[bridgeFile];

  const connStatus = settings.bridge_last_status || 'unconfigured';
  const connVariant: 'active' | 'danger' | 'paused' =
    connStatus === 'online' ? 'active' : connStatus === 'offline' ? 'danger' : 'paused';
  const connLabel =
    connStatus === 'online' ? 'Online' : connStatus === 'offline' ? 'Offline' : 'Not Configured';

  return (
    <div className="space-y-6">
      {/* Admin-only Update Available Banner */}
      <AnimatePresence>
        {updateStatus?.update_available && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <ObsidianCard
              accent={updateStarted ? 'emerald' : 'cyan'}
              className="p-4 sm:p-5 bg-gradient-to-r from-[#0E111B] via-[#0E0F14] to-[#0B1319]"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <span
                    className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                      updateStarted
                        ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                        : 'bg-indigo-500/15 border-indigo-400/30 text-indigo-300'
                    }`}
                  >
                    {triggeringUpdate ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : updateStarted ? (
                      <ShieldCheck className="w-5 h-5" />
                    ) : (
                      <ArrowUpCircle className="w-5 h-5" />
                    )}
                  </span>

                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <StatusPulseDot
                        variant={updateStarted ? 'active' : 'quiet'}
                        label={updateStarted ? 'Update In Progress' : 'Update Available'}
                      />
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#0b0c12] border border-white/10 font-mono text-xs font-semibold text-white tabular-nums">
                        {formatVersionTag(updateStatus.current_version)}
                        <span className="mx-1.5 text-indigo-400">→</span>
                        <span className="text-emerald-300">
                          {formatVersionTag(updateStatus.latest_version)}
                        </span>
                      </span>
                    </div>

                    {triggeringUpdate || updateStarted ? (
                      <p className="text-xs sm:text-sm text-emerald-200 font-medium leading-relaxed">
                        Updating your site... Your data stays completely safe.
                      </p>
                    ) : (
                      <p className="text-xs sm:text-sm text-zinc-300 leading-relaxed">
                        {updateStatus.release_notes ||
                          'A newer release of TeleSync Cloud is ready with performance and reliability improvements.'}
                      </p>
                    )}

                    {updateError && (
                      <p role="alert" className="text-xs text-rose-300 font-medium">
                        {updateError}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {updateStarted ? (
                    <span className="h-10 px-4 rounded-xl bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap">
                      <Check className="w-4 h-4" />
                      Update Triggered
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={triggeringUpdate || !updateStatus.can_trigger_update}
                      onClick={handleTriggerUpdate}
                      className="h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 hover:from-indigo-400 hover:to-violet-400 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap active:scale-[0.98] transition-transform"
                    >
                      {triggeringUpdate ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Updating your site... Your data stays completely safe</span>
                        </>
                      ) : (
                        <>
                          <ArrowUpCircle className="w-4 h-4" />
                          <span>Update Now</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </ObsidianCard>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Admin sub-navigation bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#0f111a] border border-white/10 rounded-xl overflow-x-auto no-scrollbar">
          {tabs.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative px-3.5 py-2 min-h-[38px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="admin-subtab-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-indigo-500/15 border border-indigo-400/35"
                  />
                )}
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={handleRunCronDispatch}
          disabled={runningCron}
          className="px-4 py-2 min-h-[40px] rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 active:scale-[0.98] transition-transform"
        >
          <Activity className="w-4 h-4" />
          {runningCron ? 'Dispatching Queue...' : 'Run Due Queue Now'}
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading || !data ? (
        <ObsidianSkeleton rows={4} />
      ) : (
        <>
          {tab === 'health' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <ScrollReveal>
                  <ObsidianCard accent="indigo" hoverable className="p-4 sm:p-5 h-full">
                    <p className="text-xs text-zinc-400">Total Users</p>
                    <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-white">
                      {data.metrics.totalUsers}
                    </p>
                    <p className="text-xs text-zinc-500 mt-1 tabular-nums">
                      {data.metrics.totalAccounts} linked slots
                    </p>
                  </ObsidianCard>
                </ScrollReveal>

                <ScrollReveal delayMs={45}>
                  <ObsidianCard accent="cyan" hoverable className="p-4 sm:p-5 h-full">
                    <p className="text-xs text-zinc-400">Active Tasks</p>
                    <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-white">
                      {data.metrics.activeTasks}
                    </p>
                    <p className="text-xs text-zinc-500 mt-1 tabular-nums">
                      {data.metrics.totalTasks} total · {data.metrics.floodWaitTasks} flood-wait
                    </p>
                  </ObsidianCard>
                </ScrollReveal>

                <ScrollReveal delayMs={90}>
                  <ObsidianCard accent="emerald" hoverable className="p-4 sm:p-5 h-full">
                    <p className="text-xs text-zinc-400">Global Dispatches</p>
                    <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-white">
                      {data.metrics.totalSent}
                    </p>
                    <p className="text-xs text-zinc-500 mt-1 tabular-nums">
                      {data.metrics.totalFailed} failed
                    </p>
                  </ObsidianCard>
                </ScrollReveal>

                <ScrollReveal delayMs={135}>
                  <ObsidianCard accent="violet" hoverable className="p-4 sm:p-5 h-full">
                    <p className="text-xs text-zinc-400">TakaPulse Revenue</p>
                    <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-white">
                      ৳{data.metrics.paidRevenueBdt.toLocaleString()}
                    </p>
                    <p className="text-xs text-zinc-500 mt-1">Confirmed upgrades</p>
                  </ObsidianCard>
                </ScrollReveal>
              </div>

              <ScrollReveal delayMs={80}>
                <ObsidianCard accent="indigo" className="overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white">Global Task Queue Health</h3>
                    <button
                      type="button"
                      onClick={() => loadAdmin()}
                      className="text-xs font-semibold text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1.5 active:scale-[0.98]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Refresh
                    </button>
                  </div>

                  {data.tasks.length === 0 ? (
                    <p className="p-6 text-xs text-zinc-400">
                      No tasks exist on the platform yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#1A1D29]">
                      {data.tasks.map((task) => (
                        <div
                          key={task.id}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {task.name}{' '}
                              <span className="font-normal text-xs text-zinc-500">
                                ({task.owner_email})
                              </span>
                            </p>
                            <p className="text-xs text-zinc-400 tabular-nums">
                              {task.mode} · Every {formatIntervalLabel(task.interval_minutes)} ·{' '}
                              {task.total_sent} sent · {task.total_failed} failed
                              {task.last_error ? ` · ${task.last_error}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center gap-3 shrink-0">
                            <StatusPulseDot
                              variant={
                                task.status === 'active'
                                  ? 'active'
                                  : task.status === 'flood_wait'
                                    ? 'warning'
                                    : 'paused'
                              }
                              label={task.status}
                            />
                            <button
                              type="button"
                              onClick={() => handleToggleTask(task.id)}
                              className="px-3 py-1.5 min-h-[36px] rounded-xl border border-white/10 bg-[#0b0c12] hover:bg-white/5 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 active:scale-[0.98]"
                            >
                              {task.status === 'active' ? (
                                <>
                                  <Pause className="w-3.5 h-3.5" />
                                  Pause
                                </>
                              ) : (
                                <>
                                  <Play className="w-3.5 h-3.5" />
                                  Resume
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </ObsidianCard>
              </ScrollReveal>
            </div>
          )}

          {tab === 'users' && (
            <ScrollReveal>
              <ObsidianCard accent="indigo" className="overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-white/[0.03] border-b border-white/10 text-[11px] font-semibold text-zinc-400">
                        <th className="py-3.5 px-4">User</th>
                        <th className="py-3.5 px-4">Plan</th>
                        <th className="py-3.5 px-4">Role</th>
                        <th className="py-3.5 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1A1D29]">
                      {data.users.map((u) => (
                        <tr key={u.id} className="hover:bg-white/[0.02] transition-colors">
                          <td className="py-3 px-4">
                            <p className="font-semibold text-white">{u.display_name}</p>
                            <p className="text-zinc-400 font-mono text-[11px]">{u.email}</p>
                          </td>
                          <td className="py-3 px-4">
                            <select
                              aria-label={`Plan for ${u.email}`}
                              value={u.plan_id}
                              onChange={(e) => handleUpdateUser(u, { planId: e.target.value })}
                              className="h-9 px-2.5 bg-[#0b0c12] border border-white/10 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            >
                              {data.plans.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <select
                              aria-label={`Role for ${u.email}`}
                              value={u.role}
                              onChange={(e) =>
                                handleUpdateUser(u, { role: e.target.value as 'user' | 'admin' })
                              }
                              className="h-9 px-2.5 bg-[#0b0c12] border border-white/10 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            >
                              <option value="user">User</option>
                              <option value="admin">Admin</option>
                            </select>
                          </td>
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateUser(u, {
                                  status: u.status === 'active' ? 'suspended' : 'active',
                                })
                              }
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors active:scale-[0.98] ${
                                u.status === 'active'
                                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                              }`}
                            >
                              {u.status === 'active' ? 'Active' : 'Suspended'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </ObsidianCard>
            </ScrollReveal>
          )}

          {tab === 'plans' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {data.plans.map((plan, idx) => (
                <ScrollReveal key={plan.id} delayMs={idx * 55}>
                  <ObsidianCard
                    accent={idx === 1 ? 'cyan' : idx === 2 ? 'violet' : 'indigo'}
                    hoverable
                    className="p-5 space-y-4 h-full flex flex-col justify-between"
                  >
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-white">{plan.name}</h3>
                        <span className="text-xs font-mono text-zinc-500">{plan.slug}</span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <label className="space-y-1">
                          <span className="font-semibold text-zinc-400">Price (BDT)</span>
                          <input
                            type="number"
                            min={0}
                            value={plan.price_bdt}
                            onChange={(e) =>
                              setData((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      plans: prev.plans.map((p) =>
                                        p.id === plan.id
                                          ? { ...p, price_bdt: Number(e.target.value) }
                                          : p
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="w-full h-9 px-2.5 font-mono bg-[#0b0c12] border border-white/10 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-zinc-400">Max Accounts</span>
                          <input
                            type="number"
                            min={1}
                            value={plan.max_accounts}
                            onChange={(e) =>
                              setData((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      plans: prev.plans.map((p) =>
                                        p.id === plan.id
                                          ? { ...p, max_accounts: Number(e.target.value) }
                                          : p
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="w-full h-9 px-2.5 font-mono bg-[#0b0c12] border border-white/10 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-zinc-400">Max Tasks</span>
                          <input
                            type="number"
                            min={1}
                            value={plan.max_tasks}
                            onChange={(e) =>
                              setData((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      plans: prev.plans.map((p) =>
                                        p.id === plan.id
                                          ? { ...p, max_tasks: Number(e.target.value) }
                                          : p
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="w-full h-9 px-2.5 font-mono bg-[#0b0c12] border border-white/10 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </label>
                        <label className="space-y-1">
                          <span className="font-semibold text-zinc-400">Groups / Task</span>
                          <input
                            type="number"
                            min={1}
                            value={plan.max_groups_per_task}
                            onChange={(e) =>
                              setData((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      plans: prev.plans.map((p) =>
                                        p.id === plan.id
                                          ? { ...p, max_groups_per_task: Number(e.target.value) }
                                          : p
                                      ),
                                    }
                                  : prev
                              )
                            }
                            className="w-full h-9 px-2.5 font-mono bg-[#0b0c12] border border-white/10 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </label>
                      </div>

                      <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={plan.allow_mtproto === 1}
                          onChange={(e) =>
                            setData((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    plans: prev.plans.map((p) =>
                                      p.id === plan.id
                                        ? { ...p, allow_mtproto: e.target.checked ? 1 : 0 }
                                        : p
                                    ),
                                  }
                                : prev
                            )
                          }
                          className="h-4 w-4 rounded border-white/10 bg-[#0b0c12] accent-indigo-500"
                        />
                        <span>Allow Personal Account Sync</span>
                      </label>
                    </div>

                    <button
                      type="button"
                      disabled={savingPlanId === plan.id}
                      onClick={() => handleSavePlan(plan)}
                      className="w-full h-10 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingPlanId === plan.id ? 'Saving...' : 'Save Plan Limits'}
                    </button>
                  </ObsidianCard>
                </ScrollReveal>
              ))}
            </div>
          )}

          {tab === 'orders' && (
            <ScrollReveal>
              <ObsidianCard accent="violet" className="overflow-hidden">
                <div className="px-5 py-4 border-b border-white/10">
                  <h3 className="text-sm font-semibold text-white">TakaPulse Payment Orders</h3>
                </div>
                {data.orders.length === 0 ? (
                  <p className="p-6 text-xs text-zinc-400">No TakaPulse payment orders yet.</p>
                ) : (
                  <div className="divide-y divide-[#1A1D29]">
                    {data.orders.map((ord) => (
                      <div
                        key={ord.id}
                        className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-white/[0.02] transition-colors"
                      >
                        <div>
                          <p className="font-semibold text-white">
                            {ord.user_email} · {ord.plan_name} ·{' '}
                            <span className="font-mono tabular-nums text-indigo-300">
                              ৳{ord.amount_bdt.toLocaleString()}
                            </span>
                          </p>
                          <p className="font-mono text-zinc-500 text-[11px]">
                            {ord.gateway_payment_id} · {ord.gateway_response_note}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize whitespace-nowrap ${
                            ord.status === 'paid'
                              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                              : ord.status === 'pending'
                                ? 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                                : 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                          }`}
                        >
                          {ord.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </ObsidianCard>
            </ScrollReveal>
          )}

          {tab === 'settings' && (
            <div className="space-y-6">
              {/* Settings Sub-Navigation */}
              <div className="flex items-center gap-1 p-1 bg-[#0f111a] border border-white/10 rounded-xl overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'branding', label: 'Site Branding', icon: Palette },
                    { id: 'google_login', label: 'Google Login', icon: ShieldCheck },
                    { id: 'webhooks_api', label: 'Domain, Webhooks & API', icon: Globe },
                    { id: 'server_connection', label: 'Server Connection', icon: Server },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = settingsSubTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSettingsSubTab(item.id)}
                      className={`relative px-3.5 py-2 min-h-[38px] rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                        active ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="admin-settings-subtab"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-lg bg-indigo-500/15 border border-indigo-400/35"
                        />
                      )}
                      <Icon className={`relative z-10 w-3.5 h-3.5 ${active ? 'text-indigo-300' : 'text-zinc-500'}`} />
                      <span className="relative z-10">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* 1. SITE BRANDING */}
              {settingsSubTab === 'branding' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <ScrollReveal className="xl:col-span-7">
                    <ObsidianCard accent="indigo" className="p-5 sm:p-6">
                      <form
                        onSubmit={(e) =>
                          handleSaveSettings(e, 'Site branding updated across your platform.')
                        }
                        className="space-y-5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center">
                            <Palette className="w-4 h-4" />
                          </span>
                          <div>
                            <h3 className="text-base font-semibold text-white">
                              White-Label Site Branding
                            </h3>
                            <p className="text-xs text-zinc-400">
                              Customize your platform name, tagline, logo, and browser favicon.
                            </p>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="setting-site-name"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            Site Name
                          </label>
                          <input
                            id="setting-site-name"
                            type="text"
                            required
                            maxLength={80}
                            value={settings.site_name}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, site_name: e.target.value }))
                            }
                            placeholder="TeleSync Cloud"
                            className="w-full h-11 px-3.5 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="setting-site-tagline"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            Site Tagline
                          </label>
                          <input
                            id="setting-site-tagline"
                            type="text"
                            maxLength={160}
                            value={settings.site_tagline}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, site_tagline: e.target.value }))
                            }
                            placeholder="Automated Telegram Multi-Group Publishing"
                            className="w-full h-11 px-3.5 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={savingSettings}
                          className="h-11 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 active:scale-[0.98]"
                        >
                          <Save className="w-4 h-4" />
                          {savingSettings ? 'Saving Branding...' : 'Save Site Identity'}
                        </button>
                      </form>
                    </ObsidianCard>
                  </ScrollReveal>

                  <ScrollReveal delayMs={60} className="xl:col-span-5 space-y-5">
                    {/* Site Logo Upload Card */}
                    <ObsidianCard accent="cyan" className="p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-semibold text-white">Site Logo</h4>
                          <p className="text-[11px] text-zinc-400">
                            PNG, JPG, SVG, or WebP (max 512 KB). Shown in Header, Sidebar, Checkout & Footer.
                          </p>
                        </div>
                        <ImageIcon className="w-4 h-4 text-indigo-400 shrink-0" />
                      </div>

                      <div className="p-4 rounded-xl bg-[#0b0c12] border border-white/10 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          {settings.logo_url ? (
                            <img
                              src={settings.logo_url}
                              alt={`${settings.site_name} logo preview`}
                              className="h-12 w-12 rounded-xl object-contain bg-[#0f111a] border border-white/10 p-1 shrink-0"
                            />
                          ) : (
                            <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-indigo-500/20 to-cyan-500/20 border border-indigo-400/30 text-indigo-300 flex items-center justify-center shrink-0">
                              <ImageIcon className="w-5 h-5" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {settings.logo_url ? 'Custom Logo Active' : 'Default Emblem Active'}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate">
                              {settings.site_name || 'TeleSync Cloud'}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <label className="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98]">
                            {uploadingAsset === 'logo' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>{uploadingAsset === 'logo' ? 'Uploading…' : 'Upload'}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/svg+xml"
                              disabled={uploadingAsset === 'logo'}
                              onChange={(e) => {
                                const file = e.target.files?.[0] ?? null;
                                e.target.value = '';
                                void handleUploadBrandAsset('logo', file);
                              }}
                              className="sr-only"
                            />
                          </label>
                          {settings.logo_url && (
                            <button
                              type="button"
                              disabled={removingAsset === 'logo'}
                              onClick={() => handleRemoveBrandAsset('logo')}
                              aria-label="Remove site logo"
                              className="h-9 px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </ObsidianCard>

                    {/* Favicon Upload Card */}
                    <ObsidianCard accent="violet" className="p-5 space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h4 className="text-sm font-semibold text-white">Browser Favicon</h4>
                          <p className="text-[11px] text-zinc-400">
                            PNG, ICO, or SVG (max 512 KB). Injected automatically into the browser tab.
                          </p>
                        </div>
                        <Sparkles className="w-4 h-4 text-violet-400 shrink-0" />
                      </div>

                      <div className="p-4 rounded-xl bg-[#0b0c12] border border-white/10 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-3 min-w-0">
                          {settings.favicon_url ? (
                            <img
                              src={settings.favicon_url}
                              alt="Favicon preview"
                              className="h-10 w-10 rounded-lg object-contain bg-[#0f111a] border border-white/10 p-1 shrink-0"
                            />
                          ) : (
                            <div className="h-10 w-10 rounded-lg bg-[#0f111a] border border-white/10 text-zinc-400 flex items-center justify-center shrink-0">
                              <Globe className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {settings.favicon_url ? 'Custom Favicon Active' : 'Default Icon'}
                            </p>
                            <p className="text-[11px] text-zinc-500">Recommended 32×32 or 64×64</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <label className="h-9 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer active:scale-[0.98]">
                            {uploadingAsset === 'favicon' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>{uploadingAsset === 'favicon' ? 'Uploading…' : 'Upload'}</span>
                            <input
                              type="file"
                              accept="image/png,image/x-icon,image/vnd.microsoft.icon,image/svg+xml,.ico"
                              disabled={uploadingAsset === 'favicon'}
                              onChange={(e) => {
                                const file = e.target.files?.[0] ?? null;
                                e.target.value = '';
                                void handleUploadBrandAsset('favicon', file);
                              }}
                              className="sr-only"
                            />
                          </label>
                          {settings.favicon_url && (
                            <button
                              type="button"
                              disabled={removingAsset === 'favicon'}
                              onClick={() => handleRemoveBrandAsset('favicon')}
                              aria-label="Remove favicon"
                              className="h-9 px-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 text-xs font-semibold inline-flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </ObsidianCard>
                  </ScrollReveal>
                </div>
              )}

              {/* 2. GOOGLE LOGIN (OAUTH 2.0) */}
              {settingsSubTab === 'google_login' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <ScrollReveal className="xl:col-span-8">
                    <ObsidianCard accent="emerald" className="p-5 sm:p-6">
                      <form
                        onSubmit={(e) =>
                          handleSaveSettings(e, 'Google Login credentials saved securely.')
                        }
                        className="space-y-5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <span className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 flex items-center justify-center">
                              <ShieldCheck className="w-4 h-4" />
                            </span>
                            <div>
                              <h3 className="text-base font-semibold text-white">
                                Google Login (OAuth 2.0)
                              </h3>
                              <p className="text-xs text-zinc-400">
                                Let customers sign in or register in 1 click using their Google account.
                              </p>
                            </div>
                          </div>

                          <label className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#0b0c12] border border-white/10 cursor-pointer shrink-0">
                            <input
                              type="checkbox"
                              checked={settings.google_login_enabled === '1'}
                              onChange={(e) =>
                                setSettings((s) => ({
                                  ...s,
                                  google_login_enabled: e.target.checked ? '1' : '0',
                                }))
                              }
                              className="h-4 w-4 rounded border-white/10 bg-[#0b0c12] accent-emerald-500"
                            />
                            <span className="text-xs font-semibold text-white">
                              {settings.google_login_enabled === '1' ? 'Enabled' : 'Disabled'}
                            </span>
                          </label>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="setting-google-client-id"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            Google Client ID
                          </label>
                          <input
                            id="setting-google-client-id"
                            type="text"
                            value={settings.google_client_id}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, google_client_id: e.target.value }))
                            }
                            placeholder="1234567890-xxxxxxxx.apps.googleusercontent.com"
                            className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="setting-google-client-secret"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            Google Client Secret (Protected &amp; Masked)
                          </label>
                          <input
                            id="setting-google-client-secret"
                            type="password"
                            value={googleSecretInput}
                            onChange={(e) => setGoogleSecretInput(e.target.value)}
                            placeholder={
                              settings.google_client_secret_configured
                                ? `Configured (${settings.google_client_secret_preview || 'masked'}) — leave blank to keep`
                                : 'GOCSPX-xxxxxxxxxxxxxxxxxxxxxxxx'
                            }
                            className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
                          />
                          <p className="text-[11px] text-zinc-500">
                            Stored encrypted at rest and never exposed to browsers.
                          </p>
                        </div>

                        {/* Auto-detected Copyable Redirect URI */}
                        <div className="space-y-1.5">
                          <span className="block text-xs font-semibold text-zinc-300">
                            Authorized Redirect URI (Auto-Detected)
                          </span>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              readOnly
                              value={googleRedirectUri}
                              aria-label="Google Authorized Redirect URI"
                              className="flex-1 h-11 px-3.5 text-xs sm:text-sm font-mono bg-[#09090b] border border-white/10 rounded-xl text-indigo-300 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText('google_redirect_uri', googleRedirectUri)
                              }
                              className="h-11 px-4 rounded-xl border border-indigo-400/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-xs font-semibold text-indigo-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
                            >
                              {copiedKey === 'google_redirect_uri' ? (
                                <>
                                  <Check className="w-4 h-4" /> Copied URI
                                </>
                              ) : (
                                <>
                                  <Copy className="w-4 h-4" /> Copy URI
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={savingSettings}
                          className="h-11 px-5 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 active:scale-[0.98]"
                        >
                          <Save className="w-4 h-4" />
                          {savingSettings ? 'Saving Google Login...' : 'Save Google Login Settings'}
                        </button>
                      </form>
                    </ObsidianCard>
                  </ScrollReveal>

                  <ScrollReveal delayMs={60} className="xl:col-span-4 space-y-4">
                    <ObsidianCard accent="indigo" className="p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-white">Google Cloud Setup</h4>
                        <StatusPulseDot
                          variant={
                            settings.google_login_enabled === '1' &&
                            Boolean(settings.google_client_id) &&
                            Boolean(settings.google_client_secret_configured)
                              ? 'active'
                              : 'paused'
                          }
                          label={
                            settings.google_login_enabled === '1' &&
                            Boolean(settings.google_client_id) &&
                            Boolean(settings.google_client_secret_configured)
                              ? 'Live'
                              : 'Inactive'
                          }
                        />
                      </div>
                      <ol className="space-y-2 text-xs text-zinc-400 list-decimal list-inside leading-relaxed">
                        <li>
                          Open <span className="text-white font-semibold">Google Cloud Console</span> →
                          APIs &amp; Services → Credentials.
                        </li>
                        <li>
                          Create an <span className="text-white font-semibold">OAuth 2.0 Client ID</span>{' '}
                          (Web application).
                        </li>
                        <li>
                          Paste the copyable <span className="text-indigo-300 font-semibold">Authorized Redirect URI</span>{' '}
                          shown on the left.
                        </li>
                        <li>
                          Copy your Client ID &amp; Client Secret here, toggle{' '}
                          <span className="text-emerald-300 font-semibold">Enabled</span>, and click Save.
                        </li>
                      </ol>
                    </ObsidianCard>
                  </ScrollReveal>
                </div>
              )}

              {/* 3. DOMAIN, WEBHOOKS & COPYABLE API DOCS */}
              {settingsSubTab === 'webhooks_api' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <ScrollReveal className="xl:col-span-6 space-y-5">
                    <ObsidianCard accent="cyan" className="p-5 sm:p-6">
                      <form
                        onSubmit={(e) =>
                          handleSaveSettings(e, 'Domain and webhook settings saved.')
                        }
                        className="space-y-5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center">
                            <Globe className="w-4 h-4" />
                          </span>
                          <div>
                            <h3 className="text-base font-semibold text-white">
                              Live Domain &amp; Webhook URLs
                            </h3>
                            <p className="text-xs text-zinc-400">
                              Automatically detected from your active domain with an optional custom override.
                            </p>
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-[#0b0c12] border border-white/10 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold text-zinc-400">
                              Active Detected Origin
                            </p>
                            <p className="text-xs sm:text-sm font-mono text-emerald-300 truncate mt-0.5">
                              {effectiveOrigin || 'Detecting live origin…'}
                            </p>
                          </div>
                          <StatusPulseDot variant="active" label="Auto" />
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="setting-site-url"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            Optional Site URL Override (Leave blank for automatic detection)
                          </label>
                          <input
                            id="setting-site-url"
                            type="url"
                            value={settings.site_url}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, site_url: e.target.value }))
                            }
                            placeholder={runtimeOrigin || 'https://yourdomain.com'}
                            className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                        </div>

                        <button
                          type="submit"
                          disabled={savingSettings}
                          className="h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 active:scale-[0.98]"
                        >
                          <Save className="w-4 h-4" />
                          {savingSettings ? 'Saving…' : 'Save Domain Override'}
                        </button>
                      </form>
                    </ObsidianCard>

                    <ObsidianCard accent="indigo" className="p-5 space-y-3.5">
                      <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        <Link2 className="w-4 h-4 text-indigo-400" />
                        Callback &amp; Webhook Endpoints
                      </div>

                      {[
                        {
                          key: 'wh_takapulse',
                          label: 'TakaPulse Payment Webhook',
                          url: takapulseWebhookUrl,
                        },
                        {
                          key: 'wh_google_cb',
                          label: 'Google OAuth Redirect URI',
                          url: googleRedirectUri,
                        },
                        {
                          key: 'wh_health',
                          label: 'Service Health Check',
                          url: healthEndpointUrl,
                        },
                      ].map((ep) => (
                        <div key={ep.key} className="space-y-1">
                          <span className="text-[11px] font-semibold text-zinc-400">
                            {ep.label}
                          </span>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 px-3 py-2 rounded-lg bg-[#09090b] border border-white/10 text-[11px] font-mono text-zinc-200 truncate">
                              {ep.url}
                            </code>
                            <button
                              type="button"
                              onClick={() => handleCopyText(ep.key, ep.url)}
                              className="h-8 px-2.5 rounded-lg border border-white/10 bg-[#0b0c12] hover:bg-white/5 text-xs font-semibold text-indigo-300 inline-flex items-center gap-1 shrink-0"
                            >
                              {copiedKey === ep.key ? (
                                <>
                                  <Check className="w-3.5 h-3.5" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" /> Copy
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                    </ObsidianCard>
                  </ScrollReveal>

                  <ScrollReveal delayMs={60} className="xl:col-span-6">
                    <ObsidianCard accent="violet" className="p-5 sm:p-6 space-y-4">
                      <div>
                        <h3 className="text-base font-semibold text-white">
                          Dynamic API Examples (cURL)
                        </h3>
                        <p className="text-xs text-zinc-400">
                          Ready-to-run snippets automatically pointed at your live site domain.
                        </p>
                      </div>

                      {[
                        {
                          key: 'curl_health',
                          title: '1. Verify Platform Availability',
                          code: curlHealthSnippet,
                        },
                        {
                          key: 'curl_me',
                          title: '2. Fetch Authenticated Workspace Summary',
                          code: curlMeSnippet,
                        },
                        {
                          key: 'curl_cron',
                          title: '3. Trigger Scheduled Queue Dispatch (Admin)',
                          code: curlCronSnippet,
                        },
                      ].map((snippet) => (
                        <div key={snippet.key} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-zinc-300">
                              {snippet.title}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyText(snippet.key, snippet.code)}
                              className="text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 inline-flex items-center gap-1"
                            >
                              {copiedKey === snippet.key ? (
                                <>
                                  <Check className="w-3 h-3" /> Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" /> Copy cURL
                                </>
                              )}
                            </button>
                          </div>
                          <pre className="p-3.5 rounded-xl bg-[#09090b] border border-white/10 text-[11px] font-mono text-zinc-200 overflow-x-auto leading-relaxed">
                            <code>{snippet.code}</code>
                          </pre>
                        </div>
                      ))}
                    </ObsidianCard>
                  </ScrollReveal>
                </div>
              )}

              {/* 4. SERVER CONNECTION & GATEWAY */}
              {settingsSubTab === 'server_connection' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <ScrollReveal className="xl:col-span-8">
                    <ObsidianCard accent="cyan" className="p-5 sm:p-6">
                      <form
                        onSubmit={(e) =>
                          handleSaveSettings(
                            e,
                            'Server connection and gateway settings saved securely.'
                          )
                        }
                        className="space-y-5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center">
                            <SlidersHorizontal className="w-4 h-4" />
                          </span>
                          <div>
                            <h3 className="text-base font-semibold text-white">
                              Server Connection &amp; Gateway Settings
                            </h3>
                            <p className="text-xs text-zinc-400">
                              Configure the external Python MTProto bridge (Render / VPS) and
                              TakaPulse billing endpoint.
                            </p>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="setting-app-base-url"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            Python Server Base URL (
                            <code className="font-mono text-indigo-300">app_base_url</code>)
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              id="setting-app-base-url"
                              type="url"
                              value={settings.app_base_url}
                              onChange={(e) =>
                                setSettings((s) => ({
                                  ...s,
                                  app_base_url: e.target.value,
                                  mtproto_bridge_url: e.target.value,
                                }))
                              }
                              placeholder="https://my-tg-bridge.onrender.com"
                              className="flex-1 h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            />
                            <button
                              type="button"
                              disabled={probingBridge}
                              onClick={handleProbeBridge}
                              className="h-11 px-4 rounded-xl border border-white/10 bg-[#0b0c12] hover:bg-white/5 disabled:opacity-60 text-xs font-semibold text-indigo-300 inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
                            >
                              <Server className="w-4 h-4" />
                              {probingBridge ? 'Pinging...' : 'Test Ping'}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="setting-bridge-secret"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            Internal Bridge Secret (
                            <code className="font-mono text-indigo-300">X-Bridge-Secret</code>)
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              id="setting-bridge-secret"
                              type="password"
                              value={bridgeSecretInput}
                              onChange={(e) => setBridgeSecretInput(e.target.value)}
                              placeholder={
                                settings.bridge_secret_configured
                                  ? `Configured (${settings.bridge_secret_preview || 'masked'}) — leave blank to keep`
                                  : 'Enter or generate a 16+ char shared secret'
                              }
                              className="flex-1 h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const nextSecret = generateRandomSecret(40);
                                setBridgeSecretInput(nextSecret);
                                void handleCopyText('generated_secret', nextSecret);
                                setFeedback({
                                  type: 'ok',
                                  text: 'Generated a strong bridge secret and copied it to your clipboard. Save settings to activate it.',
                                });
                              }}
                              className="h-11 px-4 rounded-xl border border-indigo-400/30 bg-indigo-500/15 hover:bg-indigo-500/25 text-xs font-semibold text-indigo-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
                            >
                              <Sparkles className="w-4 h-4" />
                              Generate Secret
                            </button>
                          </div>
                          {bridgeSecretInput && (
                            <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-amber-300">
                              <span className="truncate font-mono">
                                New secret ready (click Save to store encrypted)
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopyText('new_secret', bridgeSecretInput)}
                                className="inline-flex items-center gap-1 font-semibold text-indigo-300 hover:text-indigo-200 shrink-0"
                              >
                                {copiedKey === 'new_secret' ? (
                                  <>
                                    <Check className="w-3 h-3" /> Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" /> Copy
                                  </>
                                )}
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="setting-gateway-url"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            TakaPulse Payment Gateway Base URL
                          </label>
                          <input
                            id="setting-gateway-url"
                            type="url"
                            value={settings.payment_gateway_url}
                            onChange={(e) =>
                              setSettings((s) => ({ ...s, payment_gateway_url: e.target.value }))
                            }
                            placeholder="https://pay.takapulse.com"
                            className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                          <p className="text-[11px] text-zinc-500">
                            Calls <code className="font-mono text-zinc-300">POST /api/v1/payment/create</code> with{' '}
                            <code className="font-mono text-zinc-300">X-API-Key</code> (
                            {gatewayKeyConfigured ? (
                              <span className="text-emerald-400">API Key configured</span>
                            ) : (
                              <span className="text-amber-400">Set PAYMENT_GATEWAY_API_KEY in env</span>
                            )}
                            ).
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label
                              htmlFor="setting-timeout"
                              className="block text-xs font-semibold text-zinc-300"
                            >
                              Bridge Timeout (ms, max 3000)
                            </label>
                            <input
                              id="setting-timeout"
                              type="number"
                              min={500}
                              max={3000}
                              value={settings.mtproto_bridge_timeout_ms}
                              onChange={(e) =>
                                setSettings((s) => ({
                                  ...s,
                                  mtproto_bridge_timeout_ms: e.target.value,
                                }))
                              }
                              className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label
                              htmlFor="setting-batch"
                              className="block text-xs font-semibold text-zinc-300"
                            >
                              Max Tasks per Scheduled Tick
                            </label>
                            <input
                              id="setting-batch"
                              type="number"
                              min={1}
                              max={50}
                              value={settings.max_cron_batch_size}
                              onChange={(e) =>
                                setSettings((s) => ({ ...s, max_cron_batch_size: e.target.value }))
                              }
                              className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            />
                          </div>
                        </div>

                        <label className="flex items-center gap-2.5 text-xs text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={settings.maintenance_mode === '1'}
                            onChange={(e) =>
                              setSettings((s) => ({
                                ...s,
                                maintenance_mode: e.target.checked ? '1' : '0',
                              }))
                            }
                            className="h-4 w-4 rounded border-white/10 bg-[#0b0c12] accent-indigo-500"
                          />
                          <span>Pause all background dispatching (Maintenance Mode)</span>
                        </label>

                        <button
                          type="submit"
                          disabled={savingSettings}
                          className="h-11 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 active:scale-[0.98]"
                        >
                          <Save className="w-4 h-4" />
                          {savingSettings ? 'Saving Settings...' : 'Save Server Connection'}
                        </button>
                      </form>
                    </ObsidianCard>
                  </ScrollReveal>

                  {/* Live Keep-Alive Status Card */}
                  <ScrollReveal delayMs={70} className="xl:col-span-4 space-y-4">
                    <ObsidianCard
                      accent={
                        connStatus === 'online'
                          ? 'emerald'
                          : connStatus === 'offline'
                            ? 'rose'
                            : 'amber'
                      }
                      className="p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-white">Bridge Keep-Alive</h4>
                        <StatusPulseDot variant={connVariant} label={connLabel} />
                      </div>

                      <dl className="space-y-3 text-xs">
                        <div className="flex items-center justify-between py-2 border-b border-[#1A1D29]">
                          <dt className="text-zinc-400">Last Latency</dt>
                          <dd className="font-mono tabular-nums text-white">
                            {settings.bridge_last_latency_ms
                              ? `${settings.bridge_last_latency_ms} ms`
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2 border-b border-[#1A1D29]">
                          <dt className="text-zinc-400">Last Ping</dt>
                          <dd className="font-mono text-zinc-200">
                            {settings.bridge_last_ping_at
                              ? formatRelativeTime(settings.bridge_last_ping_at)
                              : 'Never'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2 border-b border-[#1A1D29]">
                          <dt className="text-zinc-400">Shared Secret</dt>
                          <dd className="font-mono text-zinc-200">
                            {settings.bridge_secret_configured
                              ? settings.bridge_secret_preview || 'Configured'
                              : 'Missing'}
                          </dd>
                        </div>
                        <div className="space-y-1 pt-1">
                          <dt className="text-zinc-400">Last 5m Scheduled Keep-Alive</dt>
                          <dd className="p-2.5 rounded-lg bg-[#0b0c12] border border-white/10 font-mono text-[11px] text-zinc-300 leading-relaxed">
                            {settings.bridge_last_cron_result ||
                              'No automated 5-minute keep-alive ping recorded yet.'}
                          </dd>
                        </div>
                      </dl>
                    </ObsidianCard>

                    <ObsidianCard accent="indigo" className="p-5 space-y-2.5">
                      <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        <KeyRound className="w-4 h-4 text-indigo-400" />
                        Quick Setup Flow
                      </div>
                      <ol className="space-y-2 text-xs text-zinc-400 list-decimal list-inside leading-relaxed">
                        <li>
                          Open the <span className="text-white font-semibold">Bridge Code</span> tab
                          and copy all 3 files.
                        </li>
                        <li>
                          Deploy to Render or VPS with{' '}
                          <code className="font-mono text-indigo-300">TG_API_ID</code>,{' '}
                          <code className="font-mono text-indigo-300">TG_API_HASH</code>, and{' '}
                          <code className="font-mono text-indigo-300">BRIDGE_SECRET</code>.
                        </li>
                        <li>
                          Paste your service URL above, click{' '}
                          <span className="text-white font-semibold">Save</span>, then{' '}
                          <span className="text-white font-semibold">Test Ping</span>.
                        </li>
                      </ol>
                    </ObsidianCard>
                  </ScrollReveal>
                </div>
              )}
            </div>
          )}

          {tab === 'bridge_code' && (
            <ScrollReveal>
              <ObsidianCard accent="cyan" className="overflow-hidden">
                <div className="p-5 border-b border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <span className="h-10 w-10 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                      <Code2 className="w-5 h-5" />
                    </span>
                    <div>
                      <h3 className="text-base font-semibold text-white">
                        Admin Python MTProto Bridge Generator
                      </h3>
                      <p className="text-xs text-zinc-400">
                        Deploy this standalone FastAPI + Telethon worker once so end-users can log in
                        with phone number + OTP directly from the web UI without API keys.
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopyText(bridgeFile, activeBridgeFile.code)}
                    className="h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 active:scale-[0.98]"
                  >
                    {copiedKey === bridgeFile ? (
                      <>
                        <Check className="w-4 h-4" />
                        Copied {activeBridgeFile.filename}
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        Copy {activeBridgeFile.filename}
                      </>
                    )}
                  </button>
                </div>

                {/* File selector tabs */}
                <div className="px-5 pt-3 border-b border-white/10 bg-white/[0.03] flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {(
                    [
                      { key: 'main_py', label: 'main.py' },
                      { key: 'requirements_txt', label: 'requirements.txt' },
                      { key: 'render_yaml', label: 'render.yaml' },
                    ] as const
                  ).map((file) => {
                    const active = bridgeFile === file.key;
                    return (
                      <button
                        key={file.key}
                        type="button"
                        onClick={() => setBridgeFile(file.key)}
                        className={`relative px-3.5 py-2.5 text-xs font-mono font-semibold whitespace-nowrap transition-colors ${
                          active ? 'text-indigo-300' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {file.label}
                        {active && (
                          <motion.span
                            layoutId="bridge-file-underline"
                            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                            className="absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-indigo-400 to-cyan-400"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="px-5 py-2.5 bg-[#0b0c12] border-b border-[#1A1D29] text-[11px] text-zinc-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span>{activeBridgeFile.subtitle}</span>
                  <span className="font-mono text-zinc-500">
                    Env vars: TG_API_ID · TG_API_HASH · BRIDGE_SECRET
                  </span>
                </div>

                <pre className="p-5 bg-[#09090b] text-xs font-mono text-zinc-200 overflow-x-auto max-h-[540px] leading-relaxed">
                  <code>{activeBridgeFile.code}</code>
                </pre>
              </ObsidianCard>
            </ScrollReveal>
          )}
        </>
      )}
    </div>
  );
}
