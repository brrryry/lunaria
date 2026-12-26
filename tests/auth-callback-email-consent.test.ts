import { describe, it, expect, vi } from 'vitest';
import '../backend/node_modules/reflect-metadata/Reflect.js';
import { RequestMethod } from '../backend/node_modules/@nestjs/common/index.js';
import {
  METHOD_METADATA,
  PATH_METADATA,
} from '../backend/node_modules/@nestjs/common/constants.js';
import { NotificationsController } from '../backend/src/notifications/notifications.controller';
import {
  EMAIL_CONSENT_STORAGE_KEY,
  syncEmailConsentPreference,
} from '../website/src/lib/auth-consent';

function getPreferencesUpdateRoute(): { path: string; method: string } {
  const controllerPath = Reflect.getMetadata(
    PATH_METADATA,
    NotificationsController,
  ) as string;
  const handler = NotificationsController.prototype.updatePreferences;
  const routePath = Reflect.getMetadata(PATH_METADATA, handler) as string;
  const methodEnum = Reflect.getMetadata(
    METHOD_METADATA,
    handler,
  ) as RequestMethod;

  return {
    path: `/${controllerPath}/${routePath}`,
    method: RequestMethod[methodEnum],
  };
}

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
  };
}

describe('Google OAuth callback email consent sync', () => {
  it('matches NotificationsController.updatePreferences HTTP method and clears lunaria_email_consent on success', async () => {
    const backendRoute = getPreferencesUpdateRoute();
    expect(backendRoute).toEqual({
      path: '/notifications/preferences',
      method: 'PUT',
    });

    const storage = createMemoryStorage({ [EMAIL_CONSENT_STORAGE_KEY]: 'false' });
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const matchesBackend =
        url.endsWith(backendRoute.path) && init?.method === backendRoute.method;
      return new Response(JSON.stringify({ ok: matchesBackend }), {
        status: matchesBackend ? 200 : 404,
      });
    });

    await syncEmailConsentPreference(
      'http://localhost:3001/api',
      storage,
      fetchMock as unknown as typeof fetch,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3001/api/notifications/preferences');
    expect(init?.method).toBe(backendRoute.method);
    expect(init?.credentials).toBe('include');
    expect(init?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(init?.body).toBe(JSON.stringify({ emailEnabled: false }));
    expect(storage.removeItem).toHaveBeenCalledWith(EMAIL_CONSENT_STORAGE_KEY);
    expect(storage.getItem(EMAIL_CONSENT_STORAGE_KEY)).toBeNull();
  });

  it('sends emailEnabled: true when consent is "true" and clears stored consent', async () => {
    const backendRoute = getPreferencesUpdateRoute();
    const storage = createMemoryStorage({ [EMAIL_CONSENT_STORAGE_KEY]: 'true' });
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const ok = init?.method === backendRoute.method;
      return new Response(null, { status: ok ? 200 : 404 });
    });

    await syncEmailConsentPreference(
      'http://localhost:3001/api/',
      storage,
      fetchMock as unknown as typeof fetch,
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://localhost:3001/api/notifications/preferences');
    expect(init?.method).toBe(backendRoute.method);
    expect(init?.body).toBe(JSON.stringify({ emailEnabled: true }));
    expect(storage.removeItem).toHaveBeenCalledWith(EMAIL_CONSENT_STORAGE_KEY);
  });

  it('preserves lunaria_email_consent when the backend returns a non-OK response', async () => {
    const storage = createMemoryStorage({ [EMAIL_CONSENT_STORAGE_KEY]: 'false' });
    const fetchMock = vi.fn(async () => new Response(null, { status: 500 }));

    await syncEmailConsentPreference(
      'http://localhost:3001/api',
      storage,
      fetchMock as unknown as typeof fetch,
    );

    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(storage.getItem(EMAIL_CONSENT_STORAGE_KEY)).toBe('false');
  });

  it('preserves lunaria_email_consent and does not throw on network failure', async () => {
    const storage = createMemoryStorage({ [EMAIL_CONSENT_STORAGE_KEY]: 'false' });
    const fetchMock = vi.fn(async () => {
      throw new Error('network down');
    });

    await expect(
      syncEmailConsentPreference(
        'http://localhost:3001/api',
        storage,
        fetchMock as unknown as typeof fetch,
      ),
    ).resolves.toBeUndefined();

    expect(storage.removeItem).not.toHaveBeenCalled();
    expect(storage.getItem(EMAIL_CONSENT_STORAGE_KEY)).toBe('false');
  });

  it('does not call fetch when lunaria_email_consent is not set', async () => {
    const storage = createMemoryStorage();
    const fetchMock = vi.fn();

    await syncEmailConsentPreference(
      'http://localhost:3001/api',
      storage,
      fetchMock as unknown as typeof fetch,
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(storage.removeItem).not.toHaveBeenCalled();
  });
});
