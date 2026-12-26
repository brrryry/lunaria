'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Shield,
  Database,
  CheckCircle2,
  ExternalLink,
  Download,
  SlidersHorizontal,
  Loader2,
} from 'lucide-react';
import { usePreferences } from '@/context/PreferencesContext';
import { apiFetchRaw } from '@/lib/apiClient';

type NumericPrefKey =
  | 'budgetStartDay'
  | 'budgetWarningThreshold'
  | 'recurringPriceHikeThreshold';

const NUMERIC_BOUNDS: Record<NumericPrefKey, { min: number; max: number; fallback: number }> = {
  budgetStartDay: { min: 1, max: 28, fallback: 1 },
  budgetWarningThreshold: { min: 50, max: 95, fallback: 80 },
  recurringPriceHikeThreshold: { min: 1, max: 50, fallback: 5 },
};

export const SystemPrivacySettings: React.FC = () => {
  const { preferences, updatePreferences } = usePreferences();
  const [isExporting, setIsExporting] = useState(false);

  const [numericInputs, setNumericInputs] = useState<Record<NumericPrefKey, string>>({
    budgetStartDay: String(preferences.budgetStartDay ?? 1),
    budgetWarningThreshold: String(preferences.budgetWarningThreshold ?? 80),
    recurringPriceHikeThreshold: String(preferences.recurringPriceHikeThreshold ?? 5),
  });

  const timersRef = useRef<Partial<Record<NumericPrefKey, ReturnType<typeof setTimeout>>>>({});

  useEffect(() => {
    setNumericInputs({
      budgetStartDay: String(preferences.budgetStartDay ?? 1),
      budgetWarningThreshold: String(preferences.budgetWarningThreshold ?? 80),
      recurringPriceHikeThreshold: String(preferences.recurringPriceHikeThreshold ?? 5),
    });
  }, [
    preferences.budgetStartDay,
    preferences.budgetWarningThreshold,
    preferences.recurringPriceHikeThreshold,
  ]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      (Object.keys(timers) as NumericPrefKey[]).forEach((k) => {
        if (timers[k]) clearTimeout(timers[k]);
      });
    };
  }, []);

  const commitNumericPref = useCallback(
    (key: NumericPrefKey, raw: string) => {
      if (timersRef.current[key]) {
        clearTimeout(timersRef.current[key]);
        delete timersRef.current[key];
      }
      const { min, max, fallback } = NUMERIC_BOUNDS[key];
      const parsed = parseInt(raw, 10);
      const clamped = Number.isNaN(parsed) ? fallback : Math.min(max, Math.max(min, parsed));
      setNumericInputs((prev) => ({ ...prev, [key]: String(clamped) }));
      void updatePreferences({ [key]: clamped });
    },
    [updatePreferences],
  );

  const handleNumericChange = (key: NumericPrefKey, raw: string) => {
    setNumericInputs((prev) => ({ ...prev, [key]: raw }));
    if (timersRef.current[key]) {
      clearTimeout(timersRef.current[key]);
    }
    timersRef.current[key] = setTimeout(() => {
      commitNumericPref(key, raw);
    }, 400);
  };

  const handleDownloadBackup = async () => {
    try {
      setIsExporting(true);
      const res = await apiFetchRaw('/auth/export');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lunaria-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Failed to download backup:', err);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
      {/* Budget, Recurring & Sync Tuning Card */}
      <div className="glass-panel rounded-2xl p-5 space-y-4 md:col-span-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
              <span>Budget, Recurring &amp; Sync Preferences</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Configure pay-cycle dates, alert thresholds, recurring sensitivity, and background bank sync cadence.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <label className="text-xs font-semibold text-slate-900 dark:text-white block">
              Budget Start Day (1–28)
            </label>
            <input
              type="number"
              min={1}
              max={28}
              value={numericInputs.budgetStartDay}
              onChange={(e) => handleNumericChange('budgetStartDay', e.target.value)}
              onBlur={(e) => commitNumericPref('budgetStartDay', e.target.value)}
              className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <label className="text-xs font-semibold text-slate-900 dark:text-white block">
              Pacing Warning (%)
            </label>
            <input
              type="number"
              min={50}
              max={95}
              step={5}
              value={numericInputs.budgetWarningThreshold}
              onChange={(e) => handleNumericChange('budgetWarningThreshold', e.target.value)}
              onBlur={(e) => commitNumericPref('budgetWarningThreshold', e.target.value)}
              className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <label className="text-xs font-semibold text-slate-900 dark:text-white block">
              Price-Hike Alert (%)
            </label>
            <input
              type="number"
              min={1}
              max={50}
              value={numericInputs.recurringPriceHikeThreshold}
              onChange={(e) => handleNumericChange('recurringPriceHikeThreshold', e.target.value)}
              onBlur={(e) => commitNumericPref('recurringPriceHikeThreshold', e.target.value)}
              className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
            <label className="text-xs font-semibold text-slate-900 dark:text-white block">
              Background Sync Cadence
            </label>
            <select
              value={preferences.plaidSyncIntervalHours ?? 1}
              onChange={(e) =>
                updatePreferences({
                  plaidSyncIntervalHours: Number(e.target.value) as 0 | 1 | 6 | 24,
                })
              }
              className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white cursor-pointer"
            >
              <option value={1}>Every Hour</option>
              <option value={6}>Every 6 Hours</option>
              <option value={24}>Daily</option>
              <option value={0}>Manual Only</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                Include Pending Transactions in Budget
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Count unposted charges immediately toward monthly limits
              </div>
            </div>
            <input
              type="checkbox"
              checked={preferences.includePendingInBudget !== false}
              onChange={(e) =>
                updatePreferences({ includePendingInBudget: e.target.checked })
              }
              className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
            />
          </label>

          <label className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">
                Hide Possibly Canceled Subscriptions
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Automatically filter stale recurring streams from active lists
              </div>
            </div>
            <input
              type="checkbox"
              checked={Boolean(preferences.hidePossiblyCanceledRecurring)}
              onChange={(e) =>
                updatePreferences({
                  hidePossiblyCanceledRecurring: e.target.checked,
                })
              }
              className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
            />
          </label>
        </div>
      </div>

      {/* Security Architecture Card */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Shield className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
          <span>Security &amp; Encryption</span>
        </h3>

        <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <span>Plaid Access Token Encryption</span>
            <span className="text-indigo-600 dark:text-indigo-300 font-semibold">AES-256-GCM</span>
          </div>
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <span>Immutable Audit Logs Table</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Enforced
            </span>
          </div>
          <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
            <span>Pino Financial Log Scrubbing</span>
            <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> Redacting
            </span>
          </div>
        </div>
      </div>

      {/* Data Export & Backup Card */}
      <div className="glass-panel rounded-2xl p-5 space-y-4 flex flex-col justify-between">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            <span>Data Portability &amp; Backup</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
            Download a portable JSON snapshot of your accounts, transactions, budgets, categories, recurring overrides, and transaction rules. Plaid tokens and credentials are never included.
          </p>
        </div>

        <button
          type="button"
          disabled={isExporting}
          onClick={handleDownloadBackup}
          className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          {isExporting ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Download className="w-4 h-4" />
          )}
          <span>{isExporting ? 'Preparing Backup...' : 'Export Full JSON Backup'}</span>
        </button>
      </div>

      {/* Data Privacy & Policies Card */}
      <div className="glass-panel rounded-2xl p-5 space-y-4 md:col-span-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-purple-500 dark:text-purple-400" />
              <span>Consumer Privacy &amp; Governance</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
              Your financial data is encrypted, never sold, and never shared with third-party advertisers. You maintain complete control to unlink accounts or export your records anytime.
            </p>
          </div>

          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-all shrink-0 self-start sm:self-auto"
          >
            <span>Read Privacy Policy</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
};
