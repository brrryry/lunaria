import { Inject, Injectable } from '@nestjs/common';
import {
  LunariaDb,
  securityHoldings,
  portfolioSnapshots,
  investmentTransactions,
} from '@lunaria/db';
import { asc, eq, and, gte, sql } from 'drizzle-orm';
import { DATABASE_TOKEN } from '../database/database.module.js';
import {
  PricePoint,
  interpolatePriceOnDate,
} from './price-interpolation.util.js';

@Injectable()
export class PortfolioSnapshotsService {
  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  async recordDailySnapshot(
    userId: string,
    accountId: string,
    balance: number,
    dateStr?: string,
  ) {
    const date = dateStr || new Date().toISOString().split('T')[0];
    await this.db
      .insert(portfolioSnapshots)
      .values({
        userId,
        accountId,
        date,
        balance,
        source: 'plaid',
      })
      .onConflictDoUpdate({
        target: [portfolioSnapshots.accountId, portfolioSnapshots.date],
        set: {
          balance,
          createdAt: new Date(),
        },
      });
  }

  async reconstructHistoricalSnapshots(
    userId: string,
    accountId: string,
    currentBalance: number,
    days: number = 730,
  ) {
    const today = new Date();
    const todayStr = today.toISOString().split('T')[0];

    // 1. Fetch current holdings for this account
    const holdings = await this.db
      .select()
      .from(securityHoldings)
      .where(
        and(
          eq(securityHoldings.accountId, accountId),
          eq(securityHoldings.userId, userId),
        ),
      );

    // 2. Fetch all investment transactions for this account
    const txs = await this.db
      .select()
      .from(investmentTransactions)
      .where(
        and(
          eq(investmentTransactions.accountId, accountId),
          eq(investmentTransactions.userId, userId),
        ),
      )
      .orderBy(asc(investmentTransactions.date));

    if (holdings.length === 0 && txs.length === 0) {
      await this.recordDailySnapshot(
        userId,
        accountId,
        currentBalance,
        todayStr,
      );
      return;
    }

    // Build price history per security from transactions and holdings
    const pricePoints = new Map<string, PricePoint[]>();
    for (const h of holdings) {
      pricePoints.set(h.securityId, [
        { date: todayStr, price: Number(h.institutionPrice) || 1 },
      ]);
    }
    for (const tx of txs) {
      if (tx.securityId && Number(tx.price) > 0) {
        if (!pricePoints.has(tx.securityId)) {
          pricePoints.set(tx.securityId, []);
        }
        pricePoints
          .get(tx.securityId)!
          .push({ date: tx.date, price: Number(tx.price) });
      }
    }
    for (const pts of pricePoints.values()) {
      pts.sort((a, b) => a.date.localeCompare(b.date));
    }

    const holdingQtyBySec = new Map<string, number>();
    let holdingsTodayVal = 0;
    for (const h of holdings) {
      const qty = Number(h.quantity) || 0;
      const price = Number(h.institutionPrice) || 0;
      holdingQtyBySec.set(h.securityId, (holdingQtyBySec.get(h.securityId) ?? 0) + qty);
      holdingsTodayVal += qty * price;
    }
    for (const tx of txs) {
      if (tx.securityId && !holdingQtyBySec.has(tx.securityId)) {
        holdingQtyBySec.set(tx.securityId, 0);
      }
    }
    const cashResidual =
      holdings.length > 0 ? Math.max(0, currentBalance - holdingsTodayVal) : 0;

    const dailyBalances: Array<{ date: string; balance: number }> = [];
    const now = new Date();
    const anchorYear = now.getFullYear();
    const anchorMonth = now.getMonth();
    const anchorDate = now.getDate();

    for (let i = 0; i <= days; i++) {
      const d = new Date(anchorYear, anchorMonth, anchorDate - i, 12, 0, 0);
      const dateStr = d.toISOString().split('T')[0];

      if (i === 0) {
        dailyBalances.push({
          date: dateStr,
          balance: Math.round(currentBalance * 100) / 100,
        });
        continue;
      }

      let totalVal = cashResidual;
      for (const [securityId, todayQty] of holdingQtyBySec.entries()) {
        let sharesOnDate = todayQty;
        // Adjust for any buys, sells, or security transfers that occurred between dateStr and today
        for (const tx of txs) {
          if (tx.securityId === securityId && tx.date > dateStr) {
            const txType = (tx.type || '').toLowerCase();
            const txQty = Number(tx.quantity) || 0;
            if (txType === 'buy' || (txType === 'transfer' && txQty > 0)) {
              sharesOnDate -= Math.abs(txQty);
            } else if (txType === 'sell' || (txType === 'transfer' && txQty < 0)) {
              sharesOnDate += Math.abs(txQty);
            }
          }
        }
        sharesOnDate = Math.max(0, sharesOnDate);
        if (sharesOnDate > 0) {
          const price = interpolatePriceOnDate(
            pricePoints.get(securityId),
            dateStr,
          );
          totalVal += sharesOnDate * price;
        }
      }

      dailyBalances.push({
        date: dateStr,
        balance: Math.max(0, Math.round(totalVal * 100) / 100),
      });
    }

    // Clear previous snapshots for this account to guarantee no orphan or stale values remain
    await this.db
      .delete(portfolioSnapshots)
      .where(
        and(
          eq(portfolioSnapshots.userId, userId),
          eq(portfolioSnapshots.accountId, accountId),
        ),
      );

    const rowsToInsert = dailyBalances.reverse().map((item) => ({
      userId,
      accountId,
      date: item.date,
      balance: item.balance,
      source: 'plaid',
    }));

    for (let i = 0; i < rowsToInsert.length; i += 100) {
      const batch = rowsToInsert.slice(i, i + 100);
      await this.db
        .insert(portfolioSnapshots)
        .values(batch)
        .onConflictDoUpdate({
          target: [portfolioSnapshots.accountId, portfolioSnapshots.date],
          set: {
            balance: sql`EXCLUDED.balance`,
            createdAt: new Date(),
          },
        });
    }
  }

  async backfillHistoricalSnapshots(
    userId: string,
    accountId: string,
    currentBalance: number,
    days: number = 730,
  ) {
    return this.reconstructHistoricalSnapshots(
      userId,
      accountId,
      currentBalance,
      days,
    );
  }

  async ensureAccountSnapshots(
    userId: string,
    investAccounts: Array<{ id: string; currentBalance: number | string | null }>,
    todayStr: string,
    cutoffDateStr: string,
    daysInTimeframe: number,
  ) {
    await Promise.all(
      investAccounts.map(async (acc) => {
        const balance = Number(acc.currentBalance) || 0;
        await this.recordDailySnapshot(userId, acc.id, balance, todayStr);

        const existingAccSnapshots = await this.db
          .select({ count: sql<number>`count(*)` })
          .from(portfolioSnapshots)
          .where(
            and(
              eq(portfolioSnapshots.accountId, acc.id),
              gte(portfolioSnapshots.date, cutoffDateStr),
            ),
          );

        const count = Number(existingAccSnapshots[0]?.count || 0);
        if (count < Math.min(daysInTimeframe * 0.8, 700)) {
          await this.backfillHistoricalSnapshots(
            userId,
            acc.id,
            balance,
            Math.max(daysInTimeframe, 730),
          );
        }
      }),
    );
  }
}
