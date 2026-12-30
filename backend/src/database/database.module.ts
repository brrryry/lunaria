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
        CREATE TABLE IF NOT EXISTS goals (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          type TEXT NOT NULL DEFAULT 'savings',
          icon TEXT NOT NULL DEFAULT 'target',
          color TEXT NOT NULL DEFAULT '#a855f7',
          target_amount DOUBLE PRECISION NOT NULL,
          target_date DATE,
          monthly_contribution DOUBLE PRECISION,
          funding_mode TEXT NOT NULL DEFAULT 'manual',
          linked_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
          account_allocation_percent DOUBLE PRECISION NOT NULL DEFAULT 100,
          linked_budget_category TEXT,
          manual_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
          trip_start_date DATE,
          trip_end_date DATE,
          trip_currency TEXT,
          is_archived BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_goals_user ON goals(user_id);
        CREATE TABLE IF NOT EXISTS goal_budget_items (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          goal_id UUID NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          planned_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_goal_budget_items_goal ON goal_budget_items(goal_id);
        ALTER TABLE transactions
          ADD COLUMN IF NOT EXISTS goal_id UUID REFERENCES goals(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS goal_budget_item_id UUID REFERENCES goal_budget_items(id) ON DELETE SET NULL,
          ADD COLUMN IF NOT EXISTS is_manual BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS parent_transaction_id UUID REFERENCES transactions(id) ON DELETE CASCADE,
          ADD COLUMN IF NOT EXISTS is_split_parent BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS budget_month TEXT;
        CREATE INDEX IF NOT EXISTS idx_transactions_goal ON transactions(user_id, goal_id);
        CREATE INDEX IF NOT EXISTS idx_transactions_parent ON transactions(user_id, parent_transaction_id);
        CREATE INDEX IF NOT EXISTS idx_transactions_budget_month ON transactions(user_id, budget_month);
        ALTER TABLE accounts
          ALTER COLUMN plaid_item_id DROP NOT NULL,
          ADD COLUMN IF NOT EXISTS is_manual BOOLEAN NOT NULL DEFAULT FALSE;
      `);
      this.logger.log('Verified additive database columns and tables on startup.');
    } catch (err) {
      this.logger.warn(`Startup schema verification warning: ${err}`);
    }
  }
}
