import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../backend/node_modules/reflect-metadata/Reflect.js';
import { BadRequestException } from '../backend/node_modules/@nestjs/common/index.js';
import webpush from '../backend/node_modules/web-push/src/index.js';
import { PushService } from '../backend/src/notifications/push.service';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SW_PATH = path.resolve(__dirname, '..', 'website', 'public', 'sw.js');

const VALID_P256DH =
  'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QT9t0A43cxIrUkjwm05dA8CdHB';
const VALID_AUTH = 'tBHItDaA95bbd6g';

function createMockDb(storedRows: any[] = []) {
  const inserted: any[] = [];
  const db: any = {
    select: () => ({
      from: () => ({
        where: () => {
          const rows = storedRows;
          return Object.assign(Promise.resolve(rows), {
            limit: () => Promise.resolve([]),
          });
        },
      }),
    }),
    insert: () => ({
      values: (vals: any) => ({
        returning: () => {
          const row = { id: `sub-${inserted.length + 1}`, ...vals };
          inserted.push(row);
          return Promise.resolve([row]);
        },
      }),
    }),
    update: () => ({
      set: (vals: any) => ({
        where: () => ({
          returning: () => Promise.resolve([vals]),
        }),
      }),
    }),
    delete: () => ({
      where: () => Promise.resolve([]),
    }),
  };
  return { db, inserted };
}

function createPushService(storedRows: any[] = []) {
  const { db, inserted } = createMockDb(storedRows);
  const configService = {
    get: (key: string) => {
      if (key === 'VAPID_PUBLIC_KEY') return 'test-public-key';
      if (key === 'VAPID_PRIVATE_KEY') return 'test-private-key';
      if (key === 'VAPID_SUBJECT') return 'mailto:test@lunaria.money';
      return undefined;
    },
  };
  const service = new PushService(db, configService as any);
  return { service, inserted };
}

describe('PushService SSRF protection', () => {
  let setVapidSpy: ReturnType<typeof vi.spyOn>;
  let sendNotificationSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    setVapidSpy = vi.spyOn(webpush, 'setVapidDetails').mockImplementation(() => {});
    sendNotificationSpy = vi
      .spyOn(webpush, 'sendNotification')
      .mockResolvedValue({ statusCode: 201 } as any);
  });

  afterEach(() => {
    setVapidSpy.mockRestore();
    sendNotificationSpy.mockRestore();
  });

  const validEndpoints = [
    'https://fcm.googleapis.com/fcm/send/abc123',
    'https://fcm.googleapis.com:443/fcm/send/abc123',
    'https://android.googleapis.com/gcm/send/abc123',
    'https://updates.push.services.mozilla.com/wpush/v2/abc123',
    'https://autopush.push.services.mozilla.com/wpush/v2/abc123',
    'https://web.push.apple.com/Qabc123',
    'https://wns2-bl2p.notify.windows.com/w/?token=abc123',
  ];

  it.each(validEndpoints)(
    'registerSubscription accepts valid push endpoint %s',
    async (endpoint) => {
      const { service, inserted } = createPushService();
      const result = await service.registerSubscription('user-1', {
        platform: 'web',
        token: endpoint,
        endpoint,
        keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
      });

      expect(result.endpoint).toBe(endpoint);
      expect(inserted).toHaveLength(1);
    },
  );

  it('registerSubscription accepts mixed-case valid hostname', async () => {
    const endpoint = 'https://FCM.GOOGLEAPIS.COM/fcm/send/abc123';
    const { service, inserted } = createPushService();
    const result = await service.registerSubscription('user-1', {
      platform: 'web',
      token: endpoint,
      endpoint,
      keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
    });

    expect(new URL(result.endpoint).href).toBe(new URL(endpoint).href);
    expect(inserted).toHaveLength(1);
  });

  const disallowedEndpoints = [
    'http://fcm.googleapis.com/fcm/send/abc123',
    'https://127.0.0.1/fcm/send/abc123',
    'https://192.168.1.10/hook',
    'https://10.0.0.1/hook',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/hook',
    'https://localhost/hook',
    'https://lunaria-backend:3001/api/health',
    'https://printer.local/hook',
    'https://router.lan/hook',
    'https://fcm.googleapis.com.evil.com/fcm/send/abc123',
    'https://evil-fcm.googleapis.com/fcm/send/abc123',
    'https://fcm.googleapis.com./fcm/send/abc123',
    ' https://fcm.googleapis.com/fcm/send/abc123 ',
    'https://.push.services.mozilla.com/wpush/v2/abc123',
    'https://push.services.mozilla.com/wpush/v2/abc',
    'https://push.apple.com/Qabc',
    'https://notify.windows.com/w/?token=abc',
    'https://fcm.googleapis.com:8443/fcm/send/abc123',
    'https://user:pass@fcm.googleapis.com/fcm/send/abc123',
    'https://user@fcm.googleapis.com/fcm/send/abc123',
    'ftp://fcm.googleapis.com/fcm/send/abc',
    'not-a-url',
  ];

  it.each(disallowedEndpoints)(
    'registerSubscription rejects disallowed endpoint %s with BadRequestException',
    async (endpoint) => {
      const { service, inserted } = createPushService();
      await expect(
        service.registerSubscription('user-1', {
          platform: 'web',
          token: endpoint,
          endpoint,
          keys: { p256dh: VALID_P256DH, auth: VALID_AUTH },
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(inserted).toHaveLength(0);
    },
  );

  it('registerSubscription rejects invalid base64url subscription keys', async () => {
    const { service, inserted } = createPushService();
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';

    await expect(
      service.registerSubscription('user-1', {
        platform: 'web',
        token: endpoint,
        endpoint,
        keys: { p256dh: 'bad key!@#', auth: VALID_AUTH },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.registerSubscription('user-1', {
        platform: 'web',
        token: endpoint,
        endpoint,
        keys: { p256dh: VALID_P256DH, auth: '' },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(inserted).toHaveLength(0);
  });

  it('registerSubscription rejects oversized subscription keys', async () => {
    const { service, inserted } = createPushService();
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';

    await expect(
      service.registerSubscription('user-1', {
        platform: 'web',
        token: endpoint,
        endpoint,
        keys: { p256dh: 'A'.repeat(257), auth: VALID_AUTH },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.registerSubscription('user-1', {
        platform: 'web',
        token: endpoint,
        endpoint,
        keys: { p256dh: VALID_P256DH, auth: 'A'.repeat(129) },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(inserted).toHaveLength(0);
  });

  it('registerSubscription rejects non-string subscription keys', async () => {
    const { service, inserted } = createPushService();
    const endpoint = 'https://fcm.googleapis.com/fcm/send/abc123';

    await expect(
      service.registerSubscription('user-1', {
        platform: 'web',
        token: endpoint,
        endpoint,
        keys: { p256dh: 123 as any, auth: VALID_AUTH },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      service.registerSubscription('user-1', {
        platform: 'web',
        token: endpoint,
        endpoint,
        keys: { p256dh: VALID_P256DH, auth: 123 as any },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(inserted).toHaveLength(0);
  });

  it('sendPushToUser skips stored disallowed endpoints and sends only to allowed ones', async () => {
    const validEndpoint = 'https://fcm.googleapis.com/fcm/send/legit';
    const { service } = createPushService([
      {
        id: 'legacy-ssrf-1',
        userId: 'user-1',
        platform: 'web',
        token: 'https://127.0.0.1/internal',
        endpoint: 'https://127.0.0.1/internal',
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
      {
        id: 'legacy-ssrf-2',
        userId: 'user-1',
        platform: 'web',
        token: 'https://fcm.googleapis.com.evil.com/x',
        endpoint: 'https://fcm.googleapis.com.evil.com/x',
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
      {
        id: 'legacy-ssrf-3',
        userId: 'user-1',
        platform: 'web',
        token: 'http://fcm.googleapis.com/fcm/send/insecure',
        endpoint: 'http://fcm.googleapis.com/fcm/send/insecure',
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
      {
        id: 'valid-sub',
        userId: 'user-1',
        platform: 'web',
        token: validEndpoint,
        endpoint: validEndpoint,
        p256dh: VALID_P256DH,
        auth: VALID_AUTH,
      },
    ]);

    const result = await service.sendPushToUser('user-1', {
      title: 'Test',
      message: 'Hello',
      url: '/budget',
    });

    expect(sendNotificationSpy).toHaveBeenCalledTimes(1);
    expect(sendNotificationSpy.mock.calls[0][0].endpoint).toBe(validEndpoint);
    expect(result).toEqual({ sent: 1, failed: 3, total: 4 });
  });
});

describe('Service Worker notificationclick origin safety', () => {
  const ORIGIN = 'https://app.lunaria.money';

  function loadServiceWorker(clientList: any[]) {
    const handlers = new Map<string, (event: any) => void>();
    const openWindow = vi.fn().mockResolvedValue(undefined);
    const self = {
      location: { origin: ORIGIN },
      addEventListener: (type: string, fn: (event: any) => void) => {
        handlers.set(type, fn);
      },
      registration: {
        showNotification: vi.fn().mockResolvedValue(undefined),
      },
    };
    const clients = {
      matchAll: vi.fn().mockResolvedValue(clientList),
      openWindow,
    };

    const source = fs.readFileSync(SW_PATH, 'utf8');
    vm.runInNewContext(source, { self, clients, URL });

    return {
      openWindow,
      dispatchNotificationClick: async (url?: string) => {
        const handler = handlers.get('notificationclick');
        expect(handler).toBeTypeOf('function');
        const waitPromises: Promise<unknown>[] = [];
        handler!({
          notification: {
            close: vi.fn(),
            data: url === undefined ? {} : { url },
          },
          waitUntil: (p: Promise<unknown>) => {
            waitPromises.push(p);
          },
        });
        await Promise.all(waitPromises);
      },
    };
  }

  it.each([
    ['/budget', `${ORIGIN}/budget`],
    ['/transactions?month=2026-10#row-1', `${ORIGIN}/transactions?month=2026-10#row-1`],
    [`${ORIGIN}/transactions?tab=all`, `${ORIGIN}/transactions?tab=all`],
    [undefined, `${ORIGIN}/`],
    ['https://evil.example/phish', `${ORIGIN}/`],
    ['//evil.example/phish', `${ORIGIN}/`],
    ['https://app.lunaria.money\\@evil.example', `${ORIGIN}/`],
    ['\\\\evil.example/phish', `${ORIGIN}/`],
    ['https://evil.example\\@app.lunaria.money', `${ORIGIN}/`],
    ['javascript:alert(1)', `${ORIGIN}/`],
    ['vbscript:msgbox(1)', `${ORIGIN}/`],
    ['data:text/html,<script>alert(1)</script>', `${ORIGIN}/`],
    ['http://app.lunaria.money/budget', `${ORIGIN}/`],
    ['http://app.lunaria.money:8443/budget', `${ORIGIN}/`],
  ])(
    'navigates existing client safely for url=%s -> %s',
    async (inputUrl, expectedUrl) => {
      const navigate = vi.fn();
      const focus = vi.fn().mockResolvedValue(undefined);
      const { dispatchNotificationClick } = loadServiceWorker([{ navigate, focus }]);

      await dispatchNotificationClick(inputUrl);

      expect(navigate).toHaveBeenCalledWith(expectedUrl);
      expect(focus).toHaveBeenCalledTimes(1);
    },
  );

  it('opens a new window with safe fallback for cross-origin and javascript URLs', async () => {
    const { openWindow, dispatchNotificationClick } = loadServiceWorker([]);

    await dispatchNotificationClick('/budget');
    expect(openWindow).toHaveBeenLastCalledWith(`${ORIGIN}/budget`);

    await dispatchNotificationClick('https://evil.example/phish');
    expect(openWindow).toHaveBeenLastCalledWith(`${ORIGIN}/`);

    await dispatchNotificationClick('javascript:alert(1)');
    expect(openWindow).toHaveBeenLastCalledWith(`${ORIGIN}/`);
  });
});
