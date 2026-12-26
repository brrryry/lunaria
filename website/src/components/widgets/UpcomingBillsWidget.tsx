'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Repeat, Loader2, CalendarClock } from 'lucide-react';
import type { RecurringTransactionsResponse } from '@lunaria/types';

import { apiFetch } from '@/lib/apiClient';
import { Money } from '@/components/ui/Money';
import { ErrorBanner } from '@/components/ui/ErrorBanner';

interface UpcomingBillsWidgetProps {
  onNavigate?: (tab: string) => void;
}

export const UpcomingBillsWidget: React.FC<UpcomingBillsWidgetProps> = ({
  onNavigate,
}) => {
  const [data, setData] = useState<RecurringTransactionsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  const handleRetry = useCallback(() => {
    setReloadCount((c) => c + 1);
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiFetch<RecurringTransactionsResponse>(
          '/plaid/recurring',
        );
        if (active) {
          setData(res);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Failed to load recurring bills.',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [reloadCount]);

  const topBills = [...(data?.outflows || [])]
    .filter((b) => b.isActive)
    .sort((a, b) => (a.daysUntilDue ?? 999) - (b.daysUntilDue ?? 999))
    .slice(0, 4);

  const headerContent = (
    <div className="flex items-center gap-2.5 text-left">
      <div className="w-8 h-8 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 dark:text-rose-400 flex items-center justify-center">
        <Repeat className="w-4 h-4" />
      </div>
      <div>
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Recurring &amp; Bills
        </h3>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Active subscriptions &amp; fixed obligations
        </p>
      </div>
    </div>
  );

  return (
    <div className="glass-panel rounded-2xl p-5 flex flex-col justify-between h-full">
      <div className="flex items-center justify-between mb-4">
        {onNavigate ? (
          <button
            type="button"
            onClick={() => onNavigate('recurring')}
            className="cursor-pointer hover:opacity-85 transition-opacity rounded-xl"
          >
            {headerContent}
          </button>
        ) : (
          headerContent
        )}

        {!loading && !error && data && (
          <div className="text-right">
            <span className="text-sm font-extrabold font-mono text-rose-600 dark:text-rose-400 block">
              <Money amount={data.summary?.totalMonthlyOutflow || 0} />
              <span className="text-[10px] font-normal text-slate-400">/mo</span>
            </span>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center py-8">
          <Loader2 className="w-5 h-5 text-indigo-500 animate-spin" />
        </div>
      ) : error ? (
        <div className="flex-1 flex items-center justify-center py-4">
          <ErrorBanner message={error} onRetry={handleRetry} className="w-full" />
        </div>
      ) : topBills.length === 0 ? (
        onNavigate ? (
          <button
            type="button"
            onClick={() => onNavigate('recurring')}
            className="flex-1 flex items-center justify-center py-8 text-xs text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400 text-center cursor-pointer transition-colors"
          >
            No recurring bills detected yet. Click to add manual bills.
          </button>
        ) : (
          <div className="flex-1 flex items-center justify-center py-8 text-xs text-slate-500 text-center">
            No recurring bills detected yet. Click to add manual bills.
          </div>
        )
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800/60 flex-1">
          {topBills.map((bill) => (
            <div
              key={bill.id}
              className="py-2.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <CalendarClock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <div className="min-w-0">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 block truncate">
                    {bill.merchantName || bill.description}
                  </span>
                  <span className="text-[10px] text-slate-400 capitalize">
                    {bill.frequency.toLowerCase().replace('_', ' ')}
                    {bill.daysUntilDue !== undefined
                      ? bill.daysUntilDue === 0
                        ? ' · Due today'
                        : bill.daysUntilDue === 1
                        ? ' · Due tomorrow'
                        : ` · Due in ${bill.daysUntilDue}d`
                      : bill.lastDate
                      ? ` · Last ${bill.lastDate}`
                      : ''}
                  </span>
                </div>
              </div>
              <Money
                amount={bill.lastAmount}
                className="text-xs font-mono font-bold text-slate-900 dark:text-white shrink-0"
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
