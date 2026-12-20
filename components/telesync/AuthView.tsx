'use client';

import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { SiteBranding, UserProfile } from '@/lib/types';
import { ObsidianCard, ScrollReveal, StatusPulseDot } from './ObsidianMotion';

interface AuthViewProps {
  hasAdmin: boolean;
  adminPasscodeConfigured: boolean;
  branding: SiteBranding;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onGoogleAuthenticated: () => Promise<void>;
}

type AuthMode = 'login' | 'register' | 'claim_admin';

export default function AuthView({
  hasAdmin,
  adminPasscodeConfigured,
  branding,
  onAuthenticated,
  onGoogleAuthenticated,
}: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>(hasAdmin ? 'login' : 'claim_admin');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('auth_error');
  });
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const brandName = branding.site_name || 'TeleSync Cloud';
  const brandTagline = branding.site_tagline || 'Automated Telegram Multi-Group Publishing';

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('auth_error')) {
      params.delete('auth_error');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (popupRef.current && event.source && event.source !== popupRef.current) return;

      const data = event.data as { type?: string; error?: string } | null;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        popupRef.current = null;
        void onGoogleAuthenticated().finally(() => setGoogleLoading(false));
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        if (pollTimerRef.current) {
          window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
        popupRef.current = null;
        setGoogleLoading(false);
        setError(data.error || 'Google sign-in could not be completed.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
    };
  }, [onGoogleAuthenticated]);

  async function handleGoogleLogin() {
    setError(null);
    setGoogleLoading(true);
    try {
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      if (!inIframe) {
        window.location.assign('/api/auth/google');
        return;
      }

      const res = await apiRequest<{ url: string }>('/api/auth/google/url', null);
      const popup = window.open(
        res.url,
        'google_oauth_login',
        'width=560,height=680,menubar=no,toolbar=no,status=no'
      );
      if (!popup) {
        setGoogleLoading(false);
        setError('Please allow popups for this site to sign in with Google.');
        return;
      }
      popupRef.current = popup;
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
      }
      pollTimerRef.current = window.setInterval(() => {
        if (popupRef.current && popupRef.current.closed) {
          if (pollTimerRef.current) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
          }
          popupRef.current = null;
          setGoogleLoading(false);
        }
      }, 500);
    } catch (err) {
      setGoogleLoading(false);
      setError(err instanceof Error ? err.message : 'Unable to start Google sign-in.');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        const res = await apiRequest<{ token: string; user: UserProfile }>(
          '/api/auth/login',
          null,
          {
            method: 'POST',
            body: JSON.stringify({ email, password }),
          }
        );
        onAuthenticated(res.token, res.user);
      } else if (mode === 'register') {
        const res = await apiRequest<{ token: string; user: UserProfile }>(
          '/api/auth/register',
          null,
          {
            method: 'POST',
            body: JSON.stringify({ email, displayName, password }),
          }
        );
        onAuthenticated(res.token, res.user);
      } else {
        const res = await apiRequest<{ token: string; user: UserProfile }>(
          '/api/auth/bootstrap-admin',
          null,
          {
            method: 'POST',
            body: JSON.stringify({
              email,
              displayName,
              password,
              passcode: passcode || undefined,
            }),
          }
        );
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete sign-in.');
    } finally {
      setSubmitting(false);
    }
  }

  const featureCards = [
    {
      id: undefined,
      accent: 'indigo' as const,
      icon: Zap,
      iconClass: 'bg-indigo-500/15 border-indigo-400/25 text-indigo-300',
      title: 'Instant 24/7 Cloud Performance',
      body: 'Always-on scheduled delivery every 5, 15, or 60 minutes with automatic Flood-Wait protection.',
    },
    {
      id: 'security',
      accent: 'emerald' as const,
      icon: Lock,
      iconClass: 'bg-emerald-500/15 border-emerald-400/25 text-emerald-300',
      title: 'Enterprise-Grade Security',
      body: 'Every connected bot token and personal account session is protected inside your Dedicated Private Workspace.',
    },
    {
      id: undefined,
      accent: 'cyan' as const,
      icon: Sparkles,
      iconClass: 'bg-cyan-500/15 border-cyan-400/25 text-cyan-300',
      title: 'Smart Spintax & Anti-Ban Delays',
      body: 'Randomize phrasing with {Hi|Hello|Hey} templates, Quiet Hours, and custom pacing windows to keep every group natural.',
    },
    {
      id: 'billing',
      accent: 'violet' as const,
      icon: CheckCircle2,
      iconClass: 'bg-violet-500/15 border-violet-400/25 text-violet-300',
      title: 'TakaPulse Instant Upgrades',
      body: 'Upgrade anytime with Secure Instant Verification through TakaPulse and unlock higher group quotas immediately.',
    },
  ];

  return (
    <div className="relative min-h-screen bg-[#050507] text-slate-100 flex flex-col overflow-x-clip">
      {/* Subtle zero-lag radial ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_60%_45%_at_20%_0%,rgba(99,102,241,0.16),transparent_65%),radial-gradient(ellipse_55%_40%_at_85%_15%,rgba(34,211,238,0.1),transparent_65%)]"
      />

      {/* Sticky frosted dark header */}
      <header className="sticky top-0 z-30 w-full bg-[#050507]/85 backdrop-blur-md border-b border-[#1F2230]/80">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            {branding.logo_url ? (
              <img
                src={branding.logo_url}
                alt={`${brandName} logo`}
                className="h-9 w-9 rounded-xl object-contain bg-[#0E0F14] border border-[#242838] p-1 shrink-0"
              />
            ) : (
              <span className="h-9 w-9 rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <Send className="w-4 h-4" />
              </span>
            )}
            <span className="text-base font-bold tracking-tight text-white">{brandName}</span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <a href="#benefits" className="hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0">
              Capabilities
            </a>
            <a href="#security" className="hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0">
              Security
            </a>
            <a href="#billing" className="hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0">
              TakaPulse Billing
            </a>
          </nav>

          <button
            type="button"
            onClick={() => {
              setMode(mode === 'register' ? 'login' : 'register');
              setError(null);
            }}
            className="px-4 py-2 min-h-[40px] text-sm font-semibold text-white bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-cyan-500 rounded-xl transition-colors active:scale-[0.98] whitespace-nowrap shrink-0"
          >
            {mode === 'register' ? 'Sign In' : 'Create Account'}
          </button>
        </div>
      </header>

      {/* Main split content */}
      <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        <section className="lg:col-span-7 space-y-8" id="benefits">
          <ScrollReveal>
            <div className="space-y-4">
              <div className="inline-flex items-center gap-3 px-3 py-1.5 rounded-full bg-[#0E0F14] border border-[#1F2230]">
                <StatusPulseDot variant="active" label={brandTagline} />
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-white leading-[1.15] [text-wrap:balance]">
                Schedule and broadcast Telegram posts across every group automatically.
              </h1>
              <p className="text-base text-slate-400 leading-relaxed max-w-xl">
                Connect Telegram bots or personal accounts with quick phone verification, configure
                Forward or Copy delivery with smart anti-ban pacing and Spintax variations, and
                monitor every post live from one mobile-ready dashboard.
              </p>
            </div>
          </ScrollReveal>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            {featureCards.map((card, idx) => {
              const Icon = card.icon;
              return (
                <ScrollReveal key={card.title} delayMs={idx * 60}>
                  <ObsidianCard id={card.id} accent={card.accent} hoverable className="p-5 h-full space-y-2.5">
                    <div
                      className={`h-9 w-9 rounded-xl border flex items-center justify-center ${card.iconClass}`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <h2 className="text-sm font-semibold text-white">{card.title}</h2>
                    <p className="text-sm text-slate-400 leading-relaxed">{card.body}</p>
                  </ObsidianCard>
                </ScrollReveal>
              );
            })}
          </div>
        </section>

        {/* Auth Card */}
        <ScrollReveal delayMs={90} className="lg:col-span-5 w-full">
          <ObsidianCard accent="cyan" className="p-6 sm:p-7 space-y-6">
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-white">
                {mode === 'claim_admin'
                  ? 'First-Run Admin Setup'
                  : mode === 'register'
                    ? 'Create Your Workspace'
                    : `Sign In to ${brandName}`}
              </h2>
              <p className="text-sm text-slate-400">
                {mode === 'claim_admin'
                  ? 'Set up the primary administrator account to unlock full platform management.'
                  : mode === 'register'
                    ? 'Start free with instant access to Telegram auto-posting.'
                    : 'Enter your account credentials to open your dashboard.'}
              </p>
            </div>

            {/* Sliding layoutId segmented mode control */}
            <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-[#07080C] border border-[#1F2230] rounded-xl">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`relative flex-1 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'login' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode === 'login' && (
                  <motion.span
                    layoutId="auth-mode-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-[#161925] border border-indigo-400/35"
                  />
                )}
                <span className="relative z-10">Sign In</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`relative flex-1 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  mode === 'register' ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {mode === 'register' && (
                  <motion.span
                    layoutId="auth-mode-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg bg-[#161925] border border-indigo-400/35"
                  />
                )}
                <span className="relative z-10">Create Account</span>
              </button>

              {!hasAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setMode('claim_admin');
                    setError(null);
                  }}
                  className={`relative col-span-2 sm:flex-1 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    mode === 'claim_admin' ? 'text-white' : 'text-cyan-300 hover:text-cyan-200'
                  }`}
                >
                  {mode === 'claim_admin' && (
                    <motion.span
                      layoutId="auth-mode-indicator"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-gradient-to-r from-indigo-600/80 to-cyan-600/70 border border-cyan-400/40"
                    />
                  )}
                  <span className="relative z-10">Admin Setup</span>
                </button>
              )}
            </div>

            {branding.google_login_enabled && mode !== 'claim_admin' && (
              <div className="space-y-4">
                <button
                  type="button"
                  disabled={googleLoading || submitting}
                  onClick={handleGoogleLogin}
                  className="w-full h-11 px-4 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-60 text-slate-900 text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors active:scale-[0.98]"
                >
                  {googleLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-slate-700" />
                  ) : (
                    <span className="h-5 w-5 rounded-full bg-gradient-to-br from-indigo-600 via-rose-500 to-amber-500 text-white text-[11px] font-bold flex items-center justify-center">
                      G
                    </span>
                  )}
                  <span>{googleLoading ? 'Connecting to Google…' : 'Continue with Google'}</span>
                </button>

                <div className="relative flex items-center justify-center">
                  <span className="w-full border-t border-[#1F2230]" />
                  <span className="absolute bg-[#0E0F14] px-3 text-[11px] font-medium text-slate-500">
                    or continue with email
                  </span>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {(mode === 'register' || mode === 'claim_admin') && (
                <div className="space-y-1.5">
                  <label htmlFor="auth-name" className="block text-xs font-semibold text-slate-300">
                    Full Name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Alex Rahman"
                    className="w-full h-11 px-3.5 text-sm bg-[#07080C] border border-[#242838] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-400/60"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="auth-email" className="block text-xs font-semibold text-slate-300">
                  Email Address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="w-full h-11 px-3.5 text-sm bg-[#07080C] border border-[#242838] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-400/60"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="auth-password" className="block text-xs font-semibold text-slate-300">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'login' ? 1 : 8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'login' ? 'Enter password' : 'Minimum 8 characters'}
                  className="w-full h-11 px-3.5 text-sm bg-[#07080C] border border-[#242838] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-400/60"
                />
              </div>

              {mode === 'claim_admin' && adminPasscodeConfigured && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-passcode"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Admin Setup Passcode
                  </label>
                  <input
                    id="auth-passcode"
                    type="password"
                    required
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Enter configured setup passcode"
                    className="w-full h-11 px-3.5 text-sm bg-[#07080C] border border-[#242838] rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 focus:border-indigo-400/60"
                  />
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs font-medium text-rose-300"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || googleLoading}
                className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-500 hover:from-indigo-500 hover:to-cyan-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.98]"
              >
                <span>
                  {submitting
                    ? 'Please wait...'
                    : mode === 'claim_admin'
                      ? 'Claim Admin Access'
                      : mode === 'register'
                        ? 'Create Free Account'
                        : 'Sign In'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="pt-4 border-t border-[#1F2230] flex items-center gap-2 text-xs text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Fully Managed Hosting &amp; Auto-Updates · Enterprise-Grade Security</span>
            </div>
          </ObsidianCard>
        </ScrollReveal>
      </main>

      <footer className="relative z-10 w-full border-t border-[#1F2230]/80 bg-[#050507]/90">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            {branding.logo_url && (
              <img
                src={branding.logo_url}
                alt={`${brandName} emblem`}
                className="h-5 w-5 rounded object-contain"
              />
            )}
            <span>
              © {new Date().getFullYear()} {brandName}. All rights reserved.
            </span>
          </div>
          <span>Ultra-Fast Global Hosting · Dedicated Private Workspace · TakaPulse Verified</span>
        </div>
      </footer>
    </div>
  );
}
