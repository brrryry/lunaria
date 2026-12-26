import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LunariaDb,
  categoryBudgets,
  transactions,
  categories,
  userCategoryExclusions,
  accounts,
} from '@lunaria/db';
import { and, eq, gte, lte, lt, gt, desc, sql, or, isNull } from 'drizzle-orm';

import {
  MonthlyBudgetSummary,
  CategoryBudgetEntry,
  UpdateBudgetDto,
  normalizePlaidCategory,
} from '@lunaria/types';
import { DATABASE_TOKEN } from '../database/database.module.js';

const SYSTEM_INCOME_CATEGORIES = [
  'Direct Deposit / Income',
  'Other Income',
];

const SYSTEM_EXPENSE_CATEGORIES = [
  'Housing & Rent',
  'Food & Dining',
  'Groceries',
  'Shopping & Tech',
  'Auto & Transport',
  'Travel',
  'Utilities & Bills',
  'Entertainment',
  'Savings & Investments',
];

@Injectable()
export class BudgetService {
  private readonly logger = new Logger(BudgetService.name);

  constructor(
    private readonly config: ConfigService,
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  /**
   * Helper to compute start and end date for a YYYY-MM month string
   */
  private getMonthDateRange(month: string) {
    const [yearStr, monthStr] = month.split('-');
    const year = parseInt(yearStr, 10);
    const m = parseInt(monthStr, 10);

    const startDate = `${month}-01`;
    // Last day of month
    const lastDay = new Date(year, m, 0).getDate();
    const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;

    return { startDate, endDate };
  }

  /**
   * Helper to compute the previous month YYYY-MM
   */
  private getPreviousMonth(month: string): string {
    const [yearStr, monthStr] = month.split('-');
    let year = parseInt(yearStr, 10);
    let m = parseInt(monthStr, 10) - 1;
    if (m === 0) {
      m = 12;
      year -= 1;
    }
    return `${year}-${String(m).padStart(2, '0')}`;
  }

  /**
   * Helper to compute the next N consecutive calendar months (YYYY-MM)
   */
  private getNextMonths(month: string, count: number = 24): string[] {
    const result: string[] = [];
    const [yearStr, monthStr] = month.split('-');
    let year = parseInt(yearStr, 10);
    let m = parseInt(monthStr, 10);

    for (let i = 0; i < count; i++) {
      m += 1;
      if (m > 12) {
        m = 1;
        year += 1;
      }
      result.push(`${year}-${String(m).padStart(2, '0')}`);
    }
    return result;
  }

  /**
   * Identifies transfers and credit card payments so they are excluded from monthly budgets.
   */
  private isTransferOrCreditCardPayment(tx: {
    category?: string | null;
    subCategory?: string | null;
    name?: string | null;
    merchantName?: string | null;
  }): boolean {
    if (!tx) return false;

    const cat = (tx.category || '').toLowerCase();
    const sub = (tx.subCategory || '').toLowerCase();
    const name = (tx.name || '').toLowerCase();
    const merchant = (tx.merchantName || '').toLowerCase();

    // 1. Category heuristics
    if (
      cat === 'transfer' ||
      cat === 'payment' ||
      cat.includes('transfer') ||
      cat.includes('credit card') ||
      cat.includes('loan payment') ||
      sub.includes('transfer') ||
      sub.includes('credit card')
    ) {
      return true;
    }

    // 2. Transaction name & merchant name heuristics
    const transferKeywords = [
      'credit card payment',
      'payment thank you',
      'autopay',
      'online payment',
      'epayment',
      'card payment',
      'citi card online payment',
      'chase credit crd',
      'amex epayment',
      'discover e-payment',
      'capital one payment',
      'bank transfer',
      'account transfer',
      'funds transfer',
      'internal transfer',
      'wire transfer',
      'ach transfer',
      'bill pay',
    ];

    for (const kw of transferKeywords) {
      if (name.includes(kw) || merchant.includes(kw)) {
        return true;
      }
    }

    return false;
  }

  async getMonthlyBudget(
    userId: string,
    month?: string,
  ): Promise<MonthlyBudgetSummary> {
    const activeMonth =
      month && /^\d{4}-\d{2}$/.test(month)
        ? month
        : new Date().toISOString().substring(0, 7);

    const { startDate, endDate } = this.getMonthDateRange(activeMonth);

    // Prior 3-month window for historical averages
    const [activeYearNum, activeMonthNum] = activeMonth.split('-').map(Number);
    const prior3StartObj = new Date(activeYearNum, activeMonthNum - 4, 1);
    const prior3StartDate = `${prior3StartObj.getFullYear()}-${String(prior3StartObj.getMonth() + 1).padStart(2, '0')}-01`;

    // 1. Fetch saved budgets for this user & month
    const savedBudgets = await this.db
      .select()
      .from(categoryBudgets)
      .where(
        and(
          eq(categoryBudgets.userId, userId),
          eq(categoryBudgets.month, activeMonth),
        ),
      );

    // 1b. Fetch all user category budgets defined in prior months up to activeMonth
    // to guarantee that once a category is added, it automatically adjusts future budget sheets
    const priorBudgets = await this.db
      .select()
      .from(categoryBudgets)
      .where(
        and(
          eq(categoryBudgets.userId, userId),
          lte(categoryBudgets.month, activeMonth),
        ),
      )
      .orderBy(desc(categoryBudgets.month));

    const budgetMap = new Map<string, { budgetedAmount: number; type: string }>();
    for (const b of savedBudgets) {
      budgetMap.set(`${b.type}:${b.category.toLowerCase()}`, {
        budgetedAmount: Number(b.budgetedAmount) || 0,
        type: b.type,
      });
    }

    const carriedForwardRows: typeof savedBudgets = [];
    for (const pb of priorBudgets) {
      const key = `${pb.type}:${pb.category.toLowerCase()}`;
      if (!budgetMap.has(key)) {
        budgetMap.set(key, {
          budgetedAmount: Number(pb.budgetedAmount) || 0,
          type: pb.type,
        });
        carriedForwardRows.push(pb);
      }
    }


    // 2. Fetch all transactions for this user within this calendar month AND prior 3 months from active non-hidden accounts
    const [monthTransactions, prior3Transactions] = await Promise.all([
      this.db
        .select({
          amount: transactions.amount,
          category: transactions.category,
          subCategory: transactions.subCategory,
          name: transactions.name,
          merchantName: transactions.merchantName,
        })
        .from(transactions)
        .innerJoin(accounts, eq(transactions.accountId, accounts.id))
        .where(
          and(
            eq(transactions.userId, userId),
            eq(accounts.isHidden, false),
            gte(transactions.date, startDate),
            lte(transactions.date, endDate),
          ),
        ),
      this.db
        .select({
          amount: transactions.amount,
          category: transactions.category,
          subCategory: transactions.subCategory,
          name: transactions.name,
          merchantName: transactions.merchantName,
          date: transactions.date,
        })
        .from(transactions)
        .innerJoin(accounts, eq(transactions.accountId, accounts.id))
        .where(
          and(
            eq(transactions.userId, userId),
            eq(accounts.isHidden, false),
            gte(transactions.date, prior3StartDate),
            lt(transactions.date, startDate),
          ),
        ),
    ]);

    // 3. Fetch user's custom categories and excluded system categories
    const allUserAndSystemCategories = await this.db
      .select()
      .from(categories)
      .where(or(isNull(categories.userId), eq(categories.userId, userId)));

    const exclusions = await this.db
      .select()
      .from(userCategoryExclusions)
      .where(eq(userCategoryExclusions.userId, userId));

    const excludedCategoryIds = new Set(exclusions.map((e) => e.categoryId));
    const excludedSystemNamesLower = new Set(
      allUserAndSystemCategories
        .filter((c) => c.isSystem && excludedCategoryIds.has(c.id))
        .map((c) => c.name.toLowerCase()),
    );
    const activeCategories = allUserAndSystemCategories.filter(
      (c) => !c.isSystem || !excludedCategoryIds.has(c.id),
    );
    const activeCategoryNames = activeCategories.map((c) => c.name);
    const activeCustomCategories = allUserAndSystemCategories.filter(
      (c) => !c.isSystem && c.userId === userId,
    );

    const resolveTxCategory = (tx: {
      amount: string | number | null;
      category: string | null;
      subCategory: string | null;
      name: string | null;
      merchantName: string | null;
    }) => {
      const normalized = normalizePlaidCategory({
        category: tx.category,
        subCategory: tx.subCategory,
        name: tx.name,
        merchantName: tx.merchantName,
        amount: tx.amount,
        activeCategories: activeCategoryNames,
      });
      if (excludedSystemNamesLower.has(normalized.toLowerCase())) {
        return 'Uncategorized';
      }
      return normalized;
    };

    // 3b. Aggregate actual amounts by normalized category
    // In our system: negative amount = income credit (e.g. paycheck -4850)
    // positive amount = expense debit (e.g. rent 2400)
    const actualIncomeMap = new Map<string, number>();
    const actualExpenseMap = new Map<string, number>();
    const normalizedTxCategories = new Map<typeof monthTransactions[number], string>();

    for (const tx of monthTransactions) {
      // Exclude transfers and credit card payments to prevent double counting
      if (this.isTransferOrCreditCardPayment(tx)) {
        continue;
      }

      const amt = Number(tx.amount) || 0;
      const cat = resolveTxCategory(tx);
      normalizedTxCategories.set(tx, cat);
      const catKey = cat.toLowerCase();

      if (amt < 0) {
        actualIncomeMap.set(
          catKey,
          (actualIncomeMap.get(catKey) || 0) + Math.abs(amt),
        );
      } else {
        actualExpenseMap.set(
          catKey,
          (actualExpenseMap.get(catKey) || 0) + amt,
        );
      }
    }

    // 3c. Aggregate prior 3-month totals for average calculation
    const priorIncomeMap = new Map<string, number>();
    const priorExpenseMap = new Map<string, number>();
    const priorMonthsPresent = new Set<string>();

    for (const tx of prior3Transactions) {
      if (this.isTransferOrCreditCardPayment(tx)) continue;
      if (tx.date) priorMonthsPresent.add(tx.date.substring(0, 7));
      const amt = Number(tx.amount) || 0;
      const cat = resolveTxCategory(tx);
      const catKey = cat.toLowerCase();
      if (amt < 0) {
        priorIncomeMap.set(catKey, (priorIncomeMap.get(catKey) || 0) + Math.abs(amt));
      } else {
        priorExpenseMap.set(catKey, (priorExpenseMap.get(catKey) || 0) + amt);
      }
    }
    const priorMonthsDivisor = Math.max(1, priorMonthsPresent.size);

    // 4. Build Income Categories List
    const incomeCatNames = new Set<string>();
    // Default categories (excluding ones hidden by user)
    SYSTEM_INCOME_CATEGORIES.forEach((c) => {
      if (!excludedSystemNamesLower.has(c.toLowerCase())) {
        incomeCatNames.add(c);
      }
    });
    // User custom income categories
    activeCustomCategories
      .filter((c) => c.group.toLowerCase() === 'income')
      .forEach((c) => incomeCatNames.add(c.name));
    // Saved budgets
    savedBudgets
      .filter((b) => b.type === 'income')
      .forEach((b) => incomeCatNames.add(b.category));
    // Carried forward categories from prior user adjustments
    carriedForwardRows
      .filter((b) => b.type === 'income')
      .forEach((b) => incomeCatNames.add(b.category));
    // Actuals from transactions
    for (const [tx, cat] of normalizedTxCategories.entries()) {
      if (Number(tx.amount) < 0 && cat) {
        incomeCatNames.add(cat);
      }
    }

    const incomeCategories: CategoryBudgetEntry[] = Array.from(incomeCatNames).map(
      (cat) => {
        const key = `income:${cat.toLowerCase()}`;
        const budgeted = budgetMap.get(key)?.budgetedAmount || 0;
        const actual = actualIncomeMap.get(cat.toLowerCase()) || 0;
        const remaining = actual - budgeted; // for income: positive means exceeded target
        const percentSpent =
          budgeted > 0 ? Math.round((actual / budgeted) * 100) : 0;

        const threeMonthAvg = Math.round(((priorIncomeMap.get(cat.toLowerCase()) || 0) / priorMonthsDivisor) * 100) / 100;

        return {
          category: cat,
          type: 'income',
          budgeted,
          actual: Math.round(actual * 100) / 100,
          remaining: Math.round(remaining * 100) / 100,
          percentSpent,
          threeMonthAvg,
        };
      },
    );

    // 5. Build Expense Categories List
    const expenseCatNames = new Set<string>();
    SYSTEM_EXPENSE_CATEGORIES.forEach((c) => {
      if (!excludedSystemNamesLower.has(c.toLowerCase())) {
        expenseCatNames.add(c);
      }
    });
    // User custom expense categories
    activeCustomCategories
      .filter((c) => c.group.toLowerCase() !== 'income')
      .forEach((c) => expenseCatNames.add(c.name));
    savedBudgets
      .filter((b) => b.type === 'expense')
      .forEach((b) => expenseCatNames.add(b.category));
    carriedForwardRows
      .filter((b) => b.type === 'expense')
      .forEach((b) => expenseCatNames.add(b.category));

    for (const [tx, cat] of normalizedTxCategories.entries()) {
      if (
        Number(tx.amount) >= 0 &&
        cat &&
        cat !== 'Income' &&
        cat !== 'Direct Deposit / Income'
      ) {
        expenseCatNames.add(cat);
      }
    }

    const expenseCategories: CategoryBudgetEntry[] = Array.from(
      expenseCatNames,
    ).map((cat) => {
      const key = `expense:${cat.toLowerCase()}`;
      const budgeted = budgetMap.get(key)?.budgetedAmount || 0;
      const actual = actualExpenseMap.get(cat.toLowerCase()) || 0;
      const remaining = budgeted - actual; // for expense: positive means under budget (savings)
      const percentSpent =
        budgeted > 0 ? Math.round((actual / budgeted) * 100) : 0;

      const threeMonthAvg = Math.round(((priorExpenseMap.get(cat.toLowerCase()) || 0) / priorMonthsDivisor) * 100) / 100;

      return {
        category: cat,
        type: 'expense',
        budgeted,
        actual: Math.round(actual * 100) / 100,
        remaining: Math.round(remaining * 100) / 100,
        percentSpent,
        threeMonthAvg,
      };
    });

    // 6. Compute Totals
    const totalBudgetedIncome = incomeCategories.reduce(
      (sum, c) => sum + c.budgeted,
      0,
    );
    const totalBudgetedExpenses = expenseCategories.reduce(
      (sum, c) => sum + c.budgeted,
      0,
    );
    // ZERO-BASED BUDGETING: Left to Budget = Expected Income - Allocated Expenses
    const leftToBudget = totalBudgetedIncome - totalBudgetedExpenses;

    const totalActualIncome = Array.from(actualIncomeMap.values()).reduce(
      (sum, v) => sum + v,
      0,
    );
    const totalActualExpenses = Array.from(actualExpenseMap.values()).reduce(
      (sum, v) => sum + v,
      0,
    );
    const actualNetSavings = totalActualIncome - totalActualExpenses;

    return {
      month: activeMonth,
      totalBudgetedIncome: Math.round(totalBudgetedIncome * 100) / 100,
      totalBudgetedExpenses: Math.round(totalBudgetedExpenses * 100) / 100,
      leftToBudget: Math.round(leftToBudget * 100) / 100,
      totalActualIncome: Math.round(totalActualIncome * 100) / 100,
      totalActualExpenses: Math.round(totalActualExpenses * 100) / 100,
      actualNetSavings: Math.round(actualNetSavings * 100) / 100,
      incomeCategories,
      expenseCategories,
    };
  }

  async upsertBudget(
    userId: string,
    dto: UpdateBudgetDto,
  ): Promise<MonthlyBudgetSummary> {
    const month = dto.month;

    for (const entry of dto.entries) {
      await this.db
        .insert(categoryBudgets)
        .values({
          userId,
          month,
          category: entry.category,
          subCategory: entry.subCategory || null,
          type: entry.type || 'expense',
          budgetedAmount: Number(entry.budgetedAmount) || 0,
        })
        .onConflictDoUpdate({
          target: [
            categoryBudgets.userId,
            categoryBudgets.month,
            categoryBudgets.category,
            categoryBudgets.type,
          ],
          set: {
            budgetedAmount: Number(entry.budgetedAmount) || 0,
            updatedAt: new Date(),
          },
        });
    }

    if (dto.adjustFuture !== false) {
      await this.propagateToFutureMonths(userId, month, dto.entries);
    }


    this.logger.log(
      `Saved ${dto.entries.length} budget entries for user ${userId} in ${month}`,
    );

    return this.getMonthlyBudget(userId, month);
  }

  /**
   * Propagates new or adjusted category budgets to future budget sheets
   */
  private async propagateToFutureMonths(
    userId: string,
    currentMonth: string,
    entries: UpdateBudgetDto['entries'],
  ) {
    if (!entries || entries.length === 0) return;

    try {
      // 1. Fetch any future months already in the DB
      const existingFutureRows = await this.db
        .select({ month: categoryBudgets.month })
        .from(categoryBudgets)
        .where(
          and(
            eq(categoryBudgets.userId, userId),
            gt(categoryBudgets.month, currentMonth),
          ),
        );

      const futureMonthsSet = new Set<string>();
      existingFutureRows.forEach((r) => futureMonthsSet.add(r.month));

      // 2. Pre-populate consecutive future months for the next 24 months
      const next24 = this.getNextMonths(currentMonth, 24);
      next24.forEach((m) => futureMonthsSet.add(m));

      const futureMonths = Array.from(futureMonthsSet).sort();

      const dedupedEntryMap = new Map<string, UpdateBudgetDto['entries'][number]>();
      for (const entry of entries) {
        dedupedEntryMap.set(`${entry.type || 'expense'}:${entry.category}`, entry);
      }

      const now = new Date();
      const rows = Array.from(dedupedEntryMap.values()).flatMap((entry) =>
        futureMonths.map((futureMonth) => ({
          userId,
          month: futureMonth,
          category: entry.category,
          subCategory: entry.subCategory || null,
          type: entry.type || 'expense',
          budgetedAmount: Number(entry.budgetedAmount) || 0,
          updatedAt: now,
        })),
      );

      const CHUNK_SIZE = 200;
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const chunk = rows.slice(i, i + CHUNK_SIZE);
        await this.db
          .insert(categoryBudgets)
          .values(chunk)
          .onConflictDoUpdate({
            target: [
              categoryBudgets.userId,
              categoryBudgets.month,
              categoryBudgets.category,
              categoryBudgets.type,
            ],
            set: {
              budgetedAmount: sql`excluded.budgeted_amount`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
      }

      this.logger.log(
        `Propagated ${entries.length} category targets across ${futureMonths.length} future months for user ${userId}`,
      );
    } catch (err) {
      this.logger.error('Failed propagating category to future months:', err);
    }
  }


  async copyPreviousMonth(
    userId: string,
    currentMonth: string,
  ): Promise<MonthlyBudgetSummary> {
    const prevMonth = this.getPreviousMonth(currentMonth);

    const prevBudgets = await this.db
      .select()
      .from(categoryBudgets)
      .where(
        and(
          eq(categoryBudgets.userId, userId),
          eq(categoryBudgets.month, prevMonth),
        ),
      );

    if (prevBudgets.length > 0) {
      for (const b of prevBudgets) {
        await this.db
          .insert(categoryBudgets)
          .values({
            userId,
            month: currentMonth,
            category: b.category,
            subCategory: b.subCategory,
            type: b.type,
            budgetedAmount: b.budgetedAmount,
          })
          .onConflictDoUpdate({
            target: [
              categoryBudgets.userId,
              categoryBudgets.month,
              categoryBudgets.category,
              categoryBudgets.type,
            ],
            set: {
              budgetedAmount: b.budgetedAmount,
              updatedAt: new Date(),
            },
          });
      }
      this.logger.log(
        `Copied ${prevBudgets.length} budget targets from ${prevMonth} to ${currentMonth}`,
      );
    }

    return this.getMonthlyBudget(userId, currentMonth);
  }
}
