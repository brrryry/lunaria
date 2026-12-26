import {
  Body,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
} from '@nestjs/common';
import { CategoriesService } from './categories.service.js';
import type { CreateCategoryDto, UpdateCategoryDto } from '@lunaria/types';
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
    @Body() dto: CreateCategoryDto,
  ) {
    return this.categoriesService.createCategory(userId, dto);
  }

  @Patch(':id')
  async updateCategory(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    return this.categoriesService.updateCategory(userId, id, dto);
  }

  @Delete(':id')
  async deleteCategory(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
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
    @Param('id') id: string,
  ) {
    return this.categoriesService.restoreSingleCategory(userId, id);
  }

  @Get('rules/all')
  async getCategoryRules(@CurrentUserId() userId: string) {
    return this.categoriesService.getCategoryRules(userId);
  }

  @Delete('rules/:ruleId')
  async deleteCategoryRule(
    @CurrentUserId() userId: string,
    @Param('ruleId') ruleId: string,
  ) {
    return this.categoriesService.deleteCategoryRule(userId, ruleId);
  }
}
