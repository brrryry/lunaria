export const EMAIL_CONSENT_STORAGE_KEY = 'lunaria_email_consent';

type ConsentStorage = Pick<Storage, 'getItem' | 'removeItem'>;

export async function syncEmailConsentPreference(
  apiUrl: string,
  storage: ConsentStorage = localStorage,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const consent = storage.getItem(EMAIL_CONSENT_STORAGE_KEY);
  if (consent === null) {
    return;
  }

  const emailEnabled = consent === 'true';
  const base = apiUrl.replace(/\/+$/, '');

  try {
    const res = await fetchImpl(`${base}/notifications/preferences`, {
      method: 'PATCH',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ emailEnabled }),
    });

    if (res.ok) {
      storage.removeItem(EMAIL_CONSENT_STORAGE_KEY);
    }
  } catch {
  }
}
