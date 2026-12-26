/**
 * Centralized browser storage registry with safe error handling,
 * single-call sign-out cleanup, and cross-tab synchronization.
 */

export const USER_STORAGE_KEYS = {
  preferences: 'lunaria_user_preferences',
  widgets: 'lunaria_dashboard_widgets',
  activeTab: 'lunaria_active_tab',
  emailConsent: 'lunaria_email_consent',
  legacyToken: 'lunaria_token',
} as const;

export const USER_SESSION_KEYS = {
  copilotChat: 'lunaria_copilot_chat',
} as const;

export const DEVICE_STORAGE_KEYS = {
  theme: 'lunaria_theme',
  gradient: 'lunaria_gradient_theme',
  pwaInstallDismissedAt: 'lunaria_pwa_install_dismissed_at',
  legacyPwaInstallDismissed: 'lunaria_pwa_install_dismissed',
} as const;

type StorageArea = 'local' | 'session';

function getStorage(area: StorageArea = 'local'): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return area === 'session' ? window.sessionStorage : window.localStorage;
  } catch {
    return null;
  }
}

export function readRawStorage(key: string, area: StorageArea = 'local'): string | null {
  const store = getStorage(area);
  if (!store) return null;
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

export function writeRawStorage(
  key: string,
  value: string,
  area: StorageArea = 'local',
): boolean {
  const store = getStorage(area);
  if (!store) return false;
  try {
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function readStorage<T>(
  key: string,
  fallback: T,
  area: StorageArea = 'local',
): T {
  const raw = readRawStorage(key, area);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeStorage<T>(
  key: string,
  value: T,
  area: StorageArea = 'local',
): boolean {
  try {
    return writeRawStorage(key, JSON.stringify(value), area);
  } catch {
    return false;
  }
}

export function removeStorage(key: string, area: StorageArea = 'local'): void {
  const store = getStorage(area);
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    // Ignore storage access errors
  }
}

export function clearUserStorage(): void {
  Object.values(USER_STORAGE_KEYS).forEach((key) => removeStorage(key, 'local'));
  Object.values(USER_SESSION_KEYS).forEach((key) => removeStorage(key, 'session'));
}

export function subscribeStorageKey(key: string, cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (event: StorageEvent) => {
    if (event.key === null || event.key === key) {
      cb();
    }
  };
  window.addEventListener('storage', handler);
  return () => window.removeEventListener('storage', handler);
}
