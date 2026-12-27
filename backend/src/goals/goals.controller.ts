import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { CurrentUserId } from '../auth/auth.decorators.js';
import { GoalsService } from './goals.service.js';
import {
  BatchTagGoalTransactionsDto,
  CreateGoalBudgetItemDto,
  CreateGoalDto,
  SyncGoalBudgetDto,
  UpdateGoalBudgetItemDto,
  UpdateGoalDto,
} from './goals.dto.js';

@Controller('goals')
export class GoalsController {
  constructor(private readonly goalsService: GoalsService) {}

  @Get()
  listGoals(@CurrentUserId() userId: string) {
    return this.goalsService.listGoals(userId);
  }

  @Post()
  createGoal(@CurrentUserId() userId: string, @Body() dto: CreateGoalDto) {
    return this.goalsService.createGoal(userId, dto);
  }

  @Patch(':id')
  updateGoal(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateGoalDto,
  ) {
    return this.goalsService.updateGoal(userId, id, dto);
  }

  @Delete(':id')
  deleteGoal(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.deleteGoal(userId, id);
  }

  @Post(':id/budget-items')
  createBudgetItem(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateGoalBudgetItemDto,
  ) {
    return this.goalsService.createBudgetItem(userId, id, dto);
  }

  @Patch(':id/budget-items/:itemId')
  updateBudgetItem(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body() dto: UpdateGoalBudgetItemDto,
  ) {
    return this.goalsService.updateBudgetItem(userId, id, itemId, dto);
  }

  @Delete(':id/budget-items/:itemId')
  deleteBudgetItem(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ) {
    return this.goalsService.deleteBudgetItem(userId, id, itemId);
  }

  @Post(':id/sync-budget')
  syncBudget(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SyncGoalBudgetDto,
  ) {
    return this.goalsService.syncToMonthlyBudget(userId, id, dto);
  }

  @Get(':id/transactions')
  getGoalTransactions(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.getGoalTransactions(userId, id);
  }

  @Get(':id/suggested-transactions')
  getSuggestedTransactions(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.goalsService.getSuggestedTransactions(userId, id);
  }

  @Post(':id/batch-tag')
  batchTagTransactions(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: BatchTagGoalTransactionsDto,
  ) {
    return this.goalsService.batchTagTransactions(userId, id, dto);
  }
}
