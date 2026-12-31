import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LunariaDb,
  accounts,
  priceSnapshots,
  portfolioSnapshots,
  investmentTransactions,
} from '@lunaria/db';
import { asc, eq, and, gte, lte, sql } from 'drizzle-orm';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { PortfolioHoldingsService } from './portfolio-holdings.service.js';
import { PortfolioSnapshotsService } from './portfolio-snapshots.service.js';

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
export class PortfolioPerformanceService {
  private readonly logger = new Logger(PortfolioPerformanceService.name);

  constructor(
    private readonly config: ConfigService,
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
    private readonly holdingsService: PortfolioHoldingsService,
    private readonly snapshotsService: PortfolioSnapshotsService,
  ) {}

  private round2(value: number): number {
    return Math.round(value * 100) / 100;
  }

  /**
   * Computes net external cash flow for an investment transaction so TWR
   * strips user deposits/buys and withdrawals/sells while keeping dividend
   * reinvestments (DRIP) as investment return.
   */
  private computeExternalCashFlow(tx: {
    type: string;
    subtype?: string | null;
    name?: string | null;
    securityId?: string | null;
    amount: number;
    quantity: number;
    price: number;
  }): number {
    const type = (tx.type || '').toLowerCase();
    const sub = (tx.subtype || '').toLowerCase();
    const name = (tx.name || '').toLowerCase();
    const isDrip =
      sub.includes('dividend') ||
      sub.includes('reinvest') ||
      name.includes('reinvest');

    const magnitude =
      Math.abs(Number(tx.amount) || 0) ||
      Math.abs((Number(tx.quantity) || 0) * (Number(tx.price) || 0));
    if (magnitude === 0) return 0;

    if (type === 'buy') {
      return isDrip ? 0 : magnitude;
    }
    if (type === 'sell') {
      return -magnitude;
    }
    if (type === 'transfer' && tx.securityId && (Number(tx.quantity) || 0) !== 0) {
      return (Number(tx.quantity) || 0) > 0 ? magnitude : -magnitude;
    }
    return 0;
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

  private downsampleSeries<T>(
    series: T[],
    maxPoints = MAX_HISTORY_POINTS,
  ): T[] {
    if (series.length <= maxPoints) {
      return series;
    }
    const result: T[] = [];
    const lastIdx = series.length - 1;
    const segments = maxPoints - 1;
    let lastPickedIdx = -1;
    for (let i = 0; i < maxPoints; i++) {
      const idx =
        i === maxPoints - 1 ? lastIdx : Math.round((i * lastIdx) / segments);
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
        if (
          typeof bar.t !== 'number' ||
          typeof bar.c !== 'number' ||
          bar.c <= 0
        ) {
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
      while (
        barIdx < sortedBarDates.length &&
        sortedBarDates[barIdx] <= dateStr
      ) {
        currentClose = priceByDate.get(sortedBarDates[barIdx])!;
        barIdx++;
      }
      percents.push(
        this.round2(((currentClose - baselineClose) / baselineClose) * 100),
      );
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
      investAccounts.reduce(
        (sum, a) => sum + (Number(a.currentBalance) || 0),
        0,
      ),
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
      maxPlaidDays = Math.max(
        30,
        Math.round((nowTime - earliestTime) / DAY_MS),
      );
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
      activeTimeframe === '1M'
        ? 30
        : activeTimeframe === '3M'
          ? 90
          : activeTimeframe === '6M'
            ? 180
            : activeTimeframe === '1Y'
              ? 365
              : activeTimeframe === '3Y'
                ? 1095
                : activeTimeframe === '5Y'
                  ? 1825
                  : maxPlaidDays;

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysInTimeframe);
    const cutoffDateStr = cutoffDate.toISOString().split('T')[0];

    await this.snapshotsService.ensureAccountSnapshots(
      userId,
      investAccounts,
      todayStr,
      cutoffDateStr,
      daysInTimeframe,
    );

    const [userHoldings, rawSnapshots, rawInvestTxs] = await Promise.all([
      this.holdingsService.getHoldings(userId),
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
      this.db
        .select({
          accountId: investmentTransactions.accountId,
          securityId: investmentTransactions.securityId,
          date: investmentTransactions.date,
          name: investmentTransactions.name,
          quantity: investmentTransactions.quantity,
          price: investmentTransactions.price,
          amount: investmentTransactions.amount,
          type: investmentTransactions.type,
          subtype: investmentTransactions.subtype,
        })
        .from(investmentTransactions)
        .where(
          and(
            eq(investmentTransactions.userId, userId),
            gte(investmentTransactions.date, cutoffDateStr),
          ),
        )
        .orderBy(asc(investmentTransactions.date)),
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
        ? Math.round(
            ((totalHoldingsValue - totalCostBasis) / totalCostBasis) * 1000,
          ) / 10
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

    const activeAccountIds = new Set(investAccounts.map((a) => a.id));
    const flowByDate = new Map<string, number>();
    for (const tx of rawInvestTxs) {
      if (!activeAccountIds.has(tx.accountId)) continue;
      if (tx.date < cutoffDateStr) continue;
      const flow = this.computeExternalCashFlow(tx);
      if (flow !== 0) {
        flowByDate.set(tx.date, (flowByDate.get(tx.date) ?? 0) + flow);
      }
    }
    const sortedFlowDates = [...flowByDate.keys()].sort();

    let twrMultiplier = 1;
    const effectiveSeriesWithTwr: Array<{
      date: string;
      value: number;
      percent: number;
    }> = effectiveSeries.map((pt, idx) => {
      if (idx === 0) {
        return { date: pt.date, value: pt.value, percent: 0 };
      }
      const prevPt = effectiveSeries[idx - 1];
      let netFlow = 0;
      for (const fDate of sortedFlowDates) {
        if (fDate > prevPt.date && fDate <= pt.date) {
          netFlow += flowByDate.get(fDate) ?? 0;
        }
      }
      if (prevPt.value > 0) {
        const periodReturn = (pt.value - netFlow - prevPt.value) / prevPt.value;
        twrMultiplier *= 1 + Math.max(-0.99, periodReturn);
      }
      return {
        date: pt.date,
        value: pt.value,
        percent: this.round2((twrMultiplier - 1) * 100),
      };
    });

    const sampledSeries = this.downsampleSeries(
      effectiveSeriesWithTwr,
      MAX_HISTORY_POINTS,
    );

    const startingValue =
      effectiveSeries.length > 0 && effectiveSeries[0].value > 0
        ? effectiveSeries[0].value
        : 0;
    const currentValue = actualInvestmentTotal;
    const changeAmount = this.round2(currentValue - startingValue);
    const changePercent =
      effectiveSeriesWithTwr.length > 0
        ? effectiveSeriesWithTwr[effectiveSeriesWithTwr.length - 1].percent
        : 0;

    const historyDates = sampledSeries.map((pt) => pt.date);
    const startDate = historyDates[0];
    const endDate = historyDates[historyDates.length - 1];

    const benchmarkSeriesList = await Promise.all(
      BENCHMARK_DEFINITIONS.map(async (def) => {
        const closes = await this.fetchBenchmarkDailyCloses(
          def.ticker,
          startDate,
          endDate,
        );
        const percents = this.alignBenchmarkReturns(historyDates, closes);
        return { def, percents };
      }),
    );

    const benchmarkPercentsByKey: Record<
      keyof PortfolioBenchmarks,
      number[] | null
    > = {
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
      percent: pt.percent,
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
}
