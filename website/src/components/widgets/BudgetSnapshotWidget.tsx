'use client';

import React, { useEffect, useState } from 'react';
import { Target, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import type { MonthlyBudgetSummary } from '@lunaria/types';

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

export const BudgetSnapshotWidget: React.FC = () => {
  const [budget, setBudget] = useState<MonthlyBudgetSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const currentMonth = new Date().toISOString().substring(0, 7);
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE}/budget?month=${currentMonth}`, {
          credentials: 'include',
        });
        if (res.ok && active) {
          setBudget(await res.json());
        }
      } catch {
        // Non-blocking
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const topCategories = (budget?.expenseCategories || [])
    .filter((c) => c.budgeted > 0 || c.actual > 0)
    .sort((a, b) => b.percentSpent - a.percentSpent || b.actual - a.actual)
    .slice(0, 4);

  const totalBudgeted = budget?.totalBudgetedExpenses || 0;
  const totalActual = budget?.totalActualExpenses || 0;
  const totalPct = totalBudgeted > 0 ? Math.min(100, Math.round((totalActual / totalBudgeted) * 100)) : 0;
  const isOver = totalBudgeted > 0 && totalActual > totalBudgeted;

  return (
    <div className="glass-panel rounded-2xl p-5 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-500 dark:text-indigo-400 flex items-center justify-center">
            <Target className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Budget Snapshot
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              This month&apos;s envelope pacing
            </p>
          </div>
        </div>

        {!loading && budget && (
          <span
            className={`text-[10px] font-bold px-2.5 py-1 rounded-full border flex items-center gap-1 ${
              isOver
                ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20'
                : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
            }`}
          >
            {isOver ? <AlertCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
            <span>{totalPct}% used</span>
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center py-8">
          <Loader2 className="w-5 h-5 text-indigo-500 animate-spin" />
        </div>
      ) : !budget || topCategories.length === 0 ? (
        <div className="flex-1 flex items-center justify-center py-8 text-xs text-slate-500 text-center">
          No budget targets set for this month yet. Click to configure envelopes.
        </div>
      ) : (
        <div className="space-y-3 flex-1">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between">
            <div>
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Month Spent
              </span>
              <span className="text-base font-extrabold font-mono text-slate-900 dark:text-white">
                ${totalActual.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[10px] uppercase font-bold text-slate-400 block">
                Budgeted
              </span>
              <span className="text-sm font-bold font-mono text-slate-600 dark:text-slate-300">
                ${totalBudgeted.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>
            </div>
          </div>

          <div className="space-y-2.5">
            {topCategories.map((cat) => {
              const over = cat.remaining < 0;
              const near = !over && cat.percentSpent >= 80 && cat.budgeted > 0;
              const barColor = over
                ? 'bg-rose-500'
                : near
                  ? 'bg-amber-500'
                  : 'bg-emerald-500';
              return (
                <div key={cat.category} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-200 truncate pr-2">
                      {cat.category}
                    </span>
                    <span className="font-mono text-[11px] text-slate-600 dark:text-slate-400 shrink-0">
                      ${cat.actual.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                      {cat.budgeted > 0 && (
                        <> / ${cat.budgeted.toLocaleString(undefined, { maximumFractionDigits: 0 })}</>
                      )}
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ width: `${Math.min(100, cat.percentSpent)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
