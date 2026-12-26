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
} from '@lunaria/db';
import { eq, and, gte, desc, sql } from 'drizzle-orm';
import {
  RecurringStreamItem,
  RecurringFrequency,
  RecurringTransactionsResponse,
  CreateManualRecurringDto,
} from '@lunaria/types';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { EncryptionService } from '../common/encryption.service.js';
import { PlaidClientService } from './plaid-client.service.js';

@Injectable()
export class PlaidRecurringService {
  private readonly logger = new Logger(PlaidRecurringService.name);
  private recurringTableEnsured = false;

  constructor(
    private readonly plaidClient: PlaidClientService,
    private readonly encryption: EncryptionService,
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  private async ensureRecurringExclusionsTable() {
    if (this.recurringTableEnsured) return;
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
      `);
      this.recurringTableEnsured = true;
    } catch (err) {
      this.logger.warn(`Could not verify user_recurring_exclusions table: ${err}`);
    }
  }

  async dismissRecurringStream(userId: string, streamId: string, merchantName?: string) {
    await this.ensureRecurringExclusionsTable();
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
    await this.ensureRecurringExclusionsTable();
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

  async getRecurringTransactions(userId: string): Promise<RecurringTransactionsResponse> {
    await this.ensureRecurringExclusionsTable();

    // 1. Fetch user exclusions
    const exclusions = await this.db
      .select()
      .from(userRecurringExclusions)
      .where(eq(userRecurringExclusions.userId, userId));
    const excludedStreamIds = new Set(exclusions.map((e) => e.streamId));

    // 2. Fetch user accounts to enrich account names & masks
    const userAccounts = await this.db
      .select()
      .from(accounts)
      .where(eq(accounts.userId, userId));
    const plaidAccountMap = new Map(
      userAccounts
        .filter((a) => a.plaidAccountId)
        .map((a) => [a.plaidAccountId!, a]),
    );

    // 3. Query active Plaid items
    const items = await this.db
      .select()
      .from(plaidItems)
      .where(and(eq(plaidItems.userId, userId), eq(plaidItems.status, 'active')));

    const rawInflows: RecurringStreamItem[] = [];
    const rawOutflows: RecurringStreamItem[] = [];
    const knownMerchantKeys = new Set<string>();

    for (const item of items) {
      try {
        const accessToken = this.encryption.decrypt(item.accessTokenEncrypted);
        const recurringRes = await this.plaidClient.client.transactionsRecurringGet({
          access_token: accessToken,
        });

        const parseStream = (s: any, isExpense: boolean): RecurringStreamItem => {
          const acct = plaidAccountMap.get(s.account_id);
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

          knownMerchantKeys.add(merchantName.trim().toLowerCase());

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
            averageAmount: avgAmt,
            lastAmount: lastAmt,
            currency: s.average_amount?.iso_currency_code || 'USD',
            firstDate: s.first_date,
            lastDate: s.last_date,
            isActive: s.is_active !== false,
            status: s.status || 'MATURE',
            isDismissed,
            source: 'plaid',
            transactionCount: s.transaction_ids?.length || 0,
            transactionIds: s.transaction_ids || [],
          };
        };

        for (const s of recurringRes.data.inflow_streams || []) {
          rawInflows.push(parseStream(s, false));
        }
        for (const s of recurringRes.data.outflow_streams || []) {
          rawOutflows.push(parseStream(s, true));
        }
      } catch (err: any) {
        this.logger.warn(
          `Could not fetch Plaid recurring transactions for item ${item.id}: ${
            err?.response?.data?.error_message || err?.message || err
          }`,
        );
      }
    }

    // 4. Local heuristic fallback over stored transactions
    try {
      const sixMonthsAgo = new Date();
      sixMonthsAgo.setDate(sixMonthsAgo.getDate() - 180);
      const sixMonthsAgoStr = sixMonthsAgo.toISOString().split('T')[0];

      const txList = await this.db
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.userId, userId),
            gte(transactions.date, sixMonthsAgoStr),
          ),
        )
        .orderBy(desc(transactions.date));

      const transferRegex =
        /(transfer|credit card payment|autopay|payment - thank you|online payment|ach transfer|wire transfer|zelle|venmo)/i;

      // Group transactions by normalized merchant & type
      const groups = new Map<
        string,
        {
          merchantName: string;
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

        const isExpense = amt > 0;
        const normKey = `${rawName.toLowerCase()}__${isExpense ? 'out' : 'in'}`;

        if (!groups.has(normKey)) {
          groups.set(normKey, {
            merchantName: rawName,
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

      // Analyze intervals
      for (const [normKey, g] of groups.entries()) {
        const cleanNameLower = g.merchantName.toLowerCase();
        // Skip if Plaid already found this stream
        if (knownMerchantKeys.has(cleanNameLower)) continue;
        if (g.dates.length < 2) continue;

        // Calculate intervals between sorted unique consecutive dates
        const uniqueDayTimestamps = Array.from(
          new Set(g.dates.map((d) => new Date(d).setHours(0, 0, 0, 0))),
        ).sort((a, b) => b - a);

        if (uniqueDayTimestamps.length < 2) continue;

        const intervals: number[] = [];
        for (let i = 0; i < uniqueDayTimestamps.length - 1; i++) {
          const diffDays = Math.round(
            (uniqueDayTimestamps[i] - uniqueDayTimestamps[i + 1]) / (1000 * 60 * 60 * 24),
          );
          if (diffDays > 0) {
            intervals.push(diffDays);
          }
        }

        if (intervals.length === 0) continue;
        const avgInterval =
          intervals.reduce((a, b) => a + b, 0) / intervals.length;

        let detectedFreq: RecurringFrequency | null = null;
        if (avgInterval >= 24 && avgInterval <= 36) {
          detectedFreq = 'MONTHLY';
        } else if (avgInterval >= 11 && avgInterval <= 17) {
          detectedFreq = 'BIWEEKLY';
        } else if (avgInterval >= 5 && avgInterval <= 9) {
          detectedFreq = 'WEEKLY';
        } else if (avgInterval >= 330 && avgInterval <= 400) {
          detectedFreq = 'ANNUALLY';
        }

        if (!detectedFreq) continue;

        const streamId = `heur_${Buffer.from(normKey).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 24)}`;
        const isDismissed = excludedStreamIds.has(streamId);
        const avgAmt = g.amounts.reduce((a, b) => a + b, 0) / g.amounts.length;
        const lastAmt = g.amounts[0];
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
          frequency: detectedFreq,
          averageAmount: avgAmt,
          lastAmount: lastAmt,
          currency: 'USD',
          firstDate: g.dates[g.dates.length - 1],
          lastDate: g.dates[0],
          isActive: true,
          status: 'MATURE',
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
        const item: RecurringStreamItem = {
          id: streamId,
          merchantName: m.merchantName,
          description: m.description || m.merchantName,
          category:
            m.category ||
            (m.flowType === 'inflow' ? 'Direct Deposit / Income' : 'Utilities & Bills'),
          frequency: (m.frequency as RecurringFrequency) || 'MONTHLY',
          averageAmount: amt,
          lastAmount: amt,
          currency: 'USD',
          firstDate: m.lastDate || undefined,
          lastDate: m.lastDate || undefined,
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

    // 5. Partition active vs dismissed
    const activeInflows: RecurringStreamItem[] = [];
    const activeOutflows: RecurringStreamItem[] = [];
    const dismissedItems: RecurringStreamItem[] = [];

    for (const item of rawInflows) {
      if (item.isDismissed) {
        dismissedItems.push(item);
      } else {
        activeInflows.push(item);
      }
    }

    for (const item of rawOutflows) {
      if (item.isDismissed) {
        dismissedItems.push(item);
      } else {
        activeOutflows.push(item);
      }
    }

    // Sort: highest last amount first
    activeInflows.sort((a, b) => b.lastAmount - a.lastAmount);
    activeOutflows.sort((a, b) => b.lastAmount - a.lastAmount);
    dismissedItems.sort((a, b) => b.lastAmount - a.lastAmount);

    // 6. Compute monthly summary normalized to 1 month
    const getMonthlyMultiplier = (freq: RecurringFrequency): number => {
      switch (freq) {
        case 'WEEKLY':
          return 52 / 12;
        case 'BIWEEKLY':
          return 26 / 12;
        case 'SEMI_MONTHLY':
          return 2;
        case 'MONTHLY':
          return 1;
        case 'ANNUALLY':
          return 1 / 12;
        default:
          return 1;
      }
    };

    let totalMonthlyOutflow = 0;
    let activeSubscriptionsCount = 0;
    for (const item of activeOutflows) {
      if (item.isActive) {
        totalMonthlyOutflow += item.lastAmount * getMonthlyMultiplier(item.frequency);
        activeSubscriptionsCount++;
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
