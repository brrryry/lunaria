import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uuid,
  unique,
} from 'drizzle-orm/pg-core';
import { users } from './users';

export const userRecurringExclusions = pgTable(
  'user_recurring_exclusions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    streamId: text('stream_id').notNull(),
    merchantName: text('merchant_name'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_user_recurring_exclusions_user').on(table.userId),
    unique('uq_user_recurring_exclusions_user_stream').on(table.userId, table.streamId),
  ],
);

export const manualRecurringStreams = pgTable(
  'manual_recurring_streams',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    flowType: text('flow_type').notNull(), // 'inflow' | 'outflow'
    merchantName: text('merchant_name').notNull(),
    description: text('description'),
    category: text('category'),
    frequency: text('frequency').notNull().default('MONTHLY'),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    lastDate: text('last_date'), // YYYY-MM-DD
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_manual_recurring_streams_user').on(table.userId),
  ],
);

export const recurringStreamOverrides = pgTable(
  'recurring_stream_overrides',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    streamId: text('stream_id').notNull(),
    merchantName: text('merchant_name'),
    category: text('category'),
    frequency: text('frequency'),
    expectedAmount: numeric('expected_amount', { precision: 14, scale: 2 }),
    expectedDay: integer('expected_day'),
    confirmed: boolean('confirmed').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_recurring_overrides_user').on(table.userId),
    unique('uq_recurring_overrides_user_stream').on(table.userId, table.streamId),
  ],
);

export const plaidRecurringCache = pgTable(
  'plaid_recurring_cache',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    itemId: uuid('item_id').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index('idx_plaid_recurring_cache_user').on(table.userId),
    unique('uq_plaid_recurring_cache_user_item').on(table.userId, table.itemId),
  ],
);

export type UserRecurringExclusionRow =
  typeof userRecurringExclusions.$inferSelect;
export type NewUserRecurringExclusionRow =
  typeof userRecurringExclusions.$inferInsert;
export type ManualRecurringStreamRow =
  typeof manualRecurringStreams.$inferSelect;
export type NewManualRecurringStreamRow =
  typeof manualRecurringStreams.$inferInsert;
export type RecurringStreamOverrideRow =
  typeof recurringStreamOverrides.$inferSelect;
export type NewRecurringStreamOverrideRow =
  typeof recurringStreamOverrides.$inferInsert;
export type PlaidRecurringCacheRow = typeof plaidRecurringCache.$inferSelect;
