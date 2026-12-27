import { apiFetch } from './apiClient';
import { readRawStorage, removeStorage, USER_STORAGE_KEYS } from './storage';

export const EMAIL_CONSENT_STORAGE_KEY = USER_STORAGE_KEYS.emailConsent;

type ConsentStorage = Pick<Storage, 'getItem' | 'removeItem'>;

export async function syncEmailConsentPreference(
  _apiUrl?: string,
  storage?: ConsentStorage,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const consent = storage
    ? (() => {
        try {
          return storage.getItem(EMAIL_CONSENT_STORAGE_KEY);
        } catch {
          return null;
        }
      })()
    : readRawStorage(EMAIL_CONSENT_STORAGE_KEY, 'local');

  if (consent === null) {
    return;
  }

  const emailEnabled = consent === 'true';

  try {
    if (fetchImpl) {
      const base = (_apiUrl || '/api').replace(/\/+$/, '');
      const res = await fetchImpl(`${base}/notifications/preferences`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emailEnabled }),
      });
      if (!res.ok) return;
    } else {
      await apiFetch('/notifications/preferences', {
        method: 'PUT',
        body: { emailEnabled },
      });
    }

    if (storage) {
      try {
        storage.removeItem(EMAIL_CONSENT_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
    } else {
      removeStorage(EMAIL_CONSENT_STORAGE_KEY, 'local');
    }
  } catch {
    // Keep lunaria_email_consent in storage so consent can be retried later
  }
}
