import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { CategoriesService } from './categories.service.js';
import {
  CreateCategoryClassDto,
  CreateTransactionRuleClassDto,
  UpdateCategoryClassDto,
} from './categories.dto.js';
import { CurrentUserId } from '../auth/auth.decorators.js';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  async getCategories(@CurrentUserId() userId: string) {
    return this.categoriesService.getCategories(userId);
  }

  @Get('excluded')
  async getExcludedCategories(@CurrentUserId() userId: string) {
    return this.categoriesService.getExcludedCategories(userId);
  }

  @Post()
  async createCategory(
    @CurrentUserId() userId: string,
    @Body() dto: CreateCategoryClassDto,
  ) {
    return this.categoriesService.createCategory(userId, dto);
  }

  @Patch(':id')
  async updateCategory(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryClassDto,
  ) {
    return this.categoriesService.updateCategory(userId, id, dto);
  }

  @Delete(':id')
  async deleteCategory(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('reassignTo') reassignTo?: string,
  ) {
    return this.categoriesService.deleteCategory(userId, id, reassignTo);
  }

  @Post('restore-defaults')
  async restoreDefaultCategories(@CurrentUserId() userId: string) {
    return this.categoriesService.restoreDefaultCategories(userId);
  }

  @Post(':id/restore')
  async restoreSingleCategory(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.categoriesService.restoreSingleCategory(userId, id);
  }

  @Get('rules')
  async getTransactionRules(@CurrentUserId() userId: string) {
    return this.categoriesService.getRules(userId);
  }

  @Post('rules')
  async createTransactionRule(
    @CurrentUserId() userId: string,
    @Body() dto: CreateTransactionRuleClassDto,
  ) {
    return this.categoriesService.createRule(userId, dto);
  }

  @Post('rules/apply')
  async applyTransactionRules(@CurrentUserId() userId: string) {
    return this.categoriesService.applyRulesToExistingTransactions(userId);
  }

  @Delete('rules/tx/:id')
  async deleteTransactionRule(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.categoriesService.deleteRule(userId, id);
  }

  @Get('rules/all')
  async getCategoryRules(@CurrentUserId() userId: string) {
    return this.categoriesService.getCategoryRules(userId);
  }

  @Delete('rules/:ruleId')
  async deleteCategoryRule(
    @CurrentUserId() userId: string,
    @Param('ruleId', ParseUUIDPipe) ruleId: string,
  ) {
    return this.categoriesService.deleteCategoryRule(userId, ruleId);
  }
}
