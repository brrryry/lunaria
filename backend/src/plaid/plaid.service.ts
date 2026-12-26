import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import {
  CreateManualRecurringDto,
  RecurringTransactionsResponse,
  UpsertRecurringOverrideDto,
} from '@lunaria/types';
import {
  PlaidLinkMetadata,
  PlaidLinkService,
} from './plaid-link.service.js';
import { PlaidSyncService } from './plaid-sync.service.js';
import { PlaidWebhookService } from './plaid-webhook.service.js';
import { PlaidRecurringService } from './plaid-recurring.service.js';

@Injectable()
export class PlaidService {
  constructor(
    private readonly linkService: PlaidLinkService,
    private readonly syncService: PlaidSyncService,
    private readonly webhookService: PlaidWebhookService,
    private readonly recurringService: PlaidRecurringService,
  ) {}

  createLinkToken(userId?: string) {
    return this.linkService.createLinkToken(userId);
  }

  createUpdateLinkToken(userId: string, itemId: string) {
    return this.linkService.createUpdateLinkToken(userId, itemId);
  }

  resolveUpdateModeSuccess(userId: string, itemId: string) {
    return this.linkService.resolveUpdateModeSuccess(userId, itemId);
  }

  exchangePublicToken(
    userId: string,
    publicToken: string,
    metadata: PlaidLinkMetadata = {},
  ) {
    return this.linkService.exchangePublicToken(userId, publicToken, metadata);
  }

  checkChurnLimit(
    userId: string,
    metadata: {
      institutionId?: string;
      institutionName?: string;
    },
  ) {
    return this.linkService.checkChurnLimit(userId, metadata);
  }

  checkDuplicateItem(userId: string, metadata: PlaidLinkMetadata) {
    return this.linkService.checkDuplicateItem(userId, metadata);
  }

  syncAccounts(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
    institutionName: string,
  ) {
    return this.syncService.syncAccounts(
      plaidItemRecordId,
      accessToken,
      userId,
      institutionName,
    );
  }

  syncTransactions(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
  ) {
    return this.syncService.syncTransactions(
      plaidItemRecordId,
      accessToken,
      userId,
    );
  }

  async syncAllItems(userId: string) {
    const res = await this.syncService.syncAllItems(userId);
    await this.recurringService.invalidateCache(userId);
    return res;
  }

  /**
   * Periodic background cron job to sync all active Plaid accounts,
   * transactions, and investments on a regular schedule (runs every hour).
   */
  @Cron(CronExpression.EVERY_HOUR)
  handleCronSync() {
    return this.syncService.handleCronSync();
  }

  syncInvestmentHoldings(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
  ) {
    return this.syncService.syncInvestmentHoldings(
      plaidItemRecordId,
      accessToken,
      userId,
    );
  }

  syncInvestmentTransactions(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
  ) {
    return this.syncService.syncInvestmentTransactions(
      plaidItemRecordId,
      accessToken,
      userId,
    );
  }

  getItems(userId: string) {
    return this.linkService.getItems(userId);
  }

  removeItem(id: string, userId: string) {
    return this.linkService.removeItem(id, userId);
  }

  verifyWebhookSignature(
    verificationHeader?: string,
    rawBody: string = '',
  ): Promise<boolean> {
    return this.webhookService.verifyWebhookSignature(
      verificationHeader,
      rawBody,
    );
  }

  handleWebhook(body: any) {
    return this.webhookService.handleWebhook(body);
  }

  dismissRecurringStream(
    userId: string,
    streamId: string,
    merchantName?: string,
  ) {
    return this.recurringService.dismissRecurringStream(
      userId,
      streamId,
      merchantName,
    );
  }

  restoreRecurringStream(userId: string, streamId: string) {
    return this.recurringService.restoreRecurringStream(userId, streamId);
  }

  getRecurringTransactions(
    userId: string,
    options: { forceRefresh?: boolean } = {},
  ): Promise<RecurringTransactionsResponse> {
    return this.recurringService.getRecurringTransactions(userId, options);
  }

  upsertRecurringOverride(userId: string, dto: UpsertRecurringOverrideDto) {
    return this.recurringService.upsertRecurringOverride(userId, dto);
  }

  createManualRecurring(userId: string, dto: CreateManualRecurringDto) {
    return this.recurringService.createManualRecurring(userId, dto);
  }

  deleteManualRecurring(userId: string, streamId: string) {
    return this.recurringService.deleteManualRecurring(userId, streamId);
  }
}
