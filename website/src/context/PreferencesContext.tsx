'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { DEFAULT_USER_PREFERENCES, UserPreferences } from '@lunaria/types';
import { API_BASE, getAuthHeaders } from '@/lib/api';

interface PreferencesContextValue {
  preferences: UserPreferences;
  isLoaded: boolean;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<void>;
  togglePrivacyMode: () => void;
  formatMoney: (amount: number, opts?: { showSign?: boolean }) => string;
}

const PreferencesContext = createContext<PreferencesContextValue | undefined>(undefined);

const PREFS_STORAGE_KEY = 'lunaria_user_preferences';

const CURRENCY_SYMBOLS: Record<string, string> = {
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

  const applyDocumentAttributes = useCallback((prefs: UserPreferences) => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.privacy = prefs.privacyMode ? 'true' : 'false';
    document.documentElement.dataset.density = prefs.density || 'comfortable';
  }, []);

  // Load cached prefs immediately, then hydrate from backend when authenticated
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(PREFS_STORAGE_KEY);
        if (raw) {
          const parsed = { ...DEFAULT_USER_PREFERENCES, ...JSON.parse(raw) };
          setPreferences(parsed);
          applyDocumentAttributes(parsed);
        }
      } catch {
        // Ignore storage errors
      }
    }

    let active = true;
    fetch(`${API_BASE}/auth/preferences`, {
      headers: getAuthHeaders(false),
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok || !active) return;
        const remote = await res.json();
        const merged = { ...DEFAULT_USER_PREFERENCES, ...remote };
        setPreferences(merged);
        applyDocumentAttributes(merged);
        if (typeof window !== 'undefined') {
          localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(merged));
        }
      })
      .catch(() => {
        // Unauthenticated or offline — keep defaults/cached prefs
      })
      .finally(() => {
        if (active) setIsLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [applyDocumentAttributes]);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>) => {
      setPreferences((prev) => {
        const next = { ...prev, ...patch };
        applyDocumentAttributes(next);
        if (typeof window !== 'undefined') {
          localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
        }
        return next;
      });

      try {
        const res = await fetch(`${API_BASE}/auth/preferences`, {
          method: 'PATCH',
          headers: getAuthHeaders(true),
          credentials: 'include',
          body: JSON.stringify(patch),
        });
        if (res.ok) {
          const serverPrefs = await res.json();
          const merged = { ...DEFAULT_USER_PREFERENCES, ...serverPrefs };
          setPreferences(merged);
          applyDocumentAttributes(merged);
          if (typeof window !== 'undefined') {
            localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(merged));
          }
        }
      } catch {
        // Keep optimistic local update even if offline
      }
    },
    [applyDocumentAttributes],
  );

  const togglePrivacyMode = useCallback(() => {
    setPreferences((prev) => {
      const next = { ...prev, privacyMode: !prev.privacyMode };
      applyDocumentAttributes(next);
      if (typeof window !== 'undefined') {
        localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  }, [applyDocumentAttributes]);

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

  return (
    <PreferencesContext.Provider
      value={{
        preferences,
        isLoaded,
        updatePreferences,
        togglePrivacyMode,
        formatMoney,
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
