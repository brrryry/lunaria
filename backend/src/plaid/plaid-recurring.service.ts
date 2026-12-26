import {
  Inject,
  Injectable,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import {
  LunariaDb,
  plaidItems,
  accounts,
  transactions,
  userRecurringExclusions,
  manualRecurringStreams,
  recurringStreamOverrides,
  plaidRecurringCache,
} from '@lunaria/db';
import { eq, and, gte, desc, sql } from 'drizzle-orm';
import {
  RecurringStreamItem,
  RecurringFrequency,
  RecurringTransactionsResponse,
  CreateManualRecurringDto,
  UpsertRecurringOverrideDto,
} from '@lunaria/types';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { loadUserPreferences } from '../common/user-preferences.util.js';
import { EncryptionService } from '../common/encryption.service.js';
import { PlaidClientService } from './plaid-client.service.js';
import {
  computeNextExpectedDate,
  detectRecurringPattern,
  getMonthlyMultiplier,
  isStreamPossiblyCanceled,
  normalizeMerchantKey,
} from './recurring-detector.util.js';

const PLAID_RECURRING_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const HEURISTIC_LOOKBACK_DAYS = 540; // ~18 months so annual & quarterly streams are detected

@Injectable()
export class PlaidRecurringService {
  private readonly logger = new Logger(PlaidRecurringService.name);
  private recurringTablesEnsured = false;

  constructor(
    private readonly plaidClient: PlaidClientService,
    private readonly encryption: EncryptionService,
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  private async ensureRecurringTables() {
    if (this.recurringTablesEnsured) return;
    try {
      await this.db.execute(sql`
        CREATE TABLE IF NOT EXISTS user_recurring_exclusions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          stream_id TEXT NOT NULL,
          merchant_name TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_user_recurring_exclusions_user ON user_recurring_exclusions(user_id);

        CREATE TABLE IF NOT EXISTS recurring_stream_overrides (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          stream_id TEXT NOT NULL,
          merchant_name TEXT,
          category TEXT,
          frequency TEXT,
          expected_amount NUMERIC(14, 2),
          expected_day INTEGER,
          confirmed BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (user_id, stream_id)
        );
        CREATE INDEX IF NOT EXISTS idx_recurring_overrides_user ON recurring_stream_overrides(user_id);

        CREATE TABLE IF NOT EXISTS plaid_recurring_cache (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          item_id UUID NOT NULL,
          payload_json JSONB NOT NULL,
          fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (user_id, item_id)
        );
        CREATE INDEX IF NOT EXISTS idx_plaid_recurring_cache_user ON plaid_recurring_cache(user_id);
      `);
      this.recurringTablesEnsured = true;
    } catch (err) {
      this.logger.warn(`Could not verify recurring tables: ${err}`);
    }
  }

  async invalidateCache(userId: string) {
    await this.ensureRecurringTables();
    try {
      await this.db
        .delete(plaidRecurringCache)
        .where(eq(plaidRecurringCache.userId, userId));
    } catch (err) {
      this.logger.warn(`Could not invalidate plaid recurring cache: ${err}`);
    }
  }

  async dismissRecurringStream(userId: string, streamId: string, merchantName?: string) {
    await this.ensureRecurringTables();
    const existing = await this.db
      .select()
      .from(userRecurringExclusions)
      .where(
        and(
          eq(userRecurringExclusions.userId, userId),
          eq(userRecurringExclusions.streamId, streamId),
        ),
      )
      .limit(1);

    if (existing.length === 0) {
      await this.db.insert(userRecurringExclusions).values({
        userId,
        streamId,
        merchantName: merchantName || null,
      });
    }

    return { success: true, streamId, action: 'dismissed' };
  }

  async restoreRecurringStream(userId: string, streamId: string) {
    await this.ensureRecurringTables();
    await this.db
      .delete(userRecurringExclusions)
      .where(
        and(
          eq(userRecurringExclusions.userId, userId),
          eq(userRecurringExclusions.streamId, streamId),
        ),
      );

    return { success: true, streamId, action: 'restored' };
  }

  async upsertRecurringOverride(userId: string, dto: UpsertRecurringOverrideDto) {
    await this.ensureRecurringTables();
    if (!dto.streamId?.trim()) {
      throw new BadRequestException('streamId is required');
    }

    const expectedAmountStr =
      dto.expectedAmount !== undefined && dto.expectedAmount !== null
        ? Math.abs(Number(dto.expectedAmount)).toFixed(2)
        : null;

    await this.db
      .insert(recurringStreamOverrides)
      .values({
        userId,
        streamId: dto.streamId.trim(),
        merchantName: dto.merchantName?.trim() || null,
        category: dto.category?.trim() || null,
        frequency: dto.frequency || null,
        expectedAmount: expectedAmountStr,
        expectedDay:
          dto.expectedDay !== undefined && dto.expectedDay !== null
            ? Math.min(31, Math.max(1, Math.round(dto.expectedDay)))
            : null,
        confirmed: dto.confirmed !== false,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          recurringStreamOverrides.userId,
          recurringStreamOverrides.streamId,
        ],
        set: {
          merchantName: dto.merchantName?.trim() || null,
          category: dto.category?.trim() || null,
          frequency: dto.frequency || null,
          expectedAmount: expectedAmountStr,
          expectedDay:
            dto.expectedDay !== undefined && dto.expectedDay !== null
              ? Math.min(31, Math.max(1, Math.round(dto.expectedDay)))
              : null,
          confirmed: dto.confirmed !== false,
          updatedAt: new Date(),
        },
      });

    return { success: true, streamId: dto.streamId.trim() };
  }

  async getRecurringTransactions(
    userId: string,
    options: { forceRefresh?: boolean } = {},
  ): Promise<RecurringTransactionsResponse> {
    await this.ensureRecurringTables();
    const now = new Date();
    const prefs = await loadUserPreferences(this.db, userId);
    const priceHikeThreshold = Math.min(
      50,
      Math.max(1, Number(prefs.recurringPriceHikeThreshold) || 5),
    );
    const hideCanceled = Boolean(prefs.hidePossiblyCanceledRecurring);

    // 1. Fetch user exclusions & overrides
    const [exclusions, overrides, userAccounts, items, cachedRows] = await Promise.all([
      this.db
        .select()
        .from(userRecurringExclusions)
        .where(eq(userRecurringExclusions.userId, userId)),
      this.db
        .select()
        .from(recurringStreamOverrides)
        .where(eq(recurringStreamOverrides.userId, userId))
        .catch(() => []),
      this.db
        .select()
        .from(accounts)
        .where(eq(accounts.userId, userId)),
      this.db
        .select()
        .from(plaidItems)
        .where(and(eq(plaidItems.userId, userId), eq(plaidItems.status, 'active'))),
      this.db
        .select()
        .from(plaidRecurringCache)
        .where(eq(plaidRecurringCache.userId, userId))
        .catch(() => []),
    ]);

    const excludedStreamIds = new Set(exclusions.map((e) => e.streamId));
    const overrideMap = new Map(overrides.map((o) => [o.streamId, o]));
    const cacheByItemId = new Map(cachedRows.map((c) => [c.itemId, c]));

    const hiddenAccountIds = new Set(
      userAccounts.filter((a) => a.isHidden).map((a) => a.id),
    );
    const plaidAccountMap = new Map(
      userAccounts
        .filter((a) => a.plaidAccountId)
        .map((a) => [a.plaidAccountId!, a]),
    );

    const rawInflows: RecurringStreamItem[] = [];
    const rawOutflows: RecurringStreamItem[] = [];
    const knownMerchantKeys = new Set<string>();
    let usedCacheForAllItems = items.length > 0;
    let latestCacheFetchedAt: string | undefined;

    for (const item of items) {
      try {
        let recurringData: {
          inflow_streams?: any[];
          outflow_streams?: any[];
        } | null = null;

        const cached = cacheByItemId.get(item.id);
        const cacheAgeMs = cached?.fetchedAt
          ? now.getTime() - new Date(cached.fetchedAt).getTime()
          : Infinity;

        if (
          !options.forceRefresh &&
          cached?.payloadJson &&
          cacheAgeMs < PLAID_RECURRING_CACHE_TTL_MS
        ) {
          recurringData = cached.payloadJson as any;
          latestCacheFetchedAt = new Date(cached.fetchedAt).toISOString();
        } else {
          usedCacheForAllItems = false;
          const accessToken = this.encryption.decrypt(item.accessTokenEncrypted);
          const recurringRes = await this.plaidClient.client.transactionsRecurringGet({
            access_token: accessToken,
          });
          recurringData = {
            inflow_streams: recurringRes.data.inflow_streams || [],
            outflow_streams: recurringRes.data.outflow_streams || [],
          };
          latestCacheFetchedAt = now.toISOString();

          // Persist to cache (non-fatal)
          try {
            await this.db
              .insert(plaidRecurringCache)
              .values({
                userId,
                itemId: item.id,
                payloadJson: recurringData,
                fetchedAt: now,
              })
              .onConflictDoUpdate({
                target: [plaidRecurringCache.userId, plaidRecurringCache.itemId],
                set: {
                  payloadJson: recurringData,
                  fetchedAt: now,
                },
              });
          } catch (cacheErr) {
            this.logger.warn(`Failed to write Plaid recurring cache: ${cacheErr}`);
          }
        }

        const parseStream = (s: any, isExpense: boolean): RecurringStreamItem | null => {
          const acct = plaidAccountMap.get(s.account_id);
          if (acct?.isHidden) return null;

          const avgAmt = Math.abs(Number(s.average_amount?.amount) || 0);
          const lastAmt = Math.abs(Number(s.last_amount?.amount) || 0);
          const freq: RecurringFrequency = s.frequency || 'MONTHLY';
          const cat =
            s.personal_finance_category?.primary ||
            s.category?.[0] ||
            (isExpense ? 'Living Expenses' : 'Income');
          const subCat =
            s.personal_finance_category?.detailed || s.category?.[1] || undefined;
          const isDismissed = excludedStreamIds.has(s.stream_id);
          const merchantName = s.merchant_name || s.description || 'Merchant';

          const normKey = normalizeMerchantKey(merchantName);
          if (normKey) knownMerchantKeys.add(normKey);
          knownMerchantKeys.add(merchantName.trim().toLowerCase());

          const priceDiffPct =
            avgAmt > 0 && (s.transaction_ids?.length || 0) >= 3
              ? Math.round(((lastAmt - avgAmt) / avgAmt) * 1000) / 10
              : null;
          const priceChangePercent =
            priceDiffPct !== null && Math.abs(priceDiffPct) >= priceHikeThreshold
              ? priceDiffPct
              : null;

          const { nextExpectedDate, daysUntilDue } = computeNextExpectedDate(
            s.last_date,
            freq,
            now,
          );
          const possiblyCanceled =
            s.is_active === false || isStreamPossiblyCanceled(s.last_date, freq, now);

          return {
            id: s.stream_id,
            accountId: acct?.id || s.account_id,
            accountName: acct
              ? `${acct.name}${acct.mask ? ` (••${acct.mask})` : ''}`
              : undefined,
            institutionName: acct?.institutionName || item.institutionName,
            merchantName,
            description: s.description || merchantName,
            category: cat,
            subCategory: subCat,
            frequency: freq,
            averageAmount: Math.round(avgAmt * 100) / 100,
            lastAmount: Math.round(lastAmt * 100) / 100,
            currency: s.average_amount?.iso_currency_code || 'USD',
            firstDate: s.first_date,
            lastDate: s.last_date,
            nextExpectedDate,
            daysUntilDue,
            amountStability:
              avgAmt > 0 && Math.abs(lastAmt - avgAmt) / avgAmt <= 0.08
                ? 'fixed'
                : 'variable',
            confidence: s.status === 'MATURE' ? 0.95 : 0.7,
            isPossiblyCanceled: possiblyCanceled,
            priceChangePercent,
            isActive: s.is_active !== false && !possiblyCanceled,
            status: s.status || 'MATURE',
            isDismissed,
            source: 'plaid',
            transactionCount: s.transaction_ids?.length || 0,
            transactionIds: s.transaction_ids || [],
          };
        };

        for (const s of recurringData?.inflow_streams || []) {
          const parsed = parseStream(s, false);
          if (parsed) rawInflows.push(parsed);
        }
        for (const s of recurringData?.outflow_streams || []) {
          const parsed = parseStream(s, true);
          if (parsed) rawOutflows.push(parsed);
        }
      } catch (err: any) {
        usedCacheForAllItems = false;
        this.logger.warn(
          `Could not fetch Plaid recurring transactions for item ${item.id}: ${
            err?.response?.data?.error_message || err?.message || err
          }`,
        );
      }
    }

    // 4. Local heuristic fallback over stored transactions (18-month lookback, excluding hidden accounts)
    try {
      const lookbackStart = new Date(now);
      lookbackStart.setDate(lookbackStart.getDate() - HEURISTIC_LOOKBACK_DAYS);
      const lookbackStartStr = lookbackStart.toISOString().split('T')[0];

      const txList = await this.db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            gte(transactions.date, lookbackStartStr),
          ),
        )
        .orderBy(desc(transactions.date));

      const transferRegex =
        /(transfer|credit card payment|autopay|payment - thank you|online payment|ach transfer|wire transfer|zelle|venmo)/i;

      const groups = new Map<
        string,
        {
          merchantName: string;
          normalizedName: string;
          isExpense: boolean;
          category?: string;
          subCategory?: string;
          dates: string[];
          amounts: number[];
          accountId: string;
          txIds: string[];
        }
      >();

      for (const tx of txList) {
        if (hiddenAccountIds.has(tx.accountId)) continue;

        const rawName = (tx.merchantName || tx.name || '').trim();
        if (!rawName || transferRegex.test(rawName)) continue;
        if (
          tx.category &&
          /^(transfer|credit card|payment)/i.test(tx.category)
        ) {
          continue;
        }

        const amt = Number(tx.amount) || 0;
        if (Math.abs(amt) < 0.5) continue;

        const normalizedName = normalizeMerchantKey(rawName);
        if (!normalizedName) continue;

        const isExpense = amt > 0;
        const normKey = `${normalizedName}__${isExpense ? 'out' : 'in'}`;

        if (!groups.has(normKey)) {
          groups.set(normKey, {
            merchantName: rawName,
            normalizedName,
            isExpense,
            category: tx.category || undefined,
            subCategory: tx.subCategory || undefined,
            dates: [],
            amounts: [],
            accountId: tx.accountId,
            txIds: [],
          });
        }

        const g = groups.get(normKey)!;
        g.dates.push(tx.date);
        g.amounts.push(Math.abs(amt));
        g.txIds.push(tx.id);
      }

      for (const [normKey, g] of groups.entries()) {
        // Skip if Plaid already returned a stream for this merchant
        if (
          knownMerchantKeys.has(g.normalizedName) ||
          knownMerchantKeys.has(g.merchantName.toLowerCase())
        ) {
          continue;
        }

        const pattern = detectRecurringPattern(g.dates, g.amounts, now);
        if (!pattern) continue;

        const streamId = `heur_${Buffer.from(normKey)
          .toString('base64')
          .replace(/[^a-zA-Z0-9]/g, '')
          .slice(0, 24)}`;
        const isDismissed = excludedStreamIds.has(streamId);
        const targetAcct = userAccounts.find((a) => a.id === g.accountId);

        const streamItem: RecurringStreamItem = {
          id: streamId,
          accountId: g.accountId,
          accountName: targetAcct
            ? `${targetAcct.name}${targetAcct.mask ? ` (••${targetAcct.mask})` : ''}`
            : undefined,
          institutionName: targetAcct?.institutionName,
          merchantName: g.merchantName,
          description: g.merchantName,
          category: g.category || (g.isExpense ? 'Living Expenses' : 'Income'),
          subCategory: g.subCategory,
          frequency: pattern.frequency,
          averageAmount: pattern.averageAmount,
          lastAmount: pattern.lastAmount,
          currency: 'USD',
          firstDate: pattern.firstDate,
          lastDate: pattern.lastDate,
          nextExpectedDate: pattern.nextExpectedDate,
          daysUntilDue: pattern.daysUntilDue,
          amountStability: pattern.amountStability,
          confidence: pattern.confidence,
          isPossiblyCanceled: pattern.isPossiblyCanceled,
          priceChangePercent: pattern.priceChangePercent,
          isActive: !pattern.isPossiblyCanceled,
          status: pattern.status,
          isDismissed,
          source: 'heuristic',
          transactionCount: g.dates.length,
          transactionIds: g.txIds,
        };

        if (g.isExpense) {
          rawOutflows.push(streamItem);
        } else {
          rawInflows.push(streamItem);
        }
      }
    } catch (heuristicErr) {
      this.logger.warn(`Heuristic recurring detection error: ${heuristicErr}`);
    }

    // 4b. Include user-created manual recurring streams
    try {
      const manualRows = await this.db
        .select()
        .from(manualRecurringStreams)
        .where(eq(manualRecurringStreams.userId, userId));

      for (const m of manualRows) {
        const streamId = `manual_${m.id}`;
        const isDismissed = excludedStreamIds.has(streamId);
        const amt = Number(m.amount) || 0;
        const freq = (m.frequency as RecurringFrequency) || 'MONTHLY';
        const { nextExpectedDate, daysUntilDue } = computeNextExpectedDate(
          m.lastDate || now.toISOString().slice(0, 10),
          freq,
          now,
        );
        const item: RecurringStreamItem = {
          id: streamId,
          merchantName: m.merchantName,
          description: m.description || m.merchantName,
          category:
            m.category ||
            (m.flowType === 'inflow' ? 'Direct Deposit / Income' : 'Utilities & Bills'),
          frequency: freq,
          averageAmount: amt,
          lastAmount: amt,
          currency: 'USD',
          firstDate: m.lastDate || undefined,
          lastDate: m.lastDate || undefined,
          nextExpectedDate,
          daysUntilDue,
          amountStability: 'fixed',
          confidence: 1,
          isPossiblyCanceled: false,
          priceChangePercent: null,
          isUserConfirmed: true,
          isActive: true,
          status: 'MATURE',
          isDismissed,
          source: 'manual',
        };
        if (m.flowType === 'inflow') {
          rawInflows.push(item);
        } else {
          rawOutflows.push(item);
        }
      }
    } catch (manualErr) {
      this.logger.warn(`Failed to load manual recurring streams: ${manualErr}`);
    }

    // 4c. Apply user overrides (confirm/edit detected streams)
    const applyOverride = (item: RecurringStreamItem): RecurringStreamItem => {
      const ov = overrideMap.get(item.id);
      if (!ov) return item;

      const updatedFreq = (ov.frequency as RecurringFrequency) || item.frequency;
      const updatedAmount =
        ov.expectedAmount !== null && ov.expectedAmount !== undefined
          ? Number(ov.expectedAmount)
          : item.lastAmount;
      const { nextExpectedDate, daysUntilDue } = computeNextExpectedDate(
        item.lastDate || now.toISOString().slice(0, 10),
        updatedFreq,
        now,
        ov.expectedDay,
      );

      return {
        ...item,
        merchantName: ov.merchantName || item.merchantName,
        category: ov.category || item.category,
        frequency: updatedFreq,
        lastAmount: updatedAmount,
        nextExpectedDate: nextExpectedDate || item.nextExpectedDate,
        daysUntilDue: daysUntilDue ?? item.daysUntilDue,
        isUserConfirmed: ov.confirmed,
        status: ov.confirmed ? 'MATURE' : item.status,
      };
    };

    const finalInflows = rawInflows.map(applyOverride);
    const finalOutflows = rawOutflows.map(applyOverride);

    // 5. Partition active vs dismissed
    const activeInflows: RecurringStreamItem[] = [];
    const activeOutflows: RecurringStreamItem[] = [];
    const dismissedItems: RecurringStreamItem[] = [];

    for (const item of finalInflows) {
      if (item.isDismissed) {
        dismissedItems.push(item);
      } else if (!hideCanceled || !item.isPossiblyCanceled) {
        activeInflows.push(item);
      }
    }

    for (const item of finalOutflows) {
      if (item.isDismissed) {
        dismissedItems.push(item);
      } else if (!hideCanceled || !item.isPossiblyCanceled) {
        activeOutflows.push(item);
      }
    }

    // Sort: highest last amount first
    activeInflows.sort((a, b) => b.lastAmount - a.lastAmount);
    activeOutflows.sort((a, b) => b.lastAmount - a.lastAmount);
    dismissedItems.sort((a, b) => b.lastAmount - a.lastAmount);

    // 6. Compute monthly summary & upcoming 7/30-day obligations
    let totalMonthlyOutflow = 0;
    let activeSubscriptionsCount = 0;
    let upcoming7DaysOutflow = 0;
    let upcoming30DaysOutflow = 0;
    let possiblyCanceledCount = 0;
    let priceIncreasedCount = 0;

    for (const item of activeOutflows) {
      if (item.isPossiblyCanceled) {
        possiblyCanceledCount++;
      }
      if ((item.priceChangePercent ?? 0) >= 5) {
        priceIncreasedCount++;
      }
      if (item.isActive) {
        totalMonthlyOutflow += item.lastAmount * getMonthlyMultiplier(item.frequency);
        activeSubscriptionsCount++;

        if (
          item.daysUntilDue !== undefined &&
          item.daysUntilDue >= 0 &&
          item.daysUntilDue <= 7
        ) {
          upcoming7DaysOutflow += item.lastAmount;
        }
        if (
          item.daysUntilDue !== undefined &&
          item.daysUntilDue >= 0 &&
          item.daysUntilDue <= 30
        ) {
          upcoming30DaysOutflow += item.lastAmount;
        }
      }
    }

    let totalMonthlyInflow = 0;
    let activeInflowStreamsCount = 0;
    for (const item of activeInflows) {
      if (item.isActive) {
        totalMonthlyInflow += item.lastAmount * getMonthlyMultiplier(item.frequency);
        activeInflowStreamsCount++;
      }
    }

    return {
      inflows: activeInflows,
      outflows: activeOutflows,
      dismissed: dismissedItems,
      summary: {
        totalMonthlyOutflow: Math.round(totalMonthlyOutflow * 100) / 100,
        totalMonthlyInflow: Math.round(totalMonthlyInflow * 100) / 100,
        netMonthlyBurn: Math.round((totalMonthlyInflow - totalMonthlyOutflow) * 100) / 100,
        activeSubscriptionsCount,
        activeInflowStreamsCount,
        upcoming7DaysOutflow: Math.round(upcoming7DaysOutflow * 100) / 100,
        upcoming30DaysOutflow: Math.round(upcoming30DaysOutflow * 100) / 100,
        possiblyCanceledCount,
        priceIncreasedCount,
      },
      cacheMeta: {
        fromCache: usedCacheForAllItems,
        fetchedAt: latestCacheFetchedAt,
      },
    };
  }

  async createManualRecurring(userId: string, dto: CreateManualRecurringDto) {
    if (!dto.merchantName?.trim()) {
      throw new BadRequestException('Merchant or bill name is required');
    }
    const amt = Math.abs(Number(dto.amount) || 0);
    if (amt <= 0) {
      throw new BadRequestException('Amount must be greater than 0');
    }

    const [created] = await this.db
      .insert(manualRecurringStreams)
      .values({
        userId,
        flowType: dto.flowType === 'inflow' ? 'inflow' : 'outflow',
        merchantName: dto.merchantName.trim(),
        description: dto.description?.trim() || dto.merchantName.trim(),
        category:
          dto.category?.trim() ||
          (dto.flowType === 'inflow' ? 'Direct Deposit / Income' : 'Utilities & Bills'),
        frequency: dto.frequency || 'MONTHLY',
        amount: amt.toFixed(2),
        lastDate: dto.lastDate || new Date().toISOString().split('T')[0],
      })
      .returning();

    return created;
  }

  async deleteManualRecurring(userId: string, streamId: string) {
    const cleanId = streamId.replace(/^manual_/, '');
    await this.db
      .delete(manualRecurringStreams)
      .where(
        and(
          eq(manualRecurringStreams.id, cleanId),
          eq(manualRecurringStreams.userId, userId),
        ),
      );
    return { success: true };
  }
}
