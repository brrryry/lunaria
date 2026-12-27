'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { DEFAULT_USER_PREFERENCES, UserPreferences } from '@lunaria/types';
import { ApiError, apiFetch } from '@/lib/apiClient';
import {
  readStorage,
  subscribeStorageKey,
  USER_STORAGE_KEYS,
  writeStorage,
} from '@/lib/storage';

interface PreferencesContextValue {
  preferences: UserPreferences;
  isLoaded: boolean;
  currencySymbol: string;
  hydratePreferences: () => Promise<void>;
  resetPreferences: () => void;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<boolean>;
  togglePrivacyMode: () => void;
  formatMoney: (amount: number, opts?: { showSign?: boolean }) => string;
  formatCompactMoney: (amount: number) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | undefined>(undefined);

const PREFS_STORAGE_KEY = USER_STORAGE_KEYS.preferences;

export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  CAD: 'CA$',
  AUD: 'A$',
  EUR: '€',
  GBP: '£',
  JPY: '¥',
};

export const PreferencesProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [preferences, setPreferences] = useState<UserPreferences>(
    DEFAULT_USER_PREFERENCES,
  );
  const [isLoaded, setIsLoaded] = useState(false);
  const mutationVersionRef = useRef(0);
  const preferencesRef = useRef<UserPreferences>(DEFAULT_USER_PREFERENCES);

  const applyDocumentAttributes = useCallback((prefs: UserPreferences) => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.privacy = prefs.privacyMode ? 'true' : 'false';
    document.documentElement.dataset.density = prefs.density || 'comfortable';
  }, []);

  const commitPreferences = useCallback(
    (next: UserPreferences, persist = true) => {
      preferencesRef.current = next;
      setPreferences(next);
      applyDocumentAttributes(next);
      if (persist) {
        writeStorage(PREFS_STORAGE_KEY, next);
      }
    },
    [applyDocumentAttributes],
  );

  // Load cached prefs immediately on mount and sync across tabs (no unauthenticated API call)
  useEffect(() => {
    const cached = readStorage<Partial<UserPreferences> | null>(PREFS_STORAGE_KEY, null);
    if (cached) {
      commitPreferences({ ...DEFAULT_USER_PREFERENCES, ...cached }, false);
    } else {
      applyDocumentAttributes(DEFAULT_USER_PREFERENCES);
    }
    setIsLoaded(true);

    return subscribeStorageKey(PREFS_STORAGE_KEY, () => {
      const updated = readStorage<Partial<UserPreferences> | null>(PREFS_STORAGE_KEY, null);
      const merged = updated
        ? { ...DEFAULT_USER_PREFERENCES, ...updated }
        : DEFAULT_USER_PREFERENCES;
      commitPreferences(merged, false);
    });
  }, [applyDocumentAttributes, commitPreferences]);

  const hydratePreferences = useCallback(async () => {
    const startVersion = mutationVersionRef.current;
    try {
      const remote = await apiFetch<Partial<UserPreferences>>('/auth/preferences', {
        suppressUnauthorizedEvent: true,
      });
      if (mutationVersionRef.current !== startVersion) {
        return;
      }
      const merged = { ...DEFAULT_USER_PREFERENCES, ...remote };
      commitPreferences(merged, true);
    } catch {
      // Offline or unauthenticated — keep cached/default prefs
    } finally {
      setIsLoaded(true);
    }
  }, [commitPreferences]);

  const resetPreferences = useCallback(() => {
    mutationVersionRef.current += 1;
    commitPreferences(DEFAULT_USER_PREFERENCES, false);
  }, [commitPreferences]);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>): Promise<boolean> => {
      mutationVersionRef.current += 1;
      const previous = preferencesRef.current;
      const optimistic = { ...previous, ...patch };
      commitPreferences(optimistic, true);

      try {
        const serverPrefs = await apiFetch<Partial<UserPreferences>>('/auth/preferences', {
          method: 'PATCH',
          body: patch,
        });
        const merged = { ...DEFAULT_USER_PREFERENCES, ...serverPrefs };
        commitPreferences(merged, true);
        return true;
      } catch (err) {
        // Roll back on server rejection (4xx/5xx); keep local update when offline/network-unreachable
        if (err instanceof ApiError && err.status > 0) {
          commitPreferences(previous, true);
        }
        return false;
      }
    },
    [commitPreferences],
  );

  const togglePrivacyMode = useCallback(() => {
    void updatePreferences({ privacyMode: !preferencesRef.current.privacyMode });
  }, [updatePreferences]);

  // Global keyboard shortcut: Shift+P toggles Privacy Mode outside text inputs
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        togglePrivacyMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [togglePrivacyMode]);

  const currencySymbol = CURRENCY_SYMBOLS[preferences.currency] || '$';

  const formatMoney = useCallback(
    (amount: number, opts?: { showSign?: boolean }) => {
      const symbol = CURRENCY_SYMBOLS[preferences.currency] || '$';
      const decimals =
        preferences.hideCents || preferences.currency === 'JPY' ? 0 : 2;
      const abs = Math.abs(Number(amount) || 0).toLocaleString(undefined, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      const prefix =
        amount < 0 ? '-' : opts?.showSign && amount > 0 ? '+' : '';
      return `${prefix}${symbol}${abs}`;
    },
    [preferences.currency, preferences.hideCents],
  );

  const formatCompactMoney = useCallback(
    (amount: number) => {
      const symbol = CURRENCY_SYMBOLS[preferences.currency] || '$';
      const abs = Math.abs(Number(amount) || 0);
      const sign = amount < 0 ? '-' : '';
      if (abs >= 1_000_000) {
        return `${sign}${symbol}${(abs / 1_000_000).toFixed(1).replace(/\.0+$/, '')}M`;
      }
      if (abs >= 10_000) {
        return `${sign}${symbol}${(abs / 1_000).toFixed(0)}k`;
      }
      if (abs >= 1_000) {
        return `${sign}${symbol}${(abs / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
      }
      return `${sign}${symbol}${Math.round(abs)}`;
    },
    [preferences.currency],
  );

  return (
    <PreferencesContext.Provider
      value={{
        preferences,
        isLoaded,
        currencySymbol,
        hydratePreferences,
        resetPreferences,
        updatePreferences,
        togglePrivacyMode,
        formatMoney,
        formatCompactMoney,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
};

export const usePreferences = (): PreferencesContextValue => {
  const ctx = useContext(PreferencesContext);
  if (!ctx) {
    throw new Error('usePreferences must be used within a PreferencesProvider');
  }
  return ctx;
};
