'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Link2,
  Plane,
  Plus,
  Sparkles,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import type { GoalProgress } from '@lunaria/types';
import { Overlay } from '@/components/ui/Overlay';
import { Money } from '@/components/ui/Money';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { apiFetch } from '@/lib/apiClient';
import { usePreferences } from '@/context/PreferencesContext';

interface GoalDetailDrawerProps {
  goal: GoalProgress | null;
  open: boolean;
  onClose: () => void;
  onEditGoal: (goal: GoalProgress) => void;
  onDeleteGoal: (goalId: string) => Promise<void>;
  onGoalsChanged: () => Promise<void>;
}

export const GoalDetailDrawer: React.FC<GoalDetailDrawerProps> = ({
  goal,
  open,
  onClose,
  onEditGoal,
  onDeleteGoal,
  onGoalsChanged,
}) => {
  const { currencySymbol } = usePreferences();
  const [sliderMonthly, setSliderMonthly] = useState<number>(250);
  const [syncingBudget, setSyncingBudget] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newItemName, setNewItemName] = useState('');
  const [newItemPlanned, setNewItemPlanned] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  const [linkedTxs, setLinkedTxs] = useState<any[]>([]);
  const [suggestedTxs, setSuggestedTxs] = useState<any[]>([]);
  const [selectedSuggestedIds, setSelectedSuggestedIds] = useState<Set<string>>(new Set());
  const [batchItemId, setBatchItemId] = useState<string>('');
  const [loadingTxs, setLoadingTxs] = useState(false);

  const loadGoalActivity = useCallback(async (goalId: string, isTrip: boolean) => {
    setLoadingTxs(true);
    setError(null);
    try {
      const [txs, suggested] = await Promise.all([
        apiFetch<any[]>(`/goals/${goalId}/transactions`),
        isTrip ? apiFetch<any[]>(`/goals/${goalId}/suggested-transactions`) : Promise.resolve([]),
      ]);
      setLinkedTxs(txs || []);
      setSuggestedTxs(suggested || []);
      setSelectedSuggestedIds(new Set());
    } catch (err: any) {
      setError(err?.message || 'Failed to load goal activity.');
    } finally {
      setLoadingTxs(false);
    }
  }, []);

  useEffect(() => {
    setSyncNotice(null);
  }, [open, goal?.id]);

  useEffect(() => {
    if (!open || !goal) return;
    setSliderMonthly(
      Math.max(
        25,
        Math.round(goal.monthlyContribution ?? goal.recommendedMonthly ?? 250),
      ),
    );
    void loadGoalActivity(goal.id, goal.type === 'trip');
  }, [open, goal, loadGoalActivity]);

  const projectedWhatIfDate = useMemo(() => {
    if (!goal) return null;
    if (goal.remainingToSave <= 0) return 'Completed';
    if (sliderMonthly <= 0) return 'Set a monthly amount';
    const months = Math.ceil(goal.remainingToSave / sliderMonthly);
    const now = new Date();
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + months, 1));
    return `${d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })} (${months} mo)`;
  }, [goal, sliderMonthly]);

  if (!goal) return null;

  const sliderMax = Math.max(1000, Math.ceil(goal.targetAmount / 3));

  const handleApplyContribution = async () => {
    setError(null);
    try {
      await apiFetch(`/goals/${goal.id}`, {
        method: 'PATCH',
        body: { monthlyContribution: sliderMonthly },
      });
      await onGoalsChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to update monthly contribution.');
    }
  };

  const handleSyncToMonthlyBudget = async () => {
    setSyncingBudget(true);
    setError(null);
    setSyncNotice(null);
    try {
      const res = await apiFetch<{
        month: string;
        category: string;
        budgetedAmount: number;
        targetMonth?: string | null;
      }>(
        `/goals/${goal.id}/sync-budget`,
        { method: 'POST', body: {} },
      );
      const throughSuffix = res.targetMonth ? ` through ${res.targetMonth}` : '';
      setSyncNotice(
        `Synced "${res.category}" (${currencySymbol}${res.budgetedAmount.toLocaleString()}/mo) to Monthly Budget (${res.month}${throughSuffix}).`,
      );
      await onGoalsChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to sync goal to monthly budget.');
    } finally {
      setSyncingBudget(false);
    }
  };

  const handleAddBudgetItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newItemName.trim()) return;
    setSavingItem(true);
    setError(null);
    try {
      await apiFetch(`/goals/${goal.id}/budget-items`, {
        method: 'POST',
        body: {
          name: newItemName.trim(),
          plannedAmount: Math.max(0, Number(newItemPlanned) || 0),
          sortOrder: goal.budgetItems.length,
        },
      });
      setNewItemName('');
      setNewItemPlanned('');
      await onGoalsChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to add sub-budget item.');
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteBudgetItem = async (itemId: string) => {
    setError(null);
    try {
      await apiFetch(`/goals/${goal.id}/budget-items/${itemId}`, { method: 'DELETE' });
      await onGoalsChanged();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete sub-budget item.');
    }
  };

  const handleBatchTag = async () => {
    if (selectedSuggestedIds.size === 0) return;
    setError(null);
    try {
      await apiFetch(`/goals/${goal.id}/batch-tag`, {
        method: 'POST',
        body: {
          transactionIds: Array.from(selectedSuggestedIds),
          goalBudgetItemId: batchItemId || null,
          excludeFromBudget: goal.type === 'trip',
        },
      });
      await Promise.all([
        onGoalsChanged(),
        loadGoalActivity(goal.id, goal.type === 'trip'),
      ]);
    } catch (err: any) {
      setError(err?.message || 'Failed to tag suggested transactions.');
    }
  };

  const handleUnlinkTransaction = async (txId: string) => {
    setError(null);
    try {
      await apiFetch(`/transactions/${txId}/goal`, {
        method: 'PATCH',
        body: { goalId: null, excludeFromBudget: false },
      });
      await Promise.all([
        onGoalsChanged(),
        loadGoalActivity(goal.id, goal.type === 'trip'),
      ]);
    } catch (err: any) {
      setError(err?.message || 'Failed to unlink transaction.');
    }
  };

  const totalTripPlanned = goal.budgetItems.reduce((s, i) => s + i.plannedAmount, 0);

  return (
    <Overlay
      open={open}
      onClose={onClose}
      variant="drawer-right"
      titleId="goal-detail-drawer-title"
      maxWidthClass="max-w-xl"
    >
      <div className="h-full flex flex-col bg-white dark:bg-[#0e121b] border-l border-slate-200 dark:border-slate-800 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="w-3 h-3 rounded-full shrink-0"
                style={{ backgroundColor: goal.color }}
              />
              <h2
                id="goal-detail-drawer-title"
                className="text-base font-bold text-slate-900 dark:text-white truncate"
              >
                {goal.name}
              </h2>
              {goal.tripCurrency && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/10 text-sky-600 dark:text-sky-300 border border-sky-500/20">
                  {goal.tripCurrency}
                </span>
              )}
            </div>
            {goal.tripStartDate && goal.tripEndDate && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                <Calendar className="w-3 h-3" />
                <span>
                  {goal.tripStartDate} → {goal.tripEndDate}
                </span>
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onEditGoal(goal)}
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => void onDeleteGoal(goal.id)}
              aria-label="Delete goal"
              className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && <ErrorBanner message={error} />}

          {/* Progress Summary */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Saved Toward Target
                </div>
                <div className="text-xl font-extrabold text-slate-900 dark:text-white">
                  <Money amount={goal.currentSaved} />{' '}
                  <span className="text-xs font-medium text-slate-500">
                    / <Money amount={goal.targetAmount} />
                  </span>
                </div>
              </div>
              <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                {goal.percentSaved}%
              </span>
            </div>

            <div className="h-2.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${goal.percentSaved}%`,
                  backgroundColor: goal.color,
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
              <span>
                Remaining to save: <Money amount={goal.remainingToSave} className="font-semibold" />
              </span>
              {goal.type === 'trip' && (
                <span>
                  Trip spend logged: <Money amount={goal.totalSpent} className="font-semibold text-sky-600 dark:text-sky-300" />
                </span>
              )}
            </div>
          </div>

          {/* What-if Pace Slider & Monthly Budget Sync */}
          <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-purple-500" />
                <span>What-If Savings Pace</span>
              </span>
              <span className="text-xs font-bold text-indigo-600 dark:text-indigo-300">
                <Money amount={sliderMonthly} /> / mo
              </span>
            </div>

            <input
              type="range"
              min={25}
              max={sliderMax}
              step={25}
              value={Math.min(sliderMax, sliderMonthly)}
              onChange={(e) => setSliderMonthly(Number(e.target.value))}
              aria-label="Monthly savings contribution slider"
              className="w-full accent-indigo-600 cursor-pointer"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-600 dark:text-slate-400">
                Projected completion:{' '}
                <strong className="text-slate-900 dark:text-white">{projectedWhatIfDate}</strong>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleApplyContribution}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  Save Pace
                </button>
                <button
                  type="button"
                  onClick={handleSyncToMonthlyBudget}
                  disabled={syncingBudget}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{syncingBudget ? 'Syncing...' : 'Sync to Monthly Budget'}</span>
                </button>
              </div>
            </div>

            {syncNotice && (
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{syncNotice}</span>
              </div>
            )}
          </div>

          {/* Trip Sub-Budget Breakdown */}
          {(goal.type === 'trip' || goal.budgetItems.length > 0) && (
            <div className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Plane className="w-4 h-4 text-sky-500" />
                  <span>Trip Sub-Budget</span>
                </h3>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Planned: <Money amount={totalTripPlanned} className="font-semibold" /> · Spent:{' '}
                  <Money amount={goal.totalSpent} className="font-semibold" />
                </span>
              </div>

              <div className="space-y-2.5">
                {goal.budgetItems.map((item) => {
                  const pct =
                    item.plannedAmount > 0
                      ? Math.min(100, Math.round((item.actualSpent / item.plannedAmount) * 100))
                      : 0;
                  const isOver = item.remaining < 0;
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800/80 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-200">
                          {item.name}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className={isOver ? 'text-rose-500 font-bold' : 'text-slate-600 dark:text-slate-300'}>
                            <Money amount={item.actualSpent} /> / <Money amount={item.plannedAmount} />
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteBudgetItem(item.id)}
                            aria-label={`Remove ${item.name}`}
                            className="p-1 rounded text-slate-400 hover:text-rose-500 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${isOver ? 'bg-rose-500' : 'bg-sky-500'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <form onSubmit={handleAddBudgetItem} className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  value={newItemName}
                  onChange={(e) => setNewItemName(e.target.value)}
                  placeholder="Add category (e.g. Excursions)"
                  className="flex-1 px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                />
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={newItemPlanned}
                  onChange={(e) => setNewItemPlanned(e.target.value)}
                  placeholder="Amount"
                  className="w-24 px-3 py-1.5 rounded-lg text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={savingItem}
                  aria-label="Add trip sub-budget item"
                  className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          )}

          {/* Suggested Trip Transactions */}
          {goal.type === 'trip' && suggestedTxs.length > 0 && (
            <div className="p-4 rounded-2xl bg-sky-500/5 border border-sky-500/20 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                    Untagged Transactions During Trip ({suggestedTxs.length})
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tagging excludes them from regular monthly envelopes so your averages stay clean.
                  </p>
                </div>
                {goal.budgetItems.length > 0 && (
                  <select
                    value={batchItemId}
                    onChange={(e) => setBatchItemId(e.target.value)}
                    className="px-2.5 py-1 rounded-lg text-[11px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
                  >
                    <option value="">General Trip Spend</option>
                    {goal.budgetItems.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="max-h-40 overflow-y-auto space-y-1.5">
                {suggestedTxs.map((tx) => {
                  const checked = selectedSuggestedIds.has(tx.id);
                  return (
                    <label
                      key={tx.id}
                      className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = new Set(selectedSuggestedIds);
                            if (checked) next.delete(tx.id);
                            else next.add(tx.id);
                            setSelectedSuggestedIds(next);
                          }}
                        />
                        <span className="truncate font-medium text-slate-900 dark:text-slate-200">
                          {tx.merchantName || tx.name}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">{tx.date}</span>
                      </div>
                      <Money amount={Number(tx.amount) || 0} className="font-bold shrink-0" />
                    </label>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleBatchTag}
                disabled={selectedSuggestedIds.size === 0}
                className="w-full py-2 rounded-xl text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 disabled:opacity-40 cursor-pointer"
              >
                Tag Selected ({selectedSuggestedIds.size}) to Trip
              </button>
            </div>
          )}

          {/* Linked Transactions */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              Tagged Transactions ({linkedTxs.length})
            </h3>
            {loadingTxs ? (
              <div className="text-xs text-slate-500 py-3">Loading transactions...</div>
            ) : linkedTxs.length === 0 ? (
              <div className="text-xs text-slate-500 py-3">
                No transactions tagged yet. Tag charges from the Transactions tab or above.
              </div>
            ) : (
              <div className="space-y-1.5">
                {linkedTxs.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-slate-200 truncate">
                        {tx.merchantName || tx.name}
                      </div>
                      <div className="text-[10px] text-slate-500">
                        {tx.date}
                        {tx.excludeFromBudget ? ' · Excluded from monthly budget' : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Money amount={Number(tx.amount) || 0} className="font-bold" />
                      <button
                        type="button"
                        onClick={() => handleUnlinkTransaction(tx.id)}
                        aria-label={`Unlink ${tx.merchantName || tx.name}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </Overlay>
  );
};
