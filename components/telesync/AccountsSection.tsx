'use client';

import { useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Bot,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { AccountType, TgAccountPublic, UserProfile } from '@/lib/types';
import { ObsidianCard, ScrollReveal, StatusPulseDot } from './ObsidianMotion';

interface AccountsSectionProps {
  token: string;
  user: UserProfile;
  accounts: TgAccountPublic[];
  onRefresh: () => Promise<void>;
}

export default function AccountsSection({
  token,
  user,
  accounts,
  onRefresh,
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
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const canUsePersonalSync = user.plan?.allow_mtproto === 1 || user.role === 'admin';
  const maxAccounts = user.plan?.max_accounts ?? 1;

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

  async function handleRequestOtp(e: React.FormEvent) {
    e.preventDefault();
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
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not send Telegram verification code.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyOtp(e: React.FormEvent) {
    e.preventDefault();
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
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifySlot(id: string) {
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
      });
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setFeedback(null);
    try {
      await apiRequest(`/api/accounts/${id}`, token, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: 'Account slot removed.' });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to remove slot.',
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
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

              {feedback && (
                <div
                  role="status"
                  className={`p-3 rounded-xl border text-xs font-medium ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 active:scale-[0.98] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-transform"
              >
                <Plus className="w-4 h-4" />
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

              {feedback && (
                <div
                  role="status"
                  className={`p-3 rounded-xl border text-xs font-medium ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !canUsePersonalSync}
                className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 active:scale-[0.98] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-transform"
              >
                <Smartphone className="w-4 h-4" />
                <span>{submitting ? 'Sending Code...' : 'Send Verification Code'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-[#0b0c12] border border-white/10">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-white truncate">{label}</p>
                  <p className="text-[11px] font-mono text-indigo-300 truncate">{phoneNumber}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    resetPersonalOtpFlow();
                    setFeedback(null);
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-zinc-300 hover:text-white hover:bg-white/5 inline-flex items-center gap-1 shrink-0"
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

              {feedback && (
                <div
                  role="status"
                  className={`p-3 rounded-xl border text-xs font-medium ${
                    feedback.type === 'ok'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 disabled:opacity-60 active:scale-[0.98] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-transform"
              >
                <ShieldCheck className="w-4 h-4" />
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
                      <span
                        className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                          acc.account_type === 'bot'
                            ? 'bg-indigo-500/15 border border-indigo-400/25 text-indigo-300'
                            : 'bg-indigo-500/15 border border-indigo-400/25 text-indigo-300'
                        }`}
                      >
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

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleVerifySlot(acc.id)}
                      disabled={verifyingId === acc.id}
                      aria-label={`Verify ${acc.label}`}
                      className="px-3.5 py-2 min-h-[40px] rounded-xl border border-white/10 bg-[#0f111a] hover:bg-white/5 text-xs font-semibold text-zinc-200 flex items-center gap-1.5 transition-colors active:scale-[0.98] whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-indigo-400 ${
                          verifyingId === acc.id ? 'animate-spin' : ''
                        }`}
                      />
                      Verify
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(acc.id)}
                      disabled={deletingId === acc.id}
                      aria-label={`Remove ${acc.label}`}
                      className="p-2 min-h-[40px] min-w-[40px] rounded-xl border border-white/10 bg-[#0f111a] hover:border-rose-500/40 hover:bg-rose-500/10 text-zinc-400 hover:text-rose-300 flex items-center justify-center transition-colors active:scale-[0.98]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ObsidianCard>
      </ScrollReveal>
    </div>
  );
}
