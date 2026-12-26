import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { PlaidService } from './plaid.service.js';
import type { CreateManualRecurringDto } from '@lunaria/types';
import { CurrentUserId, Public } from '../auth/auth.decorators.js';

@Controller('plaid')
export class PlaidController {
  constructor(private readonly plaidService: PlaidService) {}

  @Post('create-link-token')
  async createLinkToken(@CurrentUserId() userId: string) {
    return this.plaidService.createLinkToken(userId);
  }

  @Post('create-update-link-token/:itemId')
  async createUpdateLinkToken(
    @CurrentUserId() userId: string,
    @Param('itemId') itemId: string,
  ) {
    return this.plaidService.createUpdateLinkToken(userId, itemId);
  }

  @Post('update-mode-success/:itemId')
  async updateModeSuccess(
    @CurrentUserId() userId: string,
    @Param('itemId') itemId: string,
  ) {
    return this.plaidService.resolveUpdateModeSuccess(userId, itemId);
  }

  @Post('exchange-public-token')
  async exchangePublicToken(
    @CurrentUserId() userId: string,
    @Body('publicToken') publicToken?: string,
    @Body('metadata')
    metadata?: {
      institutionId?: string;
      institutionName?: string;
      accounts?: Array<{
        id?: string;
        name?: string;
        mask?: string;
        type?: string;
        subtype?: string;
      }>;
    },
  ) {
    return this.plaidService.exchangePublicToken(
      userId,
      publicToken || '',
      metadata || {},
    );
  }

  @Get('items')
  async getItems(@CurrentUserId() userId: string) {
    return this.plaidService.getItems(userId);
  }

  @Delete('items/:id')
  async removeItem(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.plaidService.removeItem(id, userId);
  }

  @Post('sync')
  async syncAll(@CurrentUserId() userId: string) {
    return this.plaidService.syncAllItems(userId);
  }

  @Public()
  @Post('webhook')
  async handleWebhook(
    @Req() req: any,
    @Headers('plaid-verification') verificationHeader?: string,
    @Body() body?: any,
  ) {
    const rawBody = req.rawBody
      ? req.rawBody.toString('utf8')
      : JSON.stringify(body || {});
    await this.plaidService.verifyWebhookSignature(verificationHeader, rawBody);
    return this.plaidService.handleWebhook(body);
  }

  @Get('recurring')
  async getRecurring(@CurrentUserId() userId: string) {
    return this.plaidService.getRecurringTransactions(userId);
  }

  @Post('recurring/dismiss')
  async dismissRecurring(
    @CurrentUserId() userId: string,
    @Body('streamId') streamId: string,
    @Body('merchantName') merchantName?: string,
  ) {
    if (!streamId) {
      throw new BadRequestException('streamId is required');
    }
    return this.plaidService.dismissRecurringStream(userId, streamId, merchantName);
  }

  @Post('recurring/restore')
  async restoreRecurring(
    @CurrentUserId() userId: string,
    @Body('streamId') streamId: string,
  ) {
    if (!streamId) {
      throw new BadRequestException('streamId is required');
    }
    return this.plaidService.restoreRecurringStream(userId, streamId);
  }

  @Post('recurring/manual')
  async createManualRecurring(
    @CurrentUserId() userId: string,
    @Body() dto: CreateManualRecurringDto,
  ) {
    return this.plaidService.createManualRecurring(userId, dto);
  }

  @Delete('recurring/manual/:id')
  async deleteManualRecurring(
    @CurrentUserId() userId: string,
    @Param('id') id: string,
  ) {
    return this.plaidService.deleteManualRecurring(userId, id);
  }
}
