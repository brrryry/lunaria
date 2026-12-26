'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Shield,
  CheckCircle2,
  Loader2,
  Bell,
  Mail,
  Smartphone,
  Check,
  Receipt,
  TrendingUp,
  Wallet,
  DollarSign,
  ExternalLink,
} from 'lucide-react';
import { useWebPush } from '@/hooks/useWebPush';
import { apiFetch } from '@/lib/apiClient';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationPreferences,
} from './types';

const ChannelToggleButtons: React.FC<{
  emailKey: string;
  pushKey: string;
  emailEnabled?: boolean;
  pushEnabled?: boolean;
  onToggle: (key: string, val: boolean) => void;
}> = ({ emailKey, pushKey, emailEnabled = true, pushEnabled = true, onToggle }) => (
  <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 sm:ml-4 self-end sm:self-auto mt-2 sm:mt-0">
    <button
      type="button"
      onClick={() => onToggle(emailKey, !emailEnabled)}
      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all border ${
        emailEnabled
          ? 'bg-indigo-600/20 border-indigo-500/40 text-indigo-700 dark:text-indigo-200 shadow-sm'
          : 'bg-slate-100 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-700 dark:hover:text-slate-400'
      }`}
      title={emailEnabled ? 'Email notifications enabled' : 'Email notifications disabled'}
    >
      <Mail className="w-3.5 h-3.5" />
      <span>Email</span>
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          emailEnabled ? 'bg-indigo-500 dark:bg-indigo-400' : 'bg-slate-400 dark:bg-slate-600'
        }`}
      />
    </button>
    <button
      type="button"
      onClick={() => onToggle(pushKey, !pushEnabled)}
      className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all border ${
        pushEnabled
          ? 'bg-purple-600/20 border-purple-500/40 text-purple-700 dark:purple-200 shadow-sm'
          : 'bg-slate-100 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-500 hover:text-slate-700 dark:hover:text-slate-400'
      }`}
      title={pushEnabled ? 'Push notifications enabled' : 'Push notifications disabled'}
    >
      <Smartphone className="w-3.5 h-3.5" />
      <span>Push</span>
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          pushEnabled ? 'bg-purple-500 dark:bg-purple-400' : 'bg-slate-400 dark:bg-slate-600'
        }`}
      />
    </button>
  </div>
);

export const NotificationSettings: React.FC = () => {
  const [prefs, setPrefs] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [depositAmountInput, setDepositAmountInput] = useState('500');
  const [expenseAmountInput, setExpenseAmountInput] = useState('500');
  const [savedField, setSavedField] = useState<string | null>(null);

  const {
    isSupported: isPushSupported,
    unsupportedReason,
    permission: pushPermission,
    isSubscribed: isPushSubscribed,
    loading: pushLoading,
    errorMessage: pushErrorMessage,
    subscribeToPush,
    unsubscribeFromPush,
  } = useWebPush();

  const fetchPreferences = useCallback(async () => {
    try {
      const data = await apiFetch<NotificationPreferences>('/notifications/preferences');
      setPrefs(data);
      setDepositAmountInput(String(Math.round(Number(data.depositMinAmount) || 500)));
      setExpenseAmountInput(String(Math.round(Number(data.expenseMinAmount) || 500)));
    } catch (err) {
      console.warn('Failed to load notification preferences:', err);
    }
  }, []);

  useEffect(() => {
    fetchPreferences();
  }, [fetchPreferences]);

  const updatePreference = async (key: string, value: any) => {
    const updated = { ...prefs, [key]: value };
    setPrefs(updated);

    try {
      await apiFetch('/notifications/preferences', {
        method: 'PUT',
        body: { [key]: value },
      });
      setSavedField(key);
      setTimeout(() => setSavedField(null), 2000);
    } catch (err) {
      console.warn('Failed to save preference:', err);
    }
  };

  const saveThreshold = async (field: 'deposit' | 'expense') => {
    const amount =
      field === 'deposit'
        ? parseFloat(depositAmountInput) || 500
        : parseFloat(expenseAmountInput) || 500;

    const key = field === 'deposit' ? 'depositMinAmount' : 'expenseMinAmount';
    await updatePreference(key, amount);
  };

  return (
    <div className="space-y-6">
      {/* Email Communications & Legal Consent Card */}
      <div className="rounded-2xl p-5 border border-purple-500/20 bg-purple-50/70 dark:bg-slate-900/60 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-600 dark:text-purple-400 shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>Email Communications & Consent</span>
                {prefs.emailEnabled ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-[10px] font-medium flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Consent Active
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 text-[10px] font-medium">
                    Consent Revoked
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 max-w-xl leading-relaxed">
                In compliance with CAN-SPAM and consumer privacy standards, Lunaria only dispatches financial notifications with your explicit opt-in consent. You can withdraw or adjust your consent anytime.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 self-end sm:self-auto shrink-0">
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] text-purple-600 dark:text-purple-400 hover:text-purple-700 dark:hover:text-purple-300 font-medium transition-colors"
            >
              <span>Privacy Policy</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {/* 1. Delivery Channels Card */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Mail className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            <span>Delivery Channels</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Choose how you want to receive your alerts and financial summaries
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          {/* Email Toggle */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-500/10 text-indigo-500 dark:text-indigo-400 flex items-center justify-center">
                <Mail className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">Email Alerts</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Direct to inbox</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updatePreference('emailEnabled', !prefs.emailEnabled)}
              className={`w-11 h-6 rounded-full transition-colors relative ${
                prefs.emailEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                  prefs.emailEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Push Toggle */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-sky-500/10 text-sky-500 dark:text-sky-400 flex items-center justify-center">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">Browser Push</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Web push alerts</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updatePreference('pushEnabled', !prefs.pushEnabled)}
              className={`w-11 h-6 rounded-full transition-colors relative ${
                prefs.pushEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                  prefs.pushEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* In-App Toggle */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-purple-500/10 text-purple-500 dark:text-purple-400 flex items-center justify-center">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">In-App Center</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Header bell popover</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => updatePreference('inAppEnabled', !prefs.inAppEnabled)}
              className={`w-11 h-6 rounded-full transition-colors relative ${
                prefs.inAppEnabled ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                  prefs.inAppEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Browser Push Device Subscription Controller */}
        <div className="pt-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-slate-50 dark:bg-slate-950/40 p-4 rounded-xl border border-slate-200 dark:border-slate-800/50">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-white">Browser Push Registration</span>
              {isPushSubscribed ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                  <Check className="w-2.5 h-2.5" /> Active on this Device
                </span>
              ) : unsupportedReason === 'insecure-context' ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  HTTPS Required
                </span>
              ) : unsupportedReason === 'ios-requires-install' ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                  Install Required (iOS)
                </span>
              ) : unsupportedReason === 'browser-unsupported' ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700">
                  Unsupported Browser
                </span>
              ) : pushPermission === 'denied' ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
                  Permission Blocked
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700">
                  Not Subscribed
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isPushSubscribed
                ? 'This browser will receive native OS notifications (RFC 8291 VAPID) even when Lunaria is closed.'
                : unsupportedReason === 'insecure-context'
                ? 'Web Push requires HTTPS (or localhost). Access Lunaria over HTTPS to enable browser push notifications.'
                : unsupportedReason === 'ios-requires-install'
                ? 'On iOS, tap Share → Add to Home Screen in Safari and open Lunaria from your Home Screen to enable push notifications.'
                : unsupportedReason === 'browser-unsupported'
                ? 'This browser does not support Service Worker or Web Push notifications.'
                : pushPermission === 'denied'
                ? 'Notifications are blocked in your browser site permissions. Click the lock icon in your address bar to re-enable.'
                : 'Subscribe this device via Web Push API to receive instant OS desktop & browser push alerts.'}
            </p>
            {pushErrorMessage && (
              <p className="text-[11px] text-rose-500 dark:text-rose-400 font-medium">{pushErrorMessage}</p>
            )}
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {isPushSubscribed ? (
              <button
                type="button"
                disabled={pushLoading}
                onClick={unsubscribeFromPush}
                className="px-2.5 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {pushLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Disable on Device'}
              </button>
            ) : (
              <button
                type="button"
                disabled={pushLoading || pushPermission === 'denied' || !isPushSupported}
                onClick={subscribeToPush}
                className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition-all flex items-center gap-1.5 disabled:opacity-50"
              >
                {pushLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Smartphone className="w-3.5 h-3.5" />
                )}
                <span>Enable Browser Push</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Account Alerts */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
            <span>Account Alerts</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Financial institution connection status
          </p>
        </div>

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">Account disconnected</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Receive a notification if one of your financial accounts needs to be reconnected.
            </div>
          </div>
          <ChannelToggleButtons
            emailKey="accountDisconnectedEmail"
            pushKey="accountDisconnectedPush"
            emailEnabled={prefs.accountDisconnectedEmail}
            pushEnabled={prefs.accountDisconnectedPush}
            onToggle={updatePreference}
          />
        </div>
      </div>

      {/* 3. Transaction Alerts with Custom Thresholds */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Wallet className="w-4 h-4 text-sky-500 dark:text-sky-400" />
            <span>Transactions</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Deposit and expense alerts with customizable minimum thresholds and channel controls
          </p>
        </div>

        <div className="space-y-3">
          {/* Deposit Alert */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">Deposit alert</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Receive a notification when a deposit syncs to Lunaria that is above the amount you specify below.
                </div>
              </div>
              <div className="self-end sm:self-auto">
                <ChannelToggleButtons
                  emailKey="depositAlertEmail"
                  pushKey="depositAlertPush"
                  emailEnabled={prefs.depositAlertEmail}
                  pushEnabled={prefs.depositAlertPush}
                  onToggle={updatePreference}
                />
              </div>
            </div>

            {(prefs.depositAlertEmail || prefs.depositAlertPush) && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center gap-2 sm:gap-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Minimum Amount:</span>
                <div className="relative flex items-center">
                  <span className="absolute left-2.5 text-xs text-slate-400">$</span>
                  <input
                    type="number"
                    min="1"
                    step="50"
                    value={depositAmountInput}
                    onChange={(e) => setDepositAmountInput(e.target.value)}
                    className="w-28 pl-6 pr-2.5 py-1 text-xs font-bold rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => saveThreshold('deposit')}
                  className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1"
                >
                  {savedField === 'depositMinAmount' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      <span>Saved</span>
                    </>
                  ) : (
                    <span>Save</span>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Expense Alert */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">Expense alert</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Receive a notification when an expense syncs to Lunaria that is above the amount you specify below.
                </div>
              </div>
              <div className="self-end sm:self-auto">
                <ChannelToggleButtons
                  emailKey="expenseAlertEmail"
                  pushKey="expenseAlertPush"
                  emailEnabled={prefs.expenseAlertEmail}
                  pushEnabled={prefs.expenseAlertPush}
                  onToggle={updatePreference}
                />
              </div>
            </div>

            {(prefs.expenseAlertEmail || prefs.expenseAlertPush) && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center gap-2 sm:gap-3">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Minimum Amount:</span>
                <div className="relative flex items-center">
                  <span className="absolute left-2.5 text-xs text-slate-400">$</span>
                  <input
                    type="number"
                    min="1"
                    step="50"
                    value={expenseAmountInput}
                    onChange={(e) => setExpenseAmountInput(e.target.value)}
                    className="w-28 pl-6 pr-2.5 py-1 text-xs font-bold rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => saveThreshold('expense')}
                  className="px-3 py-1 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1"
                >
                  {savedField === 'expenseMinAmount' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      <span>Saved</span>
                    </>
                  ) : (
                    <span>Save</span>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Transactions that need review */}
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Transactions that need review</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Receive a notification if you have any new transactions that need review.
              </div>
            </div>
            <div className="self-end sm:self-auto">
              <ChannelToggleButtons
                emailKey="txNeedReviewEmail"
                pushKey="txNeedReviewPush"
                emailEnabled={prefs.txNeedReviewEmail}
                pushEnabled={prefs.txNeedReviewPush}
                onToggle={updatePreference}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 4. Receipts */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Receipt className="w-4 h-4 text-amber-500 dark:text-amber-400" />
            <span>Receipts</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Email receipt matching and forwarding notifications
          </p>
        </div>

        <div className="space-y-3">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Receipt import error</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Receive a notification when there is an error when trying to forward a receipt from your verified email(s).
              </div>
            </div>
            <div className="self-end sm:self-auto">
              <ChannelToggleButtons
                emailKey="receiptImportErrorEmail"
                pushKey="receiptImportErrorPush"
                emailEnabled={prefs.receiptImportErrorEmail}
                pushEnabled={prefs.receiptImportErrorPush}
                onToggle={updatePreference}
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Receipt imported</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Receive a notification when a receipt forwarded from your verified email(s) is successfully imported.
              </div>
            </div>
            <div className="self-end sm:self-auto">
              <ChannelToggleButtons
                emailKey="receiptImportedEmail"
                pushKey="receiptImportedPush"
                emailEnabled={prefs.receiptImportedEmail}
                pushEnabled={prefs.receiptImportedPush}
                onToggle={updatePreference}
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Receipt matched with transaction</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Receive a notification when a receipt is successfully matched with a transaction.
              </div>
            </div>
            <div className="self-end sm:self-auto">
              <ChannelToggleButtons
                emailKey="receiptMatchedEmail"
                pushKey="receiptMatchedPush"
                emailEnabled={prefs.receiptMatchedEmail}
                pushEnabled={prefs.receiptMatchedPush}
                onToggle={updatePreference}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 5. Investments & Budget */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Investments */}
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
              <span>Investments</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Market and balance digests</p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Daily top movers</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Receive an email with a summary of the account balance changes that happened on the previous day.
              </div>
            </div>
            <div className="self-end sm:self-auto">
              <ChannelToggleButtons
                emailKey="dailyTopMoversEmail"
                pushKey="dailyTopMoversPush"
                emailEnabled={prefs.dailyTopMoversEmail}
                pushEnabled={prefs.dailyTopMoversPush}
                onToggle={updatePreference}
              />
            </div>
          </div>
        </div>

        {/* Budget */}
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-rose-500 dark:text-rose-400" />
              <span>Budget</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Category spending limits with anti-spam protection</p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">Budget exceeded</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  You&apos;ll receive an alert when you exceed your monthly budget in any category.
                </div>
              </div>
              <div className="self-end sm:self-auto">
                <ChannelToggleButtons
                  emailKey="budgetExceededEmail"
                  pushKey="budgetExceededPush"
                  emailEnabled={prefs.budgetExceededEmail}
                  pushEnabled={prefs.budgetExceededPush}
                  onToggle={updatePreference}
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800/60 text-[11px] text-slate-500 dark:text-slate-400">
              <Shield className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 flex-shrink-0" />
              <span>
                <strong className="text-slate-700 dark:text-slate-300">Anti-Spam Throttling:</strong> Max 1 alert per category per calendar month. Subsequent daily transactions in an exceeded category will not trigger duplicate notifications.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
