'use client';

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowUpCircle,
  Bot,
  Check,
  Copy,
  CreditCard,
  Eye,
  EyeOff,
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
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import AdminSystemLogsTab from './AdminSystemLogsTab';
import {
  sanitizeSelectedUserIds,
  toggleSelectAllUsers,
  toggleUserSelection,
} from '@/lib/admin-users';
import { formatIntervalLabel } from '@/lib/spintax';
import type {
  AdminUpdateStatus,
  BridgeHealthPublic,
  PaymentOrder,
  Plan,
  PlatformSettings,
  SubscriptionOrder,
  TakaPulsePaymentSettings,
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
  subscriptionOrders: SubscriptionOrder[];
  plans: Plan[];
  users: Array<UserProfile & { plan_name: string }>;
}

type AdminTab =
  | 'health'
  | 'users'
  | 'subscriptions'
  | 'plans'
  | 'orders'
  | 'userbot'
  | 'logs'
  | 'settings';
type SettingsSubTab =
  | 'branding'
  | 'google_login'
  | 'takapulse'
  | 'webhooks_api'
  | 'server_connection';

function formatVersionTag(version: string): string {
  const clean = version.trim().replace(/^v/i, '');
  return clean ? `v${clean}` : 'v1.0.0';
}

export default function AdminSection({ token, user, onRefreshParent }: AdminSectionProps) {
  const [tab, setTab] = useState<AdminTab>('health');
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>('branding');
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
    bridge_last_status: 'offline',
    bridge_last_latency_ms: '',
    bridge_last_ping_at: '',
    mtproto_bridge_timeout_ms: '3000',
    payment_gateway_url: '',
    default_flood_wait_pause: '1',
    max_cron_batch_size: '25',
    maintenance_mode: '0',
  });
  const [googleSecretInput, setGoogleSecretInput] = useState('');
  const [takapulseSettings, setTakapulseSettings] = useState<TakaPulsePaymentSettings>({
    takapulse_enabled: '0',
    takapulse_base_url: '',
    has_brand_key: false,
    brand_key_preview: '',
    detected_origin: '',
  });
  const [brandKeyInput, setBrandKeyInput] = useState('');
  const [showBrandKey, setShowBrandKey] = useState(false);
  const [savingPaymentSettings, setSavingPaymentSettings] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState<'logo' | 'favicon' | null>(null);
  const [removingAsset, setRemovingAsset] = useState<'logo' | 'favicon' | null>(null);
  const [gatewayKeyConfigured, setGatewayKeyConfigured] = useState(false);

  const [loading, setLoading] = useState(true);
  const [runningCron, setRunningCron] = useState(false);
  const [probingBridge, setProbingBridge] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);
  const [processingSubOrderId, setProcessingSubOrderId] = useState<string | null>(null);
  const [updatingSubUserId, setUpdatingSubUserId] = useState<string | null>(null);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [bulkPlanId, setBulkPlanId] = useState('');
  const [bulkAssigningPlan, setBulkAssigningPlan] = useState(false);
  const [userbotApiKey, setUserbotApiKey] = useState('');
  const [userbotKeyUpdatedAt, setUserbotKeyUpdatedAt] = useState<string | null>(null);
  const [showUserbotKey, setShowUserbotKey] = useState(false);
  const [regeneratingUserbotKey, setRegeneratingUserbotKey] = useState(false);
  const [savingUserbotSettings, setSavingUserbotSettings] = useState(false);
  const [userbotOfflineSettings, setUserbotOfflineSettings] = useState({
    offline_channel_id: '',
    offline_post_ids: '',
    offline_minutes: 30,
    autopilot: false,
    updated_at: null as string | null,
  });
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadAdmin = useCallback(async () => {
    if (user.role !== 'admin') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [overviewRes, settingsRes, paymentSettingsRes, updateRes, userbotKeyRes] =
        await Promise.all([
          apiRequest<AdminOverviewData>('/api/admin/overview', token),
          apiRequest<{ settings: PlatformSettings; gatewayApiKeyConfigured: boolean }>(
            '/api/admin/settings',
            token
          ),
          apiRequest<TakaPulsePaymentSettings>('/api/admin/payment-settings', token).catch(() => null),
          apiRequest<AdminUpdateStatus>('/api/admin/check-update', token).catch(() => null),
          apiRequest<{
            ok: boolean;
            apiKey: string;
            updatedAt: string;
            settings?: {
              offline_channel_id: string;
              offline_post_ids: Array<number | string>;
              offline_minutes: number;
              autopilot: boolean;
              updated_at: string | null;
            };
          }>('/api/admin/userbot-key', token).catch(() => null),
        ]);
      setData(overviewRes);
      setSettings((prev) => ({
        ...prev,
        ...settingsRes.settings,
      }));
      setGatewayKeyConfigured(settingsRes.gatewayApiKeyConfigured);
      if (paymentSettingsRes) {
        setTakapulseSettings(paymentSettingsRes);
      }
      if (updateRes) {
        setUpdateStatus(updateRes);
      }
      if (userbotKeyRes?.apiKey) {
        setUserbotApiKey(userbotKeyRes.apiKey);
        setUserbotKeyUpdatedAt(userbotKeyRes.updatedAt || null);
        if (userbotKeyRes.settings) {
          setUserbotOfflineSettings({
            offline_channel_id: userbotKeyRes.settings.offline_channel_id || '',
            offline_post_ids: (userbotKeyRes.settings.offline_post_ids || []).join(', '),
            offline_minutes: Number(userbotKeyRes.settings.offline_minutes || 30),
            autopilot: Boolean(userbotKeyRes.settings.autopilot),
            updated_at: userbotKeyRes.settings.updated_at || null,
          });
        }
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
          manage global queues, user plans, server connections, and payment gateways.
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

  async function handleBulkAssignPlan(targetIds: string[], planId: string) {
    if (targetIds.length === 0 || !planId || bulkAssigningPlan) return;
    setBulkAssigningPlan(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        affected: number;
        planId: string;
        planName: string;
      }>('/api/admin/users/bulk-plan', token, {
        method: 'POST',
        body: JSON.stringify({
          userIds: targetIds,
          planId,
        }),
      });
      setSelectedUserIds([]);
      setFeedback({
        type: 'ok',
        text: `Assigned ${res.planName} to ${res.affected} selected user${res.affected === 1 ? '' : 's'}.`,
      });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to assign plan to selected users.',
      });
    } finally {
      setBulkAssigningPlan(false);
    }
  }

  async function handleApproveSubscription(orderId: string) {
    setProcessingSubOrderId(orderId);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/subscriptions/${orderId}/approve`, token, {
        method: 'POST',
      });
      setFeedback({ type: 'ok', text: 'Approved 30-day subscription request.' });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to approve subscription request.',
      });
    } finally {
      setProcessingSubOrderId(null);
    }
  }

  async function handleRejectSubscription(orderId: string) {
    setProcessingSubOrderId(orderId);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/subscriptions/${orderId}/reject`, token, {
        method: 'POST',
      });
      setFeedback({ type: 'ok', text: 'Rejected subscription request.' });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reject subscription request.',
      });
    } finally {
      setProcessingSubOrderId(null);
    }
  }

  async function handleUserSubscriptionAction(
    targetUser: UserProfile,
    action: 'extend_30d' | 'activate' | 'expire'
  ) {
    setUpdatingSubUserId(targetUser.id);
    setFeedback(null);
    try {
      await apiRequest(`/api/admin/users/${targetUser.id}/subscription`, token, {
        method: 'POST',
        body: JSON.stringify({
          action,
          planId: targetUser.plan_id,
        }),
      });
      const actionLabel =
        action === 'extend_30d'
          ? 'Extended +30 days'
          : action === 'activate'
            ? 'Activated 30-day plan'
            : 'Expired subscription';
      setFeedback({ type: 'ok', text: `${actionLabel} for ${targetUser.email}.` });
      await loadAdmin();
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update user subscription.',
      });
    } finally {
      setUpdatingSubUserId(null);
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
      const normalizedSiteUrl = settings.site_url.trim().replace(/\/+$/, '');
      await apiRequest<{ ok: boolean; detectedOrigin?: string }>(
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
            mtproto_bridge_timeout_ms: settings.mtproto_bridge_timeout_ms,
            payment_gateway_url: settings.payment_gateway_url.trim().replace(/\/+$/, ''),
            default_flood_wait_pause: settings.default_flood_wait_pause,
            max_cron_batch_size: settings.max_cron_batch_size,
            maintenance_mode: settings.maintenance_mode,
          }),
        }
      );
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
      const res = await apiRequest<BridgeHealthPublic>('/api/admin/bridge-health', token, {
        method: 'POST',
      });
      setSettings((prev) => ({
        ...prev,
        bridge_last_status: res.status,
        bridge_last_latency_ms: String(res.latencyMs),
        bridge_last_ping_at: res.lastCheckedAt,
      }));
      setFeedback({
        type: res.ok ? 'ok' : 'err',
        text: res.ok ? `Bridge Connected (${res.latencyMs}ms)` : 'Bridge Offline',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Connection test failed.',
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

  async function handleSaveTakaPulseSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingPaymentSettings(true);
    setFeedback(null);
    try {
      const normalizedBaseUrl = takapulseSettings.takapulse_base_url.trim().replace(/\/+$/, '');
      const res = await apiRequest<{
        ok: boolean;
        takapulse_enabled: string;
        takapulse_base_url: string;
        has_brand_key: boolean;
        brand_key_preview?: string;
      }>('/api/admin/payment-settings', token, {
        method: 'POST',
        body: JSON.stringify({
          takapulse_enabled: takapulseSettings.takapulse_enabled === '1' ? '1' : '0',
          takapulse_base_url: normalizedBaseUrl,
          takapulse_brand_key: brandKeyInput.trim() || undefined,
        }),
      });
      setTakapulseSettings((prev) => ({
        ...prev,
        takapulse_enabled: res.takapulse_enabled,
        takapulse_base_url: res.takapulse_base_url,
        has_brand_key: res.has_brand_key,
        brand_key_preview: res.brand_key_preview || prev.brand_key_preview,
      }));
      setSettings((prev) => ({
        ...prev,
        payment_gateway_url: res.takapulse_base_url,
      }));
      setBrandKeyInput('');
      setShowBrandKey(false);
      setFeedback({
        type: 'ok',
        text: 'TakaPulse payment gateway settings saved securely.',
      });
      await onRefreshParent();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save TakaPulse payment settings.',
      });
    } finally {
      setSavingPaymentSettings(false);
    }
  }

  async function handleRegenerateUserbotKey() {
    setRegeneratingUserbotKey(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; apiKey: string; updatedAt: string }>(
        '/api/admin/userbot-key/regenerate',
        token,
        { method: 'POST' }
      );
      setUserbotApiKey(res.apiKey);
      setUserbotKeyUpdatedAt(res.updatedAt);
      setShowUserbotKey(true);
      setFeedback({
        type: 'ok',
        text: 'Generated a new Userbot API Key. Re-run .tsconnect on your userbot to connect.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to regenerate userbot API key.',
      });
    } finally {
      setRegeneratingUserbotKey(false);
    }
  }

  async function handleSaveUserbotSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingUserbotSettings(true);
    setFeedback(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        offline_channel_id: string;
        offline_post_ids: Array<number | string>;
        offline_minutes: number;
        autopilot: boolean;
        updated_at: string | null;
      }>('/api/admin/userbot-settings', token, {
        method: 'PUT',
        body: JSON.stringify({
          offline_channel_id: userbotOfflineSettings.offline_channel_id.trim(),
          offline_post_ids: userbotOfflineSettings.offline_post_ids,
          offline_minutes: Number(userbotOfflineSettings.offline_minutes || 30),
          autopilot: userbotOfflineSettings.autopilot,
        }),
      });
      setUserbotOfflineSettings({
        offline_channel_id: res.offline_channel_id || '',
        offline_post_ids: (res.offline_post_ids || []).join(', '),
        offline_minutes: Number(res.offline_minutes || 30),
        autopilot: Boolean(res.autopilot),
        updated_at: res.updated_at || null,
      });
      setFeedback({
        type: 'ok',
        text: 'Userbot offline autopilot settings saved. Run .tssync on Telegram to pull updates.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save userbot settings.',
      });
    } finally {
      setSavingUserbotSettings(false);
    }
  }

  const pendingSubCount = (data?.subscriptionOrders || []).filter(
    (s) => s.status === 'pending'
  ).length;

  const tabs: Array<{ id: AdminTab; label: string }> = [
    { id: 'health', label: 'Global Health' },
    { id: 'users', label: 'Users' },
    {
      id: 'subscriptions',
      label: pendingSubCount > 0 ? `Subscriptions (${pendingSubCount})` : 'Subscriptions',
    },
    { id: 'plans', label: 'Plans' },
    { id: 'orders', label: 'TakaPulse Orders' },
    { id: 'userbot', label: 'Userbot API / Plugin' },
    { id: 'logs', label: 'Logs' },
    { id: 'settings', label: 'Settings' },
  ];

  const effectiveOrigin = (
    settings.site_url.trim().replace(/\/+$/, '') ||
    runtimeOrigin ||
    settings.detected_origin ||
    takapulseSettings.detected_origin ||
    ''
  ).replace(/\/+$/, '');
  const userbotEndpointBase = `${effectiveOrigin || 'https://telesync-cloud.jahid.host'}/api/userbot`;
  const userbotInstallCmd = `.install ${effectiveOrigin || 'https://telesync-cloud.jahid.host'}/telesync.py`;
  const tsconnectCommand = `.tsconnect ${userbotEndpointBase} ${userbotApiKey || '<API_KEY>'}`;
  const googleRedirectUri = `${effectiveOrigin}/api/auth/google/callback`;
  const takapulseWebhookUrl = `${effectiveOrigin}/api/webhooks/takapulse`;
  const healthEndpointUrl = `${effectiveOrigin}/api/health`;
  const curlHealthSnippet = `curl -s "${healthEndpointUrl}"`;
  const curlMeSnippet = `curl -s "${effectiveOrigin}/api/auth/me" \\\n  -H "Authorization: Bearer YOUR_SESSION_TOKEN"`;
  const curlCronSnippet = `curl -X POST "${effectiveOrigin}/api/admin/cron/dispatch" \\\n  -H "Authorization: Bearer YOUR_ADMIN_TOKEN"`;

  const connStatus =
    settings.bridge_last_status === 'connected' || settings.bridge_last_status === 'online'
      ? 'connected'
      : 'offline';
  const connVariant: 'active' | 'danger' = connStatus === 'connected' ? 'active' : 'danger';
  const connLabel = connStatus === 'connected' ? 'Connected' : 'Offline';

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
          {runningCron ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Activity className="w-4 h-4" />
          )}
          {runningCron ? 'Dispatching Queue...' : 'Run Due Queue Now'}
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          {feedback.type === 'err' && (
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                void loadAdmin();
              }}
              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1 transition-colors shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          )}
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

          {tab === 'users' && (() => {
            const visibleUserIds = data.users.map((u) => u.id);
            const validSelectedUserIds = sanitizeSelectedUserIds(selectedUserIds, visibleUserIds);
            const allUsersSelected =
              visibleUserIds.length > 0 && validSelectedUserIds.length === visibleUserIds.length;
            const defaultBulkPlanId =
              data.plans.find((p) => p.price_bdt > 0)?.id || data.plans[0]?.id || '';
            const effectiveBulkPlanId =
              bulkPlanId && data.plans.some((p) => p.id === bulkPlanId)
                ? bulkPlanId
                : defaultBulkPlanId;

            return (
              <ScrollReveal>
                <div className="space-y-3">
                  {/* Bulk Selection & Plan Assignment Toolbar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#0f111a] border border-white/10 px-4 py-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex items-center gap-2.5 text-xs font-medium text-zinc-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={allUsersSelected}
                          onChange={() =>
                            setSelectedUserIds((prev) => toggleSelectAllUsers(prev, visibleUserIds))
                          }
                          aria-label="Select all users"
                          className="h-4 w-4 rounded border-white/20 bg-[#0b0c12] accent-cyan-400 cursor-pointer"
                        />
                        <span>
                          {validSelectedUserIds.length > 0
                            ? `${validSelectedUserIds.length} of ${data.users.length} selected`
                            : `Select all users (${data.users.length})`}
                        </span>
                      </label>

                      {validSelectedUserIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedUserIds([])}
                          className="px-2.5 py-1 rounded-lg border border-white/10 bg-[#0b0c12] hover:bg-white/5 text-[11px] font-semibold text-zinc-400 hover:text-white transition-colors"
                        >
                          Clear
                        </button>
                      )}
                    </div>

                    {validSelectedUserIds.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Bulk assign plan"
                          value={effectiveBulkPlanId}
                          onChange={(e) => setBulkPlanId(e.target.value)}
                          disabled={bulkAssigningPlan}
                          className="h-9 px-3 bg-[#0b0c12] border border-white/15 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-cyan-500/50"
                        >
                          {data.plans.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} {p.price_bdt > 0 ? `(৳${p.price_bdt})` : '(Free)'}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          disabled={bulkAssigningPlan || !effectiveBulkPlanId}
                          onClick={() =>
                            handleBulkAssignPlan(validSelectedUserIds, effectiveBulkPlanId)
                          }
                          className="h-9 px-3.5 rounded-lg bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap active:scale-[0.98] transition-transform"
                        >
                          {bulkAssigningPlan ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Check className="w-3.5 h-3.5" />
                          )}
                          {bulkAssigningPlan
                            ? 'Assigning...'
                            : `Assign Plan (${validSelectedUserIds.length})`}
                        </button>
                      </div>
                    )}
                  </div>

                  <ObsidianCard accent="indigo" className="overflow-hidden">
                    {/* Desktop Table */}
                    <div className="hidden md:block overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-white/[0.03] border-b border-white/10 text-[11px] font-semibold text-zinc-400">
                            <th className="py-3.5 pl-4 pr-2 w-10">
                              <input
                                type="checkbox"
                                checked={allUsersSelected}
                                onChange={() =>
                                  setSelectedUserIds((prev) =>
                                    toggleSelectAllUsers(prev, visibleUserIds)
                                  )
                                }
                                aria-label="Select all users in table"
                                className="h-4 w-4 rounded border-white/20 bg-[#0b0c12] accent-cyan-400 cursor-pointer"
                              />
                            </th>
                            <th className="py-3.5 px-4">User</th>
                            <th className="py-3.5 px-4">Plan &amp; 30-Day Subscription</th>
                            <th className="py-3.5 px-4">Role</th>
                            <th className="py-3.5 px-4">Account</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#1A1D29]">
                          {data.users.map((u) => {
                            const subStatus = u.plan_status || 'expired';
                            const daysLeft = u.days_remaining ?? 0;
                            const isUpdatingSub = updatingSubUserId === u.id;
                            const isSelected = validSelectedUserIds.includes(u.id);
                            const expiryText = u.plan_expires_at
                              ? new Date(u.plan_expires_at).toLocaleDateString(undefined, {
                                  year: 'numeric',
                                  month: 'short',
                                  day: 'numeric',
                                })
                              : 'No expiry';
                            return (
                              <tr
                                key={u.id}
                                className={`transition-colors ${
                                  isSelected
                                    ? 'bg-cyan-500/[0.06] hover:bg-cyan-500/[0.09]'
                                    : 'hover:bg-white/[0.02]'
                                }`}
                              >
                                <td className="py-3.5 pl-4 pr-2 align-top">
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() =>
                                      setSelectedUserIds((prev) => toggleUserSelection(prev, u.id))
                                    }
                                    aria-label={`Select ${u.email}`}
                                    className="mt-1 h-4 w-4 rounded border-white/20 bg-[#0b0c12] accent-cyan-400 cursor-pointer"
                                  />
                                </td>
                                <td className="py-3.5 px-4 align-top">
                                  <p className="font-semibold text-white">{u.display_name}</p>
                                  <p className="text-zinc-400 font-mono text-[11px]">{u.email}</p>
                                </td>
                                <td className="py-3.5 px-4 align-top">
                                  <div className="space-y-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <select
                                        aria-label={`Plan for ${u.email}`}
                                        value={u.plan_id}
                                        onChange={(e) =>
                                          handleUpdateUser(u, { planId: e.target.value })
                                        }
                                        className="h-9 px-2.5 bg-[#0b0c12] border border-white/10 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                                      >
                                        {data.plans.map((p) => (
                                          <option key={p.id} value={p.id}>
                                            {p.name}
                                          </option>
                                        ))}
                                      </select>
                                      <span
                                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                                          subStatus === 'active'
                                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                            : subStatus === 'pending'
                                              ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                        }`}
                                      >
                                        {subStatus}
                                      </span>
                                      <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
                                        {daysLeft} days left
                                      </span>
                                      <span className="text-[11px] text-zinc-500">
                                        · {subStatus === 'active' ? `Expires ${expiryText}` : expiryText}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isUpdatingSub}
                                        onClick={() => handleUserSubscriptionAction(u, 'extend_30d')}
                                        className="px-2.5 py-1 rounded-md border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 disabled:opacity-50 text-[11px] font-semibold text-cyan-300 whitespace-nowrap"
                                      >
                                        +30 Days
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isUpdatingSub}
                                        onClick={() => handleUserSubscriptionAction(u, 'activate')}
                                        className="px-2.5 py-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-[11px] font-semibold text-emerald-300 whitespace-nowrap"
                                      >
                                        Activate
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isUpdatingSub}
                                        onClick={() => handleUserSubscriptionAction(u, 'expire')}
                                        className="px-2.5 py-1 rounded-md border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-[11px] font-semibold text-rose-300 whitespace-nowrap"
                                      >
                                        Expire
                                      </button>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3.5 px-4 align-top">
                                  <select
                                    aria-label={`Role for ${u.email}`}
                                    value={u.role}
                                    onChange={(e) =>
                                      handleUpdateUser(u, {
                                        role: e.target.value as 'user' | 'admin',
                                      })
                                    }
                                    className="h-9 px-2.5 bg-[#0b0c12] border border-white/10 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                                  >
                                    <option value="user">User</option>
                                    <option value="admin">Admin</option>
                                  </select>
                                </td>
                                <td className="py-3.5 px-4 align-top">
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
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile Card View */}
                    <div className="md:hidden divide-y divide-[#1A1D29]">
                      {data.users.map((u) => {
                        const subStatus = u.plan_status || 'expired';
                        const daysLeft = u.days_remaining ?? 0;
                        const isUpdatingSub = updatingSubUserId === u.id;
                        const isSelected = validSelectedUserIds.includes(u.id);
                        const expiryText = u.plan_expires_at
                          ? new Date(u.plan_expires_at).toLocaleDateString(undefined, {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                            })
                          : 'No expiry';
                        return (
                          <div
                            key={u.id}
                            className={`p-4 space-y-3 text-xs transition-colors ${
                              isSelected ? 'bg-cyan-500/[0.06]' : ''
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() =>
                                    setSelectedUserIds((prev) => toggleUserSelection(prev, u.id))
                                  }
                                  aria-label={`Select mobile ${u.email}`}
                                  className="mt-0.5 h-4 w-4 rounded border-white/20 bg-[#0b0c12] accent-cyan-400 cursor-pointer shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="font-semibold text-white truncate">
                                    {u.display_name}
                                  </p>
                                  <p className="text-zinc-400 font-mono text-[11px] truncate">
                                    {u.email}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateUser(u, {
                                    status: u.status === 'active' ? 'suspended' : 'active',
                                  })
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border shrink-0 ${
                                  u.status === 'active'
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                    : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                }`}
                              >
                                {u.status === 'active' ? 'Active' : 'Suspended'}
                              </button>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <label className="space-y-1">
                                <span className="block text-[10px] font-semibold text-zinc-400">
                                  Plan
                                </span>
                                <select
                                  aria-label={`Mobile Plan for ${u.email}`}
                                  value={u.plan_id}
                                  onChange={(e) =>
                                    handleUpdateUser(u, { planId: e.target.value })
                                  }
                                  className="w-full h-9 px-2.5 bg-[#0b0c12] border border-white/10 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                                >
                                  {data.plans.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      {p.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="space-y-1">
                                <span className="block text-[10px] font-semibold text-zinc-400">
                                  Role
                                </span>
                                <select
                                  aria-label={`Mobile Role for ${u.email}`}
                                  value={u.role}
                                  onChange={(e) =>
                                    handleUpdateUser(u, {
                                      role: e.target.value as 'user' | 'admin',
                                    })
                                  }
                                  className="w-full h-9 px-2.5 bg-[#0b0c12] border border-white/10 rounded-lg text-xs text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                                >
                                  <option value="user">User</option>
                                  <option value="admin">Admin</option>
                                </select>
                              </label>
                            </div>

                            <div className="p-3 rounded-xl bg-[#0b0c12] border border-white/10 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                                      subStatus === 'active'
                                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                        : subStatus === 'pending'
                                          ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                          : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                                    }`}
                                  >
                                    {subStatus}
                                  </span>
                                  <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
                                    {daysLeft} days left
                                  </span>
                                </div>
                                <span className="text-[11px] text-zinc-500">
                                  {subStatus === 'active' ? `Expires ${expiryText}` : expiryText}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isUpdatingSub}
                                  onClick={() => handleUserSubscriptionAction(u, 'extend_30d')}
                                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 disabled:opacity-50 text-[11px] font-semibold text-cyan-300 whitespace-nowrap"
                                >
                                  +30 Days
                                </button>
                                <button
                                  type="button"
                                  disabled={isUpdatingSub}
                                  onClick={() => handleUserSubscriptionAction(u, 'activate')}
                                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 disabled:opacity-50 text-[11px] font-semibold text-emerald-300 whitespace-nowrap"
                                >
                                  Activate
                                </button>
                                <button
                                  type="button"
                                  disabled={isUpdatingSub}
                                  onClick={() => handleUserSubscriptionAction(u, 'expire')}
                                  className="flex-1 px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-[11px] font-semibold text-rose-300 whitespace-nowrap"
                                >
                                  Expire
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </ObsidianCard>
                </div>
              </ScrollReveal>
            );
          })()}

          {tab === 'subscriptions' && (
            <div className="space-y-6">
              {/* Active Subscriptions (both manual plan assignments & approved TrxIDs) */}
              <ScrollReveal>
                <ObsidianCard accent="emerald" className="overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Active Subscriptions
                      </h3>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        All users with an active 30-day plan (manual assignments and approved requests)
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-[11px] font-mono font-semibold text-emerald-300 tabular-nums">
                      {data.users.filter((u) => u.plan_status === 'active').length} Active
                    </span>
                  </div>

                  {data.users.filter((u) => u.plan_status === 'active').length === 0 ? (
                    <p className="p-6 text-xs text-zinc-400">
                      No active paid or manually assigned subscriptions right now.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#1A1D29]">
                      {data.users
                        .filter((u) => u.plan_status === 'active')
                        .map((u) => {
                          const busy = updatingSubUserId === u.id;
                          const daysLeft = u.days_remaining ?? 0;
                          const expiryLabel = u.plan_expires_at
                            ? new Date(u.plan_expires_at).toLocaleDateString(undefined, {
                                year: 'numeric',
                                month: 'short',
                                day: 'numeric',
                              })
                            : 'Active cycle';
                          return (
                            <div
                              key={u.id}
                              className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-white/[0.02] transition-colors"
                            >
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-semibold text-white">
                                    {u.display_name}
                                  </span>
                                  <span className="inline-flex items-center rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-semibold text-cyan-300">
                                    {u.plan_name}
                                  </span>
                                  <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                    Active · {daysLeft} days left
                                  </span>
                                </div>
                                <p className="font-mono text-[11px] text-zinc-400 truncate">
                                  {u.email} · Expires {expiryLabel}
                                  {u.last_payment_ref ? ` · Ref: ${u.last_payment_ref}` : ' · Manual / Admin'}
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleUserSubscriptionAction(u, 'extend_30d')}
                                  className="px-3 py-1.5 min-h-[34px] rounded-lg border border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/20 disabled:opacity-50 text-cyan-300 text-xs font-semibold whitespace-nowrap"
                                >
                                  +30 Days
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleUserSubscriptionAction(u, 'expire')}
                                  className="px-3 py-1.5 min-h-[34px] rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-rose-300 text-xs font-semibold whitespace-nowrap"
                                >
                                  Expire
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </ObsidianCard>
              </ScrollReveal>

              {/* Pending & Past TrxID Requests */}
              <ScrollReveal delayMs={60}>
                <ObsidianCard accent="cyan" className="overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        30-Day Plan &amp; Support Requests
                      </h3>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Approve user Transaction IDs to grant or extend 30 days of workspace access
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => loadAdmin()}
                      className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Refresh
                    </button>
                  </div>

                  {(data.subscriptionOrders || []).length === 0 ? (
                    <p className="p-6 text-xs text-zinc-400">
                      No 30-day plan or support requests submitted yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#1A1D29]">
                      {(data.subscriptionOrders || []).map((ord) => {
                        const busy = processingSubOrderId === ord.id;
                        return (
                          <div
                            key={ord.id}
                            className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-white/[0.02] transition-colors"
                          >
                            <div className="space-y-1 min-w-0">
                              <p className="font-semibold text-white">
                                {ord.user_display_name || ord.user_email || ord.user_id} ·{' '}
                                <span className="text-cyan-300">{ord.plan_name}</span> ·{' '}
                                <span className="font-mono tabular-nums text-emerald-300">
                                  ৳{ord.amount.toLocaleString()}
                                </span>
                              </p>
                              <p className="font-mono text-[11px] text-zinc-400 truncate">
                                {ord.user_email} · TrxID: {ord.trx_id} ·{' '}
                                {new Date(ord.created_at).toLocaleString()}
                              </p>
                              {ord.note && (
                                <p className="text-[11px] text-zinc-300">Note: {ord.note}</p>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {ord.status === 'pending' ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleApproveSubscription(ord.id)}
                                    className="px-3 py-1.5 min-h-[34px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                    Approve (+30 Days)
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => handleRejectSubscription(ord.id)}
                                    className="px-3 py-1.5 min-h-[34px] rounded-lg border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-rose-300 text-xs font-semibold whitespace-nowrap"
                                  >
                                    Reject
                                  </button>
                                </>
                              ) : (
                                <span
                                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize whitespace-nowrap ${
                                    ord.status === 'approved'
                                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                                      : 'border-rose-500/25 bg-rose-500/10 text-rose-300'
                                  }`}
                                >
                                  {ord.status}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </ObsidianCard>
              </ScrollReveal>
            </div>
          )}

          {tab === 'userbot' && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <ScrollReveal className="xl:col-span-7 space-y-5">
                <ObsidianCard accent="cyan" className="p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="h-9 w-9 rounded-xl bg-cyan-500/15 border border-cyan-400/25 text-cyan-300 flex items-center justify-center shrink-0">
                        <Bot className="w-4 h-4" />
                      </span>
                      <div>
                        <h3 className="text-base font-semibold text-white">
                          Userbot API Key (.tsconnect)
                        </h3>
                        <p className="text-xs text-zinc-400">
                          Authenticate your Telethon userbot plugin using Bearer token synced with D1.
                        </p>
                      </div>
                    </div>
                    <StatusPulseDot
                      variant={userbotApiKey ? 'active' : 'quiet'}
                      label={userbotApiKey ? 'Key Active' : 'Pending'}
                    />
                  </div>

                  {/* API Key Viewer & Regenerate */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-300">
                        Userbot API Key
                      </span>
                      {userbotKeyUpdatedAt && (
                        <span className="text-[11px] text-zinc-500">
                          Updated {formatRelativeTime(userbotKeyUpdatedAt)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <input
                          type={showUserbotKey ? 'text' : 'password'}
                          readOnly
                          value={userbotApiKey}
                          aria-label="Userbot API Key"
                          placeholder="Loading API key..."
                          className="w-full h-11 pl-3.5 pr-11 text-xs sm:text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-cyan-200 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowUserbotKey((v) => !v)}
                          aria-label={showUserbotKey ? 'Hide API Key' : 'Show API Key'}
                          className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
                        >
                          {showUserbotKey ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={!userbotApiKey}
                        onClick={() => handleCopyText('userbot_api_key', userbotApiKey)}
                        className="h-11 px-4 rounded-xl border border-indigo-400/30 bg-indigo-500/10 hover:bg-indigo-500/20 disabled:opacity-50 text-xs font-semibold text-indigo-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        {copiedKey === 'userbot_api_key' ? (
                          <>
                            <Check className="w-4 h-4" /> Copied Key
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" /> Copy Key
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={regeneratingUserbotKey}
                        onClick={handleRegenerateUserbotKey}
                        className="h-11 px-4 rounded-xl border border-amber-400/30 bg-amber-500/10 hover:bg-amber-500/20 disabled:opacity-50 text-xs font-semibold text-amber-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        {regeneratingUserbotKey ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <RefreshCw className="w-4 h-4" />
                        )}
                        Regenerate Key
                      </button>
                    </div>
                  </div>

                  {/* Ready-to-copy .tsconnect command */}
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-zinc-300">
                      Ready-to-Copy Telegram Command (.tsconnect)
                    </span>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <code className="flex-1 px-3.5 py-3 rounded-xl bg-[#09090b] border border-cyan-500/25 text-xs font-mono text-cyan-300 overflow-x-auto whitespace-nowrap">
                        {tsconnectCommand}
                      </code>
                      <button
                        type="button"
                        disabled={!userbotApiKey}
                        onClick={() => handleCopyText('tsconnect_cmd', tsconnectCommand)}
                        className="h-11 px-4 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'tsconnect_cmd' ? (
                          <>
                            <Check className="w-4 h-4" /> Copied Command
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" /> Copy .tsconnect
                          </>
                        )}
                      </button>
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      Paste directly into any Telegram Saved Messages or chat where your Telethon userbot is running.
                    </p>
                  </div>

                  {/* Plugin Install Command */}
                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-zinc-300">
                      Install Telethon Plugin (.install)
                    </span>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <code className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#09090b] border border-white/10 text-xs font-mono text-zinc-200 overflow-x-auto whitespace-nowrap">
                        {userbotInstallCmd}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyText('userbot_install_cmd', userbotInstallCmd)}
                        className="h-10 px-4 rounded-xl border border-white/15 bg-[#0b0c12] hover:bg-white/5 text-xs font-semibold text-zinc-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'userbot_install_cmd' ? (
                          <>
                            <Check className="w-3.5 h-3.5" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Copy Install
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </ObsidianCard>
              </ScrollReveal>

              <ScrollReveal delayMs={50} className="xl:col-span-5 space-y-5">
                <ObsidianCard accent="indigo" className="p-5 sm:p-6">
                  <form onSubmit={handleSaveUserbotSettings} className="space-y-4">
                    <div className="flex items-center gap-2.5">
                      <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                        <Terminal className="w-4 h-4" />
                      </span>
                      <div>
                        <h3 className="text-base font-semibold text-white">
                          Offline Autopilot Config
                        </h3>
                        <p className="text-xs text-zinc-400">
                          Synced by <code className="text-cyan-300">.tssync</code> &amp;{' '}
                          <code className="text-cyan-300">.tsstatus</code> from /api/userbot/settings
                        </p>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#0b0c12] border border-white/10 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold text-white">Offline Autopilot</p>
                        <p className="text-[11px] text-zinc-400">
                          Enable offline broadcast sync when away
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={userbotOfflineSettings.autopilot}
                        aria-label="Enable Offline Autopilot"
                        onClick={() =>
                          setUserbotOfflineSettings((s) => ({
                            ...s,
                            autopilot: !s.autopilot,
                          }))
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                          userbotOfflineSettings.autopilot
                            ? 'bg-emerald-600 border-emerald-400/50'
                            : 'bg-white/10 border-white/15'
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                            userbotOfflineSettings.autopilot ? 'translate-x-5.5' : 'translate-x-1'
                          }`}
                        />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="userbot-channel-id"
                        className="block text-xs font-semibold text-zinc-300"
                      >
                        Offline Channel ID / Username
                      </label>
                      <input
                        id="userbot-channel-id"
                        type="text"
                        value={userbotOfflineSettings.offline_channel_id}
                        onChange={(e) =>
                          setUserbotOfflineSettings((s) => ({
                            ...s,
                            offline_channel_id: e.target.value,
                          }))
                        }
                        placeholder="-1001234567890 or @channel"
                        className="w-full h-10 px-3 text-xs font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="userbot-post-ids"
                          className="block text-xs font-semibold text-zinc-300"
                        >
                          Offline Post IDs
                        </label>
                        <input
                          id="userbot-post-ids"
                          type="text"
                          value={userbotOfflineSettings.offline_post_ids}
                          onChange={(e) =>
                            setUserbotOfflineSettings((s) => ({
                              ...s,
                              offline_post_ids: e.target.value,
                            }))
                          }
                          placeholder="12, 15, 19"
                          className="w-full h-10 px-3 text-xs font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="userbot-offline-minutes"
                          className="block text-xs font-semibold text-zinc-300"
                        >
                          Offline Interval (min)
                        </label>
                        <input
                          id="userbot-offline-minutes"
                          type="number"
                          min={1}
                          max={1440}
                          value={userbotOfflineSettings.offline_minutes}
                          onChange={(e) =>
                            setUserbotOfflineSettings((s) => ({
                              ...s,
                              offline_minutes: Number(e.target.value || 30),
                            }))
                          }
                          className="w-full h-10 px-3 text-xs font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={savingUserbotSettings}
                      className="w-full h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2"
                    >
                      {savingUserbotSettings ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Save className="w-4 h-4" />
                      )}
                      {savingUserbotSettings ? 'Saving Config...' : 'Save Userbot Config'}
                    </button>
                  </form>
                </ObsidianCard>
              </ScrollReveal>
            </div>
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

          {tab === 'logs' && <AdminSystemLogsTab token={token} />}

          {tab === 'settings' && (
            <div className="space-y-6">
              {/* Settings Sub-Navigation */}
              <div className="flex items-center gap-1 p-1 bg-[#0f111a] border border-white/10 rounded-xl overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'branding', label: 'Site Branding', icon: Palette },
                    { id: 'google_login', label: 'Google Login', icon: ShieldCheck },
                    { id: 'takapulse', label: 'TakaPulse', icon: CreditCard },
                    { id: 'webhooks_api', label: 'Domain, Webhooks & API', icon: Globe },
                    { id: 'server_connection', label: 'Bridge Status', icon: Server },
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

              {/* 2B. TAKAPULSE PAYMENT GATEWAY SETTINGS */}
              {settingsSubTab === 'takapulse' && (
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
                  <ScrollReveal className="xl:col-span-8">
                    <ObsidianCard accent="indigo" className="p-5 sm:p-6">
                      <form onSubmit={handleSaveTakaPulseSettings} className="space-y-5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                              <CreditCard className="w-4 h-4" />
                            </span>
                            <div>
                              <h3 className="text-base font-semibold text-white">
                                TakaPulse Payment Gateway
                              </h3>
                              <p className="text-xs text-zinc-400">
                                Configure live automated plan billing and signed webhook verification.
                              </p>
                            </div>
                          </div>

                          <StatusPulseDot
                            variant={
                              takapulseSettings.takapulse_enabled === '1' &&
                              Boolean(takapulseSettings.takapulse_base_url) &&
                              takapulseSettings.has_brand_key
                                ? 'active'
                                : 'paused'
                            }
                            label={
                              takapulseSettings.takapulse_enabled === '1' &&
                              Boolean(takapulseSettings.takapulse_base_url) &&
                              takapulseSettings.has_brand_key
                                ? 'Active'
                                : 'Inactive'
                            }
                          />
                        </div>

                        {/* Enable TakaPulse Toggle Switch */}
                        <div className="p-4 rounded-xl bg-[#0b0c12] border border-white/10 flex items-center justify-between gap-4">
                          <div>
                            <p className="text-xs font-semibold text-white">Enable TakaPulse</p>
                            <p className="text-[11px] text-zinc-400 mt-0.5">
                              Route subscription upgrades through your TakaPulse merchant portal.
                            </p>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={takapulseSettings.takapulse_enabled === '1'}
                            aria-label="Enable TakaPulse"
                            onClick={() =>
                              setTakapulseSettings((s) => ({
                                ...s,
                                takapulse_enabled: s.takapulse_enabled === '1' ? '0' : '1',
                              }))
                            }
                            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                              takapulseSettings.takapulse_enabled === '1'
                                ? 'bg-indigo-600 border-indigo-400/50'
                                : 'bg-white/10 border-white/15'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                                takapulseSettings.takapulse_enabled === '1'
                                  ? 'translate-x-5.5'
                                  : 'translate-x-1'
                              }`}
                            />
                          </button>
                        </div>

                        {/* App Base URL */}
                        <div className="space-y-1.5">
                          <label
                            htmlFor="takapulse-base-url"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            App Base URL
                          </label>
                          <input
                            id="takapulse-base-url"
                            type="url"
                            value={takapulseSettings.takapulse_base_url}
                            onChange={(e) =>
                              setTakapulseSettings((s) => ({
                                ...s,
                                takapulse_base_url: e.target.value,
                              }))
                            }
                            placeholder="https://pay.yourdomain.com"
                            className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                          />
                          <p className="text-[11px] text-zinc-500">
                            Trailing slashes are automatically removed before saving.
                          </p>
                        </div>

                        {/* Brand Key (Masked + Show/Hide Toggle) */}
                        <div className="space-y-1.5">
                          <label
                            htmlFor="takapulse-brand-key"
                            className="block text-xs font-semibold text-zinc-300"
                          >
                            Brand Key
                          </label>
                          <div className="relative">
                            <input
                              id="takapulse-brand-key"
                              type={showBrandKey ? 'text' : 'password'}
                              value={brandKeyInput}
                              onChange={(e) => setBrandKeyInput(e.target.value)}
                              autoComplete="new-password"
                              placeholder={
                                takapulseSettings.has_brand_key
                                  ? `Saved (${takapulseSettings.brand_key_preview || '••••••••'}) — leave blank to keep`
                                  : 'Enter your TakaPulse Brand Key'
                              }
                              className="w-full h-11 pl-3.5 pr-11 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            />
                            <button
                              type="button"
                              onClick={() => setShowBrandKey((v) => !v)}
                              aria-label={showBrandKey ? 'Hide Brand Key' : 'Show Brand Key'}
                              className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
                            >
                              {showBrandKey ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                          <p className="text-[11px] text-zinc-500">
                            Stored securely on the server and never sent back to browser clients.
                          </p>
                        </div>

                        {/* Auto-detected Copyable Webhook URL */}
                        <div className="space-y-1.5">
                          <span className="block text-xs font-semibold text-zinc-300">
                            Webhook URL (Auto-Detected)
                          </span>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              readOnly
                              value={takapulseWebhookUrl}
                              aria-label="TakaPulse Webhook URL"
                              className="flex-1 h-11 px-3.5 text-xs sm:text-sm font-mono bg-[#09090b] border border-white/10 rounded-xl text-indigo-300 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyText('takapulse_webhook_url', takapulseWebhookUrl)
                              }
                              className="h-11 px-4 rounded-xl border border-indigo-400/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-xs font-semibold text-indigo-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
                            >
                              {copiedKey === 'takapulse_webhook_url' ? (
                                <>
                                  <Check className="w-4 h-4" /> Copied URL
                                </>
                              ) : (
                                <>
                                  <Copy className="w-4 h-4" /> Copy Webhook
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={savingPaymentSettings}
                          className="h-11 px-5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 active:scale-[0.98]"
                        >
                          {savingPaymentSettings ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Save className="w-4 h-4" />
                          )}
                          {savingPaymentSettings ? 'Saving Settings...' : 'Save Settings'}
                        </button>
                      </form>
                    </ObsidianCard>
                  </ScrollReveal>

                  <ScrollReveal delayMs={60} className="xl:col-span-4 space-y-4">
                    <ObsidianCard accent="cyan" className="p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-semibold text-white">Setup Checklist</h4>
                        <span className="text-[10px] font-semibold uppercase tracking-wide rounded-full border border-indigo-400/30 bg-indigo-500/10 px-2 py-0.5 text-indigo-300">
                          Dynamic
                        </span>
                      </div>
                      <ol className="space-y-2 text-xs text-zinc-400 list-decimal list-inside leading-relaxed">
                        <li>
                          Enter your TakaPulse <span className="text-white font-semibold">App Base URL</span>{' '}
                          (no trailing slash).
                        </li>
                        <li>
                          Paste your <span className="text-white font-semibold">Brand Key</span> from
                          your merchant dashboard.
                        </li>
                        <li>
                          Copy the <span className="text-indigo-300 font-semibold">Webhook URL</span> into
                          TakaPulse to activate upgrades automatically after payment.
                        </li>
                        <li>
                          Switch <span className="text-emerald-300 font-semibold">Enable TakaPulse</span> on
                          and click <span className="text-white font-semibold">Save Settings</span>.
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
                  <ScrollReveal className="xl:col-span-5">
                    <ObsidianCard
                      accent={connStatus === 'connected' ? 'emerald' : 'rose'}
                      className="p-5 sm:p-6 space-y-5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center">
                            <Server className="w-4 h-4" />
                          </span>
                          <div>
                            <h3 className="text-base font-semibold text-white">Bridge Status</h3>
                            <p className="text-xs text-zinc-400">
                              Managed connection health check.
                            </p>
                          </div>
                        </div>
                        <StatusPulseDot variant={connVariant} label={connLabel} />
                      </div>

                      <dl className="space-y-3 text-xs">
                        <div className="flex items-center justify-between py-2.5 border-b border-white/10">
                          <dt className="text-zinc-400">Status</dt>
                          <dd
                            className={`font-semibold ${
                              connStatus === 'connected' ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {connLabel}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5 border-b border-white/10">
                          <dt className="text-zinc-400">Latency</dt>
                          <dd className="font-mono tabular-nums text-white">
                            {settings.bridge_last_latency_ms
                              ? `${settings.bridge_last_latency_ms} ms`
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between py-2.5">
                          <dt className="text-zinc-400">Last Checked</dt>
                          <dd className="font-mono text-zinc-200">
                            {settings.bridge_last_ping_at
                              ? formatRelativeTime(settings.bridge_last_ping_at)
                              : 'Never'}
                          </dd>
                        </div>
                      </dl>

                      <button
                        type="button"
                        disabled={probingBridge}
                        onClick={handleProbeBridge}
                        className="w-full h-11 px-4 rounded-xl border border-indigo-400/30 bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-60 text-xs font-semibold text-indigo-100 inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
                      >
                        {probingBridge ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <RefreshCw className="w-4 h-4" />
                        )}
                        {probingBridge ? 'Testing Connection...' : 'Test Connection'}
                      </button>
                    </ObsidianCard>
                  </ScrollReveal>

                  <ScrollReveal delayMs={40} className="xl:col-span-7">
                    <ObsidianCard accent="cyan" className="p-5 sm:p-6">
                      <form
                        onSubmit={(e) =>
                          handleSaveSettings(e, 'Gateway and scheduler settings saved securely.')
                        }
                        className="space-y-5"
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center">
                            <SlidersHorizontal className="w-4 h-4" />
                          </span>
                          <div>
                            <h3 className="text-base font-semibold text-white">
                              Scheduler &amp; Runtime Settings
                            </h3>
                            <p className="text-xs text-zinc-400">
                              Configure shared 1-minute scheduler limits and bridge timeouts.
                            </p>
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-[#0b0c12] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white">TakaPulse Billing</p>
                            <p className="text-[11px] text-zinc-400 mt-0.5 truncate">
                              {takapulseSettings.takapulse_enabled === '1' &&
                              takapulseSettings.takapulse_base_url &&
                              takapulseSettings.has_brand_key
                                ? `Active • ${takapulseSettings.takapulse_base_url}`
                                : 'Managed in the dedicated TakaPulse settings tab.'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSettingsSubTab('takapulse')}
                            className="h-9 px-3.5 rounded-lg border border-indigo-400/30 bg-indigo-500/10 hover:bg-indigo-500/20 text-xs font-semibold text-indigo-200 whitespace-nowrap shrink-0 transition-colors"
                          >
                            Configure TakaPulse
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label
                              htmlFor="setting-timeout"
                              className="block text-xs font-semibold text-zinc-300"
                            >
                              Request Timeout (ms, max 15000)
                            </label>
                            <input
                              id="setting-timeout"
                              type="number"
                              min={500}
                              max={15000}
                              value={settings.mtproto_bridge_timeout_ms}
                              onChange={(e) =>
                                setSettings((s) => ({
                                  ...s,
                                  mtproto_bridge_timeout_ms: e.target.value,
                                }))
                              }
                              className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                            />
                            <p className="text-[11px] text-zinc-500">
                              Default 3000ms for background ticks. Phone + OTP and folder sync use
                              at least 15000ms automatically.
                            </p>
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
                          {savingSettings ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Save className="w-4 h-4" />
                          )}
                          {savingSettings ? 'Saving Settings...' : 'Save Settings'}
                        </button>
                      </form>
                    </ObsidianCard>
                  </ScrollReveal>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
