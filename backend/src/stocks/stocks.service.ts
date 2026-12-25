import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LunariaDb,
  priceSnapshots,
  securityHoldings,
  accounts,
  portfolioSnapshots,
  transactions,
  investmentTransactions,
} from '@lunaria/db';
import { desc, asc, eq, and, gte, lte, sql } from 'drizzle-orm';
import { DATABASE_TOKEN } from '../database/database.module.js';

export interface BenchmarkSummary {
  name: string;
  ticker: string;
  changePercent: number;
  alpha: number;
}

export interface PortfolioBenchmarks {
  sp500: BenchmarkSummary | null;
  usStocks: BenchmarkSummary | null;
  usBonds: BenchmarkSummary | null;
}

export interface PortfolioHistoryPoint {
  timestamp: string;
  value: number;
  percent: number;
  sp500Percent: number | null;
  usStocksPercent: number | null;
  usBondsPercent: number | null;
}

interface BenchmarkDefinition {
  key: keyof PortfolioBenchmarks;
  name: string;
  ticker: string;
}

const BENCHMARK_DEFINITIONS: readonly BenchmarkDefinition[] = [
  { key: 'sp500', name: 'S&P 500', ticker: 'SPY' },
  { key: 'usStocks', name: 'US Total Stock Market', ticker: 'VTI' },
  { key: 'usBonds', name: 'US Aggregate Bond Market', ticker: 'BND' },
] as const;

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_HISTORY_POINTS = 90;

@Injectable()
export class StocksService {
  private readonly logger = new Logger(StocksService.name);

  constructor(
    private readonly config: ConfigService,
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
      const gainAmount = basis != null ? Math.round((value - basis) * 100) / 100 : null;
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
      await this.recordDailySnapshot(userId, accountId, currentBalance, todayStr);
      return;
    }

    // Build price history per security from transactions and holdings
    const pricePoints = new Map<string, Array<{ date: string; price: number }>>();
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
    for (const [_, pts] of pricePoints.entries()) {
      pts.sort((a, b) => a.date.localeCompare(b.date));
    }

    const getPrice = (secId: string, dateStr: string): number => {
      const pts = pricePoints.get(secId);
      if (!pts || pts.length === 0) return 1;
      if (dateStr <= pts[0].date) return pts[0].price;
      if (dateStr >= pts[pts.length - 1].date) return pts[pts.length - 1].price;
      for (let i = 0; i < pts.length - 1; i++) {
        if (dateStr >= pts[i].date && dateStr <= pts[i + 1].date) {
          const d0 = new Date(pts[i].date).getTime();
          const d1 = new Date(pts[i + 1].date).getTime();
          const d = new Date(dateStr).getTime();
          if (d1 === d0) return pts[i].price;
          const ratio = (d - d0) / (d1 - d0);
          return pts[i].price + ratio * (pts[i + 1].price - pts[i].price);
        }
      }
      return pts[pts.length - 1].price;
    };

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

      let totalVal = 0;
      for (const h of holdings) {
        let sharesOnDate = Number(h.quantity) || 0;
        // Adjust for any buys or sells that occurred between dateStr and today
        for (const tx of txs) {
          if (tx.securityId === h.securityId && tx.date > dateStr) {
            if (tx.type === 'buy') {
              sharesOnDate -= Number(tx.quantity) || 0;
            } else if (tx.type === 'sell') {
              sharesOnDate += Math.abs(Number(tx.quantity) || 0);
            }
          }
        }
        sharesOnDate = Math.max(0, sharesOnDate);
        const price = getPrice(h.securityId, dateStr);
        totalVal += sharesOnDate * price;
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

  private round2(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private daysBetween(earlierDateStr: string, laterDateStr: string): number {
    const earlier = new Date(`${earlierDateStr}T00:00:00.000Z`).getTime();
    const later = new Date(`${laterDateStr}T00:00:00.000Z`).getTime();
    return (later - earlier) / DAY_MS;
  }

  private getPolygonApiKey(): string | null {
    const raw = this.config.get<string>('POLYGON_API_KEY')?.trim();
    if (!raw || raw === 'your_polygon_api_key') {
      return null;
    }
    return raw;
  }

  private downsampleSeries<T>(series: T[], maxPoints = MAX_HISTORY_POINTS): T[] {
    if (series.length <= maxPoints) {
      return series;
    }
    const result: T[] = [];
    const lastIdx = series.length - 1;
    const segments = maxPoints - 1;
    let lastPickedIdx = -1;
    for (let i = 0; i < maxPoints; i++) {
      const idx = i === maxPoints - 1 ? lastIdx : Math.round((i * lastIdx) / segments);
      if (idx > lastPickedIdx) {
        result.push(series[idx]);
        lastPickedIdx = idx;
      }
    }
    return result;
  }

  private async fetchBenchmarkDailyCloses(
    ticker: string,
    startDate: string,
    endDate: string,
  ): Promise<Map<string, number> | null> {
    const startTs = new Date(`${startDate}T00:00:00.000Z`);
    const endTs = new Date(`${endDate}T23:59:59.999Z`);

    const cachedRows = await this.db
      .select({
        time: priceSnapshots.time,
        price: priceSnapshots.price,
      })
      .from(priceSnapshots)
      .where(
        and(
          eq(priceSnapshots.ticker, ticker),
          gte(priceSnapshots.time, startTs),
          lte(priceSnapshots.time, endTs),
        ),
      )
      .orderBy(asc(priceSnapshots.time));

    const priceByDate = new Map<string, number>();
    for (const row of cachedRows) {
      const price = Number(row.price);
      if (!Number.isFinite(price) || price <= 0) continue;
      const dateStr = (row.time instanceof Date ? row.time : new Date(row.time))
        .toISOString()
        .split('T')[0];
      priceByDate.set(dateStr, price);
    }

    const cachedDates = [...priceByDate.keys()].sort();
    const isStale =
      cachedDates.length === 0 ||
      this.daysBetween(startDate, cachedDates[0]) > 7 ||
      this.daysBetween(cachedDates[cachedDates.length - 1], endDate) > 3;

    if (!isStale) {
      return priceByDate;
    }

    const apiKey = this.getPolygonApiKey();
    if (!apiKey) {
      return priceByDate.size > 0 ? priceByDate : null;
    }

    const url = `https://api.polygon.io/v2/aggs/ticker/${encodeURIComponent(
      ticker,
    )}/range/1/day/${startDate}/${endDate}?adjusted=true&sort=asc&limit=50000&apiKey=${encodeURIComponent(
      apiKey,
    )}`;

    try {
      const response = await fetch(url);
      if (!response.ok) {
        this.logger.warn(
          `Polygon benchmark fetch failed for ${ticker} (${startDate}..${endDate}): HTTP ${response.status}`,
        );
        return priceByDate.size > 0 ? priceByDate : null;
      }

      const payload = (await response.json()) as {
        results?: Array<{ t?: unknown; c?: unknown }>;
      };
      const results = Array.isArray(payload?.results) ? payload.results : [];
      if (results.length === 0) {
        return priceByDate.size > 0 ? priceByDate : null;
      }

      const newRowsToPersist: Array<{
        time: Date;
        ticker: string;
        price: number;
        source: string;
      }> = [];

      for (const bar of results) {
        if (typeof bar.t !== 'number' || typeof bar.c !== 'number' || bar.c <= 0) {
          continue;
        }
        const dateStr = new Date(bar.t).toISOString().split('T')[0];
        if (!priceByDate.has(dateStr)) {
          newRowsToPersist.push({
            time: new Date(`${dateStr}T00:00:00.000Z`),
            ticker,
            price: bar.c,
            source: 'polygon',
          });
        }
        priceByDate.set(dateStr, bar.c);
      }

      if (newRowsToPersist.length > 0) {
        for (let i = 0; i < newRowsToPersist.length; i += 100) {
          await this.db
            .insert(priceSnapshots)
            .values(newRowsToPersist.slice(i, i + 100));
        }
      }

      return priceByDate.size > 0 ? priceByDate : null;
    } catch (error) {
      this.logger.warn(
        `Polygon benchmark fetch error for ${ticker}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return priceByDate.size > 0 ? priceByDate : null;
    }
  }

  private alignBenchmarkReturns(
    historyDates: string[],
    priceByDate: Map<string, number> | null,
  ): number[] | null {
    if (!priceByDate || priceByDate.size === 0 || historyDates.length === 0) {
      return null;
    }

    const sortedBarDates = [...priceByDate.keys()].sort();
    let baselineClose: number | null = null;
    for (const barDate of sortedBarDates) {
      if (barDate <= historyDates[0]) {
        baselineClose = priceByDate.get(barDate) ?? null;
      } else {
        break;
      }
    }
    if (baselineClose === null) {
      baselineClose = priceByDate.get(sortedBarDates[0]) ?? null;
    }
    if (!baselineClose || baselineClose <= 0) {
      return null;
    }

    const percents: number[] = [];
    let barIdx = 0;
    let currentClose = baselineClose;

    for (const dateStr of historyDates) {
      while (barIdx < sortedBarDates.length && sortedBarDates[barIdx] <= dateStr) {
        currentClose = priceByDate.get(sortedBarDates[barIdx])!;
        barIdx++;
      }
      percents.push(this.round2(((currentClose - baselineClose) / baselineClose) * 100));
    }

    return percents;
  }

  async getPortfolioHistory(userId: string, timeframe: string = '1Y') {
    const investAccounts = await this.db
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.type, 'investment'),
          eq(accounts.isHidden, false),
        ),
      );

    const actualInvestmentTotal = this.round2(
      investAccounts.reduce((sum, a) => sum + (Number(a.currentBalance) || 0), 0),
    );

    if (investAccounts.length === 0 || actualInvestmentTotal === 0) {
      return {
        timeframe,
        currentValue: 0,
        startingValue: 0,
        changeAmount: 0,
        changePercent: 0,
        hasInvestments: false,
        accounts: [],
        benchmarks: {
          sp500: null,
          usStocks: null,
          usBonds: null,
        } satisfies PortfolioBenchmarks,
        history: [] as PortfolioHistoryPoint[],
      };
    }

    const todayStr = new Date().toISOString().split('T')[0];

    const earliestTx = await this.db
      .select({ minDate: sql<string>`min(${investmentTransactions.date})` })
      .from(investmentTransactions)
      .where(eq(investmentTransactions.userId, userId));

    const earliestPlaidDateStr = earliestTx[0]?.minDate || null;
    const nowTime = new Date().getTime();
    let maxPlaidDays = 365;

    if (earliestPlaidDateStr) {
      const earliestTime = new Date(earliestPlaidDateStr).getTime();
      maxPlaidDays = Math.max(30, Math.round((nowTime - earliestTime) / DAY_MS));
    }

    const availableTimeframes: string[] = ['1M'];
    if (maxPlaidDays >= 90) availableTimeframes.push('3M');
    if (maxPlaidDays >= 180) availableTimeframes.push('6M');
    if (maxPlaidDays >= 365) availableTimeframes.push('1Y');
    if (maxPlaidDays >= 1095) availableTimeframes.push('3Y');
    if (maxPlaidDays >= 1825) availableTimeframes.push('5Y');
    availableTimeframes.push('ALL');

    const activeTimeframe = availableTimeframes.includes(timeframe)
      ? timeframe
      : availableTimeframes.includes('1Y')
      ? '1Y'
      : 'ALL';

    const daysInTimeframe =
      activeTimeframe === '1M' ? 30 :
      activeTimeframe === '3M' ? 90 :
      activeTimeframe === '6M' ? 180 :
      activeTimeframe === '1Y' ? 365 :
      activeTimeframe === '3Y' ? 1095 :
      activeTimeframe === '5Y' ? 1825 :
      maxPlaidDays;

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysInTimeframe);
    const cutoffDateStr = cutoffDate.toISOString().split('T')[0];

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

    const [userHoldings, rawSnapshots] = await Promise.all([
      this.getHoldings(userId),
      this.db
        .select({
          date: portfolioSnapshots.date,
          total: sql<number>`sum(${portfolioSnapshots.balance})`,
        })
        .from(portfolioSnapshots)
        .innerJoin(accounts, eq(portfolioSnapshots.accountId, accounts.id))
        .where(
          and(
            eq(portfolioSnapshots.userId, userId),
            eq(accounts.type, 'investment'),
            eq(accounts.isHidden, false),
            gte(portfolioSnapshots.date, cutoffDateStr),
          ),
        )
        .groupBy(portfolioSnapshots.date)
        .orderBy(asc(portfolioSnapshots.date)),
    ]);

    let totalCostBasis = 0;
    let totalHoldingsValue = 0;
    for (const h of userHoldings) {
      if (h.costBasis && Number(h.costBasis) > 0) {
        totalCostBasis += Number(h.costBasis);
        totalHoldingsValue += Number(h.institutionValue);
      }
    }
    const totalUnrealizedGain =
      totalCostBasis > 0
        ? this.round2(totalHoldingsValue - totalCostBasis)
        : 0;
    const totalUnrealizedGainPercent =
      totalCostBasis > 0
        ? Math.round(((totalHoldingsValue - totalCostBasis) / totalCostBasis) * 1000) / 10
        : 0;

    const dailySeries: Array<{ date: string; value: number }> =
      rawSnapshots.length > 0
        ? rawSnapshots.map((row) => ({
            date: row.date,
            value: this.round2(Number(row.total) || 0),
          }))
        : [{ date: todayStr, value: actualInvestmentTotal }];

    const firstPositiveIdx = dailySeries.findIndex((pt) => pt.value > 0);
    const effectiveSeries =
      firstPositiveIdx >= 0 ? dailySeries.slice(firstPositiveIdx) : dailySeries;

    const sampledSeries = this.downsampleSeries(effectiveSeries, MAX_HISTORY_POINTS);

    const startingValue =
      effectiveSeries.length > 0 && effectiveSeries[0].value > 0
        ? effectiveSeries[0].value
        : 0;
    const currentValue = actualInvestmentTotal;
    const changeAmount = this.round2(currentValue - startingValue);
    const changePercent =
      startingValue > 0
        ? this.round2(((currentValue - startingValue) / startingValue) * 100)
        : 0;

    const historyDates = sampledSeries.map((pt) => pt.date);
    const startDate = historyDates[0];
    const endDate = historyDates[historyDates.length - 1];

    const benchmarkSeriesList = await Promise.all(
      BENCHMARK_DEFINITIONS.map(async (def) => {
        const closes = await this.fetchBenchmarkDailyCloses(def.ticker, startDate, endDate);
        const percents = this.alignBenchmarkReturns(historyDates, closes);
        return { def, percents };
      }),
    );

    const benchmarkPercentsByKey: Record<keyof PortfolioBenchmarks, number[] | null> = {
      sp500: null,
      usStocks: null,
      usBonds: null,
    };
    const benchmarks: PortfolioBenchmarks = {
      sp500: null,
      usStocks: null,
      usBonds: null,
    };

    for (const { def, percents } of benchmarkSeriesList) {
      benchmarkPercentsByKey[def.key] = percents;
      if (percents && percents.length > 0) {
        const benchChangePercent = percents[percents.length - 1];
        benchmarks[def.key] = {
          name: def.name,
          ticker: def.ticker,
          changePercent: benchChangePercent,
          alpha: this.round2(changePercent - benchChangePercent),
        };
      }
    }

    const history: PortfolioHistoryPoint[] = sampledSeries.map((pt, idx) => ({
      timestamp: pt.date,
      value: pt.value,
      percent:
        startingValue > 0
          ? this.round2(((pt.value - startingValue) / startingValue) * 100)
          : 0,
      sp500Percent: benchmarkPercentsByKey.sp500?.[idx] ?? null,
      usStocksPercent: benchmarkPercentsByKey.usStocks?.[idx] ?? null,
      usBondsPercent: benchmarkPercentsByKey.usBonds?.[idx] ?? null,
    }));

    return {
      timeframe: activeTimeframe,
      availableTimeframes,
      maxHistoryDays: maxPlaidDays,
      earliestHistoryDate: earliestPlaidDateStr ?? startDate ?? null,
      currentValue,
      startingValue,
      changeAmount,
      changePercent,
      totalCostBasis: this.round2(totalCostBasis),
      totalUnrealizedGain,
      totalUnrealizedGainPercent,
      hasInvestments: true,
      accounts: investAccounts,
      benchmarks,
      history,
    };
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

  async getNetWorthHistory(userId: string, timeframe: string = '1Y') {
    // 1. Fetch all active tracked accounts for user
    const userAccounts = await this.db
      .select()
      .from(accounts)
      .where(
        and(
          eq(accounts.userId, userId),
          eq(accounts.isHidden, false),
        ),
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
      else if (acc.type === 'credit' || acc.type === 'loan') liabilitiesTotal += bal;
    }

    const currentLiquid = cashTotal - liabilitiesTotal;
    const currentNetWorth = cashTotal + investTotal - liabilitiesTotal;

    // 2. Determine timeframe days
    const daysInTimeframe =
      timeframe === '1M' ? 30 :
      timeframe === '3M' ? 90 :
      timeframe === '6M' ? 180 :
      timeframe === 'ALL' ? 730 : 365;

    const today = new Date();
    const cutoffDate = new Date(today.getTime() - daysInTimeframe * 24 * 60 * 60 * 1000);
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
    if (history[history.length - 1].date !== fullHistory[fullHistory.length - 1].date) {
      history.push(fullHistory[fullHistory.length - 1]);
    }

    const startingNetWorth = history.length > 0 ? history[0].value : currentNetWorth;
    const changeAmount = Math.round((currentNetWorth - startingNetWorth) * 100) / 100;
    const changePercent =
      startingNetWorth > 0
        ? Math.round(((changeAmount / startingNetWorth) * 100) * 10) / 10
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

  async getTickerHistory(ticker: string) {
    return this.db
      .select()
      .from(priceSnapshots)
      .where(eq(priceSnapshots.ticker, ticker.toUpperCase()))
      .orderBy(desc(priceSnapshots.time))
      .limit(90);
  }
}
