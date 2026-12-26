import { Module } from '@nestjs/common';
import { StocksService } from './stocks.service.js';
import { StocksController } from './stocks.controller.js';
import { PortfolioHoldingsService } from './portfolio-holdings.service.js';
import { PortfolioSnapshotsService } from './portfolio-snapshots.service.js';
import { PortfolioPerformanceService } from './portfolio-performance.service.js';
import { NetWorthService } from './net-worth.service.js';

@Module({
  controllers: [StocksController],
  providers: [
    PortfolioHoldingsService,
    PortfolioSnapshotsService,
    PortfolioPerformanceService,
    NetWorthService,
    StocksService,
  ],
  exports: [StocksService],
})
export class StocksModule {}
