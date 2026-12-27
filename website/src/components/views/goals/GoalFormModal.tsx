'use client';

import React, { useEffect, useState } from 'react';
import { Car, Flag, Plane, PiggyBank, CreditCard, X } from 'lucide-react';
import type {
  CreateGoalPayload,
  GoalFundingMode,
  GoalProgress,
  GoalType,
  UpdateGoalPayload,
} from '@lunaria/types';
import { Overlay } from '@/components/ui/Overlay';
import { usePreferences } from '@/context/PreferencesContext';

interface GoalFormModalProps {
  open: boolean;
  onClose: () => void;
  accounts: any[];
  initialGoal?: GoalProgress | null;
  defaultType?: GoalType;
  onSubmit: (
    payload: CreateGoalPayload | UpdateGoalPayload,
    goalId?: string,
  ) => Promise<void>;
}

const GOAL_COLORS = [
  '#a855f7',
  '#0ea5e9',
  '#10b981',
  '#f59e0b',
  '#ec4899',
  '#6366f1',
];

const TYPE_OPTIONS: Array<{ value: GoalType; label: string; icon: React.ReactNode }> = [
  { value: 'savings', label: 'Savings', icon: <PiggyBank className="w-3.5 h-3.5" /> },
  { value: 'purchase', label: 'Purchase (e.g. Car)', icon: <Car className="w-3.5 h-3.5" /> },
  { value: 'trip', label: 'Trip / Vacation', icon: <Plane className="w-3.5 h-3.5" /> },
  { value: 'debt_payoff', label: 'Debt Payoff', icon: <CreditCard className="w-3.5 h-3.5" /> },
];

export const GoalFormModal: React.FC<GoalFormModalProps> = ({
  open,
  onClose,
  accounts,
  initialGoal,
  defaultType = 'savings',
  onSubmit,
}) => {
  const { currencySymbol } = usePreferences();
  const [name, setName] = useState('');
  const [type, setType] = useState<GoalType>(defaultType);
  const [color, setColor] = useState('#a855f7');
  const [targetAmount, setTargetAmount] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [monthlyContribution, setMonthlyContribution] = useState('');
  const [fundingMode, setFundingMode] = useState<GoalFundingMode>('manual');
  const [linkedAccountId, setLinkedAccountId] = useState('');
  const [allocationPercent, setAllocationPercent] = useState('100');
  const [manualAmount, setManualAmount] = useState('0');
  const [tripStartDate, setTripStartDate] = useState('');
  const [tripEndDate, setTripEndDate] = useState('');
  const [tripCurrency, setTripCurrency] = useState('');
  const [seedDefaultTripItems, setSeedDefaultTripItems] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (initialGoal) {
      setName(initialGoal.name);
      setType(initialGoal.type);
      setColor(initialGoal.color || '#a855f7');
      setTargetAmount(String(initialGoal.targetAmount));
      setTargetDate(initialGoal.targetDate || '');
      setMonthlyContribution(
        initialGoal.monthlyContribution != null ? String(initialGoal.monthlyContribution) : '',
      );
      setFundingMode(initialGoal.fundingMode);
      setLinkedAccountId(initialGoal.linkedAccountId || '');
      setAllocationPercent(String(initialGoal.accountAllocationPercent || 100));
      setManualAmount(String(initialGoal.manualAmount || 0));
      setTripStartDate(initialGoal.tripStartDate || '');
      setTripEndDate(initialGoal.tripEndDate || '');
      setTripCurrency(initialGoal.tripCurrency || '');
      setSeedDefaultTripItems(false);
    } else {
      setName('');
      setType(defaultType);
      setColor(defaultType === 'trip' ? '#0ea5e9' : '#a855f7');
      setTargetAmount('');
      setTargetDate('');
      setMonthlyContribution('');
      setFundingMode('manual');
      setLinkedAccountId('');
      setAllocationPercent('100');
      setManualAmount('0');
      setTripStartDate('');
      setTripEndDate('');
      setTripCurrency(defaultType === 'trip' ? 'JPY' : '');
      setSeedDefaultTripItems(true);
    }
  }, [open, initialGoal, defaultType]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedTarget = Number(targetAmount);
    if (!name.trim()) {
      setFormError('Please enter a goal name.');
      return;
    }
    if (!Number.isFinite(parsedTarget) || parsedTarget <= 0) {
      setFormError('Target amount must be greater than 0.');
      return;
    }
    if (fundingMode === 'account' && !linkedAccountId) {
      setFormError('Please select a linked account.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const payload: CreateGoalPayload = {
        name: name.trim(),
        type,
        icon: type === 'trip' ? 'plane' : type === 'purchase' ? 'car' : 'target',
        color,
        targetAmount: parsedTarget,
        targetDate: targetDate || (type === 'trip' && tripStartDate ? tripStartDate : null),
        monthlyContribution:
          monthlyContribution.trim() !== '' ? Math.max(0, Number(monthlyContribution)) : null,
        fundingMode,
        linkedAccountId: fundingMode === 'account' ? linkedAccountId : null,
        accountAllocationPercent:
          fundingMode === 'account'
            ? Math.min(100, Math.max(1, Number(allocationPercent) || 100))
            : 100,
        manualAmount: Math.max(0, Number(manualAmount) || 0),
        tripStartDate: type === 'trip' ? tripStartDate || null : null,
        tripEndDate: type === 'trip' ? tripEndDate || null : null,
        tripCurrency: type === 'trip' ? tripCurrency.trim().toUpperCase() || null : null,
        ...(initialGoal ? {} : { seedDefaultTripItems: type === 'trip' && seedDefaultTripItems }),
      };
      await onSubmit(payload, initialGoal?.id);
      onClose();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save goal.');
    } finally {
      setSubmitting(false);
    }
  };

  const trackableAccounts = accounts.filter((a) => !a.isHidden);

  return (
    <Overlay
      open={open}
      onClose={onClose}
      titleId="goal-form-modal-title"
      maxWidthClass="max-w-lg"
    >
      <div className="rounded-2xl bg-white dark:bg-[#0e121b] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div
              className="w-8 h-8 rounded-xl flex items-center justify-center text-white"
              style={{ backgroundColor: color }}
            >
              {type === 'trip' ? <Plane className="w-4 h-4" /> : <Flag className="w-4 h-4" />}
            </div>
            <h2
              id="goal-form-modal-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              {initialGoal
                ? `Edit ${initialGoal.name}`
                : type === 'trip'
                  ? 'Plan a Trip Budget'
                  : 'Create Savings Goal'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 -m-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-300 font-medium"
            >
              {formError}
            </div>
          )}

          {/* Type Selector */}
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
              Goal Type
            </label>
            <div className="grid grid-cols-2 gap-2">
              {TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setType(opt.value)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border font-semibold transition-all cursor-pointer ${
                    type === opt.value
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Name & Color */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="goal-name-input"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                Name
              </label>
              <input
                id="goal-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === 'trip' ? 'e.g. Japan Trip (2 Weeks)' : 'e.g. New Car'}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1">
                Accent
              </label>
              <div className="flex items-center gap-1.5 pt-1">
                {GOAL_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Select color ${c}`}
                    onClick={() => setColor(c)}
                    className={`w-6 h-6 rounded-full cursor-pointer transition-transform ${
                      color === c ? 'ring-2 ring-offset-2 ring-indigo-500 scale-110' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Target Amount, Target Date, Monthly Contribution */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="goal-target-input"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                Target ({currencySymbol})
              </label>
              <input
                id="goal-target-input"
                type="number"
                min="1"
                step="any"
                value={targetAmount}
                onChange={(e) => setTargetAmount(e.target.value)}
                placeholder={type === 'trip' ? '4500' : '25000'}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label
                htmlFor="goal-date-input"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                Target Date
              </label>
              <input
                id="goal-date-input"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label
                htmlFor="goal-monthly-input"
                className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-1"
              >
                Monthly Plan ({currencySymbol})
              </label>
              <input
                id="goal-monthly-input"
                type="number"
                min="0"
                step="any"
                value={monthlyContribution}
                onChange={(e) => setMonthlyContribution(e.target.value)}
                placeholder="Auto"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {/* Trip-specific Dates & Currency */}
          {type === 'trip' && (
            <div className="p-3.5 rounded-xl bg-sky-500/5 border border-sky-500/20 space-y-3">
              <div className="text-[11px] font-bold text-sky-700 dark:text-sky-300">
                Trip Schedule & Sub-Budget
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Departure
                  </label>
                  <input
                    type="date"
                    value={tripStartDate}
                    onChange={(e) => setTripStartDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Return
                  </label>
                  <input
                    type="date"
                    value={tripEndDate}
                    onChange={(e) => setTripEndDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Destination Currency
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={tripCurrency}
                    onChange={(e) => setTripCurrency(e.target.value.toUpperCase())}
                    placeholder="JPY"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white uppercase"
                  />
                </div>
              </div>
              {!initialGoal && (
                <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={seedDefaultTripItems}
                    onChange={(e) => setSeedDefaultTripItems(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 text-indigo-600"
                  />
                  <span>
                    Pre-fill trip sub-budget (Flights, Lodging, Transit, Food, Activities)
                  </span>
                </label>
              )}
            </div>
          )}

          {/* Funding Source */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                How is progress tracked?
              </span>
              <div className="flex items-center gap-1">
                {(['account', 'manual', 'envelope'] as GoalFundingMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setFundingMode(mode)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize cursor-pointer ${
                      fundingMode === mode
                        ? 'bg-indigo-600 text-white'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
            </div>

            {fundingMode === 'account' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Linked Savings / Cash Account
                  </label>
                  <select
                    value={linkedAccountId}
                    onChange={(e) => setLinkedAccountId(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="">Select an account...</option>
                    {trackableAccounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.officialName || acc.name} ({currencySymbol}
                        {Math.round(Number(acc.currentBalance) || 0).toLocaleString()})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Allocation %
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={allocationPercent}
                    onChange={(e) => setAllocationPercent(e.target.value)}
                    className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {fundingMode === 'manual'
                  ? `Amount Saved So Far (${currencySymbol})`
                  : `Additional Manual / Cash Offset (${currencySymbol})`}
              </label>
              <input
                type="number"
                min="0"
                step="any"
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Saving...' : initialGoal ? 'Save Changes' : 'Create Goal'}
            </button>
          </div>
        </form>
      </div>
    </Overlay>
  );
};
