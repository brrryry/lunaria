import { describe, expect, it, vi } from 'vitest';
import { BudgetService } from '../backend/src/budget/budget.service';

function createMockDb(options: {
  preferencesRow?: any[];
  savedBudgets?: any[];
  priorBudgets?: any[];
  monthTransactions?: any[];
  prior3Transactions?: any[];
  categories?: any[];
  exclusions?: any[];
}) {
  let selectCall = 0;
  const responses = [
    options.preferencesRow ?? [{ currency: 'USD', preferences: {} }],
    options.savedBudgets ?? [],
    options.priorBudgets ?? [],
    options.monthTransactions ?? [],
    options.prior3Transactions ?? [],
    options.categories ?? [],
    options.exclusions ?? [],
  ];

  const makeChain = (rows: any[]) => {
    const chain: any = {
      from: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      limit: () => Promise.resolve(rows),
      orderBy: () => Promise.resolve(rows),
      then: (resolve: any, reject: any) => Promise.resolve(rows).then(resolve, reject),
    };
    return chain;
  };

  const insertedValues: any[] = [];
  const db: any = {
    select: () => makeChain(responses[selectCall++] ?? []),
    insert: () => ({
      values: (vals: any) => {
        insertedValues.push(vals);
        return {
          onConflictDoUpdate: () => Promise.resolve([]),
        };
      },
    }),
    update: () => ({
      set: () => ({
        where: () => Promise.resolve([]),
      }),
    }),
    _insertedValues: insertedValues,
  };

  return db;
}

describe('Phase 3 — Budget user journey (recurring, rollover, exclusions, pacing)', () => {
  it('maps committed recurring bills into envelopes and flags underfunded targets', async () => {
    const db = createMockDb({
      savedBudgets: [
        {
          userId: 'u1',
          month: '2026-06',
          category: 'Utilities & Bills',
          type: 'expense',
          budgetedAmount: 100,
          rolloverEnabled: false,
          sinkingFundTarget: null,
        },
      ],
      monthTransactions: [
        {
          amount: 85,
          category: 'Utilities & Bills',
          subCategory: null,
          name: 'Electric Co',
          merchantName: 'Electric Co',
          excludeFromBudget: false,
        },
        {
          amount: 500,
          category: 'Utilities & Bills',
          subCategory: null,
          name: 'Reimbursed Work Internet',
          merchantName: 'Work ISP',
          excludeFromBudget: true,
        },
      ],
    });

    const mockRecurring: any = {
      getRecurringTransactions: vi.fn().mockResolvedValue({
        outflows: [
          {
            id: 's1',
            merchantName: 'Electric Co',
            description: 'Electric Co',
            category: 'Utilities & Bills',
            frequency: 'MONTHLY',
            lastAmount: 150,
            averageAmount: 150,
            isActive: true,
            isDismissed: false,
          },
        ],
        inflows: [],
        dismissed: [],
      }),
    };

    const service = new BudgetService({} as any, db, mockRecurring);
    const summary = await service.getMonthlyBudget('u1', '2026-06');

    const utilities = summary.expenseCategories.find(
      (c) => c.category === 'Utilities & Bills',
    );
    expect(utilities).toBeDefined();
    // Excluded $500 transaction must NOT be counted in actuals
    expect(utilities!.actual).toBe(85);
    expect(utilities!.committedRecurring).toBe(150);
    expect(utilities!.recurringCount).toBe(1);
    expect(utilities!.isUnderfundedForRecurring).toBe(true);
    expect(summary.totalCommittedRecurring).toBe(150);
  });

  it('carries forward unspent balance when rolloverEnabled is true', async () => {
    const db = createMockDb({
      savedBudgets: [
        {
          userId: 'u1',
          month: '2026-06',
          category: 'Travel',
          type: 'expense',
          budgetedAmount: 300,
          rolloverEnabled: true,
          sinkingFundTarget: 1200,
        },
      ],
      priorBudgets: [
        {
          userId: 'u1',
          month: '2026-05',
          category: 'Travel',
          type: 'expense',
          budgetedAmount: 300,
          rolloverEnabled: true,
          sinkingFundTarget: 1200,
        },
      ],
      monthTransactions: [
        {
          amount: 100,
          category: 'Travel',
          subCategory: null,
          name: 'Delta',
          merchantName: 'Delta',
          excludeFromBudget: false,
        },
      ],
      prior3Transactions: [
        {
          amount: 120,
          category: 'Travel',
          subCategory: null,
          name: 'Hotel',
          merchantName: 'Hotel',
          date: '2026-05-14',
          excludeFromBudget: false,
        },
      ],
    });

    const service = new BudgetService({} as any, db);
    const summary = await service.getMonthlyBudget('u1', '2026-06');

    const travel = summary.expenseCategories.find((c) => c.category === 'Travel');
    expect(travel).toBeDefined();
    expect(travel!.rolloverEnabled).toBe(true);
    // Prior month had $300 budgeted - $120 actual = $180 carried forward
    expect(travel!.rolloverBalance).toBe(180);
    expect(travel!.effectiveBudget).toBe(480);
    expect(travel!.remaining).toBe(380);
  });
});
