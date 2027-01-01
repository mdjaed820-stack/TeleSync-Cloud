'use client';

import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  HeartHandshake,
  Loader2,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import type { Plan, PlanStatus, SubscriptionOrder, UserProfile } from '@/lib/types';

interface SubscriptionPlanCardProps {
  token: string;
  user: UserProfile;
  plans: Plan[];
  subscriptionOrders?: SubscriptionOrder[];
  onRefresh: () => Promise<void>;
  onOpenBilling?: () => void;
}

function computeClientDaysRemaining(expiresAt: string | null | undefined): number {
  if (!expiresAt) return 0;
  const ms = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.max(1, Math.ceil(ms / (24 * 60 * 60 * 1000)));
}

function resolveClientPlanStatus(user: UserProfile): PlanStatus {
  const days =
    typeof user.days_remaining === 'number'
      ? user.days_remaining
      : computeClientDaysRemaining(user.plan_expires_at);
  if (user.plan_status === 'active' && days > 0) return 'active';
  if (user.plan_status === 'pending') return 'pending';
  return days > 0 ? 'active' : 'expired';
}

function formatExpiryDate(iso: string | null | undefined): string {
  if (!iso) return 'Not active';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'Not active';
  return new Date(ts).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export default function SubscriptionPlanCard({
  token,
  user,
  plans,
  subscriptionOrders = [],
  onRefresh,
  onOpenBilling,
}: SubscriptionPlanCardProps) {
  const paidPlans = plans.filter((p) => p.price_bdt > 0);
  const defaultSelectedPlan =
    paidPlans.find((p) => p.id === user.plan_id) ||
    paidPlans.find((p) => p.slug === 'pro') ||
    paidPlans[0] ||
    null;

  const [modalOpen, setModalOpen] = useState(false);
  const [selectedOption, setSelectedOption] = useState<string>(
    defaultSelectedPlan?.id || 'plan_pro'
  );
  const [amount, setAmount] = useState<string>(
    String(defaultSelectedPlan?.price_bdt || 490)
  );
  const [trxId, setTrxId] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const planStatus = resolveClientPlanStatus(user);
  const daysRemaining =
    planStatus === 'active'
      ? typeof user.days_remaining === 'number'
        ? user.days_remaining
        : computeClientDaysRemaining(user.plan_expires_at)
      : 0;
  const activePlanName = user.plan_name || user.plan?.name || 'Free';
  const expiryLabel = formatExpiryDate(user.plan_expires_at);
  const pendingCount = subscriptionOrders.filter((o) => o.status === 'pending').length;

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  function handleSelectPlanOption(optionId: string) {
    setSelectedOption(optionId);
    if (optionId === 'custom_support') {
      return;
    }
    const matched = plans.find((p) => p.id === optionId);
    if (matched && matched.price_bdt > 0) {
      setAmount(String(matched.price_bdt));
    }
  }

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    const numericAmount = Math.round(Number(amount));
    if (!Number.isFinite(numericAmount) || numericAmount < 1) {
      setFeedback({ type: 'err', text: 'Please enter a valid payment or support amount.' });
      return;
    }
    if (trxId.trim().length < 3) {
      setFeedback({
        type: 'err',
        text: 'Please enter a valid Transaction ID (TrxID) for verification.',
      });
      return;
    }

    const isCustom = selectedOption === 'custom_support';
    const matchedPlan = isCustom ? defaultSelectedPlan : plans.find((p) => p.id === selectedOption);
    const resolvedPlanId = matchedPlan?.id || 'plan_pro';
    const resolvedPlanName = isCustom
      ? '30-Day Support / Donation'
      : matchedPlan?.name || '30-Day Pro Plan';

    setSubmitting(true);
    try {
      await apiRequest('/api/subscription/request', token, {
        method: 'POST',
        body: JSON.stringify({
          planId: resolvedPlanId,
          planName: resolvedPlanName,
          amount: numericAmount,
          trxId: trxId.trim(),
          note: note.trim(),
        }),
      });
      setTrxId('');
      setNote('');
      setFeedback({
        type: 'ok',
        text: 'Your 30-day plan / support request has been submitted for instant admin approval.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit 30-day plan request.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  const statusBadge =
    planStatus === 'active'
      ? {
          cls: 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300',
          label: 'Active',
        }
      : planStatus === 'pending'
        ? {
            cls: 'border-amber-400/35 bg-amber-500/15 text-amber-300',
            label: 'Pending Approval',
          }
        : {
            cls: 'border-rose-400/35 bg-rose-500/15 text-rose-300',
            label: 'Expired',
          };

  return (
    <>
      <div className="obsidian-3d-stage">
        <div className="obsidian-3d-card relative overflow-hidden rounded-2xl bg-[#0e1018]/90 backdrop-blur-xl border border-cyan-400/25 p-5 sm:p-6 space-y-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-16 h-40 w-40 rounded-full bg-cyan-500/15 blur-2xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-16 -left-16 h-40 w-40 rounded-full bg-violet-500/15 blur-2xl"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/80 to-transparent"
          />

          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  30-Day Subscription
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.cls}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      planStatus === 'active'
                        ? 'bg-emerald-400'
                        : planStatus === 'pending'
                          ? 'bg-amber-400'
                          : 'bg-rose-400'
                    }`}
                  />
                  {statusBadge.label}
                </span>
              </div>
              <h3 className="text-lg font-bold text-white truncate">{activePlanName}</h3>
            </div>

            <div className="text-right shrink-0">
              <p className="text-2xl font-bold font-mono tabular-nums text-white">
                {daysRemaining}{' '}
                <span className="text-xs font-sans font-semibold text-zinc-400">
                  day{daysRemaining === 1 ? '' : 's'} left
                </span>
              </p>
              <p className="text-[11px] text-zinc-400 inline-flex items-center gap-1 mt-0.5">
                <CalendarClock className="w-3 h-3 text-cyan-400" />
                <span>Expires: {expiryLabel}</span>
              </p>
            </div>
          </div>

          {planStatus === 'expired' && (
            <div className="relative rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>
                Your 30-day subscription has expired. Auto-posting schedules are paused until you
                renew or submit a 30-day plan request below.
              </span>
            </div>
          )}

          {planStatus === 'pending' && (
            <div className="relative rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-200">
              <Clock className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                Your 30-day activation request is awaiting admin approval. Auto-posting will unlock
                for 30 days once approved.
              </span>
            </div>
          )}

          <div className="relative pt-1 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setModalOpen(true);
              }}
              className="flex-1 min-w-[200px] h-11 px-4 rounded-xl bg-gradient-to-r from-cyan-500 via-indigo-600 to-violet-600 hover:from-cyan-400 hover:via-indigo-500 hover:to-violet-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-lg shadow-cyan-950/50 transition-transform active:scale-[0.98] whitespace-nowrap"
            >
              <HeartHandshake className="w-4 h-4 shrink-0" />
              <span>30-Day Plan / Support (Donate)</span>
              {pendingCount > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded-md bg-black/30 text-[10px] font-mono">
                  {pendingCount} pending
                </span>
              )}
            </button>

            {onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="h-11 px-3.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-semibold text-zinc-200 transition-colors whitespace-nowrap"
              >
                All Plans
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 30-Day Plan / Support (Donate) Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="subscription-modal-title"
          >
            <motion.button
              type="button"
              aria-label="Close 30-day subscription dialog"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setModalOpen(false)}
              className="fixed inset-0 bg-black/75 backdrop-blur-md"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[#0b0d14]/95 border border-cyan-400/25 shadow-2xl shadow-black/80 p-5 sm:p-6 space-y-5"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/80 to-transparent"
              />

              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2
                    id="subscription-modal-title"
                    className="text-base font-bold text-white flex items-center gap-2"
                  >
                    <HeartHandshake className="w-4 h-4 text-cyan-400" />
                    <span>30-Day Plan / Support (Donate)</span>
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    Submit your payment or support Transaction ID (TrxID) to activate or extend
                    your workspace for 30 days.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label="Close modal"
                  className="p-2 rounded-xl text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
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

              <form onSubmit={handleSubmitRequest} className="space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="sub-plan-select"
                    className="block text-xs font-semibold text-zinc-300"
                  >
                    Select 30-Day Plan or Support Tier
                  </label>
                  <select
                    id="sub-plan-select"
                    value={selectedOption}
                    onChange={(e) => handleSelectPlanOption(e.target.value)}
                    className="w-full h-11 px-3 text-xs bg-[#090b11] border border-white/15 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/60"
                  >
                    {paidPlans.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.name} — ৳{plan.price_bdt.toLocaleString()} / 30 days
                      </option>
                    ))}
                    <option value="custom_support">Custom Support / Donation (+30 days)</option>
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sub-amount"
                      className="block text-xs font-semibold text-zinc-300"
                    >
                      Amount (BDT / Support)
                    </label>
                    <input
                      id="sub-amount"
                      type="number"
                      min={1}
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      placeholder="490"
                      className="w-full h-11 px-3 text-sm font-mono bg-[#090b11] border border-white/15 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-cyan-500/60"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="sub-trx"
                      className="block text-xs font-semibold text-zinc-300"
                    >
                      Transaction ID (TrxID)
                    </label>
                    <input
                      id="sub-trx"
                      type="text"
                      required
                      minLength={3}
                      value={trxId}
                      onChange={(e) => setTrxId(e.target.value)}
                      placeholder="e.g. TXN8A92K31"
                      className="w-full h-11 px-3 text-sm font-mono bg-[#090b11] border border-white/15 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/60"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="sub-note" className="block text-xs font-semibold text-zinc-300">
                    Sender Number / Note (Optional)
                  </label>
                  <input
                    id="sub-note"
                    type="text"
                    maxLength={240}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="bKash / Nagad / TakaPulse reference or message"
                    className="w-full h-11 px-3 text-xs bg-[#090b11] border border-white/15 rounded-xl text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/60"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="h-10 px-4 rounded-xl border border-white/10 text-xs font-semibold text-zinc-300 hover:text-white hover:bg-white/5"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="h-10 px-5 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Submitting...</span>
                      </>
                    ) : (
                      <span>Submit 30-Day Request</span>
                    )}
                  </button>
                </div>
              </form>

              {subscriptionOrders.length > 0 && (
                <div className="pt-4 border-t border-white/10 space-y-2.5">
                  <h3 className="text-xs font-semibold text-zinc-300">
                    Recent 30-Day Plan & Support Requests
                  </h3>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {subscriptionOrders.map((ord) => (
                      <div
                        key={ord.id}
                        className="rounded-xl bg-[#090b11] border border-white/10 px-3 py-2.5 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-white truncate">
                            {ord.plan_name} ·{' '}
                            <span className="font-mono text-cyan-300">
                              ৳{ord.amount.toLocaleString()}
                            </span>
                          </p>
                          <p className="font-mono text-[11px] text-zinc-500 truncate">
                            TrxID: {ord.trx_id} · {new Date(ord.created_at).toLocaleDateString()}
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize shrink-0 ${
                            ord.status === 'approved'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : ord.status === 'pending'
                                ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                          }`}
                        >
                          {ord.status === 'approved' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : ord.status === 'pending' ? (
                            <Clock className="w-3 h-3" />
                          ) : (
                            <XCircle className="w-3 h-3" />
                          )}
                          {ord.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
