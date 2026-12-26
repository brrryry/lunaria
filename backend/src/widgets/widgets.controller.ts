import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import type { WidgetConfig } from '@lunaria/types';
import { WidgetsService } from './widgets.service.js';
import { CurrentUserId } from '../auth/auth.decorators.js';

@Controller('widgets')
export class WidgetsController {
  constructor(private readonly widgetsService: WidgetsService) {}

  @Get()
  async getLayout(@CurrentUserId() userId: string) {
    return this.widgetsService.getLayout(userId);
  }

  @Put()
  async saveLayout(
    @CurrentUserId() userId: string,
    @Body() body: { widgets: WidgetConfig[] },
  ) {
    return this.widgetsService.saveLayout(userId, body.widgets || []);
  }

  @Post('reset')
  async resetLayout(@CurrentUserId() userId: string) {
    return this.widgetsService.resetLayout(userId);
  }
}
