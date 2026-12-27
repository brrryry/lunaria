import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  LunariaDb,
  plaidItems,
  accounts,
  transactions,
  securityHoldings,
  categoryRules,
  investmentTransactions,
  categories,
  userCategoryExclusions,
} from '@lunaria/db';
import { eq, and, or, isNull, inArray, sql } from 'drizzle-orm';
import { normalizePlaidCategory } from '@lunaria/types';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { loadUserPreferences } from '../common/user-preferences.util.js';
import { EncryptionService } from '../common/encryption.service.js';
import { StocksService } from '../stocks/stocks.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { reconcilePendingTransactionsInDb } from '../transactions/transactions.service.js';
import { PlaidClientService } from './plaid-client.service.js';

@Injectable()
export class PlaidSyncService {
  private readonly logger = new Logger(PlaidSyncService.name);

  constructor(
    private readonly plaidClient: PlaidClientService,
    private readonly encryption: EncryptionService,
    private readonly stocksService: StocksService,
    private readonly notificationsService: NotificationsService,
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  async syncAllForItem(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
    institutionName: string,
  ) {
    await this.syncAccounts(plaidItemRecordId, accessToken, userId, institutionName);
    await this.syncTransactions(plaidItemRecordId, accessToken, userId);
    await this.syncInvestmentHoldings(plaidItemRecordId, accessToken, userId);
    await this.syncInvestmentTransactions(plaidItemRecordId, accessToken, userId);
  }

  async syncAccounts(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
    institutionName: string,
  ) {
    try {
      const response = await this.plaidClient.client.accountsGet({
        access_token: accessToken,
      });

      for (const acc of response.data.accounts) {
        const creditLimit =
          acc.balances.limit ??
          (acc.type === 'credit' && acc.balances.available != null && acc.balances.current != null
            ? acc.balances.available + acc.balances.current
            : null);

        await this.db
          .insert(accounts)
          .values({
            userId,
            plaidItemId: plaidItemRecordId,
            plaidAccountId: acc.account_id,
            name: acc.name,
            officialName: acc.official_name || null,
            mask: acc.mask || null,
            type: acc.type,
            subtype: acc.subtype || null,
            currentBalance: acc.balances.current || 0,
            availableBalance: acc.balances.available || null,
            creditLimit: creditLimit ?? null,
            isoCurrencyCode: acc.balances.iso_currency_code || 'USD',
            institutionName,
          })
          .onConflictDoUpdate({
            target: accounts.plaidAccountId,
            set: {
              currentBalance: acc.balances.current || 0,
              availableBalance: acc.balances.available || null,
              ...(creditLimit != null ? { creditLimit } : {}),
              lastSyncedAt: new Date(),
            },
          });
      }

      // Update today's portfolio snapshot if user has active investment accounts
      const userInvestAccounts = await this.db
        .select()
        .from(accounts)
        .where(
          and(
            eq(accounts.userId, userId),
            eq(accounts.type, 'investment'),
            eq(accounts.isHidden, false),
          ),
        );

      const today = new Date().toISOString().split('T')[0];
      for (const invAcc of userInvestAccounts) {
        const balance = Number(invAcc.currentBalance) || 0;
        await this.stocksService.recordDailySnapshot(
          userId,
          invAcc.id,
          balance,
          today,
        );
        // Retroactively populate complete historical snapshots for newly linked account
        await this.stocksService.backfillHistoricalSnapshots(
          userId,
          invAcc.id,
          balance,
          730,
        );
      }
    } catch (err: any) {
      const errorCode = err?.response?.data?.error_code;
      if (errorCode === 'ITEM_LOGIN_REQUIRED') {
        await this.db
          .update(plaidItems)
          .set({ status: 'disconnected', updatedAt: new Date() })
          .where(eq(plaidItems.id, plaidItemRecordId));
        await this.notificationsService.evaluateLiveAlerts(userId);
      }
      this.logger.error('Error syncing accounts from Plaid:', err);
    }
  }

  async syncTransactions(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
  ) {
    try {
      // Get stored cursor for this item
      const [itemRecord] = await this.db
        .select({ cursor: plaidItems.cursor })
        .from(plaidItems)
        .where(eq(plaidItems.id, plaidItemRecordId))
        .limit(1);

      let cursor = itemRecord?.cursor || undefined;
      const isInitialSync = !cursor;
      let hasMore = true;
      let totalAdded = 0;

      // Get account map
      const userAccounts = await this.db
        .select()
        .from(accounts)
        .where(eq(accounts.userId, userId));

      const accountMap = new Map(userAccounts.map((a) => [a.plaidAccountId, a.id]));

      // Pre-fetch active categorization rules for user merchant memory
      const userRules = await this.db
        .select()
        .from(categoryRules)
        .where(eq(categoryRules.userId, userId));

      // Pre-fetch excluded category names for this user
      const userExclusions = await this.db
        .select({ name: categories.name })
        .from(userCategoryExclusions)
        .innerJoin(categories, eq(userCategoryExclusions.categoryId, categories.id))
        .where(eq(userCategoryExclusions.userId, userId));

      const excludedNames = new Set(userExclusions.map((e) => e.name.toLowerCase()));

      // Pre-fetch active categories (system defaults + user custom categories, excluding hidden defaults)
      const allAvailableCategories = await this.db
        .select({ name: categories.name })
        .from(categories)
        .where(or(isNull(categories.userId), eq(categories.userId, userId)));
      const activeCategoryNames = allAvailableCategories
        .map((c) => c.name)
        .filter((name) => !excludedNames.has(name.toLowerCase()));

      const resolveCategory = (tx: {
        name: string;
        merchant_name?: string | null;
        amount?: number;
        category?: string[] | null;
        personal_finance_category?: {
          primary?: string | null;
          detailed?: string | null;
        } | null;
      }) => {
        const merchantLower = tx.merchant_name?.trim().toLowerCase();
        const nameLower = tx.name?.trim().toLowerCase();

        // 1. Exact match on merchantName
        if (merchantLower) {
          const match = userRules.find(
            (r) => r.merchantName && r.merchantName.trim().toLowerCase() === merchantLower,
          );
          if (match) {
            return { category: match.category, subCategory: match.subCategory, matched: true };
          }
        }

        // 2. Exact match on transactionName
        if (nameLower) {
          const match = userRules.find(
            (r) => r.transactionName && r.transactionName.trim().toLowerCase() === nameLower,
          );
          if (match) {
            return { category: match.category, subCategory: match.subCategory, matched: true };
          }
        }

        // 3. Substring match: if rule merchantName is inside tx.name (e.g. "STARBUCKS #123" contains "Starbucks")
        if (nameLower) {
          const match = userRules.find(
            (r) =>
              r.merchantName &&
              r.merchantName.trim().length >= 3 &&
              nameLower.includes(r.merchantName.trim().toLowerCase()),
          );
          if (match) {
            return { category: match.category, subCategory: match.subCategory, matched: true };
          }
        }

        // 4. Normalize Plaid category (legacy category[] + personal_finance_category) into Lunaria's canonical categories
        const rawPlaidCategory =
          tx.category && tx.category.length > 0 ? tx.category[0] : null;
        const rawSubCategory =
          tx.personal_finance_category?.detailed ||
          (tx.category && tx.category.length > 1 ? tx.category[1] : null);

        const mappedCategory = normalizePlaidCategory({
          category: rawPlaidCategory,
          subCategory: rawSubCategory,
          name: tx.name,
          merchantName: tx.merchant_name,
          amount: tx.amount,
          personalFinanceCategory: tx.personal_finance_category,
          activeCategories: activeCategoryNames,
        });

        if (excludedNames.has(mappedCategory.toLowerCase())) {
          return {
            category: 'Uncategorized',
            subCategory: rawSubCategory,
            matched: false,
          };
        }

        return {
          category: mappedCategory,
          subCategory: rawSubCategory,
          matched: false,
        };
      };

      while (hasMore) {
        const response = await this.plaidClient.client.transactionsSync({
          access_token: accessToken,
          cursor,
        });

        const { added, modified, removed, next_cursor, has_more } = response.data;
        const allTx = [...added, ...modified];
        hasMore = has_more;
        cursor = next_cursor;

        // Remove any deleted or superseded pending transactions reported by Plaid
        const removedIds = (removed || [])
          .map((r) => r.transaction_id)
          .filter((id): id is string => Boolean(id));

        const pendingIdsToRemove = allTx
          .map((tx: any) => tx.pending_transaction_id)
          .filter((id): id is string => Boolean(id));

        const idsToDelete = Array.from(new Set([...removedIds, ...pendingIdsToRemove]));
        if (idsToDelete.length > 0) {
          await this.db
            .delete(transactions)
            .where(
              and(
                eq(transactions.userId, userId),
                inArray(transactions.plaidTransactionId, idsToDelete),
              ),
            );
        }

        // Filter out any superseded pending transactions from allTx before inserting
        const supersededIdSet = new Set(pendingIdsToRemove);
        const txToProcess = allTx.filter((tx) => !supersededIdSet.has(tx.transaction_id));

        // Process transactions in concurrent batches for high-throughput insertion
        const BATCH_SIZE = 25;
        for (let i = 0; i < txToProcess.length; i += BATCH_SIZE) {
          const batch = txToProcess.slice(i, i + BATCH_SIZE);
          await Promise.all(
            batch.map(async (tx) => {
              const accountDbId = accountMap.get(tx.account_id);
              if (!accountDbId) return;

              const resolved = resolveCategory(tx);

              await this.db
                .insert(transactions)
                .values({
                  userId,
                  accountId: accountDbId,
                  plaidTransactionId: tx.transaction_id,
                  amount: tx.amount,
                  isoCurrencyCode: tx.iso_currency_code || 'USD',
                  date: tx.date,
                  datetime: tx.datetime ? new Date(tx.datetime) : null,
                  name: tx.name,
                  merchantName: tx.merchant_name || null,
                  category: resolved.category,
                  subCategory: resolved.subCategory,
                  pending: tx.pending || false,
                  logoUrl: tx.logo_url || null,
                })
                .onConflictDoUpdate({
                  target: transactions.plaidTransactionId,
                  set: {
                    amount: tx.amount,
                    pending: tx.pending || false,
                    ...(resolved.matched
                      ? { category: resolved.category, subCategory: resolved.subCategory }
                      : {}),
                    updatedAt: new Date(),
                  },
                });
            }),
          );
        }

        // Live notification alerts: strictly for newly added CURRENT transactions during incremental sync.
        // Never alert on historical backfill / initial sync.
        if (!isInitialSync && added && added.length > 0) {
          for (const tx of added) {
            try {
              await this.notificationsService.handleNewTransaction(userId, {
                plaidTransactionId: tx.transaction_id,
                pendingTransactionId: (tx as any).pending_transaction_id,
                amount: tx.amount,
                name: tx.name,
                merchantName: tx.merchant_name,
                date: tx.date,
              });
            } catch (alertErr) {
              this.logger.error('Failed processing notification for current transaction:', alertErr);
            }
          }

          // Evaluate budget exceeded alerts with monthly deduplication anti-spam guard
          try {
            await this.notificationsService.checkBudgetExceededAlerts(userId);
          } catch (budgetAlertErr) {
            this.logger.error('Failed evaluating budget alerts:', budgetAlertErr);
          }
        }

        totalAdded += allTx.length;
      }

      // Reconcile and prune any lingering/duplicate pending transactions
      try {
        await reconcilePendingTransactionsInDb(this.db, userId);
      } catch (recErr: any) {
        this.logger.warn(`Post-sync duplicate reconciliation notice: ${recErr?.message || recErr}`);
      }

      // Update cursor
      await this.db
        .update(plaidItems)
        .set({ cursor, updatedAt: new Date() })
        .where(eq(plaidItems.id, plaidItemRecordId));

      this.logger.log(`Synced ${totalAdded} transactions for item ${plaidItemRecordId}`);
    } catch (err: any) {
      const errorCode = err?.response?.data?.error_code;
      if (errorCode === 'ITEM_LOGIN_REQUIRED') {
        await this.db
          .update(plaidItems)
          .set({ status: 'disconnected', updatedAt: new Date() })
          .where(eq(plaidItems.id, plaidItemRecordId));
        await this.notificationsService.evaluateLiveAlerts(userId);
      }
      this.logger.error(`Error syncing transactions from Plaid: ${err?.message || err}`);
    }
  }

  async syncAllItems(userId: string) {
    const items = await this.db
      .select()
      .from(plaidItems)
      .where(eq(plaidItems.userId, userId));
    const syncableItems = items.filter((item) => item.status !== 'local_seed');
    await Promise.all(
      syncableItems.map(async (item) => {
        try {
          const accessToken = this.encryption.decrypt(item.accessTokenEncrypted);
          await this.syncAllForItem(item.id, accessToken, userId, item.institutionName);
        } catch (err: any) {
          this.logger.warn(`Could not sync item ${item.id}: ${err?.message || err}`);
        }
      }),
    );
    return { success: true, count: syncableItems.length };
  }

  /**
   * Executes the scheduled hourly sync for all active Plaid items.
   * Triggered by PlaidService's @Cron(CronExpression.EVERY_HOUR) facade handler.
   */
  async handleCronSync() {
    this.logger.log('Starting scheduled cron sync for all active Plaid items...');
    try {
      const activeItems = await this.db
        .select()
        .from(plaidItems)
        .where(eq(plaidItems.status, 'active'));

      if (activeItems.length === 0) {
        this.logger.log('Scheduled cron sync: no active Plaid items found.');
        return;
      }

      this.logger.log(
        `Scheduled cron sync: syncing ${activeItems.length} active Plaid item(s)...`,
      );

      for (const item of activeItems) {
        try {
          const prefs = await loadUserPreferences(this.db, item.userId);
          const intervalHours = Number(prefs.plaidSyncIntervalHours ?? 1);
          if (intervalHours === 0) {
            this.logger.debug(`Cron sync skipped for user ${item.userId} (manual sync mode).`);
            continue;
          }
          if (intervalHours > 1 && item.updatedAt) {
            const elapsedMs = Date.now() - new Date(item.updatedAt).getTime();
            if (elapsedMs < intervalHours * 60 * 60 * 1000) {
              continue;
            }
          }

          const accessToken = this.encryption.decrypt(item.accessTokenEncrypted);
          await this.syncAllForItem(item.id, accessToken, item.userId, item.institutionName);
          await reconcilePendingTransactionsInDb(this.db, item.userId);
          await this.db
            .update(plaidItems)
            .set({ updatedAt: new Date() })
            .where(eq(plaidItems.id, item.id));
          this.logger.log(
            `Cron synced item ${item.id} (${item.institutionName || 'Financial Institution'}) for user ${item.userId}`,
          );
        } catch (err: any) {
          this.logger.warn(`Cron sync failed for item ${item.id}: ${err?.message || err}`);
        }
      }

      this.logger.log('Completed scheduled cron sync for all active Plaid items.');
    } catch (err: any) {
      this.logger.error(`Error in handleCronSync: ${err?.message || err}`);
    }
  }

  async syncInvestmentHoldings(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
  ) {
    try {
      const response = await this.plaidClient.client.investmentsHoldingsGet({
        access_token: accessToken,
      });

      const { holdings, securities } = response.data;
      if (!holdings || holdings.length === 0) {
        return;
      }

      // Map security details by security_id
      const secMap = new Map(securities.map((s) => [s.security_id, s]));

      // Map Plaid accountId to database account UUID
      const userAccounts = await this.db
        .select()
        .from(accounts)
        .where(eq(accounts.userId, userId));

      const accountMap = new Map(userAccounts.map((a) => [a.plaidAccountId, a.id]));

      // Clear existing holdings for the accounts belonging to this synced item
      const itemAccountDbIds = userAccounts
        .filter((a) => a.plaidItemId === plaidItemRecordId)
        .map((a) => a.id);

      const now = new Date();
      const holdingRowMap = new Map<string, typeof securityHoldings.$inferInsert>();
      for (const h of holdings) {
        const accountDbId = accountMap.get(h.account_id);
        if (!accountDbId) continue;

        const sec = secMap.get(h.security_id);
        const tickerSymbol =
          sec?.ticker_symbol ||
          (sec?.name ? sec.name.substring(0, 10).toUpperCase() : 'CASH');
        const name = sec?.name || tickerSymbol;
        const quantity = Number(h.quantity) || 0;
        const costBasis = h.cost_basis != null ? Number(h.cost_basis) : null;
        const institutionPrice =
          Number(h.institution_price) || Number(sec?.close_price) || 0;
        const institutionValue =
          Number(h.institution_value) || quantity * institutionPrice;

        holdingRowMap.set(`${accountDbId}:${h.security_id}`, {
          userId,
          accountId: accountDbId,
          securityId: h.security_id,
          tickerSymbol,
          name,
          quantity,
          costBasis,
          institutionPrice,
          institutionValue,
          currency: h.iso_currency_code || 'USD',
          lastUpdated: now,
        });
      }
      const holdingRows = Array.from(holdingRowMap.values());

      await this.db.transaction(async (tx) => {
        if (itemAccountDbIds.length > 0) {
          await tx
            .delete(securityHoldings)
            .where(
              and(
                eq(securityHoldings.userId, userId),
                inArray(securityHoldings.accountId, itemAccountDbIds),
              ),
            );
        }

        const CHUNK_SIZE = 200;
        for (let i = 0; i < holdingRows.length; i += CHUNK_SIZE) {
          await tx
            .insert(securityHoldings)
            .values(holdingRows.slice(i, i + CHUNK_SIZE))
            .onConflictDoUpdate({
              target: [securityHoldings.accountId, securityHoldings.securityId],
              set: {
                tickerSymbol: sql`excluded.ticker_symbol`,
                name: sql`excluded.name`,
                quantity: sql`excluded.quantity`,
                costBasis: sql`excluded.cost_basis`,
                institutionPrice: sql`excluded.institution_price`,
                institutionValue: sql`excluded.institution_value`,
                currency: sql`excluded.currency`,
                lastUpdated: sql`excluded.last_updated`,
              },
            });
        }
      });

      this.logger.log(
        `Synced ${holdings.length} investment holdings across ${itemAccountDbIds.length} accounts for item ${plaidItemRecordId}`,
      );
    } catch (err: any) {
      const code = err?.response?.data?.error_code;
      if (
        code === 'PRODUCTS_NOT_SUPPORTED' ||
        code === 'INVALID_PRODUCT' ||
        code === 'ITEM_NOT_SUPPORTED'
      ) {
        // Expected for non-investment depository/credit accounts
        return;
      }
      this.logger.warn(
        `Could not sync investment holdings for item ${plaidItemRecordId}: ${err?.response?.data?.error_message || err.message || err}`,
      );
    }
  }

  async syncInvestmentTransactions(
    plaidItemRecordId: string,
    accessToken: string,
    userId: string,
  ) {
    try {
      const now = new Date();
      const today = now.toISOString().split('T')[0];
      const startDate = new Date(now.getTime() - 730 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0];

      let allTx: any[] = [];
      let offset = 0;
      const count = 100;

      while (true) {
        const response = await this.plaidClient.client.investmentsTransactionsGet({
          access_token: accessToken,
          start_date: startDate,
          end_date: today,
          options: { count, offset },
        });

        const txs = response.data.investment_transactions || [];
        allTx = allTx.concat(txs);

        if (
          allTx.length >= response.data.total_investment_transactions ||
          txs.length === 0
        ) {
          break;
        }
        offset += txs.length;
      }

      if (allTx.length === 0) {
        return;
      }

      // Map Plaid accountId to database account UUID
      const userAccounts = await this.db
        .select()
        .from(accounts)
        .where(eq(accounts.userId, userId));

      const accountMap = new Map(
        userAccounts.map((a) => [a.plaidAccountId, a.id]),
      );

      let addedCount = 0;
      for (const tx of allTx) {
        const accountDbId = accountMap.get(tx.account_id);
        if (!accountDbId) continue;

        await this.db
          .insert(investmentTransactions)
          .values({
            userId,
            accountId: accountDbId,
            plaidInvestmentTransactionId: tx.investment_transaction_id,
            securityId: tx.security_id || null,
            date: tx.date,
            name: tx.name,
            quantity: Number(tx.quantity) || 0,
            price: Number(tx.price) || 0,
            amount: Number(tx.amount) || 0,
            fees: Number(tx.fees) || 0,
            type: tx.type,
            subtype: tx.subtype || null,
            currency: tx.iso_currency_code || 'USD',
          })
          .onConflictDoUpdate({
            target: investmentTransactions.plaidInvestmentTransactionId,
            set: {
              name: tx.name,
              quantity: Number(tx.quantity) || 0,
              price: Number(tx.price) || 0,
              amount: Number(tx.amount) || 0,
              fees: Number(tx.fees) || 0,
              type: tx.type,
              subtype: tx.subtype || null,
            },
          });
        addedCount++;
      }

      this.logger.log(
        `Synced ${addedCount} investment transactions for item ${plaidItemRecordId}`,
      );

      // Trigger transaction-aware snapshot reconstruction for all investment accounts in this item
      const itemInvestAccounts = userAccounts.filter(
        (a) => a.plaidItemId === plaidItemRecordId && a.type === 'investment',
      );
      for (const invAcc of itemInvestAccounts) {
        await this.stocksService.reconstructHistoricalSnapshots(
          userId,
          invAcc.id,
          Number(invAcc.currentBalance) || 0,
          730,
        );
      }
    } catch (err: any) {
      const code = err?.response?.data?.error_code;
      if (
        code === 'PRODUCTS_NOT_SUPPORTED' ||
        code === 'INVALID_PRODUCT' ||
        code === 'ITEM_NOT_SUPPORTED'
      ) {
        return;
      }
      this.logger.warn(
        `Could not sync investment transactions for item ${plaidItemRecordId}: ${err?.response?.data?.error_message || err.message || err}`,
      );
    }
  }
}
