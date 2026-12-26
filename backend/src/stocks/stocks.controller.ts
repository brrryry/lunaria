import { Controller, Get, Param, Query } from '@nestjs/common';
import { StocksService } from './stocks.service.js';
import { CurrentUserId } from '../auth/auth.decorators.js';

@Controller('stocks')
export class StocksController {
  constructor(private readonly stocksService: StocksService) {}

  @Get('portfolio')
  async getPortfolio(
    @CurrentUserId() userId: string,
    @Query('timeframe') timeframe?: string,
  ) {
    return this.stocksService.getPortfolioHistory(userId, timeframe);
  }

  @Get('net-worth')
  async getNetWorth(
    @CurrentUserId() userId: string,
    @Query('timeframe') timeframe?: string,
  ) {
    return this.stocksService.getNetWorthHistory(userId, timeframe);
  }

  @Get('holdings')
  async getHoldings(@CurrentUserId() userId: string) {
    return this.stocksService.getHoldings(userId);
  }

  @Get('ticker/:symbol')
  async getTicker(@Param('symbol') symbol: string) {
    return this.stocksService.getTickerHistory(symbol);
  }

  @Get('activity')
  async getActivity(
    @CurrentUserId() userId: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.stocksService.getInvestmentTransactions(
      userId,
      limit ? parseInt(limit, 10) : 50,
      offset ? parseInt(offset, 10) : 0,
    );
  }
}
