import {
  Controller,
  Get,
  Put,
  Post,
  Patch,
  Body,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { BudgetService } from './budget.service.js';
import {
  CopyPreviousMonthDto,
  RemoveBudgetCategoryDto,
  SmartSetupBudgetDto,
  ToggleTransactionBudgetExclusionDto,
  UpdateBudgetClassDto,
  UpdateTransactionBudgetMonthDto,
} from './budget.dto.js';
import { CurrentUserId } from '../auth/auth.decorators.js';

@Controller('budget')
export class BudgetController {
  constructor(private readonly budgetService: BudgetService) {}

  @Get()
  async getBudget(
    @CurrentUserId() userId: string,
    @Query('month') month?: string,
  ) {
    return this.budgetService.getMonthlyBudget(userId, month);
  }

  @Put()
  async updateBudget(
    @CurrentUserId() userId: string,
    @Body() dto: UpdateBudgetClassDto,
  ) {
    return this.budgetService.upsertBudget(userId, dto);
  }

  @Post('copy-previous')
  async copyPreviousMonth(
    @CurrentUserId() userId: string,
    @Body() body: CopyPreviousMonthDto,
  ) {
    return this.budgetService.copyPreviousMonth(userId, body.month);
  }

  @Post('smart-setup')
  async smartSetupMonth(
    @CurrentUserId() userId: string,
    @Body() body: SmartSetupBudgetDto,
  ) {
    return this.budgetService.smartSetupMonth(
      userId,
      body.month,
      body.adjustFuture !== false,
    );
  }

  @Get('transactions')
  async getEnvelopeTransactions(
    @CurrentUserId() userId: string,
    @Query('month') month?: string,
    @Query('category') category?: string,
  ) {
    return this.budgetService.getEnvelopeTransactions(userId, month, category);
  }

  @Patch('transactions/:id/exclude')
  async toggleTransactionBudgetExclusion(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ToggleTransactionBudgetExclusionDto,
  ) {
    return this.budgetService.toggleTransactionBudgetExclusion(
      userId,
      id,
      body.excludeFromBudget,
    );
  }

  @Patch('transactions/:id/budget-month')
  async updateTransactionBudgetMonth(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateTransactionBudgetMonthDto,
  ) {
    return this.budgetService.updateTransactionBudgetMonth(
      userId,
      id,
      body.budgetMonth ?? null,
    );
  }

  @Post('remove-category')
  async removeBudgetCategory(
    @CurrentUserId() userId: string,
    @Body() body: RemoveBudgetCategoryDto,
  ) {
    return this.budgetService.removeBudgetCategory(
      userId,
      body.category,
      body.reassignTo,
    );
  }
}
