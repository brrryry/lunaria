'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Flag, Plane } from 'lucide-react';
import type { GoalProgress } from '@lunaria/types';
import { apiFetch } from '@/lib/apiClient';
import { Money } from '@/components/ui/Money';
import { ErrorBanner } from '@/components/ui/ErrorBanner';

interface GoalsSnapshotWidgetProps {
  onNavigate?: (tab: string) => void;
}

export const GoalsSnapshotWidget: React.FC<GoalsSnapshotWidgetProps> = ({
  onNavigate,
}) => {
  const [goals, setGoals] = useState<GoalProgress[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<GoalProgress[]>('/goals');
      setGoals(data || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load goals.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const goGoals = () => onNavigate?.('goals');

  return (
    <div className="glass-panel glass-panel-hover rounded-2xl p-4 sm:p-5 flex flex-col justify-between h-full min-w-0">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
            <Flag className="w-3.5 h-3.5" />
          </div>
          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
            Goals &amp; Trips
          </span>
        </div>
        <button
          type="button"
          onClick={goGoals}
          className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
        >
          <span>View all</span>
          <ArrowRight className="w-3 h-3" />
        </button>
      </div>

      {error ? (
        <ErrorBanner message={error} onRetry={load} />
      ) : loading ? (
        <div className="text-xs text-slate-500 py-4">Loading goals...</div>
      ) : goals.length === 0 ? (
        <button
          type="button"
          onClick={goGoals}
          className="w-full text-center py-6 px-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 hover:border-indigo-500/40 text-xs text-slate-500 dark:text-slate-400 cursor-pointer"
        >
          No goals yet — click to create a savings goal or trip budget.
        </button>
      ) : (
        <div className="space-y-3">
          {goals.slice(0, 3).map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={goGoals}
              className="w-full text-left space-y-1.5 group cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-900 dark:text-slate-200 truncate flex items-center gap-1.5 group-hover:text-indigo-500 transition-colors">
                  {g.type === 'trip' && <Plane className="w-3 h-3 text-sky-500 shrink-0" />}
                  <span className="truncate">{g.name}</span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                  <Money amount={g.currentSaved} /> / <Money amount={g.targetAmount} />
                </span>
              </div>
              <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${g.percentSaved}%`, backgroundColor: g.color }}
                />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
