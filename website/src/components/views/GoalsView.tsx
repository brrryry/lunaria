'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Car,
  CreditCard,
  Flag,
  Landmark,
  Plane,
  Plus,
  PiggyBank,
} from 'lucide-react';
import type {
  CreateGoalPayload,
  GoalProgress,
  GoalType,
  UpdateGoalPayload,
} from '@lunaria/types';
import { apiFetch } from '@/lib/apiClient';
import { Money } from '@/components/ui/Money';
import { ErrorBanner } from '@/components/ui/ErrorBanner';
import { GoalFormModal } from './goals/GoalFormModal';
import { GoalDetailDrawer } from './goals/GoalDetailDrawer';

interface GoalsViewProps {
  accounts?: any[];
  onRefresh?: () => void;
}

export const GoalsView: React.FC<GoalsViewProps> = ({
  accounts = [],
  onRefresh,
}) => {
  const [goals, setGoals] = useState<GoalProgress[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'goals' | 'trips'>('all');

  const [formOpen, setFormOpen] = useState(false);
  const [defaultFormType, setDefaultFormType] = useState<GoalType>('savings');
  const [editingGoal, setEditingGoal] = useState<GoalProgress | null>(null);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);

  const fetchGoals = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await apiFetch<GoalProgress[]>('/goals');
      setGoals(data || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load goals.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchGoals();
  }, [fetchGoals]);

  const selectedGoal = useMemo(
    () => goals.find((g) => g.id === selectedGoalId) || null,
    [goals, selectedGoalId],
  );

  const filteredGoals = useMemo(() => {
    if (filter === 'trips') return goals.filter((g) => g.type === 'trip');
    if (filter === 'goals') return goals.filter((g) => g.type !== 'trip');
    return goals;
  }, [goals, filter]);

  const summary = useMemo(() => {
    const totalTarget = goals.reduce((s, g) => s + g.targetAmount, 0);
    const totalSaved = goals.reduce((s, g) => s + g.currentSaved, 0);
    const monthlyCommitment = goals.reduce(
      (s, g) => s + (g.monthlyContribution ?? g.recommendedMonthly ?? 0),
      0,
    );
    const activeTrips = goals.filter((g) => g.type === 'trip').length;
    return { totalTarget, totalSaved, monthlyCommitment, activeTrips };
  }, [goals]);

  const handleSaveGoal = async (
    payload: CreateGoalPayload | UpdateGoalPayload,
    goalId?: string,
  ) => {
    if (goalId) {
      await apiFetch(`/goals/${goalId}`, { method: 'PATCH', body: payload });
    } else {
      const created = await apiFetch<GoalProgress>('/goals', {
        method: 'POST',
        body: payload,
      });
      setSelectedGoalId(created.id);
    }
    await fetchGoals();
    onRefresh?.();
  };

  const handleDeleteGoal = async (goalId: string) => {
    await apiFetch(`/goals/${goalId}`, { method: 'DELETE' });
    setSelectedGoalId(null);
    await fetchGoals();
    onRefresh?.();
  };

  const getGoalIcon = (goal: GoalProgress) => {
    if (goal.type === 'trip') return <Plane className="w-4 h-4" />;
    if (goal.type === 'purchase') return <Car className="w-4 h-4" />;
    if (goal.type === 'debt_payoff') return <CreditCard className="w-4 h-4" />;
    return <PiggyBank className="w-4 h-4" />;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Flag className="w-6 h-6 text-purple-500" />
            <span>Goals &amp; Trip Budgets</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Track major savings targets (like a car) and synchronous trip sub-budgets without distorting monthly averages.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditingGoal(null);
              setDefaultFormType('savings');
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 shadow-sm cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Goal</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingGoal(null);
              setDefaultFormType('trip');
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-sky-700 dark:text-sky-200 bg-sky-500/10 hover:bg-sky-500/20 border border-sky-500/30 cursor-pointer"
          >
            <Plane className="w-3.5 h-3.5" />
            <span>Plan a Trip</span>
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={fetchGoals} />}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Total Saved
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">
            <Money amount={summary.totalSaved} />
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Total Targets
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">
            <Money amount={summary.totalTarget} />
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Monthly Pace
          </div>
          <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1">
            <Money amount={summary.monthlyCommitment} />
          </div>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Active Trips
          </div>
          <div className="text-xl font-extrabold text-sky-600 dark:text-sky-400 mt-1">
            {summary.activeTrips}
          </div>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-1.5">
        {(['all', 'goals', 'trips'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold capitalize cursor-pointer transition-colors ${
              filter === tab
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-800'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Goal Cards */}
      {isLoading ? (
        <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-500">
          Loading goals...
        </div>
      ) : filteredGoals.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center space-y-3 border-dashed">
          <div className="w-12 h-12 rounded-2xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center mx-auto text-purple-500">
            <Flag className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            No goals or trips yet
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Create a savings goal (e.g. a new car linked to your savings account) or plan a trip with its own sub-budget.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredGoals.map((goal) => (
            <button
              key={goal.id}
              type="button"
              onClick={() => setSelectedGoalId(goal.id)}
              className="glass-panel glass-panel-hover rounded-2xl p-5 text-left space-y-4 cursor-pointer w-full"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0"
                    style={{ backgroundColor: goal.color }}
                  >
                    {getGoalIcon(goal)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {goal.name}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 truncate">
                      {goal.linkedAccountName ? (
                        <>
                          <Landmark className="w-3 h-3 shrink-0" />
                          <span className="truncate">{goal.linkedAccountName}</span>
                        </>
                      ) : goal.tripStartDate ? (
                        <>
                          <Calendar className="w-3 h-3 shrink-0" />
                          <span>
                            {goal.tripStartDate} → {goal.tripEndDate}
                          </span>
                        </>
                      ) : (
                        <span className="capitalize">{goal.fundingMode} tracking</span>
                      )}
                    </div>
                  </div>
                </div>

                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                    goal.paceStatus === 'completed'
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                      : goal.paceStatus === 'on_track'
                        ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300'
                        : goal.paceStatus === 'behind'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {goal.paceStatus === 'completed'
                    ? 'Funded'
                    : goal.paceStatus === 'on_track'
                      ? 'On Track'
                      : goal.paceStatus === 'behind'
                        ? 'Needs Boost'
                        : `${goal.percentSaved}%`}
                </span>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-baseline justify-between text-xs">
                  <span className="font-extrabold text-slate-900 dark:text-white">
                    <Money amount={goal.currentSaved} />
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    of <Money amount={goal.targetAmount} /> ({goal.percentSaved}%)
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${goal.percentSaved}%`,
                      backgroundColor: goal.color,
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800/70">
                <span>
                  {goal.recommendedMonthly != null ? (
                    <>
                      Need <Money amount={goal.recommendedMonthly} className="font-semibold" />/mo
                    </>
                  ) : (
                    'No target date'
                  )}
                </span>
                {goal.type === 'trip' ? (
                  <span className="text-sky-600 dark:text-sky-400 font-semibold">
                    {goal.budgetItems.length} sub-budgets · <Money amount={goal.totalSpent} /> spent
                  </span>
                ) : (
                  <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                    Open details →
                  </span>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      <GoalFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        accounts={accounts}
        initialGoal={editingGoal}
        defaultType={defaultFormType}
        onSubmit={handleSaveGoal}
      />

      <GoalDetailDrawer
        goal={selectedGoal}
        open={Boolean(selectedGoal)}
        onClose={() => setSelectedGoalId(null)}
        onEditGoal={(g) => {
          setEditingGoal(g);
          setFormOpen(true);
        }}
        onDeleteGoal={handleDeleteGoal}
        onGoalsChanged={async () => {
          await fetchGoals();
          onRefresh?.();
        }}
      />
    </div>
  );
};
