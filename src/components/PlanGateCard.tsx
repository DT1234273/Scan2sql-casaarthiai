import React from 'react';
import { Lock, CheckCircle2, Sparkles, ArrowRight } from 'lucide-react';
import {
  SUBSCRIPTION_PLANS,
  formatInrPrice,
  type SubscriptionPlanId,
} from '../subscriptionPlans';

export interface PlanGateCardProps {
  featureTitle: string;
  featureDescription: string;
  requiredPlanId: SubscriptionPlanId;
  activePlanId: SubscriptionPlanId;
  isSignedIn: boolean;
  isActivating?: boolean;
  compact?: boolean;
  onSelectPlan: (planId: SubscriptionPlanId) => void;
  onViewPricing?: () => void;
}

export const PlanGateCard: React.FC<PlanGateCardProps> = ({
  featureTitle,
  featureDescription,
  requiredPlanId,
  activePlanId,
  isSignedIn,
  isActivating = false,
  compact = false,
  onSelectPlan,
  onViewPricing,
}) => {
  const requiredSpec = SUBSCRIPTION_PLANS[requiredPlanId];
  const activeSpec = SUBSCRIPTION_PLANS[activePlanId];

  return (
    <div
      className={`rounded-2xl border border-indigo-200 dark:border-indigo-500/40 bg-white dark:bg-slate-900/95 text-slate-900 dark:text-slate-100 shadow-xs dark:shadow-none ${
        compact ? 'p-4 space-y-3' : 'p-6 sm:p-8 space-y-5'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 border border-indigo-200 dark:border-indigo-500/30 flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                Requires {requiredSpec.name}
              </span>
              <span className="text-[11px] text-slate-600 dark:text-slate-400">
                · Current: {activeSpec.name}
              </span>
            </div>
            <h3 className={compact ? 'text-sm font-bold text-slate-900 dark:text-white' : 'text-lg font-bold text-slate-900 dark:text-white'}>
              {featureTitle}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              {featureDescription}
            </p>
          </div>
        </div>

        <div className="text-left sm:text-right shrink-0">
          {requiredSpec.isLaunchOffer ? (
            <>
              <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                <Sparkles className="w-3 h-3" />
                Launch Offer
              </div>
              <div className="flex items-baseline sm:justify-end gap-2 tabular-nums">
                <span className="text-xs text-slate-500 line-through">
                  {formatInrPrice(requiredSpec.originalPriceInr)}/mo
                </span>
                <span className="text-xl font-bold text-emerald-700 dark:text-emerald-400">₹0/mo</span>
              </div>
            </>
          ) : (
            <div className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">₹0/mo</div>
          )}
        </div>
      </div>

      {!compact && (
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200">
          {requiredSpec.highlights.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
        <p className="text-[11px] text-slate-600 dark:text-slate-400">
          {isSignedIn
            ? 'Payment gateway launching soon — activate this plan free on your account ID today.'
            : 'Sign in with Google to save this ₹0 Launch Offer plan to your account ID.'}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          {onViewPricing && (
            <button
              type="button"
              onClick={onViewPricing}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              Compare Plans
            </button>
          )}
          <button
            type="button"
            disabled={isActivating}
            onClick={() => onSelectPlan(requiredPlanId)}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm dark:shadow-lg cursor-pointer"
          >
            {isActivating
              ? 'Activating...'
              : isSignedIn
              ? `Activate ${requiredSpec.name} (₹0 Offer)`
              : `Sign In & Claim ₹0 Offer`}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
