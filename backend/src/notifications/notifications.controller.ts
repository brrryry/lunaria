import {
  Controller,
  Get,
  Put,
  Patch,
  Post,
  Delete,
  Param,
  ParseUUIDPipe,
  Body,
} from '@nestjs/common';
import { NotificationsService } from './notifications.service.js';
import { PushService } from './push.service.js';
import {
  PushSubscriptionClassDto,
  UnsubscribePushDto,
  UpdatePreferencesClassDto,
} from './notifications.dto.js';
import { CurrentUserId, Public } from '../auth/auth.decorators.js';

@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
    private readonly pushService: PushService,
  ) {}

  @Public()
  @Get('push/vapid-public-key')
  getVapidPublicKey() {
    return this.pushService.getVapidPublicKey();
  }

  @Post('push/subscribe')
  async subscribePush(
    @CurrentUserId() userId: string,
    @Body() dto: PushSubscriptionClassDto,
  ) {
    return this.pushService.registerSubscription(userId, dto);
  }

  @Post('push/unsubscribe')
  async unsubscribePush(
    @CurrentUserId() userId: string,
    @Body() body: UnsubscribePushDto,
  ) {
    return this.pushService.unregisterSubscription(userId, body.token);
  }

  @Get()
  async getNotifications(@CurrentUserId() userId: string) {
    return this.notificationsService.getNotifications(userId);
  }

  @Get('preferences')
  async getPreferences(@CurrentUserId() userId: string) {
    return this.notificationsService.getPreferences(userId);
  }

  @Put('preferences')
  async updatePreferences(
    @CurrentUserId() userId: string,
    @Body() dto: UpdatePreferencesClassDto,
  ) {
    return this.notificationsService.updatePreferences(userId, dto);
  }

  @Patch(':id/read')
  async markAsRead(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.markAsRead(userId, id);
  }

  @Post('mark-all-read')
  async markAllAsRead(@CurrentUserId() userId: string) {
    return this.notificationsService.markAllAsRead(userId);
  }

  @Delete(':id')
  async dismissNotification(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificationsService.dismissNotification(userId, id);
  }

  @Delete()
  async clearAllNotifications(@CurrentUserId() userId: string) {
    return this.notificationsService.clearAllNotifications(userId);
  }
}
