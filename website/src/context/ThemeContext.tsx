'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  DEVICE_STORAGE_KEYS,
  readRawStorage,
  subscribeStorageKey,
  writeRawStorage,
} from '@/lib/storage';

export type Theme = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export type GradientTheme =
  | 'lunaria'
  | 'aurora'
  | 'sapphire'
  | 'monochrome';

export interface GradientPreset {
  id: GradientTheme;
  name: string;
  tagline: string;
  colors: [string, string, string];
  previewGradient: string;
  glowColor: string;
}

export const GRADIENT_THEMES: GradientPreset[] = [
  {
    id: 'lunaria',
    name: 'Lunaria Orchid',
    tagline: 'Signature orchid & violet accent',
    colors: ['#cb6de6', '#a855f7', '#6366f1'],
    previewGradient: 'linear-gradient(135deg, #cb6de6 0%, #a855f7 50%, #6366f1 100%)',
    glowColor: 'rgba(203, 109, 230, 0.25)',
  },
  {
    id: 'aurora',
    name: 'Emerald',
    tagline: 'Crisp emerald & teal accent',
    colors: ['#10b981', '#14b8a6', '#06b6d4'],
    previewGradient: 'linear-gradient(135deg, #10b981 0%, #14b8a6 50%, #06b6d4 100%)',
    glowColor: 'rgba(16, 185, 129, 0.25)',
  },
  {
    id: 'sapphire',
    name: 'Sapphire',
    tagline: 'Focused sky blue & indigo accent',
    colors: ['#0ea5e9', '#3b82f6', '#6366f1'],
    previewGradient: 'linear-gradient(135deg, #0ea5e9 0%, #3b82f6 50%, #6366f1 100%)',
    glowColor: 'rgba(59, 130, 246, 0.25)',
  },
  {
    id: 'monochrome',
    name: 'Minimalist Slate',
    tagline: 'Refined monochrome graphite & slate',
    colors: ['#94a3b8', '#64748b', '#475569'],
    previewGradient: 'linear-gradient(135deg, #94a3b8 0%, #64748b 50%, #475569 100%)',
    glowColor: 'rgba(148, 163, 184, 0.2)',
  },
];

interface ThemeContextType {
  theme: Theme;
  resolvedTheme: ResolvedTheme;
  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  gradientTheme: GradientTheme;
  setGradientTheme: (theme: GradientTheme) => void;
  gradientPresets: GradientPreset[];
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

const STORAGE_KEY = DEVICE_STORAGE_KEYS.theme;
const GRADIENT_STORAGE_KEY = DEVICE_STORAGE_KEYS.gradient;

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setThemeState] = useState<Theme>('system');
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>('dark');
  const [gradientTheme, setGradientThemeState] = useState<GradientTheme>('lunaria');

  const getSystemTheme = (): ResolvedTheme => {
    if (typeof window === 'undefined') return 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  };

  const applyTheme = useCallback((newTheme: Theme) => {
    if (typeof document === 'undefined') return;

    const resolved = newTheme === 'system' ? getSystemTheme() : newTheme;
    setResolvedTheme(resolved);

    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(resolved);
    root.style.colorScheme = resolved;
  }, []);

  const applyGradientTheme = useCallback((newGradient: GradientTheme) => {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.gradient = newGradient;
  }, []);

  const syncFromStorage = useCallback(() => {
    const saved = readRawStorage(STORAGE_KEY) as Theme | null;
    const initialTheme: Theme =
      saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
    setThemeState(initialTheme);
    applyTheme(initialTheme);

    const savedGradient = readRawStorage(GRADIENT_STORAGE_KEY) as GradientTheme | null;
    const isValidGradient = GRADIENT_THEMES.some((g) => g.id === savedGradient);
    const initialGradient: GradientTheme =
      isValidGradient && savedGradient ? savedGradient : 'lunaria';
    setGradientThemeState(initialGradient);
    applyGradientTheme(initialGradient);
  }, [applyTheme, applyGradientTheme]);

  // Initialize theme and gradient theme on mount, and sync across tabs
  useEffect(() => {
    syncFromStorage();
    const unsubTheme = subscribeStorageKey(STORAGE_KEY, syncFromStorage);
    const unsubGradient = subscribeStorageKey(GRADIENT_STORAGE_KEY, syncFromStorage);
    return () => {
      unsubTheme();
      unsubGradient();
    };
  }, [syncFromStorage]);

  // Listen to system preference changes when in 'system' mode
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const handleChange = () => {
      if (theme === 'system') {
        applyTheme('system');
      }
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [theme, applyTheme]);

  const setTheme = (newTheme: Theme) => {
    setThemeState(newTheme);
    writeRawStorage(STORAGE_KEY, newTheme);
    applyTheme(newTheme);
  };

  const setGradientTheme = (newGradient: GradientTheme) => {
    setGradientThemeState(newGradient);
    writeRawStorage(GRADIENT_STORAGE_KEY, newGradient);
    applyGradientTheme(newGradient);
  };

  const toggleTheme = () => {
    const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        resolvedTheme,
        setTheme,
        toggleTheme,
        gradientTheme,
        setGradientTheme,
        gradientPresets: GRADIENT_THEMES,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextType => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
