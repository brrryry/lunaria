import { Inject, Injectable } from '@nestjs/common';
import {
  LunariaDb,
  accounts,
  portfolioSnapshots,
  transactions,
} from '@lunaria/db';
import { eq, and, gte, sql } from 'drizzle-orm';
import { DATABASE_TOKEN } from '../database/database.module.js';

@Injectable()
export class NetWorthService {
  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  async getNetWorthHistory(userId: string, timeframe: string = '1Y') {
    // 1. Fetch all active tracked accounts for user
    const userAccounts = await this.db
      .select()
      .from(accounts)
      .where(
        and(eq(accounts.userId, userId), eq(accounts.isHidden, false)),
      );

    if (userAccounts.length === 0) {
      return {
        timeframe,
        currentNetWorth: 0,
        startingNetWorth: 0,
        changeAmount: 0,
        changePercent: 0,
        cashTotal: 0,
        investTotal: 0,
        liabilitiesTotal: 0,
        hasAccounts: false,
        history: [],
      };
    }

    let cashTotal = 0;
    let investTotal = 0;
    let liabilitiesTotal = 0;

    for (const acc of userAccounts) {
      const bal = Number(acc.currentBalance) || 0;
      if (acc.type === 'depository') cashTotal += bal;
      else if (acc.type === 'investment') investTotal += bal;
      else if (acc.type === 'credit' || acc.type === 'loan')
        liabilitiesTotal += bal;
    }

    const currentLiquid = cashTotal - liabilitiesTotal;
    const currentNetWorth = cashTotal + investTotal - liabilitiesTotal;

    // 2. Determine timeframe days
    const daysInTimeframe =
      timeframe === '1M'
        ? 30
        : timeframe === '3M'
          ? 90
          : timeframe === '6M'
            ? 180
            : timeframe === 'ALL'
              ? 730
              : 365;

    const today = new Date();
    const cutoffDate = new Date(
      today.getTime() - daysInTimeframe * 24 * 60 * 60 * 1000,
    );
    const cutoffDateStr = cutoffDate.toISOString().split('T')[0];

    // 3. Query investment snapshots for active accounts
    const investSnapshots = await this.db
      .select({
        date: portfolioSnapshots.date,
        total: sql<number>`sum(${portfolioSnapshots.balance})`,
      })
      .from(portfolioSnapshots)
      .innerJoin(accounts, eq(portfolioSnapshots.accountId, accounts.id))
      .where(
        and(
          eq(portfolioSnapshots.userId, userId),
          eq(accounts.isHidden, false),
          gte(portfolioSnapshots.date, cutoffDateStr),
        ),
      )
      .groupBy(portfolioSnapshots.date);

    const investByDate = new Map<string, number>();
    for (const s of investSnapshots) {
      investByDate.set(s.date, Number(s.total) || 0);
    }

    // 4. Query daily net transactions on active accounts
    const dailyTransactions = await this.db
      .select({
        date: transactions.date,
        netAmount: sql<number>`sum(${transactions.amount})`,
      })
      .from(transactions)
      .innerJoin(accounts, eq(transactions.accountId, accounts.id))
      .where(
        and(
          eq(transactions.userId, userId),
          eq(accounts.isHidden, false),
          gte(transactions.date, cutoffDateStr),
        ),
      )
      .groupBy(transactions.date);

    const txByDate = new Map<string, number>();
    for (const t of dailyTransactions) {
      txByDate.set(t.date, Number(t.netAmount) || 0);
    }

    // 5. Construct daily points walking backward from today
    const rawDaily: { date: string; value: number }[] = [];
    let walkingLiquid = currentLiquid;

    for (let i = 0; i <= daysInTimeframe; i++) {
      const d = new Date(today.getTime() - i * 24 * 60 * 60 * 1000);
      const dateStr = d.toISOString().split('T')[0];

      const dayInvest = investByDate.get(dateStr) ?? investTotal;
      const dayNetWorth = dayInvest + walkingLiquid;

      rawDaily.push({
        date: dateStr,
        value: Math.round(dayNetWorth * 100) / 100,
      });

      if (txByDate.has(dateStr)) {
        walkingLiquid += Number(txByDate.get(dateStr) || 0);
      }
    }

    const fullHistory = rawDaily.reverse();

    // Sample points for smooth UI rendering if timeframe is long
    const step = daysInTimeframe > 180 ? Math.floor(daysInTimeframe / 60) : 1;
    const history: { date: string; value: number }[] = [];
    for (let i = 0; i < fullHistory.length; i += step) {
      history.push(fullHistory[i]);
    }
    // Always include the latest point today
    if (
      history[history.length - 1].date !==
      fullHistory[fullHistory.length - 1].date
    ) {
      history.push(fullHistory[fullHistory.length - 1]);
    }

    const startingNetWorth =
      history.length > 0 ? history[0].value : currentNetWorth;
    const changeAmount =
      Math.round((currentNetWorth - startingNetWorth) * 100) / 100;
    const changePercent =
      startingNetWorth > 0
        ? Math.round((changeAmount / startingNetWorth) * 100 * 10) / 10
        : 0;

    return {
      timeframe,
      currentNetWorth: Math.round(currentNetWorth * 100) / 100,
      startingNetWorth: Math.round(startingNetWorth * 100) / 100,
      changeAmount,
      changePercent,
      cashTotal: Math.round(cashTotal * 100) / 100,
      investTotal: Math.round(investTotal * 100) / 100,
      liabilitiesTotal: Math.round(liabilitiesTotal * 100) / 100,
      hasAccounts: true,
      history,
    };
  }
}
