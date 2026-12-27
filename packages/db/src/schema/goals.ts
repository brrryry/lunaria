import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './users';
import { accounts } from './accounts';

export const goals = pgTable(
  'goals',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    type: text('type').default('savings').notNull(), // 'savings' | 'purchase' | 'debt_payoff' | 'trip'
    icon: text('icon').default('target').notNull(),
    color: text('color').default('#a855f7').notNull(),
    targetAmount: doublePrecision('target_amount').notNull(),
    targetDate: date('target_date'),
    monthlyContribution: doublePrecision('monthly_contribution'),
    fundingMode: text('funding_mode').default('manual').notNull(), // 'account' | 'envelope' | 'manual'
    linkedAccountId: uuid('linked_account_id').references(() => accounts.id, {
      onDelete: 'set null',
    }),
    accountAllocationPercent: doublePrecision('account_allocation_percent')
      .default(100)
      .notNull(),
    linkedBudgetCategory: text('linked_budget_category'),
    manualAmount: doublePrecision('manual_amount').default(0).notNull(),
    tripStartDate: date('trip_start_date'),
    tripEndDate: date('trip_end_date'),
    tripCurrency: text('trip_currency'),
    isArchived: boolean('is_archived').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_goals_user').on(table.userId)],
);

export const goalBudgetItems = pgTable(
  'goal_budget_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    goalId: uuid('goal_id')
      .references(() => goals.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    plannedAmount: doublePrecision('planned_amount').default(0).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_goal_budget_items_goal').on(table.goalId)],
);

export type GoalRow = typeof goals.$inferSelect;
export type NewGoalRow = typeof goals.$inferInsert;
export type GoalBudgetItemRow = typeof goalBudgetItems.$inferSelect;
export type NewGoalBudgetItemRow = typeof goalBudgetItems.$inferInsert;
