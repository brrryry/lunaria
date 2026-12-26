import { describe, it, expect, vi } from 'vitest';
import {
  isNameOrMerchantSimilar,
  TransactionsService,
} from '../backend/src/transactions/transactions.service';
import { BudgetService } from '../backend/src/budget/budget.service';
import { fetchAllTransactions } from '../website/src/lib/transactions';

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
function tableName(table: unknown): string {
  return (table as Record<symbol, string> | null)?.[DRIZZLE_NAME] ?? '';
}

describe('Bug #4: Transaction Matching, Rules, Read-Only GETs & Pagination', () => {
  describe('(a) isNameOrMerchantSimilar bidirectional merchant substring matching', () => {
    it('matches when postedMerchant contains pendingMerchant even with different names and leading tokens', () => {
      expect(
        isNameOrMerchantSimilar(
          'POS Auth 421',
          'Whole Foods',
          'Card Settlement',
          'Amazon Whole Foods Market',
        ),
      ).toBe(true);

      expect(
        isNameOrMerchantSimilar(
          'Auth Hold 99',
          'CVS',
          'Card Charge',
          'CVS Pharmacy',
        ),
      ).toBe(true);
    });

    it('still matches the reverse direction and rejects unrelated merchants', () => {
      expect(
        isNameOrMerchantSimilar(
          'POS Auth 421',
          'Amazon Whole Foods Market',
          'Card Settlement',
          'Whole Foods',
        ),
      ).toBe(true);

      expect(
        isNameOrMerchantSimilar(
          'POS Auth 421',
          'Whole Foods',
          'Card Settlement',
          'Trader Joes Market',
        ),
      ).toBe(false);
    });
  });

  describe('(b) updateCategory respects applyToAllMerchant for category_rules persistence', () => {
    function createUpdateCategoryDb(existingRule: any = null) {
      const targetTx = {
        id: 'tx-1',
        userId: 'user-1',
        name: 'AMZN Mktp US*123',
        merchantName: 'Amazon',
        category: 'Shopping',
        subCategory: null,
      };

      const ruleInserts: any[] = [];
      const ruleUpdates: any[] = [];
      const txUpdates: any[] = [];

      let txSelectCalls = 0;

      const db: any = {
        select: vi.fn(() => ({
          from: vi.fn((table: unknown) => ({
            where: vi.fn(() => ({
              limit: vi.fn(async () => {
                const name = tableName(table);
                if (name === 'transactions') {
                  txSelectCalls += 1;
                  return [
                    txSelectCalls === 1
                      ? targetTx
                      : { ...targetTx, ...(txUpdates[txUpdates.length - 1] || {}) },
                  ];
                }
                if (name === 'category_rules') {
                  return existingRule ? [existingRule] : [];
                }
                return [];
              }),
            })),
          })),
        })),
        insert: vi.fn((table: unknown) => ({
          values: vi.fn(async (val: any) => {
            if (tableName(table) === 'category_rules') {
              ruleInserts.push(val);
            }
            return [];
          }),
        })),
        update: vi.fn((table: unknown) => ({
          set: vi.fn((val: any) => ({
            where: vi.fn(async () => {
              const name = tableName(table);
              if (name === 'category_rules') {
                ruleUpdates.push(val);
              } else if (name === 'transactions') {
                txUpdates.push(val);
              }
              return [];
            }),
          })),
        })),
      };

      return { db, ruleInserts, ruleUpdates, txUpdates };
    }

    it('does NOT insert or update category_rules when applyToAllMerchant is false', async () => {
      const { db, ruleInserts, ruleUpdates, txUpdates } = createUpdateCategoryDb();
      const service = new TransactionsService(db);

      const updated = await service.updateCategory('tx-1', 'user-1', {
        category: 'Gifts',
        applyToAllMerchant: false,
      });

      expect(updated.category).toBe('Gifts');
      expect(txUpdates).toHaveLength(1);
      expect(ruleInserts).toHaveLength(0);
      expect(ruleUpdates).toHaveLength(0);
    });

    it('does NOT update an existing category_rule when applyToAllMerchant is false', async () => {
      const existingRule = {
        id: 'rule-1',
        userId: 'user-1',
        merchantName: 'Amazon',
        transactionName: 'AMZN Mktp US*123',
        category: 'Shopping',
      };
      const { db, ruleInserts, ruleUpdates } = createUpdateCategoryDb(existingRule);
      const service = new TransactionsService(db);

      await service.updateCategory('tx-1', 'user-1', {
        category: 'Gifts',
        applyToAllMerchant: false,
      });

      expect(ruleInserts).toHaveLength(0);
      expect(ruleUpdates).toHaveLength(0);
    });

    it('inserts a category_rule when applyToAllMerchant is true and no rule exists', async () => {
      const { db, ruleInserts, ruleUpdates, txUpdates } = createUpdateCategoryDb();
      const service = new TransactionsService(db);

      await service.updateCategory('tx-1', 'user-1', {
        category: 'Household',
        applyToAllMerchant: true,
      });

      expect(txUpdates).toHaveLength(1);
      expect(ruleInserts).toHaveLength(1);
      expect(ruleInserts[0]).toMatchObject({
        userId: 'user-1',
        merchantName: 'Amazon',
        category: 'Household',
      });
      expect(ruleUpdates).toHaveLength(0);
    });

    it('updates an existing category_rule when applyToAllMerchant is true', async () => {
      const existingRule = {
        id: 'rule-1',
        userId: 'user-1',
        merchantName: 'Amazon',
        transactionName: 'AMZN Mktp US*123',
        category: 'Shopping',
      };
      const { db, ruleInserts, ruleUpdates } = createUpdateCategoryDb(existingRule);
      const service = new TransactionsService(db);

      await service.updateCategory('tx-1', 'user-1', {
        category: 'Household',
        applyToAllMerchant: true,
      });

      expect(ruleInserts).toHaveLength(0);
      expect(ruleUpdates).toHaveLength(1);
      expect(ruleUpdates[0]).toMatchObject({ category: 'Household' });
    });
  });

  describe('(c) Read-only GET service methods never mutate DB and getTransactions returns accurate hasMore', () => {
    const stalePendingRow = {
      id: 'pending-stale-1',
      accountId: 'acc-1',
      plaidTransactionId: 'plaid-stale-1',
      amount: 19.99,
      date: '2026-01-01',
      name: 'Old Auth Hold',
      merchantName: 'Old Auth',
      notes: 'keep me',
      tags: ['check'],
    };

    function createReadOnlyTrackingDb(options: {
      joinedTxRows?: any[];
      spendingSummaryRows?: any[];
    }) {
      const joinedRows = options.joinedTxRows ?? [];
      const summaryRows = options.spendingSummaryRows ?? [];

      let directTxReads = 0;

      const db: any = {
        select: vi.fn(() => ({
          from: vi.fn((table: unknown) => {
            let hasJoin = false;
            let appliedLimit: number | undefined;
            let appliedOffset = 0;
            let hasGroupBy = false;

            const execute = () => {
              const name = tableName(table);
              if (name === 'transactions' && !hasJoin) {
                directTxReads += 1;
                return directTxReads === 1 ? [stalePendingRow] : [];
              }
              if (name === 'transactions' && hasJoin) {
                if (hasGroupBy) {
                  return summaryRows;
                }
                const sliced = joinedRows.slice(
                  appliedOffset,
                  appliedLimit !== undefined ? appliedOffset + appliedLimit : undefined,
                );
                return sliced;
              }
              if (
                name === 'category_budgets' ||
                name === 'categories' ||
                name === 'user_category_exclusions'
              ) {
                return [];
              }
              return [];
            };

            const builder: any = {
              innerJoin: vi.fn(() => {
                hasJoin = true;
                return builder;
              }),
              where: vi.fn(() => builder),
              orderBy: vi.fn(() => builder),
              groupBy: vi.fn(() => {
                hasGroupBy = true;
                return builder;
              }),
              limit: vi.fn((n: number) => {
                appliedLimit = n;
                return builder;
              }),
              offset: vi.fn((n: number) => {
                appliedOffset = n;
                return builder;
              }),
              then: (resolve: (val: any) => any, reject?: (err: any) => any) =>
                Promise.resolve(execute()).then(resolve, reject),
            };
            return builder;
          }),
        })),
        update: vi.fn(() => ({
          set: vi.fn(() => ({
            where: vi.fn(async () => []),
          })),
        })),
        delete: vi.fn(() => ({
          where: vi.fn(async () => []),
        })),
        insert: vi.fn(() => ({
          values: vi.fn(async () => []),
        })),
      };

      return db;
    }

    it('getTransactions does not mutate DB and sets hasMore accurately', async () => {
      const rows = [
        {
          id: 'tx-1',
          userId: 'user-1',
          accountId: 'acc-1',
          plaidTransactionId: 'p-1',
          amount: 10,
          date: '2026-12-20',
          name: 'Cafe A',
          merchantName: 'Cafe A',
          pending: false,
        },
        {
          id: 'tx-2',
          userId: 'user-1',
          accountId: 'acc-1',
          plaidTransactionId: 'p-2',
          amount: 20,
          date: '2026-12-19',
          name: 'Cafe B',
          merchantName: 'Cafe B',
          pending: false,
        },
        {
          id: 'tx-3',
          userId: 'user-1',
          accountId: 'acc-1',
          plaidTransactionId: 'p-3',
          amount: 30,
          date: '2026-12-18',
          name: 'Cafe C',
          merchantName: 'Cafe C',
          pending: false,
        },
      ];

      const db = createReadOnlyTrackingDb({ joinedTxRows: rows });
      const service = new TransactionsService(db);

      const page1 = await service.getTransactions('user-1', { limit: 2, offset: 0 });
      expect(page1.items.map((t) => t.id)).toEqual(['tx-1', 'tx-2']);
      expect(page1.count).toBe(2);
      expect(page1.limit).toBe(2);
      expect(page1.offset).toBe(0);
      expect(page1.hasMore).toBe(true);

      const page2 = await service.getTransactions('user-1', { limit: 2, offset: 2 });
      expect(page2.items.map((t) => t.id)).toEqual(['tx-3']);
      expect(page2.count).toBe(1);
      expect(page2.hasMore).toBe(false);

      expect(db.delete).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
    });

    it('getSpendingSummary does not mutate DB', async () => {
      const db = createReadOnlyTrackingDb({
        spendingSummaryRows: [{ category: 'Food', total: 120, count: 4 }],
      });
      const service = new TransactionsService(db);

      const summary = await service.getSpendingSummary('user-1');
      expect(summary).toEqual([{ category: 'Food', total: 120, count: 4 }]);
      expect(db.delete).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
    });

    it('BudgetService.getMonthlyBudget does not mutate DB', async () => {
      const db = createReadOnlyTrackingDb({
        joinedTxRows: [
          {
            amount: 55.25,
            category: 'Food & Lifestyle',
            subCategory: null,
            name: 'Grocery Store',
            merchantName: 'Grocery Store',
          },
        ],
      });
      const budgetService = new BudgetService({ get: vi.fn() } as any, db);

      const summary = await budgetService.getMonthlyBudget('user-1', '2026-12');
      expect(summary.month).toBe('2026-12');
      expect(summary.totalActualExpenses).toBe(55.25);
      expect(db.delete).not.toHaveBeenCalled();
      expect(db.update).not.toHaveBeenCalled();
    });
  });

  describe('(d) fetchAllTransactions paginates until hasMore is false and deduplicates across pages', () => {
    it('fetches all pages until hasMore is false and deduplicates overlapping/superseded items across pages', async () => {
      const pages: Record<number, { items: any[]; hasMore: boolean }> = {
        0: {
          items: [
            {
              id: 'tx-1',
              accountId: 'acc-1',
              amount: 12.5,
              date: '2026-12-20',
              name: 'Coffee Shop',
              merchantName: 'Coffee Shop',
              pending: false,
            },
            {
              id: 'tx-2-pending',
              accountId: 'acc-1',
              amount: 40.0,
              date: '2026-12-19',
              name: 'Bistro Grill',
              merchantName: 'Bistro',
              pending: true,
            },
          ],
          hasMore: true,
        },
        2: {
          items: [
            {
              id: 'tx-1',
              accountId: 'acc-1',
              amount: 12.5,
              date: '2026-12-20',
              name: 'Coffee Shop',
              merchantName: 'Coffee Shop',
              pending: false,
            },
            {
              id: 'tx-2-posted',
              accountId: 'acc-1',
              amount: 40.0,
              date: '2026-12-20',
              name: 'Bistro Grill',
              merchantName: 'Bistro',
              pending: false,
            },
          ],
          hasMore: true,
        },
        4: {
          items: [
            {
              id: 'tx-3',
              accountId: 'acc-1',
              amount: 99.0,
              date: '2026-12-15',
              name: 'Bookstore',
              merchantName: 'Bookstore',
              pending: false,
            },
          ],
          hasMore: false,
        },
      };

      const requestedUrls: string[] = [];
      const mockFetch = vi.fn(async (url: string) => {
        requestedUrls.push(url);
        const parsed = new URL(url);
        const offset = Number(parsed.searchParams.get('offset'));
        const payload = pages[offset] ?? { items: [], hasMore: false };
        return {
          ok: true,
          json: async () => payload,
        } as unknown as Response;
      });

      const result = await fetchAllTransactions('http://localhost:3001/api', {
        pageSize: 2,
        fetchImpl: mockFetch as unknown as typeof fetch,
      });

      expect(requestedUrls).toEqual([
        'http://localhost:3001/api/transactions?limit=2&offset=0',
        'http://localhost:3001/api/transactions?limit=2&offset=2',
        'http://localhost:3001/api/transactions?limit=2&offset=4',
      ]);
      expect(result?.map((t: any) => t.id)).toEqual(['tx-1', 'tx-2-posted', 'tx-3']);
    });

    it('stops at maxPages safety cap if server continuously reports hasMore: true', async () => {
      let callCount = 0;
      const mockFetch = vi.fn(async () => {
        callCount += 1;
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                id: `tx-${callCount}`,
                accountId: 'acc-1',
                amount: callCount,
                date: '2026-12-20',
                name: `Item ${callCount}`,
                pending: false,
              },
            ],
            hasMore: true,
          }),
        } as unknown as Response;
      });

      const result = await fetchAllTransactions('http://localhost:3001/api', {
        pageSize: 1,
        maxPages: 3,
        fetchImpl: mockFetch as unknown as typeof fetch,
      });

      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(result).toHaveLength(3);
    });
  });
});
