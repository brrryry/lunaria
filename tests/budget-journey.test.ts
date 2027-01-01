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
  goals?: any[];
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
    options.goals ?? [],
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

  it('carries forward a synced goal envelope through its targetDate month and removes it afterward', async () => {
    const goalCategory = {
      id: 'cat-trip',
      userId: 'u1',
      name: 'Goal: Summer Trip',
      group: 'Savings & Goals',
      isSystem: false,
    };
    const priorTripBudget = {
      userId: 'u1',
      month: '2026-06',
      category: 'Goal: Summer Trip',
      type: 'expense',
      budgetedAmount: 300,
      rolloverEnabled: true,
      sinkingFundTarget: 1500,
    };
    const syncedGoal = {
      linkedBudgetCategory: 'Goal: Summer Trip',
      targetDate: '2026-07-15',
      tripStartDate: null,
      isArchived: false,
    };

    // During targetDate month (2026-07): still active & carried forward
    const dbJuly = createMockDb({
      priorBudgets: [priorTripBudget],
      categories: [goalCategory],
      goals: [syncedGoal],
    });
    const serviceJuly = new BudgetService({} as any, dbJuly);
    const julySummary = await serviceJuly.getMonthlyBudget('u1', '2026-07');
    const julyEntry = julySummary.expenseCategories.find(
      (c) => c.category === 'Goal: Summer Trip',
    );
    expect(julyEntry).toBeDefined();
    expect(julyEntry!.budgeted).toBe(300);

    // After targetDate month (2026-08): disappears even with custom category & stale saved row
    const dbAugust = createMockDb({
      savedBudgets: [{ ...priorTripBudget, month: '2026-08' }],
      priorBudgets: [priorTripBudget],
      categories: [goalCategory],
      goals: [syncedGoal],
    });
    const serviceAugust = new BudgetService({} as any, dbAugust);
    const augustSummary = await serviceAugust.getMonthlyBudget('u1', '2026-08');
    const augustEntry = augustSummary.expenseCategories.find(
      (c) => c.category === 'Goal: Summer Trip',
    );
    expect(augustEntry).toBeUndefined();
    expect(augustSummary.totalBudgetedExpenses).toBe(0);
  });

  it('continues carrying forward a synced goal envelope when targetDate is null', async () => {
    const db = createMockDb({
      priorBudgets: [
        {
          userId: 'u1',
          month: '2026-05',
          category: 'Goal: Emergency Fund',
          type: 'expense',
          budgetedAmount: 500,
          rolloverEnabled: true,
          sinkingFundTarget: 10000,
        },
      ],
      categories: [
        {
          id: 'cat-ef',
          userId: 'u1',
          name: 'Goal: Emergency Fund',
          group: 'Savings & Goals',
          isSystem: false,
        },
      ],
      goals: [
        {
          linkedBudgetCategory: 'Goal: Emergency Fund',
          targetDate: null,
          tripStartDate: null,
          isArchived: false,
        },
      ],
    });

    const service = new BudgetService({} as any, db);
    const summary = await service.getMonthlyBudget('u1', '2027-02');
    const ef = summary.expenseCategories.find(
      (c) => c.category === 'Goal: Emergency Fund',
    );
    expect(ef).toBeDefined();
    expect(ef!.budgeted).toBe(500);
  });

  it('stops carrying forward an archived goal envelope into future months', async () => {
    const db = createMockDb({
      priorBudgets: [
        {
          userId: 'u1',
          month: '2026-06',
          category: 'Goal: Old Goal',
          type: 'expense',
          budgetedAmount: 200,
          rolloverEnabled: true,
          sinkingFundTarget: 1000,
        },
      ],
      categories: [
        {
          id: 'cat-old',
          userId: 'u1',
          name: 'Goal: Old Goal',
          group: 'Savings & Goals',
          isSystem: false,
        },
      ],
      goals: [
        {
          linkedBudgetCategory: 'Goal: Old Goal',
          targetDate: '2027-12-01',
          tripStartDate: null,
          isArchived: true,
        },
      ],
    });

    const service = new BudgetService({} as any, db);
    const summary = await service.getMonthlyBudget('u1', '2027-03');
    const oldGoal = summary.expenseCategories.find(
      (c) => c.category === 'Goal: Old Goal',
    );
    expect(oldGoal).toBeUndefined();
    expect(summary.totalBudgetedExpenses).toBe(0);
  });

  it('stops propagateToFutureMonths at the goal targetDate month', async () => {
    const insertBatches: any[] = [];
    let selectIdx = 0;
    const selectResults = [
      [], // existingFutureRows
      [
        {
          linkedBudgetCategory: 'Goal: Summer Trip',
          targetDate: '2026-04-20',
          tripStartDate: null,
          isArchived: false,
        },
      ],
    ];
    const db: any = {
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(async () => selectResults[selectIdx++] ?? []),
        })),
      })),
      insert: vi.fn(() => ({
        values: vi.fn((vals: any) => {
          insertBatches.push(vals);
          return {
            onConflictDoUpdate: vi.fn(async () => undefined),
          };
        }),
      })),
    };

    const service = new BudgetService({} as any, db);
    await (service as any).propagateToFutureMonths('u1', '2026-01', [
      { category: 'Goal: Summer Trip', type: 'expense', budgetedAmount: 300 },
    ]);

    expect(insertBatches).toHaveLength(1);
    expect(insertBatches[0].map((r: any) => r.month)).toEqual([
      '2026-02',
      '2026-03',
      '2026-04',
    ]);
  });

  it('does not fabricate rollover from an unbudgeted prior month', async () => {
    const db = createMockDb({
      savedBudgets: [
        {
          userId: 'u1',
          month: '2026-12',
          category: 'Shopping & Tech',
          type: 'expense',
          budgetedAmount: 700,
          rolloverEnabled: true,
          sinkingFundTarget: null,
        },
      ],
      priorBudgets: [],
      prior3Transactions: [
        {
          amount: 8.3,
          category: 'Shopping & Tech',
          subCategory: null,
          name: 'Gift',
          merchantName: 'Gift',
          date: '2026-11-18',
          excludeFromBudget: false,
        },
      ],
    });

    const service = new BudgetService({} as any, db);
    const summary = await service.getMonthlyBudget('u1', '2026-12');
    const shopping = summary.expenseCategories.find(
      (c) => c.category === 'Shopping & Tech',
    );
    expect(shopping).toBeDefined();
    expect(shopping!.rolloverBalance).toBe(0);
    expect(shopping!.effectiveBudget).toBe(700);
  });

  it('carries unused funds into the next month when the prior month had rolloverEnabled, even if current month has it off', async () => {
    const db = createMockDb({
      savedBudgets: [
        {
          userId: 'u1',
          month: '2027-01',
          category: 'Shopping & Tech',
          type: 'expense',
          budgetedAmount: 150,
          rolloverEnabled: false,
          sinkingFundTarget: null,
        },
      ],
      priorBudgets: [
        {
          userId: 'u1',
          month: '2026-12',
          category: 'Shopping & Tech',
          type: 'expense',
          budgetedAmount: 700,
          rolloverEnabled: true,
          sinkingFundTarget: null,
        },
      ],
      prior3Transactions: [
        {
          amount: 671.8,
          category: 'Shopping & Tech',
          subCategory: null,
          name: 'Amazon',
          merchantName: 'Amazon',
          date: '2026-12-15',
          excludeFromBudget: false,
        },
      ],
    });

    const service = new BudgetService({} as any, db);
    const summary = await service.getMonthlyBudget('u1', '2027-01');
    const shopping = summary.expenseCategories.find(
      (c) => c.category === 'Shopping & Tech',
    );
    expect(shopping).toBeDefined();
    expect(shopping!.rolloverBalance).toBe(28.2);
    expect(shopping!.effectiveBudget).toBe(178.2);
  });

  it('carries accumulated surplus across a 3-month contiguous rollover chain (2026-09 -> 2026-10 -> 2026-11)', async () => {
    const db = createMockDb({
      savedBudgets: [
        {
          userId: 'u1',
          month: '2026-11',
          category: 'Travel',
          type: 'expense',
          budgetedAmount: 200,
          rolloverEnabled: true,
          sinkingFundTarget: null,
        },
      ],
      priorBudgets: [
        {
          userId: 'u1',
          month: '2026-10',
          category: 'Travel',
          type: 'expense',
          budgetedAmount: 200,
          rolloverEnabled: true,
          sinkingFundTarget: null,
        },
        {
          userId: 'u1',
          month: '2026-09',
          category: 'Travel',
          type: 'expense',
          budgetedAmount: 200,
          rolloverEnabled: true,
          sinkingFundTarget: null,
        },
      ],
      prior3Transactions: [
        {
          amount: 50,
          category: 'Travel',
          subCategory: null,
          name: 'Train',
          merchantName: 'Amtrak',
          date: '2026-09-15',
          budgetMonth: null,
          excludeFromBudget: false,
        },
        {
          amount: 80,
          category: 'Travel',
          subCategory: null,
          name: 'Hotel',
          merchantName: 'Marriott',
          date: '2026-10-15',
          budgetMonth: null,
          excludeFromBudget: false,
        },
      ],
    });

    const service = new BudgetService({} as any, db);
    const summary = await service.getMonthlyBudget('u1', '2026-11');
    const travel = summary.expenseCategories.find((c) => c.category === 'Travel');
    expect(travel).toBeDefined();
    // 2026-09 surplus = 200 - 50 = 150 -> 2026-10 remaining = 200 + 150 - 80 = 270
    expect(travel!.rolloverBalance).toBe(270);
    expect(travel!.effectiveBudget).toBe(470);
  });

  it('nets merchant refunds against expense envelopes instead of counting them as income', async () => {
    const db = createMockDb({
      savedBudgets: [
        {
          userId: 'u1',
          month: '2026-12',
          category: 'Shopping & Tech',
          type: 'expense',
          budgetedAmount: 300,
          rolloverEnabled: false,
          sinkingFundTarget: null,
        },
      ],
      monthTransactions: [
        {
          amount: 169,
          category: 'Shopping & Tech',
          subCategory: null,
          name: 'Apple Store',
          merchantName: 'Apple',
          excludeFromBudget: false,
        },
        {
          amount: -75,
          category: 'Shopping & Tech',
          subCategory: null,
          name: 'Apple Refund',
          merchantName: 'Apple',
          excludeFromBudget: false,
        },
      ],
    });

    const service = new BudgetService({} as any, db);
    const summary = await service.getMonthlyBudget('u1', '2026-12');
    const shopping = summary.expenseCategories.find(
      (c) => c.category === 'Shopping & Tech',
    );
    expect(shopping!.actual).toBe(94);
    expect(summary.totalActualExpenses).toBe(94);
    expect(summary.totalActualIncome).toBe(0);
    expect(
      summary.incomeCategories.some((c) => c.category === 'Shopping & Tech'),
    ).toBe(false);
  });

  it('respects budgetStartDay in getEnvelopeTransactions and preserves non-zero targets in smartSetupMonth', async () => {
    const db = createMockDb({
      preferencesRow: [{ currency: 'USD', preferences: { budgetStartDay: 15 } }],
      savedBudgets: [
        {
          id: 'tx-1',
          date: '2027-01-01',
          name: 'Best Buy',
          merchantName: 'Best Buy',
          amount: 209,
          category: 'Shopping & Tech',
          subCategory: null,
          pending: false,
          excludeFromBudget: false,
          budgetMonth: null,
          accountName: 'Sapphire',
        },
      ],
    });
    const service = new BudgetService({} as any, db);
    const txs = await service.getEnvelopeTransactions(
      'u1',
      '2026-12',
      'Shopping & Tech',
    );
    expect(txs).toHaveLength(1);
    expect(txs[0].amount).toBe(209);

    const smartService = new BudgetService({} as any, {} as any);
    vi.spyOn(smartService, 'getMonthlyBudget').mockResolvedValue({
      month: '2027-05',
      totalBudgetedIncome: 0,
      totalBudgetedExpenses: 155,
      leftToBudget: -155,
      totalActualIncome: 0,
      totalActualExpenses: 0,
      actualNetSavings: 0,
      totalCommittedRecurring: 0,
      daysRemainingInMonth: 31,
      safeToSpendPerDay: 0,
      projectedTotalExpenses: 0,
      incomeCategories: [
        {
          category: 'Direct Deposit / Income',
          type: 'income',
          budgeted: 5000,
          actual: 0,
          remaining: -5000,
          percentSpent: 0,
          threeMonthAvg: 9870,
          committedRecurring: 9870,
          recurringCount: 1,
          isUnderfundedForRecurring: false,
        },
      ],
      expenseCategories: [
        {
          category: 'Entertainment',
          type: 'expense',
          budgeted: 155,
          actual: 0,
          remaining: 155,
          percentSpent: 0,
          threeMonthAvg: 35,
          committedRecurring: 35,
          recurringCount: 1,
          isUnderfundedForRecurring: false,
        },
        {
          category: 'Groceries',
          type: 'expense',
          budgeted: 0,
          actual: 0,
          remaining: 0,
          percentSpent: 0,
          threeMonthAvg: 253,
          committedRecurring: 0,
          recurringCount: 0,
          isUnderfundedForRecurring: false,
        },
      ],
    });
    const upsertSpy = vi
      .spyOn(smartService, 'upsertBudget')
      .mockResolvedValue({} as any);

    await smartService.smartSetupMonth('u1', '2027-05', false);
    expect(upsertSpy).toHaveBeenCalledTimes(1);
    const dto = upsertSpy.mock.calls[0][1];
    expect(dto.entries).toEqual([
      {
        category: 'Groceries',
        type: 'expense',
        budgetedAmount: 255,
        rolloverEnabled: undefined,
        sinkingFundTarget: null,
      },
    ]);
  });
});
