'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Layers,
  Loader2,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { SiteBranding, UserProfile } from '@/lib/types';
import { ObsidianCard, ScrollReveal, StatusPulseDot } from './ObsidianMotion';

export type AuthMode = 'login' | 'register' | 'claim_admin';

interface AuthViewProps {
  hasAdmin: boolean;
  adminPasscodeConfigured: boolean;
  branding: SiteBranding;
  defaultModalOpen?: boolean;
  defaultMode?: 'login' | 'register' | string;
  onAuthenticated: (token: string, user: UserProfile) => void;
  onGoogleAuthenticated: () => Promise<void>;
}

export default function AuthView({
  hasAdmin,
  adminPasscodeConfigured,
  branding,
  defaultModalOpen = false,
  defaultMode,
  onAuthenticated,
  onGoogleAuthenticated,
}: AuthViewProps) {
  const normalizedDefaultMode: AuthMode =
    defaultMode === 'register' || defaultMode === 'claim_admin' ? defaultMode : 'login';
  const initialMode: AuthMode = !hasAdmin ? 'claim_admin' : normalizedDefaultMode;
  const [modalOpen, setModalOpen] = useState<boolean>(defaultModalOpen || !hasAdmin);
  const [mode, setMode] = useState<AuthMode>(initialMode);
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

  const openAuthModal = useCallback(
    (nextMode: AuthMode) => {
      setMode(!hasAdmin && nextMode === 'register' ? 'claim_admin' : nextMode);
      setError(null);
      setModalOpen(true);
    },
    [hasAdmin]
  );

  const closeAuthModal = useCallback(() => {
    setModalOpen(false);
    setError(null);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('auth_error')) {
      setModalOpen(true);
      params.delete('auth_error');
      const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, closeAuthModal]);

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
      accent: 'cyan' as const,
      icon: Zap,
      iconClass: 'bg-cyan-500/15 border-cyan-400/35 text-cyan-300',
      glowClass: 'hover:border-cyan-400/45',
      title: 'Instant 24/7 Cloud Engine',
      body: 'Always-on scheduled delivery every 5, 15, or 60 minutes with automatic Flood-Wait protection and smart retry.',
    },
    {
      id: 'security',
      accent: 'violet' as const,
      icon: Lock,
      iconClass: 'bg-purple-500/15 border-purple-400/35 text-purple-300',
      glowClass: 'hover:border-purple-400/45',
      title: 'Encrypted Private Sessions',
      body: 'Every connected bot token and personal Phone+OTP session stays encrypted inside your Dedicated Private Workspace.',
    },
    {
      id: undefined,
      accent: 'indigo' as const,
      icon: Sparkles,
      iconClass: 'bg-indigo-500/15 border-indigo-400/35 text-indigo-300',
      glowClass: 'hover:border-cyan-400/45',
      title: 'Smart Spintax & Anti-Ban Delays',
      body: 'Randomize phrasing with {Hi|Hello|Hey} templates, Quiet Hours windows, and natural anti-ban pacing per group.',
    },
    {
      id: 'billing',
      accent: 'emerald' as const,
      icon: CalendarClock,
      iconClass: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300',
      glowClass: 'hover:border-purple-400/45',
      title: '30-Day Plans & Bulk Control',
      body: 'Select multiple auto-post tasks to pause, resume, or clean up in one click, with clear 30-day renewal tracking.',
    },
  ];

  return (
    <div className="relative min-h-screen w-full max-w-[100vw] bg-[#05060b] text-zinc-100 flex flex-col overflow-x-hidden">
      {/* Real Pure-CSS 3D Animated Perspective Background (Zero Three.js) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        {/* Deep Atmospheric Horizon Gradient */}
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_50%_at_20%_-5%,rgba(34,211,238,0.16),transparent_62%),radial-gradient(ellipse_62%_48%_at_85%_8%,rgba(168,85,247,0.2),transparent_62%),radial-gradient(ellipse_55%_45%_at_50%_96%,rgba(16,185,129,0.12),transparent_68%)]" />

        {/* Subtle Floating 3D Glassmorphic Orbs (Cyan, Electric Purple, Emerald) */}
        <div className="obsidian-orb-cyan absolute -top-20 -left-16 sm:left-[6%] h-64 w-64 sm:h-80 sm:w-80 rounded-full border border-cyan-300/15 backdrop-blur-[2px] opacity-75" />
        <div className="obsidian-orb-purple absolute top-[18%] -right-24 sm:right-[4%] h-72 w-72 sm:h-96 sm:w-96 rounded-full border border-purple-300/15 backdrop-blur-[2px] opacity-75" />
        <div className="obsidian-orb-emerald absolute bottom-[14%] left-[12%] sm:left-[28%] h-52 w-52 sm:h-72 sm:w-72 rounded-full border border-emerald-300/15 backdrop-blur-[2px] opacity-65" />

        {/* Glowing Horizon Seam */}
        <div className="absolute inset-x-0 bottom-[34%] h-px bg-gradient-to-r from-transparent via-cyan-400/35 to-transparent" />
        <div className="absolute inset-x-[10%] bottom-[26%] h-32 rounded-full bg-gradient-to-r from-cyan-500/10 via-purple-500/15 to-emerald-500/10 blur-3xl" />

        {/* Angled 3D Perspective Glowing Grid Floor */}
        <div className="obsidian-3d-bg-grid" />
      </div>

      {/* Sticky Frosted Header — Fits Cleanly Inside 100vw on All Mobile Screens */}
      <header className="sticky top-0 z-30 w-full max-w-[100vw] overflow-x-hidden bg-[#06070d]/80 backdrop-blur-xl border-b border-white/10">
        <div className="max-w-6xl w-full mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            {branding.logo_url ? (
              <img
                src={branding.logo_url}
                alt={`${brandName} logo`}
                className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl object-contain bg-[#0f111a] border border-cyan-400/30 p-1 shrink-0"
              />
            ) : (
              <span className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-gradient-to-br from-cyan-500 via-indigo-500 to-purple-600 text-white flex items-center justify-center shadow-lg shadow-cyan-500/25 shrink-0">
                <Send className="w-4 h-4" />
              </span>
            )}
            <span className="text-base sm:text-lg font-bold tracking-tight text-white truncate">
              {brandName}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400 shrink-0">
            <a href="#benefits" className="hover:text-cyan-300 transition-colors whitespace-nowrap">
              Features
            </a>
            <a href="#security" className="hover:text-cyan-300 transition-colors whitespace-nowrap">
              Security
            </a>
            <a href="#billing" className="hover:text-purple-300 transition-colors whitespace-nowrap">
              30-Day Plans
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openAuthModal('login')}
              className="px-2.5 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm min-h-[36px] sm:min-h-[40px] font-semibold text-zinc-200 hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              Login
            </button>
            <button
              type="button"
              onClick={() => openAuthModal(hasAdmin ? 'register' : 'claim_admin')}
              className="px-2.5 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm min-h-[36px] sm:min-h-[40px] font-semibold text-white bg-gradient-to-r from-cyan-500 via-indigo-600 to-purple-600 hover:from-cyan-400 hover:to-purple-500 rounded-xl shadow-lg shadow-cyan-500/20 transition-all active:scale-[0.98] whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">{hasAdmin ? 'Start' : 'Setup'}</span>
              <span className="hidden sm:inline">{hasAdmin ? 'Get Started' : 'Admin Setup'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main 3D Landing Hero & Feature Showcase */}
      <main className="relative z-10 flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-10 lg:py-16 space-y-14">
        <section id="benefits" className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
          {/* Left Hero Copy + CTAs */}
          <div className="lg:col-span-6 space-y-6">
            <ScrollReveal>
              <div className="space-y-4">
                <div className="inline-flex items-center gap-3 px-3.5 py-1.5 rounded-full bg-[#0d101b]/90 border border-cyan-400/25 shadow-[0_0_24px_rgba(34,211,238,0.12)]">
                  <StatusPulseDot variant="active" label={brandTagline} />
                </div>

                <h1 className="text-3xl sm:text-4xl lg:text-[46px] font-bold tracking-tight text-white leading-[1.12] [text-wrap:balance]">
                  Broadcast Telegram posts in{' '}
                  <span className="bg-gradient-to-r from-cyan-300 via-indigo-300 to-purple-400 bg-clip-text text-transparent">
                    3D cloud precision.
                  </span>
                </h1>

                <p className="text-base text-zinc-400 leading-relaxed max-w-xl">
                  Connect Telegram bots or personal accounts via Phone + OTP, schedule Forward or
                  Copy delivery with smart anti-ban delays, Spintax templates, and bulk task
                  control from a fast glassmorphic workspace.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => openAuthModal(hasAdmin ? 'register' : 'claim_admin')}
                    className="h-12 px-6 rounded-xl bg-gradient-to-r from-cyan-500 via-indigo-600 to-purple-600 hover:from-cyan-400 hover:to-purple-500 text-white text-sm font-semibold inline-flex items-center gap-2 shadow-[0_12px_32px_-8px_rgba(34,211,238,0.45)] transition-all active:scale-[0.98]"
                  >
                    <span>{hasAdmin ? 'Get Started Free' : 'Claim Admin Setup'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => openAuthModal('login')}
                    className="h-12 px-5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/15 hover:border-cyan-400/40 text-zinc-100 text-sm font-semibold inline-flex items-center gap-2 transition-all active:scale-[0.98]"
                  >
                    <span>Sign In</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-5 pt-2 text-xs text-zinc-400">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />
                    5-Minute Cloud Cron
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-purple-400" />
                    Phone + OTP &amp; Bot API
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    30-Day Subscription Guard
                  </span>
                </div>
              </div>
            </ScrollReveal>
          </div>

          {/* Right 3D Floating Glassmorphic Workspace Preview */}
          <div className="lg:col-span-6 obsidian-3d-stage">
            <ScrollReveal delayMs={80}>
              <div className="relative obsidian-3d-hero obsidian-float-slow">
                {/* Backlit Neon Depth Layer */}
                <div
                  aria-hidden="true"
                  className="absolute -inset-2 rounded-3xl bg-gradient-to-br from-cyan-500/25 via-indigo-500/15 to-purple-600/25 blur-xl opacity-80"
                />

                {/* Primary 3D Glass Card */}
                <div className="obsidian-3d-glass-surface relative rounded-2xl bg-[#0c0e17]/88 backdrop-blur-xl border border-white/15 p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-hidden">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-cyan-400 via-indigo-400 to-purple-500"
                  />

                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="h-9 w-9 rounded-xl bg-gradient-to-br from-cyan-500/20 to-purple-500/20 border border-cyan-400/35 text-cyan-300 flex items-center justify-center shrink-0">
                        <Layers className="w-4 h-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-white truncate">
                          Live Broadcast Matrix
                        </p>
                        <p className="text-[11px] text-zinc-400 truncate">
                          Multi-Group Auto-Post Engine
                        </p>
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-[11px] font-semibold text-emerald-300 whitespace-nowrap shrink-0">
                      24/7 Active
                    </span>
                  </div>

                  {/* Layered Equal-Height 3D Stat Tiles */}
                  <div className="grid grid-cols-3 gap-2 sm:gap-2.5 items-stretch">
                    <div className="h-full flex flex-col justify-between rounded-xl bg-white/[0.035] border border-cyan-400/20 p-2.5 sm:p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                      <p className="text-[10px] sm:text-[11px] font-medium text-zinc-400 whitespace-nowrap">
                        Interval
                      </p>
                      <p className="mt-1.5 text-sm min-[390px]:text-base sm:text-xl font-bold font-mono tracking-tight text-cyan-300 whitespace-nowrap leading-tight">
                        Every 5m
                      </p>
                    </div>
                    <div className="h-full flex flex-col justify-between rounded-xl bg-white/[0.035] border border-purple-400/20 p-2.5 sm:p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                      <p className="text-[10px] sm:text-[11px] font-medium text-zinc-400 whitespace-nowrap">
                        Anti-Ban
                      </p>
                      <p className="mt-1.5 text-sm min-[390px]:text-base sm:text-xl font-bold font-mono tracking-tight text-purple-300 whitespace-nowrap leading-tight">
                        3-12s
                      </p>
                    </div>
                    <div className="h-full flex flex-col justify-between rounded-xl bg-white/[0.035] border border-indigo-400/20 p-2.5 sm:p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                      <p className="text-[10px] sm:text-[11px] font-medium text-zinc-400 whitespace-nowrap">
                        Plan Cycle
                      </p>
                      <p className="mt-1.5 text-sm min-[390px]:text-base sm:text-xl font-bold font-mono tracking-tight text-white whitespace-nowrap leading-tight">
                        30 Days
                      </p>
                    </div>
                  </div>

                  {/* Simulated Queue Rows */}
                  <div className="space-y-2">
                    {[
                      {
                        name: 'VIP Crypto & Deals Folder',
                        meta: 'Copy + Spintax · 24 Groups',
                        tone: 'text-cyan-300 border-cyan-400/25 bg-cyan-500/10',
                        status: 'Healthy',
                      },
                      {
                        name: 'Channel Mirror Broadcast',
                        meta: 'Forward Mode · Quiet Hours On',
                        tone: 'text-purple-300 border-purple-400/25 bg-purple-500/10',
                        status: 'Scheduled',
                      },
                    ].map((row) => (
                      <div
                        key={row.name}
                        className="flex items-center justify-between gap-3 rounded-xl bg-[#07080d]/85 border border-white/10 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{row.name}</p>
                          <p className="text-[11px] text-zinc-500 truncate">{row.meta}</p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 ${row.tone}`}
                        >
                          {row.status}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] text-zinc-400">
                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                      <Activity className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="truncate">Zero heavy cache · Always live data</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => openAuthModal('login')}
                      className="font-semibold text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <span>Open Console</span>
                      <ArrowRight className="w-3 h-3 shrink-0" />
                    </button>
                  </div>
                </div>
              </div>
            </ScrollReveal>
          </div>
        </section>

        {/* 3D Tilt Feature Grid */}
        <section className="obsidian-3d-stage grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {featureCards.map((card, idx) => {
            const Icon = card.icon;
            return (
              <ScrollReveal key={card.title} delayMs={idx * 60}>
                <ObsidianCard
                  id={card.id}
                  accent={card.accent}
                  className={`obsidian-3d-card p-5 h-full space-y-3 bg-[#0c0e17]/82 backdrop-blur-xl border-white/15 ${card.glowClass}`}
                >
                  <div
                    className={`h-10 w-10 rounded-xl border flex items-center justify-center ${card.iconClass}`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-semibold text-white">{card.title}</h2>
                  <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">{card.body}</p>
                </ObsidianCard>
              </ScrollReveal>
            );
          })}
        </section>
      </main>

      <footer className="relative z-10 w-full border-t border-white/10 bg-[#07080d]/90">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-zinc-500">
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
          <span>3D Obsidian UI · Dedicated Private Workspace · TakaPulse Verified</span>
        </div>
      </footer>

      {/* Centered Glassmorphic Popup Login / Auth Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-popup-title"
          >
            {/* Click-outside backdrop */}
            <motion.button
              type="button"
              aria-label="Close sign in dialog"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={closeAuthModal}
              className="fixed inset-0 bg-black/75 backdrop-blur-md cursor-default"
            />

            {/* Glassmorphic Auth Card */}
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full max-w-md my-auto rounded-2xl bg-[#0c0e17]/92 backdrop-blur-xl border border-cyan-400/25 shadow-[0_28px_90px_rgba(0,0,0,0.85),0_0_60px_-15px_rgba(34,211,238,0.22),0_0_60px_-18px_rgba(168,85,247,0.22)] p-6 sm:p-7 space-y-5 overflow-hidden"
            >
              {/* Top Neon Hairline */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-cyan-400 via-indigo-400 to-purple-500"
              />

              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 id="auth-popup-title" className="text-xl font-bold text-white">
                    {mode === 'claim_admin'
                      ? 'First-Run Admin Setup'
                      : mode === 'register'
                        ? 'Create Your Workspace'
                        : `Sign In to ${brandName}`}
                  </h2>
                  <p className="text-xs sm:text-sm text-zinc-400">
                    {mode === 'claim_admin'
                      ? 'Set up the primary administrator account to unlock full platform management.'
                      : mode === 'register'
                        ? 'Create your workspace and request a 30-day plan anytime.'
                        : 'Enter your account credentials to open your dashboard.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={closeAuthModal}
                  aria-label="Close modal"
                  className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Sliding Mode Switcher */}
              <div className="grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-[#07080d] border border-white/10 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                  }}
                  className={`relative flex-1 py-2 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                    mode === 'login' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {mode === 'login' && (
                    <motion.span
                      layoutId="auth-popup-mode-indicator"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-gradient-to-r from-cyan-500/20 to-purple-500/20 border border-cyan-400/40"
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
                    mode === 'register' ? 'text-white' : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {mode === 'register' && (
                    <motion.span
                      layoutId="auth-popup-mode-indicator"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-gradient-to-r from-cyan-500/20 to-purple-500/20 border border-cyan-400/40"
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
                        layoutId="auth-popup-mode-indicator"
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
                    <span className="w-full border-t border-white/10" />
                    <span className="absolute bg-[#0c0e17] px-3 text-[11px] font-medium text-zinc-500">
                      or continue with email
                    </span>
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                {(mode === 'register' || mode === 'claim_admin') && (
                  <div className="space-y-1.5">
                    <label htmlFor="auth-name" className="block text-xs font-semibold text-zinc-300">
                      Full Name
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex Rahman"
                      className="w-full h-11 px-3.5 text-sm bg-[#07080d] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-400/60"
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="block text-xs font-semibold text-zinc-300">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@company.com"
                    className="w-full h-11 px-3.5 text-sm bg-[#07080d] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-400/60"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="auth-password" className="block text-xs font-semibold text-zinc-300">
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
                    className="w-full h-11 px-3.5 text-sm bg-[#07080d] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-400/60"
                  />
                </div>

                {mode === 'claim_admin' && adminPasscodeConfigured && (
                  <div className="space-y-1.5">
                    <label
                      htmlFor="auth-passcode"
                      className="block text-xs font-semibold text-zinc-300"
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
                      className="w-full h-11 px-3.5 text-sm bg-[#07080d] border border-white/10 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:border-cyan-400/60"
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
                  className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-cyan-500 via-indigo-600 to-purple-600 hover:from-cyan-400 hover:to-purple-500 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                >
                  <span>
                    {submitting
                      ? 'Please wait...'
                      : mode === 'claim_admin'
                        ? 'Claim Admin Access'
                        : mode === 'register'
                          ? 'Create Account'
                          : 'Sign In'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>

              <div className="pt-3 border-t border-white/10 flex items-center gap-2 text-xs text-zinc-400">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Dedicated Private Workspace · Encrypted Sessions</span>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
