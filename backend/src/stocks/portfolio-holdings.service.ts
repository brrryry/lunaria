import { Inject, Injectable } from '@nestjs/common';
import {
  LunariaDb,
  priceSnapshots,
  securityHoldings,
  accounts,
  investmentTransactions,
} from '@lunaria/db';
import { desc, eq, and } from 'drizzle-orm';
import { DATABASE_TOKEN } from '../database/database.module.js';

@Injectable()
export class PortfolioHoldingsService {
  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  async getHoldings(userId: string) {
    const rawHoldings = await this.db
      .select({
        id: securityHoldings.id,
        userId: securityHoldings.userId,
        accountId: securityHoldings.accountId,
        accountName: accounts.name,
        institutionName: accounts.institutionName,
        securityId: securityHoldings.securityId,
        tickerSymbol: securityHoldings.tickerSymbol,
        name: securityHoldings.name,
        quantity: securityHoldings.quantity,
        costBasis: securityHoldings.costBasis,
        institutionPrice: securityHoldings.institutionPrice,
        institutionValue: securityHoldings.institutionValue,
        currency: securityHoldings.currency,
        lastUpdated: securityHoldings.lastUpdated,
        createdAt: securityHoldings.createdAt,
      })
      .from(securityHoldings)
      .innerJoin(accounts, eq(securityHoldings.accountId, accounts.id))
      .where(
        and(
          eq(securityHoldings.userId, userId),
          eq(accounts.isHidden, false),
        ),
      );

    return rawHoldings.map((h) => {
      const value = Number(h.institutionValue) || 0;
      const basis = h.costBasis != null ? Number(h.costBasis) : null;
      const gainAmount =
        basis != null ? Math.round((value - basis) * 100) / 100 : null;
      const gainPercent =
        basis != null && basis > 0
          ? Math.round(((value - basis) / basis) * 1000) / 10
          : null;

      return {
        ...h,
        unrealizedGain: gainAmount,
        unrealizedGainPercent: gainPercent,
      };
    });
  }

  async getInvestmentTransactions(userId: string, limit = 50, offset = 0) {
    const rows = await this.db
      .select({
        id: investmentTransactions.id,
        accountId: investmentTransactions.accountId,
        accountName: accounts.name,
        institutionName: accounts.institutionName,
        securityId: investmentTransactions.securityId,
        date: investmentTransactions.date,
        name: investmentTransactions.name,
        quantity: investmentTransactions.quantity,
        price: investmentTransactions.price,
        amount: investmentTransactions.amount,
        fees: investmentTransactions.fees,
        type: investmentTransactions.type,
        subtype: investmentTransactions.subtype,
        currency: investmentTransactions.currency,
        createdAt: investmentTransactions.createdAt,
      })
      .from(investmentTransactions)
      .innerJoin(accounts, eq(investmentTransactions.accountId, accounts.id))
      .where(
        and(
          eq(investmentTransactions.userId, userId),
          eq(accounts.isHidden, false),
        ),
      )
      .orderBy(desc(investmentTransactions.date))
      .limit(limit)
      .offset(offset);

    const userHoldings = await this.getHoldings(userId);
    const secTickerMap = new Map(
      userHoldings.map((h) => [h.securityId, h.tickerSymbol]),
    );

    return rows.map((r) => ({
      ...r,
      tickerSymbol: r.securityId ? secTickerMap.get(r.securityId) || null : null,
    }));
  }

  async getTickerHistory(ticker: string) {
    return this.db
      .select()
      .from(priceSnapshots)
      .where(eq(priceSnapshots.ticker, ticker.toUpperCase()))
      .orderBy(desc(priceSnapshots.time))
      .limit(90);
  }
}
