import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  ParseUUIDPipe,
  Body,
  Query,
} from '@nestjs/common';
import { TransactionsService } from './transactions.service.js';
import {
  UpdateAccountDto,
  UpdateTransactionCategoryClassDto,
  UpdateTransactionGoalDto,
} from './transactions.dto.js';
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
    const parsedLimit = limit !== undefined ? parseInt(limit, 10) : 50;
    const parsedOffset = offset !== undefined ? parseInt(offset, 10) : 0;
    const safeLimit = Math.min(Math.max(Number.isFinite(parsedLimit) ? parsedLimit : 50, 1), 2000);
    const safeOffset = Math.max(Number.isFinite(parsedOffset) ? parsedOffset : 0, 0);

    return this.transactionsService.getTransactions(userId, {
      accountId,
      startDate,
      endDate,
      category,
      search,
      limit: safeLimit,
      offset: safeOffset,
    });
  }

  @Get('accounts')
  async getAccounts(@CurrentUserId() userId: string) {
    return this.transactionsService.getAccounts(userId);
  }

  @Patch('accounts/:id')
  async updateAccount(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAccountDto,
  ) {
    return this.transactionsService.updateAccount(id, userId, dto);
  }

  @Delete('accounts/:id')
  async deleteAccount(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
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
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTransactionCategoryClassDto,
  ) {
    return this.transactionsService.updateCategory(id, userId, {
      ...dto,
      subCategory: dto.subCategory ?? undefined,
    });
  }

  @Patch(':id/goal')
  async updateTransactionGoal(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTransactionGoalDto,
  ) {
    return this.transactionsService.updateTransactionGoal(id, userId, dto);
  }
}
