import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { DatabaseModule } from './database/database.module.js';
import { AuthModule } from './auth/auth.module.js';
import { AuthGuard } from './auth/auth.guard.js';
import { HealthModule } from './health/health.module.js';
import { PlaidModule } from './plaid/plaid.module.js';
import { TransactionsModule } from './transactions/transactions.module.js';
import { StocksModule } from './stocks/stocks.module.js';
import { CategoriesModule } from './categories/categories.module.js';
import { BudgetModule } from './budget/budget.module.js';
import { GoalsModule } from './goals/goals.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { AiModule } from './ai/ai.module.js';
import { WidgetsModule } from './widgets/widgets.module.js';
import { AuditInterceptor } from './common/audit.interceptor.js';
import { OpsAlertsModule } from './common/ops-alerts.module.js';
import { AllExceptionsFilter } from './common/http-exception.filter.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['../../.env', '../.env', '.env'],
    }),
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 120,
      },
    ]),
    ScheduleModule.forRoot(),
    DatabaseModule,
    OpsAlertsModule,
    AuthModule,
    HealthModule,
    PlaidModule,
    TransactionsModule,
    StocksModule,
    CategoriesModule,
    BudgetModule,
    GoalsModule,
    NotificationsModule,
    AiModule,
    WidgetsModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: AuthGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: AuditInterceptor,
    },
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },
  ],
})
export class AppModule {}
