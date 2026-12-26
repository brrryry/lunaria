'use client';

import React, { useState } from 'react';
import { Settings, Shield, Bell, Tag, Palette } from 'lucide-react';
import type { SettingsTab, SettingsViewProps } from './settings/types';
import { AppearanceSettings } from './settings/AppearanceSettings';
import { NotificationSettings } from './settings/NotificationSettings';
import { CategoriesRulesSettings } from './settings/CategoriesRulesSettings';
import { SystemPrivacySettings } from './settings/SystemPrivacySettings';

export type { SettingsViewProps } from './settings/types';

export const SettingsView: React.FC<SettingsViewProps> = ({
  onRefreshData,
  transactions = [],
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
  const [excludedCount, setExcludedCount] = useState<number>(0);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Page Subheader & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Appearance, preferences, alerts, categories, rules, and data backup
        </p>

        {/* Tab Switcher */}
        <div className="flex flex-wrap items-center gap-1 bg-slate-200/70 dark:bg-slate-900/90 p-1 rounded-xl border border-slate-300/80 dark:border-slate-800 self-start sm:self-auto max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('appearance')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'appearance'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            <span>Appearance</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('notifications')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'notifications'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>Notifications</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('categories')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'categories'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>Categories</span>
            {excludedCount > 0 && (
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('system')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeTab === 'system'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>System & Privacy</span>
          </button>
        </div>
      </div>

      {activeTab === 'appearance' ? (
        <AppearanceSettings />
      ) : activeTab === 'notifications' ? (
        <NotificationSettings />
      ) : activeTab === 'categories' ? (
        <CategoriesRulesSettings
          onRefreshData={onRefreshData}
          transactions={transactions}
          onExcludedCountChange={setExcludedCount}
        />
      ) : (
        <SystemPrivacySettings />
      )}
    </div>
  );
};
