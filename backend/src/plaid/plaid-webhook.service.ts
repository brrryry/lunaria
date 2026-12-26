import {
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { LunariaDb, plaidItems } from '@lunaria/db';
import { eq } from 'drizzle-orm';
import * as crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { EncryptionService } from '../common/encryption.service.js';
import { isDevOrTest } from '../common/startup-config.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PlaidClientService } from './plaid-client.service.js';
import { PlaidSyncService } from './plaid-sync.service.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_KEY_CACHE_SIZE = 50;

@Injectable()
export class PlaidWebhookService {
  private readonly logger = new Logger(PlaidWebhookService.name);
  private readonly keyCache = new Map<string, { pem: string; expiresAt: number }>();

  constructor(
    private readonly plaidClient: PlaidClientService,
    private readonly encryption: EncryptionService,
    private readonly notificationsService: NotificationsService,
    private readonly syncService: PlaidSyncService,
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  async verifyWebhookSignature(
    verificationHeader?: string,
    rawBody: string = '',
  ): Promise<boolean> {
    const verificationRequired = !isDevOrTest() || process.env.PLAID_ENV === 'production';

    if (!verificationHeader) {
      if (verificationRequired) {
        this.logger.error('Plaid webhook missing plaid-verification header');
        throw new UnauthorizedException('Missing Plaid verification signature');
      } else {
        this.logger.warn(
          'Skipping Plaid webhook verification (no signature header provided in non-prod)',
        );
        return true;
      }
    }

    try {
      const decoded = jwt.decode(verificationHeader, { complete: true }) as any;
      if (
        !decoded ||
        !decoded.header ||
        decoded.header.alg !== 'ES256' ||
        typeof decoded.header.kid !== 'string' ||
        !UUID_REGEX.test(decoded.header.kid)
      ) {
        throw new UnauthorizedException('Malformed Plaid verification header');
      }

      const kid = decoded.header.kid;
      let pem = '';
      const cached = this.keyCache.get(kid);
      if (cached && cached.expiresAt > Date.now()) {
        pem = cached.pem;
      } else {
        const keyResponse = await this.plaidClient.client.webhookVerificationKeyGet({
          key_id: kid,
        });
        const jwk = keyResponse.data.key;
        const keyObject = crypto.createPublicKey({ key: jwk as any, format: 'jwk' });
        pem = keyObject.export({ type: 'spki', format: 'pem' }) as string;
        if (this.keyCache.has(kid)) {
          this.keyCache.delete(kid);
        } else if (this.keyCache.size >= MAX_KEY_CACHE_SIZE) {
          const oldestKey = this.keyCache.keys().next().value;
          if (oldestKey !== undefined) {
            this.keyCache.delete(oldestKey);
          }
        }
        this.keyCache.set(kid, { pem, expiresAt: Date.now() + 24 * 60 * 60 * 1000 });
      }

      // Verify JWT signature (algorithm ES256, max age 5 minutes)
      const claims = jwt.verify(verificationHeader, pem, {
        algorithms: ['ES256'],
        maxAge: '5m',
      }) as any;

      if (!claims || !claims.request_body_sha256) {
        throw new UnauthorizedException('Plaid verification claims missing request_body_sha256');
      }

      // Hash raw body
      const computedHash = crypto
        .createHash('sha256')
        .update(rawBody)
        .digest('hex');

      const claimsHashBuf = Buffer.from(claims.request_body_sha256, 'hex');
      const computedHashBuf = Buffer.from(computedHash, 'hex');

      if (
        claimsHashBuf.length !== computedHashBuf.length ||
        !crypto.timingSafeEqual(claimsHashBuf, computedHashBuf)
      ) {
        throw new UnauthorizedException('Plaid webhook body hash mismatch');
      }

      return true;
    } catch (err: any) {
      this.logger.error(`Plaid webhook signature verification failed: ${err?.message || err}`);
      if (err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException('Invalid Plaid webhook signature');
    }
  }

  async handleWebhook(body: any) {
    this.logger.log(`Received Plaid webhook: ${body?.webhook_type} - ${body?.webhook_code}`);

    if (!body?.item_id) {
      return { received: true };
    }

    const [item] = await this.db
      .select()
      .from(plaidItems)
      .where(eq(plaidItems.itemId, body.item_id))
      .limit(1);

    if (!item) {
      return { received: true };
    }

    if (body?.webhook_type === 'TRANSACTIONS') {
      // Plaid fires INITIAL_UPDATE, HISTORICAL_UPDATE, DEFAULT_UPDATE, SYNC_UPDATES_AVAILABLE, TRANSACTIONS_REMOVED
      const accessToken = this.encryption.decrypt(item.accessTokenEncrypted);
      await this.syncService.syncAccounts(item.id, accessToken, item.userId, item.institutionName);
      await this.syncService.syncTransactions(item.id, accessToken, item.userId);
      this.logger.log(
        `Auto-synced transactions for item ${item.id} upon receiving ${body.webhook_code}`,
      );
    } else if (
      body?.webhook_type === 'HOLDINGS' ||
      body?.webhook_type === 'INVESTMENTS_TRANSACTIONS'
    ) {
      const accessToken = this.encryption.decrypt(item.accessTokenEncrypted);
      await this.syncService.syncAccounts(item.id, accessToken, item.userId, item.institutionName);
      await this.syncService.syncInvestmentHoldings(item.id, accessToken, item.userId);
      await this.syncService.syncInvestmentTransactions(item.id, accessToken, item.userId);
      this.logger.log(
        `Auto-synced investments for item ${item.id} upon receiving ${body.webhook_type}:${body.webhook_code}`,
      );
    } else if (body?.webhook_type === 'ITEM') {
      const errorCode = body?.error?.error_code;
      if (
        (body?.webhook_code === 'ERROR' && errorCode === 'ITEM_LOGIN_REQUIRED') ||
        body?.webhook_code === 'PENDING_EXPIRATION' ||
        body?.webhook_code === 'PENDING_DISCONNECT'
      ) {
        await this.db
          .update(plaidItems)
          .set({ status: 'disconnected', updatedAt: new Date() })
          .where(eq(plaidItems.id, item.id));
        await this.notificationsService.evaluateLiveAlerts(item.userId);
        this.logger.warn(
          `Marked Plaid item ${item.id} as disconnected upon receiving ITEM:${body.webhook_code}`,
        );
      }
    }

    return { received: true };
  }
}
