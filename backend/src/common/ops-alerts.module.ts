import { Global, Module } from '@nestjs/common';
import { OpsAlertsService } from './ops-alerts.service.js';

@Global()
@Module({
  providers: [OpsAlertsService],
  exports: [OpsAlertsService],
})
export class OpsAlertsModule {}
