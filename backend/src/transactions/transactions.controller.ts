import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
} from '@nestjs/common';
import { TransactionsService } from './transactions.service.js';
import { CurrentUserId } from '../auth/auth.decorators.js';

@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @Post('reconcile')
  async reconcileTransactions(@CurrentUserId() userId: string) {
    return this.transactionsService.reconcilePendingTransactions(userId);
  }

  @Get()
  async getTransactions(
    @CurrentUserId() userId: string,
    @Query('accountId') accountId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
    @Query('category') category?: string,
    @Query('search') search?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.transactionsService.getTransactions(userId, {
      accountId,
      startDate,
      endDate,
      category,
      search,
      limit: limit ? parseInt(limit, 10) : 50,
      offset: offset ? parseInt(offset, 10) : 0,
    });
  }

  @Get('accounts')
  async getAccounts(@CurrentUserId() userId: string) {
    return this.transactionsService.getAccounts(userId);
  }

  @Patch('accounts/:id')
  async updateAccount(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: { isHidden?: boolean; creditLimit?: number | null },
  ) {
    return this.transactionsService.updateAccount(id, userId, dto);
  }

  @Delete('accounts/:id')
  async deleteAccount(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.transactionsService.deleteAccount(id, userId);
  }

  @Get('spending-summary')
  async getSpendingSummary(
    @CurrentUserId() userId: string,
    @Query('excludeTransfers') excludeTransfers?: string,
  ) {
    const shouldExclude = excludeTransfers !== 'false';
    return this.transactionsService.getSpendingSummary(userId, shouldExclude);
  }

  @Get('rules')
  async getCategoryRules(@CurrentUserId() userId: string) {
    return this.transactionsService.getCategoryRules(userId);
  }

  @Patch(':id/category')
  async updateCategory(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body()
    dto: { category: string; subCategory?: string; applyToAllMerchant?: boolean },
  ) {
    return this.transactionsService.updateCategory(id, userId, dto);
  }
}
