import {
  Controller,
  Get,
  Put,
  Post,
  Body,
  Query,
} from '@nestjs/common';
import { BudgetService } from './budget.service.js';
import { UpdateBudgetDto } from '@lunaria/types';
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
    @Body() dto: UpdateBudgetDto,
  ) {
    return this.budgetService.upsertBudget(userId, dto);
  }

  @Post('copy-previous')
  async copyPreviousMonth(
    @CurrentUserId() userId: string,
    @Body() body: { month: string },
  ) {
    return this.budgetService.copyPreviousMonth(userId, body.month);
  }
}
