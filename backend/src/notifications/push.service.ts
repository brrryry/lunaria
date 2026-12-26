import { Injectable, Inject, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import webpush from 'web-push';
import { eq, and } from 'drizzle-orm';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { LunariaDb, pushSubscriptions } from '@lunaria/db';

const ALLOWED_PUSH_EXACT_HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
]);

const ALLOWED_PUSH_SUFFIXES = [
  '.push.services.mozilla.com',
  '.push.apple.com',
  '.notify.windows.com',
];

const SUBDOMAIN_LABEL_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/;
const BASE64URL_RE = /^[A-Za-z0-9_-]+={0,2}$/;

export function isAllowedPushEndpoint(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl !== rawUrl.trim()) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }

  if (parsed.username !== '' || parsed.password !== '') {
    return false;
  }

  if (parsed.port !== '' && parsed.port !== '443') {
    return false;
  }

  const hostname = parsed.hostname.toLowerCase();
  if (ALLOWED_PUSH_EXACT_HOSTS.has(hostname)) {
    return true;
  }

  for (const suffix of ALLOWED_PUSH_SUFFIXES) {
    if (hostname.endsWith(suffix)) {
      const prefix = hostname.slice(0, -suffix.length);
      return SUBDOMAIN_LABEL_RE.test(prefix);
    }
  }

  return false;
}

export function validatePushSubscription(dto: PushSubscriptionDto): {
  token: string;
  endpoint: string | null;
  p256dh: string | null;
  auth: string | null;
} {
  if (!dto || (!dto.token && !dto.endpoint)) {
    throw new BadRequestException('Push token or endpoint is required');
  }

  const token = dto.token || dto.endpoint!;
  const endpoint = dto.endpoint || (dto.platform === 'web' ? token : null);

  if (dto.platform === 'web' && !endpoint) {
    throw new BadRequestException('Web push endpoint is required');
  }

  if (endpoint && !isAllowedPushEndpoint(endpoint)) {
    throw new BadRequestException('Invalid or disallowed push endpoint URL');
  }

  const p256dh = dto.keys?.p256dh;
  if (p256dh !== undefined && p256dh !== null) {
    if (
      typeof p256dh !== 'string' ||
      p256dh.length === 0 ||
      p256dh.length > 256 ||
      !BASE64URL_RE.test(p256dh)
    ) {
      throw new BadRequestException('Invalid push subscription p256dh key');
    }
  }

  const auth = dto.keys?.auth;
  if (auth !== undefined && auth !== null) {
    if (
      typeof auth !== 'string' ||
      auth.length === 0 ||
      auth.length > 128 ||
      !BASE64URL_RE.test(auth)
    ) {
      throw new BadRequestException('Invalid push subscription auth key');
    }
  }

  return {
    token,
    endpoint,
    p256dh: p256dh ?? null,
    auth: auth ?? null,
  };
}

export interface PushSubscriptionDto {
  platform: 'web';
  token: string;
  endpoint?: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
  userAgent?: string;
}

export interface SendPushPayload {
  title: string;
  message: string;
  url?: string;
  metadata?: Record<string, any>;
}

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private vapidPublicKey: string | null = null;
  private isVapidConfigured = false;

  constructor(
    @Inject(DATABASE_TOKEN) private readonly db: LunariaDb,
    private readonly configService: ConfigService,
  ) {
    const vapidPublic = this.configService.get<string>('VAPID_PUBLIC_KEY');
    const vapidPrivate = this.configService.get<string>('VAPID_PRIVATE_KEY');
    const vapidSubject =
      this.configService.get<string>('VAPID_SUBJECT') ||
      'mailto:support@lunaria.money';

    if (vapidPublic && vapidPrivate) {
      try {
        webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
        this.vapidPublicKey = vapidPublic;
        this.isVapidConfigured = true;
        this.logger.log('Web Push (VAPID) service initialized successfully.');
      } catch (err) {
        this.logger.error('Failed to configure VAPID details for Web Push:', err);
      }
    } else {
      this.logger.warn('VAPID keys not provided. Web Push will run in mock mode.');
    }
  }

  getVapidPublicKey(): { publicKey: string | null } {
    return { publicKey: this.vapidPublicKey };
  }

  async registerSubscription(userId: string, dto: PushSubscriptionDto) {
    const { token, endpoint, p256dh, auth } = validatePushSubscription(dto);

    const [existing] = await this.db
      .select()
      .from(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.userId, userId),
          eq(pushSubscriptions.token, token),
        ),
      )
      .limit(1);

    if (existing) {
      const [updated] = await this.db
        .update(pushSubscriptions)
        .set({
          endpoint,
          p256dh,
          auth,
          userAgent: dto.userAgent || existing.userAgent,
          updatedAt: new Date(),
        })
        .where(eq(pushSubscriptions.id, existing.id))
        .returning();

      this.logger.log(`Updated push subscription for user ${userId} (${dto.platform})`);
      return updated;
    }

    const [created] = await this.db
      .insert(pushSubscriptions)
      .values({
        userId,
        platform: dto.platform,
        token,
        endpoint,
        p256dh,
        auth,
        userAgent: dto.userAgent || null,
      })
      .returning();

    this.logger.log(`Registered new push subscription for user ${userId} (${dto.platform})`);
    return created;
  }

  async unregisterSubscription(userId: string, token: string) {
    await this.db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.userId, userId),
          eq(pushSubscriptions.token, token),
        ),
      );

    this.logger.log(`Unregistered push subscription for user ${userId}`);
    return { success: true };
  }

  async getSubscriptionsForUser(userId: string) {
    return this.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
  }

  async sendPushToUser(userId: string, payload: SendPushPayload) {
    const subscriptions = await this.getSubscriptionsForUser(userId);
    if (!subscriptions.length) {
      this.logger.debug(`No active push subscriptions found for user ${userId}`);
      return { sent: 0, failed: 0, total: 0 };
    }

    const webSubs = subscriptions.filter((s) => s.platform === 'web' && s.endpoint);

    let sent = 0;
    let failed = 0;

    // Dispatch Web Push (Browser)
    if (webSubs.length > 0 && this.isVapidConfigured) {
      const pushContent = JSON.stringify({
        title: payload.title,
        body: payload.message,
        icon: '/favicon.ico',
        badge: '/favicon.ico',
        url: payload.url || '/',
        data: payload.metadata || {},
        tag: `lunaria-${Date.now()}`,
      });

      await Promise.all(
        webSubs.map(async (sub) => {
          if (!isAllowedPushEndpoint(sub.endpoint!)) {
            failed++;
            this.logger.warn(
              `Skipping push subscription ${sub.id}: disallowed endpoint`,
            );
            return;
          }
          try {
            await webpush.sendNotification(
              {
                endpoint: sub.endpoint!,
                keys: {
                  p256dh: sub.p256dh || '',
                  auth: sub.auth || '',
                },
              },
              pushContent,
            );
            sent++;
            this.logger.log(`[Web Push Sent] To user ${userId} via ${(sub.endpoint || '').slice(0, 40)}...`);
          } catch (err: any) {
            failed++;
            this.logger.warn(`Web Push failed for subscription ${sub.id}: ${err.message}`);
            // If subscription expired or unsubscribed, prune from database
            if (err.statusCode === 410 || err.statusCode === 404) {
              await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
              this.logger.log(`Pruned expired Web Push subscription ${sub.id}`);
            }
          }
        }),
      );
    }

    return { sent, failed, total: subscriptions.length };
  }
}
