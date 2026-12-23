'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Bot,
  Check,
  FolderPlus,
  Folders,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type {
  AccountType,
  GroupFolder,
  LiveFolderSyncResult,
  LiveTelegramGroup,
  TelegramChatFolder,
  TgAccountPublic,
  UserProfile,
} from '@/lib/types';
import { ObsidianCard, ScrollReveal, StatusPulseDot } from './ObsidianMotion';

interface AccountsSectionProps {
  token: string;
  user: UserProfile;
  accounts: TgAccountPublic[];
  onRefresh: () => Promise<void>;
  onOpenLiveInbox?: (accountId: string) => void;
}

interface FeedbackState {
  type: 'ok' | 'err';
  text: string;
  retryAction?: () => void;
  showOtpShortcut?: boolean;
}

export default function AccountsSection({
  token,
  user,
  accounts,
  onRefresh,
  onOpenLiveInbox,
}: AccountsSectionProps) {
  const [accountType, setAccountType] = useState<AccountType>('bot');
  const [label, setLabel] = useState('');
  const [botToken, setBotToken] = useState('');
  const [telegramUsername, setTelegramUsername] = useState('');

  // Direct Phone Number + OTP login state (zero App ID / Hash required)
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otpStep, setOtpStep] = useState<'phone' | 'code'>('phone');
  const [phoneCodeHash, setPhoneCodeHash] = useState('');
  const [tempSession, setTempSession] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [requires2FA, setRequires2FA] = useState(false);
  const [twoFactorPassword, setTwoFactorPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);

  // Live Groups & Chat Folders state
  const mtprotoAccounts = useMemo(
    () => accounts.filter((a) => a.account_type === 'mtproto'),
    [accounts]
  );
  const [syncAccountId, setSyncAccountId] = useState('');
  const [syncingFolders, setSyncingFolders] = useState(false);
  const [loadingSavedFolders, setLoadingSavedFolders] = useState(false);
  const [savedFolders, setSavedFolders] = useState<GroupFolder[]>([]);
  const [liveGroups, setLiveGroups] = useState<LiveTelegramGroup[]>([]);
  const [liveFolders, setLiveFolders] = useState<TelegramChatFolder[]>([]);
  const [hasSyncedOnce, setHasSyncedOnce] = useState(false);
  const [groupSearch, setGroupSearch] = useState('');
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [customFolderName, setCustomFolderName] = useState('');
  const [savingFolder, setSavingFolder] = useState(false);
  const [importingFolderId, setImportingFolderId] = useState<string | null>(null);
  const [deletingFolderId, setDeletingFolderId] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<FeedbackState | null>(null);

  const effectiveSyncAccountId =
    syncAccountId && mtprotoAccounts.some((a) => a.id === syncAccountId)
      ? syncAccountId
      : mtprotoAccounts[0]?.id || '';

  const canUsePersonalSync = user.plan?.allow_mtproto === 1 || user.role === 'admin';
  const maxAccounts = user.plan?.max_accounts ?? 1;

  const loadSavedFolders = useCallback(async () => {
    setLoadingSavedFolders(true);
    try {
      const res = await apiRequest<{ folders: GroupFolder[] }>('/api/folders', token);
      setSavedFolders(res.folders || []);
    } catch {
      // Keep UI responsive without blocking account management
    } finally {
      setLoadingSavedFolders(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadSavedFolders();
    });
    return () => {
      active = false;
    };
  }, [loadSavedFolders]);

  function resetPersonalOtpFlow() {
    setOtpStep('phone');
    setPhoneCodeHash('');
    setTempSession('');
    setOtpCode('');
    setRequires2FA(false);
    setTwoFactorPassword('');
  }

  async function handleConnectBot(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);
    setSubmitting(true);

    try {
      await apiRequest('/api/accounts', token, {
        method: 'POST',
        body: JSON.stringify({
          accountType: 'bot',
          label,
          botToken,
          telegramUsername: telegramUsername || undefined,
        }),
      });
      setLabel('');
      setBotToken('');
      setTelegramUsername('');
      setFeedback({
        type: 'ok',
        text: 'Telegram Bot connected and protected with Enterprise-Grade Security.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to connect Telegram Bot.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function requestOtpNow() {
    if (submitting) return;
    setFeedback(null);
    setSubmitting(true);

    try {
      const res = await apiRequest<{
        ok: boolean;
        phoneCodeHash: string;
        tempSession?: string;
        phoneNumber: string;
        message: string;
      }>('/api/accounts/otp/request', token, {
        method: 'POST',
        body: JSON.stringify({ label, phoneNumber }),
      });
      setPhoneCodeHash(res.phoneCodeHash);
      setTempSession(res.tempSession || '');
      setPhoneNumber(res.phoneNumber);
      setOtpStep('code');
      setFeedback({ type: 'ok', text: res.message });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not send Telegram verification code.';
      const looksLikeTimeout = /too long|timed out|timeout/i.test(msg);
      setFeedback({
        type: 'err',
        text: looksLikeTimeout
          ? `${msg} If Telegram already sent the code to your app, click "Enter Received Code" below or retry.`
          : msg,
        retryAction: () => void requestOtpNow(),
        showOtpShortcut: looksLikeTimeout,
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
    await requestOtpNow();
  }

  async function verifyOtpNow() {
    if (submitting) return;
    if (!phoneCodeHash.trim()) {
      setFeedback({
        type: 'err',
        text: 'No active verification session found. Click "Retry Send Code" to link this OTP.',
        retryAction: () => {
          setOtpStep('phone');
          void requestOtpNow();
        },
      });
      return;
    }

    setFeedback(null);
    setSubmitting(true);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token && token.trim()) {
        headers.Authorization = `Bearer ${token.trim()}`;
      }
      const res = await fetch('/api/accounts/otp/verify', {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({
          label,
          phoneNumber,
          phoneCodeHash,
          otpCode,
          tempSession: tempSession || undefined,
          twoFactorPassword: twoFactorPassword || undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        requires2FA?: boolean;
        tempSession?: string;
        error?: string;
      };

      if (res.status === 428 || data.requires2FA) {
        if (data.tempSession) {
          setTempSession(data.tempSession);
        }
        setRequires2FA(true);
        setFeedback({
          type: 'err',
          text: data.error || 'Enter your Telegram Two-Step Verification password to finish.',
        });
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || 'Verification failed. Please check the code and retry.');
      }

      setLabel('');
      setPhoneNumber('');
      resetPersonalOtpFlow();
      setFeedback({
        type: 'ok',
        text: 'Personal Telegram account verified and connected securely.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to verify code.',
        retryAction: () => void verifyOtpNow(),
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
    await verifyOtpNow();
  }

  async function handleVerifySlot(id: string) {
    if (verifyingId) return;
    setVerifyingId(id);
    setFeedback(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/api/accounts/${id}/verify`,
        token,
        { method: 'POST' }
      );
      setFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Verification failed.',
        retryAction: () => void handleVerifySlot(id),
      });
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleDelete(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setFeedback(null);
    try {
      await apiRequest(`/api/accounts/${id}`, token, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: 'Account slot removed.' });
      await Promise.all([onRefresh(), loadSavedFolders()]);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to remove slot.',
      });
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSyncLiveFolders(targetAccountId?: string) {
    const chosenId = targetAccountId || effectiveSyncAccountId;
    if (!chosenId || syncingFolders) return;
    setSyncAccountId(chosenId);
    setSyncingFolders(true);
    setSyncFeedback(null);
    try {
      const res = await apiRequest<LiveFolderSyncResult>(
        `/api/accounts/${chosenId}/sync-folders`,
        token,
        { method: 'POST' }
      );
      setLiveGroups(res.groups || []);
      setLiveFolders(res.folders || []);
      setHasSyncedOnce(true);
      setSelectedGroupIds([]);
      setSyncFeedback({
        type: 'ok',
        text:
          res.message ||
          `Loaded ${res.groups?.length || 0} live group(s) and ${res.folders?.length || 0} Telegram folder(s).`,
      });
    } catch (err) {
      setSyncFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to sync live groups and folders.',
        retryAction: () => void handleSyncLiveFolders(chosenId),
      });
    } finally {
      setSyncingFolders(false);
    }
  }

  async function handleImportTelegramFolder(folder: TelegramChatFolder) {
    if (!effectiveSyncAccountId || importingFolderId || folder.groups.length === 0) return;
    setImportingFolderId(folder.id);
    setSyncFeedback(null);
    try {
      await apiRequest<{ folder: GroupFolder }>('/api/folders', token, {
        method: 'POST',
        body: JSON.stringify({
          accountId: effectiveSyncAccountId,
          name: folder.title,
          sourceType: 'telegram',
          groups: folder.groups,
        }),
      });
      await loadSavedFolders();
      setSyncFeedback({
        type: 'ok',
        text: `Imported "${folder.title}" (${folder.groups.length} group${folder.groups.length === 1 ? '' : 's'}) to your saved folders.`,
      });
    } catch (err) {
      setSyncFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to import Telegram folder.',
        retryAction: () => void handleImportTelegramFolder(folder),
      });
    } finally {
      setImportingFolderId(null);
    }
  }

  async function handleSaveCustomFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveSyncAccountId || savingFolder) return;
    const cleanName = customFolderName.trim();
    const chosenGroups = liveGroups.filter((g) => selectedGroupIds.includes(g.id));
    if (!cleanName) {
      setSyncFeedback({ type: 'err', text: 'Enter a name for your custom folder.' });
      return;
    }
    if (chosenGroups.length === 0) {
      setSyncFeedback({
        type: 'err',
        text: 'Select at least one live group or channel using the checkboxes below.',
      });
      return;
    }

    setSavingFolder(true);
    setSyncFeedback(null);
    try {
      await apiRequest<{ folder: GroupFolder }>('/api/folders', token, {
        method: 'POST',
        body: JSON.stringify({
          accountId: effectiveSyncAccountId,
          name: cleanName,
          sourceType: 'custom',
          groups: chosenGroups,
        }),
      });
      setCustomFolderName('');
      setSelectedGroupIds([]);
      await loadSavedFolders();
      setSyncFeedback({
        type: 'ok',
        text: `Saved custom folder "${cleanName}" with ${chosenGroups.length} group${chosenGroups.length === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      setSyncFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save custom folder.',
      });
    } finally {
      setSavingFolder(false);
    }
  }

  async function handleDeleteSavedFolder(id: string) {
    if (deletingFolderId) return;
    setDeletingFolderId(id);
    setSyncFeedback(null);
    try {
      await apiRequest(`/api/folders/${id}`, token, { method: 'DELETE' });
      setSavedFolders((prev) => prev.filter((f) => f.id !== id));
      setSyncFeedback({ type: 'ok', text: 'Saved folder removed.' });
    } catch (err) {
      setSyncFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete folder.',
      });
    } finally {
      setDeletingFolderId(null);
    }
  }

  function toggleGroupSelection(id: string) {
    setSelectedGroupIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  const filteredLiveGroups = useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    if (!q) return liveGroups;
    return liveGroups.filter(
      (g) =>
        g.title.toLowerCase().includes(q) ||
        g.username.toLowerCase().includes(q) ||
        g.id.toLowerCase().includes(q)
    );
  }, [liveGroups, groupSearch]);

  function renderFeedbackBanner(state: FeedbackState) {
    return (
      <div
        role="status"
        className={`p-3 rounded-xl border text-xs font-medium space-y-2 ${
          state.type === 'ok'
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
        }`}
      >
        <p className="leading-relaxed">{state.text}</p>
        {state.type === 'err' && (state.retryAction || state.showOtpShortcut) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {state.retryAction && (
              <button
                type="button"
                onClick={state.retryAction}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-semibold text-white inline-flex items-center gap-1 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                Retry
              </button>
            )}
            {state.showOtpShortcut && (
              <button
                type="button"
                onClick={() => {
                  setOtpStep('code');
                  setFeedback({
                    type: 'ok',
                    text: 'Enter the code from Telegram below, or go back to request a fresh code.',
                  });
                }}
                className="px-2.5 py-1 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/30 text-[11px] font-semibold text-indigo-200 inline-flex items-center gap-1 transition-colors"
              >
                <ShieldCheck className="w-3 h-3" />
                Enter Received Code
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Add Account Slot Form */}
        <ScrollReveal className="lg:col-span-5">
          <ObsidianCard accent="indigo" className="p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-white">Connect Telegram Slot</h2>
              <p className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                Using {accounts.length} of {maxAccounts} slot{maxAccounts === 1 ? '' : 's'} on{' '}
                {user.plan?.name ?? 'Starter Free'}
              </p>
            </div>

            {/* Segmented Account Type Selector with smooth indicator */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0b0c12] border border-white/10 rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setAccountType('bot');
                  setFeedback(null);
                }}
                className={`relative py-2.5 px-3 min-h-[42px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  accountType === 'bot' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {accountType === 'bot' && (
                  <motion.span
                    layoutId="account-type-tab"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-indigo-600/90 border border-indigo-400/40"
                  />
                )}
                <Bot className="relative z-10 w-4 h-4 text-indigo-200" />
                <span className="relative z-10">Telegram Bot</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAccountType('mtproto');
                  setFeedback(null);
                }}
                className={`relative py-2.5 px-3 min-h-[42px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  accountType === 'mtproto' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {accountType === 'mtproto' && (
                  <motion.span
                    layoutId="account-type-tab"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-indigo-600/90 border border-indigo-400/40"
                  />
                )}
                <Smartphone className="relative z-10 w-4 h-4 text-indigo-200" />
                <span className="relative z-10">Phone + OTP</span>
              </button>
            </div>

            {accountType === 'mtproto' && !canUsePersonalSync && (
              <div className="p-3.5 rounded-xl bg-violet-500/10 border border-violet-400/30 text-xs text-violet-200 leading-relaxed">
                Direct Phone + OTP personal account forwarding (including Saved Messages) unlocks on
                Growth Pro and Agency Scale plans.
              </div>
            )}

            {accountType === 'bot' ? (
              <form onSubmit={handleConnectBot} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="slot-label" className="block text-xs font-semibold text-zinc-300">
                    Slot Label
                  </label>
                  <input
                    id="slot-label"
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Promo Broadcast Bot"
                    className="w-full h-11 px-3.5 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="slot-bot-token"
                    className="block text-xs font-semibold text-zinc-300"
                  >
                    BotFather Token
                  </label>
                  <input
                    id="slot-bot-token"
                    type="password"
                    required
                    value={botToken}
                    onChange={(e) => setBotToken(e.target.value)}
                    placeholder="7123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="slot-username"
                    className="block text-xs font-semibold text-zinc-300"
                  >
                    Bot Username (optional)
                  </label>
                  <input
                    id="slot-username"
                    type="text"
                    value={telegramUsername}
                    onChange={(e) => setTelegramUsername(e.target.value)}
                    placeholder="@my_channel_poster_bot"
                    className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {feedback && renderFeedbackBanner(feedback)}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.98] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-transform"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  <span>{submitting ? 'Securing & Connecting...' : 'Connect Telegram Bot'}</span>
                </button>
              </form>
            ) : otpStep === 'phone' ? (
              <form onSubmit={handleRequestOtp} className="space-y-4">
                <div className="p-3.5 rounded-xl bg-indigo-500/10 border border-cyan-400/25 text-xs text-indigo-200 leading-relaxed">
                  Sign in directly with your phone number and Telegram OTP — no technical keys or
                  developer setup needed.
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="slot-personal-label"
                    className="block text-xs font-semibold text-zinc-300"
                  >
                    Slot Label
                  </label>
                  <input
                    id="slot-personal-label"
                    type="text"
                    required
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    placeholder="Main Sales Account"
                    className="w-full h-11 px-3.5 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="slot-phone-number"
                    className="block text-xs font-semibold text-zinc-300"
                  >
                    Telegram Phone Number
                  </label>
                  <input
                    id="slot-phone-number"
                    type="tel"
                    required
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+8801712345678"
                    className="w-full h-11 px-3.5 text-sm font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                  <p className="text-[11px] text-zinc-500">
                    Include country code (e.g. +880, +1, +44). Telegram sends the login code directly
                    to your app.
                  </p>
                </div>

                {feedback && renderFeedbackBanner(feedback)}

                <button
                  type="submit"
                  disabled={submitting || !canUsePersonalSync}
                  className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.98] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-transform"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Smartphone className="w-4 h-4" />
                  )}
                  <span>
                    {submitting ? 'Connecting to Telegram...' : 'Send Verification Code'}
                  </span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#0b0c12] border border-white/10">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">{label || 'Personal Slot'}</p>
                    <p className="text-[11px] font-mono text-indigo-300 truncate">{phoneNumber}</p>
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      resetPersonalOtpFlow();
                      setFeedback(null);
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-zinc-300 hover:text-white hover:bg-white/5 disabled:opacity-50 inline-flex items-center gap-1 shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Change
                  </button>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="slot-otp-code" className="block text-xs font-semibold text-zinc-300">
                    Telegram Verification Code (OTP)
                  </label>
                  <input
                    id="slot-otp-code"
                    type="text"
                    inputMode="numeric"
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                    placeholder="12345"
                    className="w-full h-11 px-3.5 text-base tracking-[0.25em] font-mono bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-slate-600 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="slot-2fa-pass"
                      className="block text-xs font-semibold text-zinc-300"
                    >
                      Two-Step Cloud Password {requires2FA ? '(Required)' : '(Optional)'}
                    </label>
                    {!requires2FA && (
                      <button
                        type="button"
                        onClick={() => setRequires2FA(true)}
                        className="text-[11px] text-indigo-300 hover:text-indigo-200"
                      >
                        Have 2FA enabled?
                      </button>
                    )}
                  </div>
                  {requires2FA && (
                    <input
                      id="slot-2fa-pass"
                      type="password"
                      value={twoFactorPassword}
                      onChange={(e) => setTwoFactorPassword(e.target.value)}
                      placeholder="Enter your Telegram 2FA password"
                      className="w-full h-11 px-3.5 text-sm bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500"
                    />
                  )}
                </div>

                {feedback && renderFeedbackBanner(feedback)}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.98] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-transform"
                >
                  {submitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>{submitting ? 'Verifying Code...' : 'Verify & Connect Account'}</span>
                </button>
              </form>
            )}

            <p className="flex items-center gap-2 text-xs text-zinc-400 pt-1">
              <Lock className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span>Protected with Enterprise-Grade Security inside your Dedicated Private Workspace.</span>
            </p>
          </ObsidianCard>
        </ScrollReveal>

        {/* Connected Accounts List */}
        <ScrollReveal delayMs={60} className="lg:col-span-7 space-y-4">
          <ObsidianCard accent="cyan" className="p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-white">Connected Telegram Slots</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  All tokens and sessions are encrypted and masked automatically
                </p>
              </div>
              <span className="h-9 w-9 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </span>
            </div>

            {accounts.length === 0 ? (
              <div className="py-10 text-center border-t border-white/10 space-y-2">
                <p className="text-sm font-semibold text-zinc-200">No Telegram accounts linked</p>
                <p className="text-xs text-zinc-400 max-w-sm mx-auto leading-relaxed">
                  Connect a Telegram Bot or sign in with your Phone Number + OTP on the left to start
                  automating posts across your channels and groups.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-4">
                {accounts.map((acc) => (
                  <div
                    key={acc.id}
                    className="relative overflow-hidden rounded-xl bg-[#0b0c12] border border-white/10 hover:border-indigo-400/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-[transform,border-color] duration-200 hover:-translate-y-0.5"
                  >
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r ${
                        acc.account_type === 'bot'
                          ? 'from-transparent via-indigo-400/60 to-transparent'
                          : 'from-transparent via-cyan-400/60 to-transparent'
                      }`}
                    />
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2.5">
                        <span className="h-8 w-8 rounded-lg bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                          {acc.account_type === 'bot' ? (
                            <Bot className="w-4 h-4" />
                          ) : (
                            <UserCheck className="w-4 h-4" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-white truncate">{acc.label}</p>
                          <p className="text-xs text-zinc-400 font-mono truncate">
                            {acc.account_type === 'bot' ? 'Telegram Bot' : 'Personal Account'} ·{' '}
                            {acc.telegram_username || acc.phone_masked || 'Verified Slot'} ·{' '}
                            {acc.credential_preview}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
                        <StatusPulseDot
                          variant={
                            acc.status === 'connected'
                              ? 'active'
                              : acc.status === 'flood_wait'
                                ? 'warning'
                                : 'danger'
                          }
                          label={
                            acc.status === 'connected'
                              ? 'Active'
                              : acc.status === 'flood_wait'
                                ? 'Flood-Wait Cooldown'
                                : 'Needs Check'
                          }
                        />
                        {acc.last_checked_at && (
                          <span className="text-[11px] text-zinc-500 tabular-nums">
                            · Verified{' '}
                            {new Date(acc.last_checked_at).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {onOpenLiveInbox && (
                        <button
                          type="button"
                          onClick={() => onOpenLiveInbox(acc.id)}
                          className="px-3 py-2 min-h-[40px] rounded-xl border border-cyan-400/30 bg-cyan-500/10 hover:bg-cyan-500/20 text-xs font-semibold text-cyan-100 flex items-center gap-1.5 transition-colors active:scale-[0.98] whitespace-nowrap"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-cyan-300" />
                          Live Inbox
                        </button>
                      )}
                      {acc.account_type === 'mtproto' && (
                        <button
                          type="button"
                          onClick={() => void handleSyncLiveFolders(acc.id)}
                          disabled={syncingFolders}
                          className="px-3 py-2 min-h-[40px] rounded-xl border border-indigo-400/30 bg-indigo-500/15 hover:bg-indigo-500/25 disabled:opacity-60 text-xs font-semibold text-indigo-100 flex items-center gap-1.5 transition-colors active:scale-[0.98] whitespace-nowrap"
                        >
                          {syncingFolders && effectiveSyncAccountId === acc.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Folders className="w-3.5 h-3.5 text-indigo-300" />
                          )}
                          {syncingFolders && effectiveSyncAccountId === acc.id
                            ? 'Syncing...'
                            : 'Sync Folders'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleVerifySlot(acc.id)}
                        disabled={verifyingId === acc.id}
                        aria-label={`Verify ${acc.label}`}
                        className="px-3.5 py-2 min-h-[40px] rounded-xl border border-white/10 bg-[#0f111a] hover:bg-white/5 disabled:opacity-60 text-xs font-semibold text-zinc-200 flex items-center gap-1.5 transition-colors active:scale-[0.98] whitespace-nowrap"
                      >
                        {verifyingId === acc.id ? (
                          <Loader2 className="w-3.5 h-3.5 text-indigo-400 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5 text-indigo-400" />
                        )}
                        {verifyingId === acc.id ? 'Checking...' : 'Verify'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(acc.id)}
                        disabled={deletingId === acc.id}
                        aria-label={`Remove ${acc.label}`}
                        className="p-2 min-h-[40px] min-w-[40px] rounded-xl border border-white/10 bg-[#0f111a] hover:border-rose-500/40 hover:bg-rose-500/10 disabled:opacity-60 text-zinc-400 hover:text-rose-300 flex items-center justify-center transition-colors active:scale-[0.98]"
                      >
                        {deletingId === acc.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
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

      {/* Live Groups & Chat Folders Sync Panel */}
      <ScrollReveal delayMs={80}>
        <ObsidianCard accent="violet" className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <span className="h-10 w-10 rounded-xl bg-indigo-500/15 border border-indigo-400/25 text-indigo-300 flex items-center justify-center shrink-0">
                <Folders className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-base font-semibold text-white">
                  Live Groups &amp; Chat Folders
                </h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Import existing Telegram Chat Folders in one click or bundle live groups into a
                  Custom Folder for Auto-Post Tasks.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
              {mtprotoAccounts.length > 1 && (
                <select
                  aria-label="Select personal account for live sync"
                  value={effectiveSyncAccountId}
                  onChange={(e) => setSyncAccountId(e.target.value)}
                  className="h-10 px-3 text-xs bg-[#0b0c12] border border-white/10 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                >
                  {mtprotoAccounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.label} ({acc.phone_masked || acc.telegram_username || 'Personal'})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                disabled={syncingFolders || !effectiveSyncAccountId}
                onClick={() => void handleSyncLiveFolders()}
                className="h-10 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap active:scale-[0.98] transition-transform"
              >
                {syncingFolders ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                {syncingFolders ? 'Syncing live folders...' : 'Load Live Groups & Chat Folders'}
              </button>
            </div>
          </div>

          {syncFeedback && renderFeedbackBanner(syncFeedback)}

          {!effectiveSyncAccountId && (
            <div className="p-4 rounded-xl bg-[#0b0c12] border border-white/10 text-xs text-zinc-400 leading-relaxed">
              Connect a <span className="text-zinc-200 font-semibold">Phone + OTP</span> personal
              account above to sync live Telegram Chat Folders and groups.
            </div>
          )}

          {syncingFolders && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3" aria-busy="true">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div
                  key={`sync-skel-${idx}`}
                  className="h-16 rounded-xl bg-white/[0.03] border border-white/10 p-3.5 space-y-2 animate-pulse"
                >
                  <div className="h-3.5 w-2/5 rounded bg-white/[0.08]" />
                  <div className="h-2.5 w-3/5 rounded bg-white/[0.05]" />
                </div>
              ))}
            </div>
          )}

          {!syncingFolders && hasSyncedOnce && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start pt-1 border-t border-white/10">
              {/* Telegram Chat Folders */}
              <div className="xl:col-span-5 space-y-3 pt-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-300">
                    Telegram Chat Folders ({liveFolders.length})
                  </h3>
                </div>

                {liveFolders.length === 0 ? (
                  <p className="text-xs text-zinc-500 p-4 rounded-xl bg-[#0b0c12] border border-white/10">
                    No custom Telegram Chat Folders found on this account yet. You can still select
                    groups on the right and save a Custom Folder.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {liveFolders.map((folder) => {
                      const importing = importingFolderId === folder.id;
                      return (
                        <div
                          key={folder.id}
                          className="p-3.5 rounded-xl bg-[#0b0c12] border border-white/10 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {folder.title}
                            </p>
                            <p className="text-[11px] text-zinc-400 tabular-nums mt-0.5">
                              {folder.groups.length} group{folder.groups.length === 1 ? '' : 's'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={importing || folder.groups.length === 0}
                            onClick={() => void handleImportTelegramFolder(folder)}
                            className="h-9 px-3 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/30 disabled:opacity-50 text-[11px] font-semibold text-indigo-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                          >
                            {importing ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <FolderPlus className="w-3.5 h-3.5" />
                            )}
                            {importing ? 'Importing...' : 'Import Folder'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Live Groups Checkbox Picker + Save Custom Folder */}
              <div className="xl:col-span-7 space-y-3 pt-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-300">
                    Live Groups &amp; Channels ({liveGroups.length})
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedGroupIds(
                          selectedGroupIds.length === filteredLiveGroups.length
                            ? []
                            : filteredLiveGroups.map((g) => g.id)
                        )
                      }
                      className="text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 whitespace-nowrap"
                    >
                      {selectedGroupIds.length === filteredLiveGroups.length &&
                      filteredLiveGroups.length > 0
                        ? 'Clear All'
                        : 'Select All'}
                    </button>
                    <span className="text-[11px] font-mono text-zinc-500 tabular-nums">
                      {selectedGroupIds.length} selected
                    </span>
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={groupSearch}
                    onChange={(e) => setGroupSearch(e.target.value)}
                    placeholder="Filter live groups by name, @username, or ID..."
                    className="w-full h-10 pl-9 pr-3 text-xs bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                  />
                </div>

                <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
                  {filteredLiveGroups.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-6 text-center rounded-xl bg-[#0b0c12] border border-white/10">
                      No matching groups or channels found.
                    </p>
                  ) : (
                    filteredLiveGroups.map((grp) => {
                      const checked = selectedGroupIds.includes(grp.id);
                      return (
                        <label
                          key={grp.id}
                          className={`flex items-center justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                            checked
                              ? 'bg-indigo-500/10 border-indigo-400/40'
                              : 'bg-[#0b0c12] border-white/10 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleGroupSelection(grp.id)}
                              className="h-4 w-4 rounded border-white/20 bg-[#0f111a] accent-indigo-500 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-white truncate">
                                {grp.title}
                              </p>
                              <p className="text-[11px] font-mono text-zinc-400 truncate">
                                {grp.username || grp.id}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {grp.member_count > 0 && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400 tabular-nums">
                                <Users className="w-3 h-3 text-zinc-500" />
                                {grp.member_count.toLocaleString()}
                              </span>
                            )}
                            {checked && <Check className="w-4 h-4 text-indigo-300" />}
                          </div>
                        </label>
                      );
                    })
                  )}
                </div>

                <form
                  onSubmit={handleSaveCustomFolder}
                  className="flex flex-col sm:flex-row gap-2.5 pt-2"
                >
                  <input
                    type="text"
                    value={customFolderName}
                    onChange={(e) => setCustomFolderName(e.target.value)}
                    placeholder="Custom folder name (e.g. Evening Promo List)"
                    className="flex-1 h-10 px-3.5 text-xs bg-[#0b0c12] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
                  />
                  <button
                    type="submit"
                    disabled={savingFolder || selectedGroupIds.length === 0}
                    className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-[0.98]"
                  >
                    {savingFolder ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FolderPlus className="w-3.5 h-3.5" />
                    )}
                    {savingFolder ? 'Saving folder...' : 'Save Custom Folder'}
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* Saved Folders Library */}
          <div className="pt-4 border-t border-white/10 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-300">
                Saved Folders ({savedFolders.length})
              </h3>
              <span className="text-[11px] text-zinc-500">
                Available in Auto-Post Tasks for 1-click group targeting
              </span>
            </div>

            {loadingSavedFolders && savedFolders.length === 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={`saved-fld-skel-${idx}`}
                    className="h-14 rounded-xl bg-white/[0.03] border border-white/10 animate-pulse"
                  />
                ))}
              </div>
            ) : savedFolders.length === 0 ? (
              <p className="text-xs text-zinc-500">
                No saved folders yet. Sync live groups above to import a Telegram Chat Folder or
                create a custom folder.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {savedFolders.map((fld) => (
                  <div
                    key={fld.id}
                    className="p-3.5 rounded-xl bg-[#0b0c12] border border-white/10 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-semibold text-white truncate">{fld.name}</p>
                        <span
                          className={`text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded-md border shrink-0 ${
                            fld.source_type === 'telegram'
                              ? 'bg-indigo-500/15 border-indigo-400/30 text-indigo-300'
                              : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-300'
                          }`}
                        >
                          {fld.source_type === 'telegram' ? 'Telegram' : 'Custom'}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 tabular-nums mt-0.5">
                        {fld.groups.length} group{fld.groups.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={deletingFolderId === fld.id}
                      onClick={() => void handleDeleteSavedFolder(fld.id)}
                      aria-label={`Delete folder ${fld.name}`}
                      className="p-2 rounded-lg text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10 disabled:opacity-50 transition-colors shrink-0"
                    >
                      {deletingFolderId === fld.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </ObsidianCard>
      </ScrollReveal>
    </div>
  );
}
