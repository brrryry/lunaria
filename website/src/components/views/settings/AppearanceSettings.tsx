'use client';

import React from 'react';
import {
  CheckCircle2,
  Check,
  Sparkles,
  RotateCcw,
  Sliders,
  Palette,
  Sun,
  Moon,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';

export const AppearanceSettings: React.FC = () => {
  const {
    theme,
    resolvedTheme,
    setTheme,
    gradientTheme,
    setGradientTheme,
    gradientPresets,
  } = useTheme();

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-600 dark:text-purple-400">
            <Sun className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Theme & Appearance</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select your preferred interface appearance or sync with your system defaults
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
          {/* Light Option */}
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`relative p-4 rounded-2xl border text-left transition-all flex flex-col justify-between h-40 cursor-pointer ${
              theme === 'light'
                ? 'border-purple-500 ring-2 ring-purple-500/30 bg-purple-50/70 dark:bg-purple-950/20'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white/70 dark:bg-slate-900/40'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-500">
                  <Sun className="w-5 h-5" />
                </div>
                {theme === 'light' && (
                  <CheckCircle2 className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                )}
              </div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Light Mode</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Clean, high-contrast porcelain theme for bright environments
              </p>
            </div>
            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <span className="w-3 h-3 rounded-full bg-slate-100 border border-slate-300" />
              <span className="w-3 h-3 rounded-full bg-purple-500" />
              <span className="text-[10px] text-slate-500 font-medium">Porcelain / Violet</span>
            </div>
          </button>

          {/* Dark Option */}
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`relative p-4 rounded-2xl border text-left transition-all flex flex-col justify-between h-40 cursor-pointer ${
              theme === 'dark'
                ? 'border-purple-500 ring-2 ring-purple-500/30 bg-purple-50/70 dark:bg-purple-950/20'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white/70 dark:bg-slate-900/40'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400">
                  <Moon className="w-5 h-5" />
                </div>
                {theme === 'dark' && (
                  <CheckCircle2 className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                )}
              </div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">Dark Mode</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Deep obsidian canvas with subtle glassmorphism and glow
              </p>
            </div>
            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <span className="w-3 h-3 rounded-full bg-[#08090d] border border-slate-700" />
              <span className="w-3 h-3 rounded-full bg-purple-500" />
              <span className="text-[10px] text-slate-500 font-medium">Obsidian / Orchid</span>
            </div>
          </button>

          {/* System Option */}
          <button
            type="button"
            onClick={() => setTheme('system')}
            className={`relative p-4 rounded-2xl border text-left transition-all flex flex-col justify-between h-40 cursor-pointer ${
              theme === 'system'
                ? 'border-purple-500 ring-2 ring-purple-500/30 bg-purple-50/70 dark:bg-purple-950/20'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white/70 dark:bg-slate-900/40'
            }`}
          >
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="w-9 h-9 rounded-xl bg-slate-500/10 border border-slate-500/20 flex items-center justify-center text-slate-600 dark:text-slate-400">
                  <Sliders className="w-5 h-5" />
                </div>
                {theme === 'system' && (
                  <CheckCircle2 className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                )}
              </div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">System Sync</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Automatically adapts to your device&apos;s light or dark mode
              </p>
            </div>
            <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <span className="text-[10px] text-slate-500 font-medium">
                Currently active:{' '}
                <strong className="text-purple-600 dark:text-purple-400 capitalize">{resolvedTheme}</strong>
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Accent Color Gradients Card */}
      <div className="glass-panel rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-600 dark:text-purple-400">
              <Palette className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <span>Accent Color</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose a subtle accent palette for buttons and highlights
              </p>
            </div>
          </div>

          {/* Reset to Default if not default */}
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Active theme:{' '}
              <strong className="text-slate-900 dark:text-white capitalize font-semibold">
                {gradientPresets.find((g) => g.id === gradientTheme)?.name || gradientTheme}
              </strong>
            </span>
            {gradientTheme !== 'lunaria' && (
              <button
                type="button"
                onClick={() => setGradientTheme('lunaria')}
                className="text-xs text-purple-600 dark:text-purple-400 hover:underline flex items-center gap-1 cursor-pointer ml-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset Default</span>
              </button>
            )}
          </div>
        </div>

        {/* Responsive Grid of Minimalist Theme Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {gradientPresets.map((preset) => {
            const isSelected = gradientTheme === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setGradientTheme(preset.id)}
                className={`relative p-4 rounded-2xl border text-left transition-all duration-200 flex flex-col justify-between h-44 cursor-pointer group ${
                  isSelected
                    ? 'border-purple-500 ring-2 ring-purple-500/30 bg-purple-50/70 dark:bg-purple-950/20 shadow-md'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 bg-white/70 dark:bg-slate-900/40 hover:bg-white dark:hover:bg-slate-900/60'
                }`}
              >
                <div>
                  {/* Top Swatch Row */}
                  <div className="flex items-center justify-between mb-3">
                    <div
                      className="h-7 w-28 rounded-xl shadow-inner border border-white/20 transition-transform duration-300 group-hover:scale-105"
                      style={{ background: preset.previewGradient }}
                    />
                    {isSelected ? (
                      <div className="w-6 h-6 rounded-full bg-purple-600 text-white flex items-center justify-center shadow-sm">
                        <Check className="w-3.5 h-3.5" />
                      </div>
                    ) : (
                      <div className="w-6 h-6 rounded-full border border-slate-300 dark:border-slate-700 group-hover:border-slate-400 transition-colors" />
                    )}
                  </div>

                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>{preset.name}</span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                    {preset.tagline}
                  </p>
                </div>

                {/* Color dots row */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800/80">
                  <div className="flex items-center gap-1.5">
                    {preset.colors.map((c, i) => (
                      <span
                        key={i}
                        className="w-3 h-3 rounded-full border border-black/10 dark:border-white/10 shadow-xs"
                        style={{ backgroundColor: c }}
                        title={c}
                      />
                    ))}
                  </div>
                  <span className="text-[10px] text-slate-400 font-mono">
                    {preset.colors[0]}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Live Interactive Preview Box */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>Live Preview</span>
              <span className="w-2 h-2 rounded-full bg-[var(--gradient-accent)]" />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Real-time preview of your selected theme on logo tints, primary buttons, secondary highlights, badges, and glows.
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
            {/* Dynamic Themed Logo Pill */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-purple-500/10 border border-purple-500/25 shadow-xs">
              <img
                src="/logo.png"
                alt="Logo preview"
                className="w-4 h-4 object-contain logo-themed"
              />
              <span className="text-[11px] font-bold text-slate-900 dark:text-white">
                Logo
              </span>
            </div>

            {/* Primary Button */}
            <button
              type="button"
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm flex items-center gap-1.5 cursor-pointer transition-all active:scale-98"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Primary</span>
            </button>

            {/* Secondary Highlight Button */}
            <button
              type="button"
              className="btn-secondary-themed px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer active:scale-98"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Highlight</span>
            </button>

            {/* Dynamic Badge */}
            <span className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-purple-500/10 text-purple-600 dark:text-purple-300 border border-purple-500/25">
              Live Badge
            </span>
          </div>
        </div>
      </div>

      {/* Display & Interface Preferences */}
      <DisplayPreferencesCard />
    </div>
  );
};

import { usePreferences } from '@/context/PreferencesContext';
import type { AppTabId } from '@lunaria/types';

const DisplayPreferencesCard: React.FC = () => {
  const { preferences, updatePreferences } = usePreferences();

  return (
    <div className="glass-panel rounded-2xl p-6 space-y-4">
      <div>
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Display &amp; Layout Preferences
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Customize formatting, row density, landing page, and privacy controls
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <label className="text-xs font-semibold text-slate-900 dark:text-white block">
            Display Currency
          </label>
          <select
            value={preferences.currency}
            onChange={(e) => updatePreferences({ currency: e.target.value })}
            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white cursor-pointer"
          >
            <option value="USD">USD ($)</option>
            <option value="CAD">CAD (CA$)</option>
            <option value="EUR">EUR (€)</option>
            <option value="GBP">GBP (£)</option>
            <option value="AUD">AUD (A$)</option>
            <option value="JPY">JPY (¥)</option>
          </select>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <label className="text-xs font-semibold text-slate-900 dark:text-white block">
            Default Landing Tab
          </label>
          <select
            value={preferences.defaultTab}
            onChange={(e) =>
              updatePreferences({ defaultTab: e.target.value as AppTabId })
            }
            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white cursor-pointer"
          >
            <option value="dashboard">Dashboard</option>
            <option value="budget">Monthly Budget</option>
            <option value="transactions">Transactions</option>
            <option value="recurring">Recurring</option>
            <option value="cashflow">Cash Flow</option>
            <option value="investments">Investments</option>
            <option value="accounts">Accounts</option>
          </select>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-1.5">
          <label className="text-xs font-semibold text-slate-900 dark:text-white block">
            Row Density
          </label>
          <select
            value={preferences.density}
            onChange={(e) =>
              updatePreferences({
                density: e.target.value as 'comfortable' | 'compact',
              })
            }
            className="w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white cursor-pointer"
          >
            <option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <label className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              Hide Cents
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Round whole dollar readouts
            </div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(preferences.hideCents)}
            onChange={(e) => updatePreferences({ hideCents: e.target.checked })}
            className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
          />
        </label>

        <label className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              Show AI Copilot
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Display Copilot button in header
            </div>
          </div>
          <input
            type="checkbox"
            checked={preferences.showCopilot !== false}
            onChange={(e) => updatePreferences({ showCopilot: e.target.checked })}
            className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
          />
        </label>

        <label className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 cursor-pointer">
          <div>
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              Privacy Mode (Shift+P)
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Blur sensitive balances on screen
            </div>
          </div>
          <input
            type="checkbox"
            checked={Boolean(preferences.privacyMode)}
            onChange={(e) => updatePreferences({ privacyMode: e.target.checked })}
            className="w-4 h-4 rounded accent-indigo-600 cursor-pointer"
          />
        </label>
      </div>
    </div>
  );
};
