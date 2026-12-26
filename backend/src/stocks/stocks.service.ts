import { Injectable } from '@nestjs/common';
import { PortfolioHoldingsService } from './portfolio-holdings.service.js';
import { PortfolioSnapshotsService } from './portfolio-snapshots.service.js';
import { PortfolioPerformanceService } from './portfolio-performance.service.js';
import { NetWorthService } from './net-worth.service.js';

export type {
  BenchmarkSummary,
  PortfolioBenchmarks,
  PortfolioHistoryPoint,
} from './portfolio-performance.service.js';

@Injectable()
export class StocksService {
  constructor(
    private readonly holdingsService: PortfolioHoldingsService,
    private readonly snapshotsService: PortfolioSnapshotsService,
    private readonly performanceService: PortfolioPerformanceService,
    private readonly netWorthService: NetWorthService,
  ) {}

  async getHoldings(userId: string) {
    return this.holdingsService.getHoldings(userId);
  }

  async recordDailySnapshot(
    userId: string,
    accountId: string,
    balance: number,
    dateStr?: string,
  ) {
    return this.snapshotsService.recordDailySnapshot(
      userId,
      accountId,
      balance,
      dateStr,
    );
  }

  async reconstructHistoricalSnapshots(
    userId: string,
    accountId: string,
    currentBalance: number,
    days: number = 730,
  ) {
    return this.snapshotsService.reconstructHistoricalSnapshots(
      userId,
      accountId,
      currentBalance,
      days,
    );
  }

  async backfillHistoricalSnapshots(
    userId: string,
    accountId: string,
    currentBalance: number,
    days: number = 730,
  ) {
    return this.snapshotsService.backfillHistoricalSnapshots(
      userId,
      accountId,
      currentBalance,
      days,
    );
  }

  async getPortfolioHistory(userId: string, timeframe: string = '1Y') {
    return this.performanceService.getPortfolioHistory(userId, timeframe);
  }

  async getInvestmentTransactions(userId: string, limit = 50, offset = 0) {
    return this.holdingsService.getInvestmentTransactions(
      userId,
      limit,
      offset,
    );
  }

  async getNetWorthHistory(userId: string, timeframe: string = '1Y') {
    return this.netWorthService.getNetWorthHistory(userId, timeframe);
  }

  async getTickerHistory(ticker: string) {
    return this.holdingsService.getTickerHistory(ticker);
  }
}
