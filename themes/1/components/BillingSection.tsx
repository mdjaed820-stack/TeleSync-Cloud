'use client';

import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { apiRequest } from '@/lib/api-client';
import { formatIntervalLabel } from '@/lib/spintax';
import type {
  PaymentOrder,
  Plan,
  SiteBranding,
  SubscriptionOrder,
  UserProfile,
} from '@/lib/types';
import { ObsidianCard, ScrollReveal } from './ObsidianMotion';
import SubscriptionPlanCard from './SubscriptionPlanCard';

interface BillingSectionProps {
  token: string;
  user: UserProfile;
  branding: SiteBranding;
  plans: Plan[];
  orders: PaymentOrder[];
  subscriptionOrders?: SubscriptionOrder[];
  gatewayConfigured: boolean;
  onRefresh: () => Promise<void>;
}

export default function BillingSection({
  token,
  user,
  branding,
  plans,
  orders,
  subscriptionOrders = [],
  gatewayConfigured,
  onRefresh,
}: BillingSectionProps) {
  const [creatingPlanId, setCreatingPlanId] = useState<string | null>(null);
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  async function handleCheckout(plan: Plan) {
    setFeedback(null);
    setCreatingPlanId(plan.id);
    try {
      const res = await apiRequest<{
        mode: 'live' | 'preview_sandbox' | 'switched_free';
        order?: PaymentOrder;
      }>('/api/billing/checkout', token, {
        method: 'POST',
        body: JSON.stringify({ planId: plan.id }),
      });

      if (res.mode === 'switched_free') {
        setFeedback({ type: 'ok', text: `Switched workspace to ${plan.name}.` });
      } else if (res.mode === 'live' && res.order?.checkout_url) {
        setFeedback({
          type: 'ok',
          text: `TakaPulse checkout created for ${plan.name}. Open the checkout link below to complete payment.`,
        });
      } else {
        setFeedback({
          type: 'ok',
          text: `TakaPulse order created for ${plan.name}. Confirm the pending order below to activate your plan.`,
        });
      }
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to start TakaPulse checkout.',
      });
    } finally {
      setCreatingPlanId(null);
    }
  }

  async function handleSimulatePaid(orderId: string) {
    setFeedback(null);
    setConfirmingOrderId(orderId);
    try {
      await apiRequest(`/api/billing/orders/${orderId}/simulate-paid`, token, {
        method: 'POST',
      });
      setFeedback({
        type: 'ok',
        text: 'Payment confirmed through TakaPulse. Your upgraded plan limits are now active.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to confirm payment.',
      });
    } finally {
      setConfirmingOrderId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* 30-Day Subscription & Direct Support / Donate Card */}
      <SubscriptionPlanCard
        token={token}
        user={user}
        plans={plans}
        subscriptionOrders={subscriptionOrders}
        onRefresh={onRefresh}
      />

      {/* Plan & Branded Checkout Banner */}
      <ObsidianCard
        accent="indigo"
        className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5 min-w-0">
          {branding.logo_url && (
            <img
              src={branding.logo_url}
              alt={`${branding.site_name || 'TeleSync Cloud'} logo`}
              className="h-11 w-11 rounded-xl object-contain bg-[#0b0c12] border border-white/10 p-1 shrink-0 mt-0.5"
            />
          )}
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold text-indigo-300">
              {branding.site_name || 'TeleSync Cloud'} · Current Subscription
            </p>
            <h2 className="text-lg font-bold text-white">
              {user.plan?.name ?? 'Starter Free'}
              {user.plan && user.plan.price_bdt > 0 && (
                <span className="ml-2 text-sm font-mono font-semibold text-zinc-400 tabular-nums">
                  ৳{user.plan.price_bdt.toLocaleString()}/mo
                </span>
              )}
            </h2>
            <p className="text-xs text-zinc-400">
              Dedicated Private Workspace · Protected Single-Use Verification powered by TakaPulse
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300 shrink-0">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span>Instant Automatic Plan Activation</span>
        </div>
      </ObsidianCard>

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

      {/* Plans Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        {plans.map((plan, index) => {
          const isCurrent = user.plan_id === plan.id;
          const isRecommended = plan.slug === 'pro';

          return (
            <ScrollReveal key={plan.id} delayMs={index * 60}>
              <ObsidianCard
                accent={isRecommended ? 'cyan' : index === 2 ? 'violet' : 'indigo'}
                hoverable
                className={`p-6 flex flex-col justify-between space-y-6 h-full ${
                  isRecommended ? 'border-cyan-400/45' : ''
                }`}
              >
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-white">{plan.name}</h3>
                      {isRecommended && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-300">
                          <Sparkles className="w-3.5 h-3.5" />
                          Most Popular
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">{plan.description}</p>
                  </div>

                  <div className="pt-1">
                    <span className="text-3xl font-bold text-white font-mono tabular-nums">
                      {plan.price_bdt === 0 ? '৳0' : `৳${plan.price_bdt.toLocaleString()}`}
                    </span>
                    <span className="text-xs text-zinc-500 ml-1">/ 30 days</span>
                  </div>

                  <ul className="space-y-2.5 pt-3 border-t border-white/10 text-xs text-zinc-300">
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="tabular-nums">
                        Up to <strong className="text-white">{plan.max_accounts}</strong> Telegram
                        account slot{plan.max_accounts === 1 ? '' : 's'}
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="tabular-nums">
                        Up to <strong className="text-white">{plan.max_tasks}</strong> active
                        auto-post tasks
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span className="tabular-nums">
                        Up to <strong className="text-white">{plan.max_groups_per_task}</strong>{' '}
                        destination groups per task
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span>
                        Fastest schedule:{' '}
                        <strong className="text-white">
                          {formatIntervalLabel(plan.min_interval_minutes)}
                        </strong>
                      </span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="w-4 h-4 text-indigo-400 shrink-0" />
                      <span>
                        Personal Phone + OTP Sync:{' '}
                        <strong className="text-white">
                          {plan.allow_mtproto === 1 ? 'Included' : 'Bots Only'}
                        </strong>
                      </span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={isCurrent || creatingPlanId === plan.id}
                  onClick={() => handleCheckout(plan)}
                  className={`w-full h-11 px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-transform active:scale-[0.98] whitespace-nowrap ${
                    isCurrent
                      ? 'bg-white/[0.06] border border-white/10 text-zinc-400 cursor-default'
                      : isRecommended
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white'
                        : 'bg-white/[0.06] hover:bg-white/[0.1] border border-white/15 text-white'
                  }`}
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {isCurrent
                      ? 'Active Plan'
                      : creatingPlanId === plan.id
                        ? 'Opening TakaPulse...'
                        : plan.price_bdt === 0
                          ? 'Switch to Starter'
                          : 'Pay with TakaPulse'}
                  </span>
                </button>
              </ObsidianCard>
            </ScrollReveal>
          );
        })}
      </div>

      {/* Checkout History */}
      <ScrollReveal>
        <ObsidianCard accent="emerald" className="p-5 sm:p-6 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-white">TakaPulse Billing History</h3>
            <p className="text-xs text-zinc-400">
              Secure Instant Verification — plans activate automatically once confirmed
            </p>
          </div>

          {orders.length === 0 ? (
            <p className="text-xs text-zinc-400 py-4 border-t border-white/10">
              No TakaPulse invoices yet. Choose Growth Pro or Agency Scale above to upgrade anytime.
            </p>
          ) : (
            <div className="divide-y divide-white/10 border-t border-white/10">
              {orders.map((ord) => (
                <div
                  key={ord.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p className="text-sm font-semibold text-white">
                      {ord.plan_name} ·{' '}
                      <span className="font-mono tabular-nums text-indigo-300">
                        ৳{ord.amount_bdt.toLocaleString()}
                      </span>
                    </p>
                    <p className="text-xs text-zinc-400 font-mono truncate">
                      Ref {ord.gateway_payment_id} ·{' '}
                      {new Date(ord.created_at).toLocaleDateString()} · {ord.gateway_response_note}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {ord.status === 'paid' ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-3 py-1 text-xs font-semibold text-emerald-300 whitespace-nowrap">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Live · Paid
                      </span>
                    ) : ord.status === 'pending' ? (
                      gatewayConfigured && ord.checkout_url ? (
                        <a
                          href={ord.checkout_url}
                          rel="noopener noreferrer"
                          className="px-3.5 py-2 min-h-[38px] rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                        >
                          Open TakaPulse
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled={confirmingOrderId === ord.id}
                          onClick={() => handleSimulatePaid(ord.id)}
                          className="px-3.5 py-2 min-h-[38px] rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 active:scale-[0.98] text-white text-xs font-semibold whitespace-nowrap"
                        >
                          {confirmingOrderId === ord.id ? 'Activating...' : 'Confirm Payment'}
                        </button>
                      )
                    ) : (
                      <span className="text-xs font-semibold text-rose-300 capitalize">
                        {ord.status}
                      </span>
                    )}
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
