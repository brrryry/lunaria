import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import { PlaidService } from './plaid.service.js';
import {
  CreateManualRecurringClassDto,
  DismissRecurringDto,
  ExchangePublicTokenDto,
  RestoreRecurringDto,
  UpsertRecurringOverrideClassDto,
} from './plaid.dto.js';
import { CurrentUserId, Public } from '../auth/auth.decorators.js';
import { isDevOrTest } from '../common/startup-config.js';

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
    @Body() dto: ExchangePublicTokenDto,
  ) {
    return this.plaidService.exchangePublicToken(
      userId,
      dto.publicToken,
      dto.metadata,
    );
  }

  @Get('items')
  async getItems(@CurrentUserId() userId: string) {
    return this.plaidService.getItems(userId);
  }

  @Delete('items/:id')
  async removeItem(
    @CurrentUserId() userId: string,
    @Param('id', ParseUUIDPipe) id: string,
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
    const verificationRequired = !isDevOrTest() || process.env.PLAID_ENV === 'production';
    if (!req.rawBody && verificationRequired) {
      throw new BadRequestException('Missing raw webhook body');
    }
    const rawBody = req.rawBody
      ? req.rawBody.toString('utf8')
      : JSON.stringify(body || {});
    await this.plaidService.verifyWebhookSignature(verificationHeader, rawBody);
    return this.plaidService.handleWebhook(body);
  }

  @Get('recurring')
  async getRecurring(
    @CurrentUserId() userId: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.plaidService.getRecurringTransactions(userId, {
      forceRefresh: refresh === 'true' || refresh === '1',
    });
  }

  @Put('recurring/override')
  async upsertRecurringOverride(
    @CurrentUserId() userId: string,
    @Body() dto: UpsertRecurringOverrideClassDto,
  ) {
    return this.plaidService.upsertRecurringOverride(userId, dto);
  }

  @Post('recurring/dismiss')
  async dismissRecurring(
    @CurrentUserId() userId: string,
    @Body() dto: DismissRecurringDto,
  ) {
    return this.plaidService.dismissRecurringStream(
      userId,
      dto.streamId,
      dto.merchantName,
    );
  }

  @Post('recurring/restore')
  async restoreRecurring(
    @CurrentUserId() userId: string,
    @Body() dto: RestoreRecurringDto,
  ) {
    return this.plaidService.restoreRecurringStream(userId, dto.streamId);
  }

  @Post('recurring/manual')
  async createManualRecurring(
    @CurrentUserId() userId: string,
    @Body() dto: CreateManualRecurringClassDto,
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
