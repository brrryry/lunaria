import { Global, Inject, Logger, Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';
import { createDbClient, LunariaDb } from '@lunaria/db';

export const DATABASE_TOKEN = 'DATABASE_CONNECTION';

@Global()
@Module({
  providers: [
    {
      provide: DATABASE_TOKEN,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const url =
          configService.get<string>('DATABASE_URL') ||
          'postgresql://postgres:postgres@localhost:5432/lunaria';
        return createDbClient(url);
      },
    },
  ],
  exports: [DATABASE_TOKEN],
})
export class DatabaseModule implements OnModuleInit {
  private readonly logger = new Logger(DatabaseModule.name);

  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  async onModuleInit() {
    if (typeof (this.db as any)?.execute !== 'function') return;
    try {
      await this.db.execute(sql`
        ALTER TABLE users
          ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;
        ALTER TABLE transactions
          ADD COLUMN IF NOT EXISTS exclude_from_budget BOOLEAN NOT NULL DEFAULT FALSE;
        ALTER TABLE category_budgets
          ADD COLUMN IF NOT EXISTS rollover_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS sinking_fund_target DOUBLE PRECISION;
        CREATE TABLE IF NOT EXISTS transaction_rules (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          match_field TEXT NOT NULL DEFAULT 'any',
          match_value TEXT NOT NULL,
          assign_category TEXT,
          exclude_from_budget BOOLEAN NOT NULL DEFAULT FALSE,
          enabled BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_transaction_rules_user ON transaction_rules(user_id);
      `);
      this.logger.log('Verified additive database columns and tables on startup.');
    } catch (err) {
      this.logger.warn(`Startup schema verification warning: ${err}`);
    }
  }
}
