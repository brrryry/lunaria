'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  RefreshCw,
  Repeat,
  DollarSign,
  TrendingDown,
  TrendingUp,
  Search,
  Filter,
  EyeOff,
  RotateCcw,
  Calendar,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  Info,
  CreditCard,
  Building2,
  Clock,
  Trash2,
  Download,
  Plus,
  Pencil,
  Check,
  X,
  ArrowUpRight,
} from 'lucide-react';
import { downloadCsv } from '@/lib/exportCsv';
import {
  RecurringStreamItem,
  RecurringTransactionsResponse,
  RecurringFrequency,
} from '@lunaria/types';

interface RecurringViewProps {
  transactions?: any[];
  accounts?: any[];
}

import { API_BASE } from '@/lib/api';

const FREQUENCY_LABELS: Record<RecurringFrequency, string> = {
  WEEKLY: 'Weekly',
  BIWEEKLY: 'Bi-Weekly',
  SEMI_MONTHLY: 'Semi-Monthly',
  MONTHLY: 'Monthly',
  QUARTERLY: 'Quarterly',
  ANNUALLY: 'Annually',
  UNKNOWN: 'Irregular',
};

export const RecurringView: React.FC<RecurringViewProps> = () => {
  const [data, setData] = useState<RecurringTransactionsResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<'outflows' | 'inflows' | 'dismissed'>('outflows');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedFrequency, setSelectedFrequency] = useState<string>('ALL');
  const [toastMessage, setToastMessage] = useState<{ text: string; type: 'success' | 'info'; streamId?: string } | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isAddingManual, setIsAddingManual] = useState<boolean>(false);
  const [manualFlowType, setManualFlowType] = useState<'outflow' | 'inflow'>('outflow');
  const [manualName, setManualName] = useState<string>('');
  const [manualAmount, setManualAmount] = useState<string>('');
  const [manualFrequency, setManualFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [manualCategory, setManualCategory] = useState<string>('');
  const [manualLastDate, setManualLastDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
  const [isSubmittingManual, setIsSubmittingManual] = useState<boolean>(false);
  const [editingStreamId, setEditingStreamId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<string>('');
  const [editFrequency, setEditFrequency] = useState<RecurringFrequency>('MONTHLY');
  const [editAmount, setEditAmount] = useState<string>('');
  const [isSavingOverride, setIsSavingOverride] = useState<boolean>(false);

  const getHeaders = () => {
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('lunaria_token')
        : null;
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const fetchRecurring = useCallback(async (showLoading = true, forceRefresh = false) => {
    try {
      if (showLoading) setIsLoading(true);
      const url = forceRefresh
        ? `${API_BASE}/plaid/recurring?refresh=true`
        : `${API_BASE}/plaid/recurring`;
      const res = await fetch(url, {
        headers: getHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        const json: RecurringTransactionsResponse = await res.json();
        setData(json);
      }
    } catch (err) {
      console.error('Failed to fetch recurring transactions', err);
    } finally {
      setIsLoading(false);
      setIsSyncing(false);
    }
  }, []);

  const startEditStream = (stream: RecurringStreamItem) => {
    setEditingStreamId(stream.id);
    setEditCategory(stream.category || '');
    setEditFrequency(stream.frequency);
    setEditAmount(String(stream.lastAmount || stream.averageAmount || ''));
  };

  const handleSaveOverride = async (stream: RecurringStreamItem) => {
    try {
      setIsSavingOverride(true);
      const parsedAmount = parseFloat(editAmount);
      const res = await fetch(`${API_BASE}/plaid/recurring/override`, {
        method: 'PUT',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          streamId: stream.id,
          merchantName: stream.merchantName || stream.description,
          category: editCategory.trim() || undefined,
          frequency: editFrequency,
          expectedAmount:
            Number.isFinite(parsedAmount) && parsedAmount > 0
              ? parsedAmount
              : undefined,
          confirmed: true,
        }),
      });
      if (res.ok) {
        setEditingStreamId(null);
        setToastMessage({
          text: `Saved recurring settings for "${stream.merchantName || stream.description}".`,
          type: 'success',
        });
        await fetchRecurring(false);
      }
    } catch (err) {
      console.error('Failed to save recurring override:', err);
    } finally {
      setIsSavingOverride(false);
    }
  };

  useEffect(() => {
    fetchRecurring();
  }, [fetchRecurring]);

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualName.trim()) return;
    const amt = parseFloat(manualAmount);
    if (!amt || amt <= 0) return;

    try {
      setIsSubmittingManual(true);
      const res = await fetch(`${API_BASE}/plaid/recurring/manual`, {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          flowType: manualFlowType,
          merchantName: manualName.trim(),
          category: manualCategory.trim() || undefined,
          frequency: manualFrequency,
          amount: amt,
          lastDate: manualLastDate || undefined,
        }),
      });
      if (res.ok) {
        setManualName('');
        setManualAmount('');
        setManualCategory('');
        setIsAddingManual(false);
        setToastMessage({ text: `Added manual recurring item "${manualName.trim()}".`, type: 'success' });
        setTimeout(() => setToastMessage(null), 3000);
        await fetchRecurring(false);
      }
    } catch (err) {
      console.error('Failed to add manual recurring item:', err);
    } finally {
      setIsSubmittingManual(false);
    }
  };

  const handleDeleteManual = async (stream: RecurringStreamItem) => {
    try {
      const res = await fetch(`${API_BASE}/plaid/recurring/manual/${encodeURIComponent(stream.id)}`, {
        method: 'DELETE',
        headers: getHeaders(),
        credentials: 'include',
      });
      if (res.ok) {
        setToastMessage({ text: `Deleted "${stream.merchantName || stream.description}".`, type: 'info' });
        setTimeout(() => setToastMessage(null), 3000);
        await fetchRecurring(false);
      }
    } catch (err) {
      console.error('Failed to delete manual recurring item:', err);
    }
  };

  // Dismiss recurring stream
  const handleDismiss = async (stream: RecurringStreamItem) => {
    // Optimistic UI update
    setData((prev) => {
      if (!prev) return prev;
      const filteredOutflows = prev.outflows.filter((s) => s.id !== stream.id);
      const filteredInflows = prev.inflows.filter((s) => s.id !== stream.id);
      const updatedDismissed = [
        ...prev.dismissed.filter((s) => s.id !== stream.id),
        { ...stream, isDismissed: true },
      ];

      return {
        ...prev,
        outflows: filteredOutflows,
        inflows: filteredInflows,
        dismissed: updatedDismissed,
      };
    });

    setToastMessage({
      text: `Removed "${stream.merchantName || stream.description}" from recurring streams.`,
      type: 'info',
      streamId: stream.id,
    });

    try {
      await fetch(`${API_BASE}/plaid/recurring/dismiss`, {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          streamId: stream.id,
          merchantName: stream.merchantName || stream.description,
        }),
      });
    } catch (err) {
      console.error('Failed to dismiss recurring stream', err);
      // Re-fetch to rollback if needed
      fetchRecurring(false);
    }
  };

  // Restore dismissed recurring stream
  const handleRestore = async (stream: RecurringStreamItem) => {
    // Optimistic UI update
    setData((prev) => {
      if (!prev) return prev;
      const updatedDismissed = prev.dismissed.filter((s) => s.id !== stream.id);
      const restoredItem = { ...stream, isDismissed: false };
      const isExpense = stream.averageAmount >= 0; // heuristic or Plaid

      return {
        ...prev,
        outflows: isExpense ? [...prev.outflows, restoredItem] : prev.outflows,
        inflows: !isExpense ? [...prev.inflows, restoredItem] : prev.inflows,
        dismissed: updatedDismissed,
      };
    });

    setToastMessage({
      text: `Restored "${stream.merchantName || stream.description}" to recurring transactions.`,
      type: 'success',
    });

    try {
      await fetch(`${API_BASE}/plaid/recurring/restore`, {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          streamId: stream.id,
        }),
      });
      // Refresh summary
      fetchRecurring(false);
    } catch (err) {
      console.error('Failed to restore recurring stream', err);
      fetchRecurring(false);
    }
  };

  // Auto-dismiss toast after 4s
  useEffect(() => {
    if (!toastMessage) return;
    const timer = setTimeout(() => setToastMessage(null), 4000);
    return () => clearTimeout(timer);
  }, [toastMessage]);

  // Current list based on active tab
  const currentStreams = useMemo(() => {
    if (!data) return [];
    if (activeTab === 'outflows') return data.outflows;
    if (activeTab === 'inflows') return data.inflows;
    return data.dismissed;
  }, [data, activeTab]);

  // Filtered list
  const filteredStreams = useMemo(() => {
    return currentStreams.filter((item) => {
      // Search
      const searchMatch =
        !searchQuery ||
        (item.merchantName &&
          item.merchantName.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (item.description &&
          item.description.toLowerCase().includes(searchQuery.toLowerCase())) ||
        (item.category &&
          item.category.toLowerCase().includes(searchQuery.toLowerCase()));

      // Frequency
      const freqMatch =
        selectedFrequency === 'ALL' || item.frequency === selectedFrequency;

      return searchMatch && freqMatch;
    });
  }, [currentStreams, searchQuery, selectedFrequency]);

  // Compute monthly equivalent for display
  const getMonthlyAmount = (item: RecurringStreamItem) => {
    switch (item.frequency) {
      case 'WEEKLY':
        return item.lastAmount * (52 / 12);
      case 'BIWEEKLY':
        return item.lastAmount * (26 / 12);
      case 'SEMI_MONTHLY':
        return item.lastAmount * 2;
      case 'MONTHLY':
        return item.lastAmount;
      case 'QUARTERLY':
        return item.lastAmount / 3;
      case 'ANNUALLY':
        return item.lastAmount / 12;
      default:
        return item.lastAmount;
    }
  };

  const upcomingBills = useMemo(() => {
    if (!data?.outflows) return [];
    return data.outflows
      .filter(
        (s) =>
          s.isActive &&
          s.daysUntilDue !== undefined &&
          s.daysUntilDue >= 0 &&
          s.daysUntilDue <= 30,
      )
      .sort((a, b) => (a.daysUntilDue ?? 999) - (b.daysUntilDue ?? 999))
      .slice(0, 5);
  }, [data]);

  return (
    <div className="space-y-6 animate-in fade-in duration-200 w-full max-w-full overflow-x-hidden min-w-0">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed top-20 right-6 z-50 flex items-center gap-3 px-4 py-3 rounded-xl bg-slate-900/90 text-white shadow-2xl border border-slate-700/80 backdrop-blur-md animate-in slide-in-from-top-3">
          {toastMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-indigo-400 shrink-0" />
          )}
          <span className="text-xs font-medium">{toastMessage.text}</span>
        </div>
      )}

      {/* Header with Title & Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-2.5">
            <Repeat className="w-6 h-6 text-indigo-500 dark:text-indigo-400" />
            <span>Recurring Transactions</span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Detect and manage active subscriptions, recurring bills, and regular income streams.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsAddingManual((v) => !v)}
            className="px-3 py-1.5 rounded-xl text-xs font-bold border border-indigo-500/30 bg-indigo-600 text-white hover:bg-indigo-500 transition-all flex items-center gap-1.5 cursor-pointer shadow-sm"
            title="Add a manual recurring bill or income stream"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Manual</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!data) return;
              const allStreams = [
                ...(data.outflows || []).map((s) => ({ ...s, flowType: 'Expense' })),
                ...(data.inflows || []).map((s) => ({ ...s, flowType: 'Income' })),
              ];
              const headers = [
                'Flow Type',
                'Name / Merchant',
                'Category',
                'Frequency',
                'Last Amount ($)',
                'Avg Amount ($)',
                'Last Date',
                'Stream Status',
                'Visibility',
              ];
              const rows = allStreams.map((s) => [
                s.flowType,
                s.merchantName || s.description || '',
                s.category || 'Uncategorized',
                FREQUENCY_LABELS[s.frequency] || s.frequency,
                Number(s.lastAmount || 0).toFixed(2),
                Number(s.averageAmount || 0).toFixed(2),
                s.lastDate || '',
                s.status || '',
                s.isDismissed ? 'Dismissed' : 'Active',
              ]);
              const dateStamp = new Date().toISOString().split('T')[0];
              downloadCsv(`lunaria-recurring-${dateStamp}.csv`, headers, rows);
            }}
            disabled={!data}
            className="px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
            title="Export recurring bills and subscriptions to CSV"
          >
            <Download className="w-3.5 h-3.5 text-purple-500 dark:text-purple-400" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsSyncing(true);
              fetchRecurring(true, true);
            }}
            disabled={isSyncing}
            className="px-3 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-all flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
            title="Force refresh recurring transactions from Plaid and local history"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-indigo-500' : ''}`} />
            <span>{isSyncing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* Add Manual Recurring Item Form */}
      {isAddingManual && (
        <form
          onSubmit={handleCreateManual}
          className="glass-panel rounded-2xl p-5 border border-indigo-500/30 space-y-4 animate-in fade-in duration-150"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-indigo-500" />
              <span>Add Manual Recurring Bill or Income</span>
            </h3>
            <button
              type="button"
              onClick={() => setIsAddingManual(false)}
              className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Type</label>
              <select
                value={manualFlowType}
                onChange={(e) => setManualFlowType(e.target.value as 'outflow' | 'inflow')}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="outflow">Expense / Bill</option>
                <option value="inflow">Income / Paycheck</option>
              </select>
            </div>
            <div className="lg:col-span-2">
              <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Name / Merchant</label>
              <input
                type="text"
                required
                placeholder="e.g. Rent Check, Gym, Freelance Retainer"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Amount ($)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                placeholder="0.00"
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Frequency</label>
              <select
                value={manualFrequency}
                onChange={(e) => setManualFrequency(e.target.value as RecurringFrequency)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="MONTHLY">Monthly</option>
                <option value="WEEKLY">Weekly</option>
                <option value="BIWEEKLY">Bi-Weekly</option>
                <option value="SEMI_MONTHLY">Semi-Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
                <option value="ANNUALLY">Annually</option>
              </select>
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={isSubmittingManual}
                className="w-full py-2 px-4 rounded-xl text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition-all shadow-md shadow-indigo-600/20 cursor-pointer disabled:opacity-50"
              >
                {isSubmittingManual ? 'Saving...' : 'Save Item'}
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Category (Optional)</label>
              <input
                type="text"
                placeholder="e.g. Housing & Rent, Utilities & Bills"
                value={manualCategory}
                onChange={(e) => setManualCategory(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">Last / Start Date</label>
              <input
                type="date"
                value={manualLastDate}
                onChange={(e) => setManualLastDate(e.target.value)}
                className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        </form>
      )}

      {/* Top Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Monthly Subscriptions & Outflow */}
        <div className="glass-panel rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Monthly Bills & Subscriptions
            </span>
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <TrendingDown className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-2">
            ${(data?.summary?.totalMonthlyOutflow || 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {data?.summary?.activeSubscriptionsCount || 0} active recurring outflows
          </p>
        </div>

        {/* Expected Recurring Inflow */}
        <div className="glass-panel rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Expected Monthly Inflow
            </span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-2">
            ${(data?.summary?.totalMonthlyInflow || 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {data?.summary?.activeInflowStreamsCount || 0} regular income streams
          </p>
        </div>

        {/* Net Recurring Balance */}
        <div className="glass-panel rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Net Monthly Recurring
            </span>
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                (data?.summary?.netMonthlyBurn || 0) >= 0
                  ? 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                  : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
              }`}
            >
              <DollarSign className="w-4 h-4" />
            </div>
          </div>
          <div
            className={`text-2xl font-extrabold mt-2 ${
              (data?.summary?.netMonthlyBurn || 0) >= 0
                ? 'text-indigo-600 dark:text-indigo-300'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {(data?.summary?.netMonthlyBurn || 0) >= 0 ? '+' : '-'}$
            {Math.abs(data?.summary?.netMonthlyBurn || 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            {(data?.summary?.netMonthlyBurn || 0) >= 0
              ? 'Net recurring surplus'
              : 'Net recurring deficit'}
          </p>
        </div>

        {/* Upcoming 7/30d Obligations */}
        <div className="glass-panel rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Upcoming (Next 7d / 30d)
            </span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-amber-600 dark:text-amber-300 mt-2">
            ${(data?.summary?.upcoming7DaysOutflow || 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            ${(data?.summary?.upcoming30DaysOutflow || 0).toLocaleString(undefined, {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}{' '}
            due in next 30 days
          </p>
        </div>
      </div>

      {/* Upcoming Bills Strip */}
      {!isLoading && upcomingBills.length > 0 && (
        <div className="glass-panel rounded-2xl border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-amber-500" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                Upcoming Bills (Next 30 Days)
              </h3>
            </div>
            {(data?.summary?.priceIncreasedCount || 0) > 0 && (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20">
                {data?.summary?.priceIncreasedCount} price increase
                {data?.summary?.priceIncreasedCount === 1 ? '' : 's'} detected
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {upcomingBills.map((bill) => (
              <div
                key={`upcoming-${bill.id}`}
                className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3 flex flex-col justify-between gap-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {bill.merchantName || bill.description}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0 ${
                      (bill.daysUntilDue ?? 99) <= 7
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {bill.daysUntilDue === 0
                      ? 'Today'
                      : bill.daysUntilDue === 1
                      ? 'Tomorrow'
                      : `In ${bill.daysUntilDue}d`}
                  </span>
                </div>
                <div className="flex items-baseline justify-between">
                  <span className="text-[10px] text-slate-500">{bill.nextExpectedDate}</span>
                  <span className="text-xs font-extrabold font-mono text-slate-900 dark:text-white">
                    ${bill.lastAmount.toFixed(2)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Container: Tabs, Search & Stream List */}
      <div className="glass-panel rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
        {/* Navigation Tabs + Search Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          {/* Tabs */}
          <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('outflows')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'outflows'
                  ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border border-rose-500/30'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <TrendingDown className="w-3.5 h-3.5" />
              <span>Subscriptions & Bills</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-800 ml-1">
                {data?.outflows?.length || 0}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('inflows')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'inflows'
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>Recurring Income</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-800 ml-1">
                {data?.inflows?.length || 0}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('dismissed')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'dismissed'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>Removed</span>
              {data?.dismissed && data.dismissed.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-indigo-500/30 ml-1">
                  {data.dismissed.length}
                </span>
              )}
            </button>
          </div>

          {/* Search & Frequency Filter */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Input */}
            <div className="relative flex-1 sm:flex-initial min-w-[180px] sm:min-w-[240px] lg:min-w-[280px]">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search merchant, category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            {/* Frequency Selector */}
            <select
              value={selectedFrequency}
              onChange={(e) => setSelectedFrequency(e.target.value)}
              aria-label="Filter by frequency"
              className="px-2.5 py-1.5 rounded-xl text-xs bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="ALL">All Frequencies</option>
              <option value="MONTHLY">Monthly</option>
              <option value="WEEKLY">Weekly</option>
              <option value="BIWEEKLY">Bi-Weekly</option>
              <option value="SEMI_MONTHLY">Semi-Monthly</option>
              <option value="QUARTERLY">Quarterly</option>
              <option value="ANNUALLY">Annually</option>
            </select>
          </div>
        </div>

        {/* Loading Skeleton */}
        {isLoading ? (
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <RefreshCw className="w-8 h-8 text-indigo-500 animate-spin mb-3" />
            <span className="text-xs font-medium text-slate-500">
              Scanning recurring transactions and cadence patterns...
            </span>
          </div>
        ) : filteredStreams.length === 0 ? (
          /* Empty State */
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 flex items-center justify-center mb-3">
              <Repeat className="w-6 h-6 text-slate-400" />
            </div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {activeTab === 'dismissed'
                ? 'No removed recurring streams'
                : 'No recurring transactions found'}
            </h4>
            <p className="text-xs text-slate-500 mt-1 max-w-sm">
              {activeTab === 'dismissed'
                ? 'Transactions you remove from the recurring tab will appear here so you can restore them anytime.'
                : searchQuery || selectedFrequency !== 'ALL'
                ? 'No streams match your search filters.'
                : 'Connect your bank accounts or record regular transactions to see subscriptions and cadence streams detected automatically.'}
            </p>
          </div>
        ) : (
          /* Stream List */
          <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {filteredStreams.map((stream) => {
              const monthlyEquivalent = getMonthlyAmount(stream);
              const isDifferentFromMonthly =
                stream.frequency !== 'MONTHLY' && stream.lastAmount > 0;

              const isEditing = editingStreamId === stream.id;

              return (
                <div
                  key={stream.id}
                  className="py-3.5 flex flex-col gap-3 group hover:bg-slate-50/50 dark:hover:bg-slate-900/40 px-2 rounded-xl transition-all"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  {/* Left: Avatar, Title, Account, Category */}
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500/10 to-purple-500/15 border border-indigo-500/20 text-indigo-600 dark:text-indigo-400 font-extrabold text-sm flex items-center justify-center shrink-0 uppercase shadow-sm">
                      {(stream.merchantName || stream.description || 'M')
                        .charAt(0)
                        .toUpperCase()}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {stream.merchantName || stream.description}
                        </span>

                        {/* Frequency Badge */}
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 shrink-0">
                          {FREQUENCY_LABELS[stream.frequency] || stream.frequency}
                        </span>

                        {/* Status / Possibly Canceled Badge */}
                        {stream.isPossiblyCanceled ? (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md border shrink-0 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200/80 dark:border-amber-800/80">
                            Possibly Canceled
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-md border shrink-0 ${
                              stream.isActive
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 border-emerald-200/80 dark:border-emerald-800/80'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {stream.isActive ? 'Active' : 'Inactive'}
                          </span>
                        )}

                        {stream.status === 'EARLY_DETECTION' && !stream.isUserConfirmed && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md border shrink-0 bg-sky-50 dark:bg-sky-950/60 text-sky-600 dark:text-sky-300 border-sky-200/80 dark:border-sky-800/80">
                            Early Detection
                          </span>
                        )}

                        {stream.priceChangePercent != null && stream.priceChangePercent >= 5 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md border shrink-0 bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 border-rose-200/80 dark:border-rose-800/80 inline-flex items-center gap-0.5">
                            <ArrowUpRight className="w-3 h-3" />
                            +{stream.priceChangePercent}% price
                          </span>
                        )}
                      </div>

                      {/* Subtitle: Account, Category, Last & Next Due */}
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex-wrap">
                        {stream.accountName && (
                          <span className="flex items-center gap-1">
                            <CreditCard className="w-3 h-3 text-slate-400" />
                            <span>{stream.accountName}</span>
                          </span>
                        )}
                        {stream.category && (
                          <>
                            <span>•</span>
                            <span>{stream.category}</span>
                          </>
                        )}
                        {stream.lastDate && (
                          <>
                            <span>•</span>
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3 text-slate-400" />
                              <span>Last: {stream.lastDate}</span>
                            </span>
                          </>
                        )}
                        {stream.nextExpectedDate && stream.isActive && (
                          <>
                            <span>•</span>
                            <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium">
                              <Calendar className="w-3 h-3" />
                              <span>Next: {stream.nextExpectedDate}</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Amount & Actions */}
                  <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pl-13 sm:pl-0">
                    <div className="text-right mr-1">
                      <div className="text-base font-extrabold text-slate-900 dark:text-white">
                        ${stream.lastAmount.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                        <span className="text-[10px] font-semibold text-slate-400 ml-1">
                          /{FREQUENCY_LABELS[stream.frequency]?.toLowerCase() || 'mo'}
                        </span>
                      </div>
                      {isDifferentFromMonthly && (
                        <div className="text-[10px] text-slate-500 font-medium">
                          ~${monthlyEquivalent.toFixed(2)}/mo
                        </div>
                      )}
                    </div>

                    {/* Action buttons */}
                    {stream.source === 'manual' ? (
                      <button
                        type="button"
                        onClick={() => handleDeleteManual(stream)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/30 transition-all flex items-center gap-1.5 cursor-pointer opacity-80 group-hover:opacity-100"
                        title="Delete manual recurring item"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Delete</span>
                      </button>
                    ) : activeTab === 'dismissed' ? (
                      <button
                        type="button"
                        onClick={() => handleRestore(stream)}
                        className="px-2.5 py-1.5 rounded-lg text-xs font-bold border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 hover:bg-emerald-500/20 transition-all flex items-center gap-1.5 cursor-pointer"
                        title="Restore to recurring list"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Restore</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingStreamId(null) : startEditStream(stream)
                          }
                          className="px-2 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-300 hover:border-indigo-500/30 transition-all flex items-center gap-1 cursor-pointer"
                          title="Confirm or edit frequency, category, and expected amount"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDismiss(stream)}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 hover:border-rose-500/30 transition-all flex items-center gap-1.5 cursor-pointer opacity-80 group-hover:opacity-100"
                          title="Remove from recurring transactions if you do not think this is recurring"
                        >
                          <EyeOff className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">Not Recurring</span>
                        </button>
                      </div>
                    )}
                  </div>
                  </div>

                  {isEditing && (
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 p-3 rounded-xl bg-slate-100/80 dark:bg-slate-900/80 border border-indigo-500/25">
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                          Category
                        </label>
                        <input
                          type="text"
                          value={editCategory}
                          onChange={(e) => setEditCategory(e.target.value)}
                          className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                          Frequency
                        </label>
                        <select
                          value={editFrequency}
                          onChange={(e) =>
                            setEditFrequency(e.target.value as RecurringFrequency)
                          }
                          className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                        >
                          <option value="WEEKLY">Weekly</option>
                          <option value="BIWEEKLY">Bi-Weekly</option>
                          <option value="SEMI_MONTHLY">Semi-Monthly</option>
                          <option value="MONTHLY">Monthly</option>
                          <option value="QUARTERLY">Quarterly</option>
                          <option value="ANNUALLY">Annually</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-slate-500 block mb-1">
                          Expected Amount ($)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          value={editAmount}
                          onChange={(e) => setEditAmount(e.target.value)}
                          className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="flex items-end gap-1.5">
                        <button
                          type="button"
                          disabled={isSavingOverride}
                          onClick={() => handleSaveOverride(stream)}
                          className="flex-1 py-1.5 px-3 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-500 inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Confirm</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingStreamId(null)}
                          className="py-1.5 px-2.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          title="Cancel"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
