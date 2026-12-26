import { Module } from '@nestjs/common';
import { PlaidService } from './plaid.service.js';
import { PlaidController } from './plaid.controller.js';
import { PlaidClientService } from './plaid-client.service.js';
import { PlaidLinkService } from './plaid-link.service.js';
import { PlaidSyncService } from './plaid-sync.service.js';
import { PlaidWebhookService } from './plaid-webhook.service.js';
import { PlaidRecurringService } from './plaid-recurring.service.js';
import { EncryptionService } from '../common/encryption.service.js';
import { AuthModule } from '../auth/auth.module.js';
import { StocksModule } from '../stocks/stocks.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';

@Module({
  imports: [AuthModule, StocksModule, NotificationsModule],
  controllers: [PlaidController],
  providers: [
    PlaidClientService,
    PlaidSyncService,
    PlaidLinkService,
    PlaidWebhookService,
    PlaidRecurringService,
    PlaidService,
    EncryptionService,
  ],
  exports: [PlaidService, PlaidRecurringService],
})
export class PlaidModule {}
