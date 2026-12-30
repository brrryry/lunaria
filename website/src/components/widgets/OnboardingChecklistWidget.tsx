'use client';

import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Landmark,
  PieChart,
  ReceiptText,
  Sparkles,
  Target,
  X,
} from 'lucide-react';

export interface OnboardingChecklistWidgetProps {
  accountsCount: number;
  transactionsCount: number;
  onOpenPlaid: () => void;
  onNavigate: (tab: string) => void;
}

const DISMISS_KEY = 'lunaria_onboarding_dismissed_v1';

export const OnboardingChecklistWidget: React.FC<OnboardingChecklistWidgetProps> = ({
  accountsCount,
  transactionsCount,
  onOpenPlaid,
  onNavigate,
}) => {
  const [dismissed, setDismissed] = useState<boolean>(true);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(DISMISS_KEY);
      setDismissed(saved === 'true');
    } catch {
      setDismissed(false);
    }
  }, []);

  if (dismissed || (accountsCount > 0 && transactionsCount > 0)) {
    return null;
  }

  const handleDismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, 'true');
    } catch {
      // ignore storage errors
    }
  };

  const steps = [
    {
      id: 'accounts',
      done: accountsCount > 0,
      title: 'Connect a bank or add a manual account',
      subtitle: 'Link via Plaid or add Fidelity, Apple Card, or cash manually.',
      icon: Landmark,
      actionLabel: accountsCount > 0 ? 'View Accounts' : 'Connect / Add',
      onClick: () => (accountsCount > 0 ? onNavigate('accounts') : onOpenPlaid()),
    },
    {
      id: 'transactions',
      done: transactionsCount > 0,
      title: 'Review & categorize transactions',
      subtitle: 'Check imported charges, split receipts, or log manual entries.',
      icon: ReceiptText,
      actionLabel: 'Transactions',
      onClick: () => onNavigate('transactions'),
    },
    {
      id: 'budget',
      done: false,
      title: 'Set up your monthly budget',
      subtitle: 'Use Smart Setup on the Budget tab to seed your envelopes.',
      icon: PieChart,
      actionLabel: 'Open Budget',
      onClick: () => onNavigate('budget'),
    },
    {
      id: 'goals',
      done: false,
      title: 'Create a savings Goal or Trip',
      subtitle: 'Track a car fund, emergency buffer, or upcoming vacation.',
      icon: Target,
      actionLabel: 'Open Goals',
      onClick: () => onNavigate('goals'),
    },
  ];

  return (
    <div className="glass-panel rounded-2xl p-5 border border-indigo-500/25 bg-gradient-to-br from-indigo-500/5 via-transparent to-purple-500/5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Getting Started</span>
          </div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Set up Lunaria in 4 quick steps
          </h2>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss onboarding checklist"
          title="Dismiss checklist"
          className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {steps.map((step) => {
          const Icon = step.icon;
          return (
            <button
              key={step.id}
              type="button"
              onClick={step.onClick}
              className={`text-left rounded-xl p-3.5 border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                step.done
                  ? 'border-emerald-500/30 bg-emerald-500/5'
                  : 'border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-900/60 hover:border-indigo-500/40'
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Icon
                    className={`w-4 h-4 ${
                      step.done
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-indigo-500 dark:text-indigo-400'
                    }`}
                  />
                  {step.done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-300 dark:text-slate-700" />
                  )}
                </div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  {step.title}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  {step.subtitle}
                </p>
              </div>
              <span className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                {step.actionLabel} →
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
