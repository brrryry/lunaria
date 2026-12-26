import {
  Inject,
  Injectable,
  Logger,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Products, CountryCode } from 'plaid';
import {
  LunariaDb,
  plaidItems,
  accounts,
  institutionUnlinkHistory,
} from '@lunaria/db';
import { eq, and, or, gte, sql } from 'drizzle-orm';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { EncryptionService } from '../common/encryption.service.js';
import { AuthService } from '../auth/auth.service.js';
import { PlaidClientService } from './plaid-client.service.js';
import { PlaidSyncService } from './plaid-sync.service.js';

export interface PlaidLinkAccountMetadata {
  id?: string;
  name?: string;
  mask?: string;
  type?: string;
  subtype?: string;
}

export interface PlaidLinkMetadata {
  institutionId?: string;
  institutionName?: string;
  accounts?: PlaidLinkAccountMetadata[];
}

@Injectable()
export class PlaidLinkService {
  private readonly logger = new Logger(PlaidLinkService.name);
  private unlinkTableEnsured = false;

  constructor(
    private readonly config: ConfigService,
    private readonly plaidClient: PlaidClientService,
    private readonly encryption: EncryptionService,
    private readonly authService: AuthService,
    private readonly syncService: PlaidSyncService,
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  private async resolveUser(providedUserId?: string) {
    if (providedUserId && providedUserId.length > 20) {
      const user = await this.authService.getUser(providedUserId);
      if (user) return user;
    }
    throw new UnauthorizedException('User not authenticated or not found');
  }

  private async findUserPlaidItem(userId: string, itemId: string) {
    const isUuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        itemId,
      );
    const condition = isUuid
      ? and(
          or(eq(plaidItems.id, itemId), eq(plaidItems.itemId, itemId)),
          eq(plaidItems.userId, userId),
        )
      : and(eq(plaidItems.itemId, itemId), eq(plaidItems.userId, userId));

    const [item] = await this.db.select().from(plaidItems).where(condition);
    if (!item) {
      throw new NotFoundException(`Plaid item ${itemId} not found`);
    }
    return item;
  }

  private async ensureInstitutionUnlinksTable() {
    if (this.unlinkTableEnsured) return;
    try {
      await this.db.execute(sql`
        CREATE TABLE IF NOT EXISTS institution_unlink_history (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          institution_id TEXT NOT NULL,
          institution_name TEXT NOT NULL,
          unlinked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_unlink_user_inst_time ON institution_unlink_history(user_id, institution_id, unlinked_at);
      `);
      this.unlinkTableEnsured = true;
    } catch (err) {
      this.logger.warn(`Could not verify institution_unlink_history table: ${err}`);
    }
  }

  private getPlaidWebhookUrl(): string | undefined {
    const raw = this.config.get<string>('PLAID_WEBHOOK_URL')?.trim();
    if (!raw) return undefined;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return raw;
      }
    } catch {}
    this.logger.warn(
      `Ignoring invalid PLAID_WEBHOOK_URL (must be a valid http or https URL): ${raw}`,
    );
    return undefined;
  }

  async createLinkToken(userId?: string) {
    const user = await this.resolveUser(userId);

    const linkCustomization =
      this.config.get<string>('PLAID_LINK_CUSTOMIZATION_NAME') ||
      process.env.PLAID_LINK_CUSTOMIZATION_NAME;
    const webhookUrl = this.getPlaidWebhookUrl();

    const request: any = {
      user: { client_user_id: user.id },
      client_name: 'Lunaria',
      products: [Products.Transactions],
      optional_products: [Products.Investments],
      country_codes: [CountryCode.Us],
      language: 'en',
      transactions: {
        days_requested: 730, // Request full 2 years (730 days) of historical transactions
      },
      ...(webhookUrl ? { webhook: webhookUrl } : {}),
      ...(linkCustomization ? { link_customization_name: linkCustomization } : {}),
    };

    try {
      const response = await this.plaidClient.client.linkTokenCreate(request);
      return { linkToken: response.data.link_token, userId: user.id };
    } catch (err: any) {
      const plaidError = err?.response?.data;
      if (plaidError) {
        this.logger.error(
          `Plaid linkTokenCreate failed: [${plaidError.error_code}] ${plaidError.error_message}`,
        );
        throw new BadRequestException(
          plaidError.error_message || 'Failed to initialize Plaid Link',
        );
      }
      this.logger.error(`Plaid linkTokenCreate failed: ${err.message || err}`);
      throw err;
    }
  }

  async createUpdateLinkToken(userId: string, itemId: string) {
    const user = await this.resolveUser(userId);
    const item = await this.findUserPlaidItem(user.id, itemId);

    const decryptedToken = this.encryption.decrypt(item.accessTokenEncrypted);

    const linkCustomization =
      this.config.get<string>('PLAID_LINK_CUSTOMIZATION_NAME') ||
      process.env.PLAID_LINK_CUSTOMIZATION_NAME;
    const webhookUrl = this.getPlaidWebhookUrl();

    // In Update Mode, products parameter MUST NOT be passed.
    // access_token is passed to put Link into update mode.
    const request: any = {
      user: { client_user_id: user.id },
      client_name: 'Lunaria',
      country_codes: [CountryCode.Us],
      language: 'en',
      access_token: decryptedToken,
      update: {
        account_selection_enabled: true,
      },
      ...(webhookUrl ? { webhook: webhookUrl } : {}),
      ...(linkCustomization ? { link_customization_name: linkCustomization } : {}),
    };

    try {
      const response = await this.plaidClient.client.linkTokenCreate(request);
      return {
        linkToken: response.data.link_token,
        userId: user.id,
        itemId: item.id,
        institutionName: item.institutionName,
      };
    } catch (err: any) {
      const plaidError = err?.response?.data;
      if (plaidError) {
        this.logger.error(
          `Plaid linkTokenCreate (update mode) failed: [${plaidError.error_code}] ${plaidError.error_message}`,
        );
        throw new BadRequestException(
          plaidError.error_message ||
            'Failed to initialize Plaid Link Update Mode',
        );
      }
      this.logger.error(
        `Plaid linkTokenCreate (update mode) failed: ${err.message || err}`,
      );
      throw err;
    }
  }

  async resolveUpdateModeSuccess(userId: string, itemId: string) {
    const user = await this.resolveUser(userId);
    const item = await this.findUserPlaidItem(user.id, itemId);

    await this.db
      .update(plaidItems)
      .set({
        status: 'active',
        updatedAt: new Date(),
      })
      .where(eq(plaidItems.id, item.id));

    this.logger.log(
      `Plaid Item ${item.itemId} (${item.institutionName}) re-authenticated via Update Mode`,
    );

    // Sync item accounts and transactions in the background
    try {
      const accessToken = this.encryption.decrypt(item.accessTokenEncrypted);
      await this.syncService.syncAllForItem(
        item.id,
        accessToken,
        user.id,
        item.institutionName,
      );
    } catch (syncErr: any) {
      this.logger.warn(
        `Post-update sync notice for item ${item.id}: ${syncErr.message || syncErr}`,
      );
    }

    return {
      success: true,
      itemId: item.id,
      institutionName: item.institutionName,
      status: 'active',
    };
  }

  async exchangePublicToken(
    userId: string,
    publicToken: string,
    metadata: PlaidLinkMetadata = {},
  ) {
    const user = await this.resolveUser(userId);

    // 1. Prevent excessive unlinking/churning (max 3 unlinks in 24 hours per institution)
    await this.checkChurnLimit(user.id, metadata);

    // 2. Prevent duplicate Items before requesting an access token
    await this.checkDuplicateItem(user.id, metadata);

    const exchangeResponse = await this.plaidClient.client.itemPublicTokenExchange({
      public_token: publicToken,
    });

    const accessToken = exchangeResponse.data.access_token;
    const itemId = exchangeResponse.data.item_id;

    // Encrypt accessToken before storing in PostgreSQL
    const encryptedToken = this.encryption.encrypt(accessToken);

    const [savedItem] = await this.db
      .insert(plaidItems)
      .values({
        userId: user.id,
        itemId,
        accessTokenEncrypted: encryptedToken,
        institutionId: metadata.institutionId || 'unknown',
        institutionName: metadata.institutionName || 'Financial Institution',
      })
      .returning();

    // Fetch and sync accounts, transactions, holdings, and investment transactions immediately
    await this.syncService.syncAllForItem(
      savedItem.id,
      accessToken,
      user.id,
      metadata.institutionName || 'Bank',
    );

    return { itemId: savedItem.id, userId: user.id, success: true };
  }

  /**
   * Enforces 24-hour institution churn rate limiting.
   * If a user removes and re-adds the same institution 3 times within 24 hours,
   * block token exchange to prevent excessive Plaid billing / Denial of Wallet.
   */
  async checkChurnLimit(
    userId: string,
    metadata: {
      institutionId?: string;
      institutionName?: string;
    },
  ) {
    const incomingInstId = (metadata.institutionId || '').trim().toLowerCase();
    const incomingInstName = (metadata.institutionName || '').trim().toLowerCase();

    if (!incomingInstId && !incomingInstName) {
      return;
    }

    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    let recentUnlinks: Array<{ institutionId: string; institutionName: string }> = [];
    try {
      await this.ensureInstitutionUnlinksTable();
      recentUnlinks = await this.db
        .select()
        .from(institutionUnlinkHistory)
        .where(
          and(
            eq(institutionUnlinkHistory.userId, userId),
            gte(institutionUnlinkHistory.unlinkedAt, twentyFourHoursAgo),
          ),
        );
    } catch (err) {
      this.logger.warn(`Failed to query institution_unlink_history for churn check: ${err}`);
    }

    const matchingUnlinks = recentUnlinks.filter((u) => {
      const uId = (u.institutionId || '').trim().toLowerCase();
      const uName = (u.institutionName || '').trim().toLowerCase();
      const idMatch = Boolean(
        incomingInstId &&
          uId &&
          incomingInstId !== 'unknown' &&
          incomingInstId !== 'bank' &&
          incomingInstId === uId,
      );
      const nameMatch = Boolean(
        incomingInstName &&
          uName &&
          (incomingInstName === uName ||
            incomingInstName.includes(uName) ||
            uName.includes(incomingInstName)),
      );
      return idMatch || nameMatch;
    });

    if (matchingUnlinks.length >= 3) {
      this.logger.warn(
        `Blocked churn attempt for institution "${metadata.institutionName}" (${metadata.institutionId}) by user ${userId}. Unlinked ${matchingUnlinks.length} times in past 24h.`,
      );
      throw new ForbiddenException({
        code: 'INSTITUTION_CHURN_LIMIT_EXCEEDED',
        message: `You have removed and re-added ${metadata.institutionName || 'this bank'} 3 times in the last 24 hours. To protect against excessive connection charges, re-connecting this bank is temporarily paused. Please wait 24 hours before trying again.`,
        institutionName: metadata.institutionName,
        unlinkCount: matchingUnlinks.length,
        retryAfterHours: 24,
      });
    }
  }

  /**
   * Official Plaid duplicate Item prevention strategy.
   * Examines and compares incoming Plaid Link onSuccess callback metadata
   * to the user's existing Items and accounts prior to exchanging the public token.
   * If a duplicate is detected, throws ConflictException and prevents token exchange.
   */
  async checkDuplicateItem(userId: string, metadata: PlaidLinkMetadata) {
    // 1. Fetch user's existing active items
    const existingItems = await this.db
      .select()
      .from(plaidItems)
      .where(
        and(
          eq(plaidItems.userId, userId),
          eq(plaidItems.status, 'active'),
        ),
      );

    if (!existingItems || existingItems.length === 0) {
      return;
    }

    // 2. Fetch all existing accounts for this user
    const userAccounts = await this.db
      .select()
      .from(accounts)
      .where(eq(accounts.userId, userId));

    const incomingAccounts = metadata.accounts || [];
    const incomingInstId = (metadata.institutionId || '').trim().toLowerCase();
    const incomingInstName = (metadata.institutionName || '').trim().toLowerCase();

    // Map active items by ID
    const itemMap = new Map(existingItems.map((item) => [item.id, item]));

    const duplicateMatches: Array<{
      incomingName: string;
      matchedAccountName: string;
      institutionName: string;
      mask?: string;
    }> = [];

    for (const inAcc of incomingAccounts) {
      const inId = inAcc.id;
      const inName = (inAcc.name || '').trim().toLowerCase();
      const inMask = (inAcc.mask || '').trim();

      for (const exAcc of userAccounts) {
        const item = itemMap.get(exAcc.plaidItemId);
        if (!item) continue;

        const exInstId = (item.institutionId || '').trim().toLowerCase();
        const exInstName = (item.institutionName || exAcc.institutionName || '').trim().toLowerCase();

        const isSameInstitution =
          Boolean(incomingInstId && exInstId && incomingInstId !== 'unknown' && incomingInstId === exInstId) ||
          Boolean(incomingInstName && exInstName && incomingInstName === exInstName);

        // Match condition 1: Exact plaidAccountId match
        const isExactPlaidId = Boolean(inId && exAcc.plaidAccountId && inId === exAcc.plaidAccountId);

        // Match condition 2: Same institution + same mask + matching name
        const exMask = (exAcc.mask || '').trim();
        const exName = (exAcc.name || '').trim().toLowerCase();
        const isSameMaskAndName =
          isSameInstitution &&
          Boolean(inMask && exMask && inMask === exMask) &&
          Boolean(inName && exName && (inName === exName || inName.includes(exName) || exName.includes(inName)));

        // Match condition 3: Same institution + same mask + matching subtype/type if name has slight variation
        const isSameMaskAndType =
          isSameInstitution &&
          Boolean(inMask && exMask && inMask === exMask) &&
          Boolean(
            inAcc.type &&
              exAcc.type &&
              inAcc.type === exAcc.type &&
              inAcc.subtype &&
              exAcc.subtype &&
              inAcc.subtype === exAcc.subtype,
          );

        if (isExactPlaidId || isSameMaskAndName || isSameMaskAndType) {
          duplicateMatches.push({
            incomingName: inAcc.name || 'Account',
            matchedAccountName: exAcc.name,
            institutionName: item.institutionName || metadata.institutionName || 'Financial Institution',
            mask: inMask || exMask || undefined,
          });
          break; // move to next incoming account
        }
      }
    }

    // Fallback check: if link provided no individual accounts, check for identical institution_id
    if (incomingAccounts.length === 0 && incomingInstId && incomingInstId !== 'unknown' && incomingInstId !== 'bank') {
      const matchingItem = existingItems.find(
        (item) => (item.institutionId || '').trim().toLowerCase() === incomingInstId,
      );
      if (matchingItem) {
        duplicateMatches.push({
          incomingName: matchingItem.institutionName,
          matchedAccountName: matchingItem.institutionName,
          institutionName: matchingItem.institutionName,
        });
      }
    }

    if (duplicateMatches.length > 0) {
      const instName = duplicateMatches[0].institutionName;
      const accountNames = duplicateMatches
        .map((d) => (d.mask ? `${d.matchedAccountName} (••• ${d.mask})` : d.matchedAccountName))
        .join(', ');

      this.logger.warn(
        `Duplicate Plaid Item detected for user ${userId} at institution "${instName}": [${accountNames}]. Aborting token exchange.`,
      );

      throw new ConflictException({
        code: 'DUPLICATE_ITEM',
        message: `You have already linked this ${instName} account: ${accountNames}.`,
        institutionName: instName,
        duplicateAccounts: duplicateMatches,
      });
    }
  }

  async getItems(userId: string) {
    return this.db
      .select({
        id: plaidItems.id,
        userId: plaidItems.userId,
        itemId: plaidItems.itemId,
        institutionId: plaidItems.institutionId,
        institutionName: plaidItems.institutionName,
        status: plaidItems.status,
        createdAt: plaidItems.createdAt,
        updatedAt: plaidItems.updatedAt,
      })
      .from(plaidItems)
      .where(eq(plaidItems.userId, userId));
  }

  async removeItem(id: string, userId: string) {
    const [item] = await this.db
      .select()
      .from(plaidItems)
      .where(and(eq(plaidItems.id, id), eq(plaidItems.userId, userId)));

    if (!item) {
      return { success: false, message: 'Plaid item not found' };
    }

    // Record unlink in institutionUnlinkHistory before deletion to enforce churn limits
    try {
      if (item.institutionId || item.institutionName) {
        await this.ensureInstitutionUnlinksTable();
        await this.db.insert(institutionUnlinkHistory).values({
          userId,
          institutionId: item.institutionId || 'unknown',
          institutionName: item.institutionName || 'Financial Institution',
          unlinkedAt: new Date(),
        });
      }
    } catch (auditErr: any) {
      this.logger.warn(
        `Could not record institution unlink history: ${auditErr.message || auditErr}`,
      );
    }

    // Attempt to remove item from Plaid API (skip for Plaid-free local seed fixtures)
    if (item.status !== 'local_seed') {
      try {
        const accessToken = this.encryption.decrypt(item.accessTokenEncrypted);
        await this.plaidClient.client.itemRemove({ access_token: accessToken });
        this.logger.log(`Successfully removed item from Plaid API: ${item.itemId}`);
      } catch (err: any) {
        const plaidError = err?.response?.data;
        if (plaidError) {
          this.logger.warn(
            `Plaid API item/remove note: [${plaidError.error_code || plaidError.error_type}] ${plaidError.error_message || err.message}`,
          );
        } else {
          this.logger.warn(`Could not remove item from Plaid API: ${err.message || err}`);
        }
      }
    }

    // Delete from PostgreSQL (cascades to accounts, transactions, holdings)
    await this.db
      .delete(plaidItems)
      .where(and(eq(plaidItems.id, id), eq(plaidItems.userId, userId)));

    return { success: true, removedItemId: id };
  }
}
