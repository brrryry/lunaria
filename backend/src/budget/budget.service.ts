import { BadRequestException, Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LunariaDb,
  categoryBudgets,
  categoryRules,
  goals,
  transactions,
  categories,
  userCategoryExclusions,
  accounts,
} from '@lunaria/db';
import { and, eq, gte, lte, lt, gt, desc, sql, or, isNull, inArray } from 'drizzle-orm';

import {
  MonthlyBudgetSummary,
  CategoryBudgetEntry,
  BudgetEnvelopeTransaction,
  UpdateBudgetDto,
  normalizePlaidCategory,
  isTransferOrCreditCardPayment,
  isExpenseCategoryRefund,
} from '@lunaria/types';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { loadUserPreferences } from '../common/user-preferences.util.js';
import { PlaidRecurringService } from '../plaid/plaid-recurring.service.js';
import { getMonthlyMultiplier } from '../plaid/recurring-detector.util.js';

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
  private budgetColumnsEnsured = false;

  constructor(
    private readonly config: ConfigService,
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
    @Optional()
    private readonly recurringService?: PlaidRecurringService,
  ) {}

  private async ensureBudgetColumns() {
    if (this.budgetColumnsEnsured) return;
    if (typeof (this.db as any)?.execute !== 'function') {
      this.budgetColumnsEnsured = true;
      return;
    }
    try {
      await this.db.execute(sql`
        ALTER TABLE category_budgets
          ADD COLUMN IF NOT EXISTS rollover_enabled BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS sinking_fund_target DOUBLE PRECISION;
        ALTER TABLE transactions
          ADD COLUMN IF NOT EXISTS exclude_from_budget BOOLEAN NOT NULL DEFAULT FALSE;
      `);
      this.budgetColumnsEnsured = true;
    } catch (err) {
      this.logger.warn(`Could not verify budget/transaction columns: ${err}`);
    }
  }

  private getMonthDateRange(month: string, startDay: number = 1) {
    const [yearStr, monthStr] = month.split('-');
    const year = parseInt(yearStr, 10);
    const m = parseInt(monthStr, 10);

    if (startDay <= 1) {
      const startDate = `${month}-01`;
      const lastDay = new Date(year, m, 0).getDate();
      const endDate = `${month}-${String(lastDay).padStart(2, '0')}`;
      return { startDate, endDate, totalDays: lastDay };
    }

    // Custom pay-cycle start day: e.g., startDay=15 for 2026-06 spans 2026-06-15..2026-07-14
    const maxStartDay = Math.min(28, Math.max(1, startDay));
    const startObj = new Date(Date.UTC(year, m - 1, maxStartDay));
    const nextCycleObj = new Date(Date.UTC(year, m, maxStartDay));
    const endObj = new Date(nextCycleObj.getTime() - 24 * 60 * 60 * 1000);

    const startDate = startObj.toISOString().slice(0, 10);
    const endDate = endObj.toISOString().slice(0, 10);
    const totalDays = Math.round(
      (nextCycleObj.getTime() - startObj.getTime()) / (1000 * 60 * 60 * 24),
    );
    return { startDate, endDate, totalDays };
  }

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
   * Builds a map of lowercased linkedBudgetCategory -> latest active target month (YYYY-MM),
   * `null` if an active goal has no targetDate/tripStartDate, or `'0000-00'` if only archived goals link to it.
   */
  private async getGoalEndMonthMap(userId: string): Promise<Map<string, string | null>> {
    const userGoals = await this.db
      .select({
        linkedBudgetCategory: goals.linkedBudgetCategory,
        targetDate: goals.targetDate,
        tripStartDate: goals.tripStartDate,
        isArchived: goals.isArchived,
      })
      .from(goals)
      .where(eq(goals.userId, userId));

    const map = new Map<string, string | null>();
    const hasActive = new Set<string>();

    for (const g of userGoals) {
      const cat = g.linkedBudgetCategory?.trim().toLowerCase();
      if (!cat) continue;

      if (g.isArchived) {
        if (!hasActive.has(cat) && !map.has(cat)) {
          map.set(cat, '0000-00');
        }
        continue;
      }

      hasActive.add(cat);
      const rawDate = g.targetDate || g.tripStartDate;
      const endMonth = rawDate ? String(rawDate).slice(0, 7) : null;

      if (!map.has(cat) || map.get(cat) === '0000-00') {
        map.set(cat, endMonth);
      } else {
        const prev = map.get(cat);
        if (prev === null || prev === undefined || endMonth === null) {
          map.set(cat, null);
        } else if (endMonth > prev) {
          map.set(cat, endMonth);
        }
      }
    }

    return map;
  }

  private isGoalCategoryExpiredInMonth(
    categoryLower: string,
    activeMonth: string,
    goalEndMonthMap: Map<string, string | null>,
  ): { expiredByDate: boolean; archivedOnly: boolean } {
    if (!goalEndMonthMap.has(categoryLower)) {
      return { expiredByDate: false, archivedOnly: false };
    }
    const endMonth = goalEndMonthMap.get(categoryLower);
    if (endMonth === null || endMonth === undefined) {
      return { expiredByDate: false, archivedOnly: false };
    }
    if (endMonth === '0000-00') {
      return { expiredByDate: false, archivedOnly: true };
    }
    return { expiredByDate: activeMonth > endMonth, archivedOnly: false };
  }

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

  private getMonthPacingInfo(month: string, totalDays: number) {
    const now = new Date();
    const currentMonth = now.toISOString().substring(0, 7);

    if (month < currentMonth) {
      return { elapsedDays: totalDays, daysRemaining: 0, pacingFraction: 1 };
    }
    if (month > currentMonth) {
      return { elapsedDays: 0, daysRemaining: totalDays, pacingFraction: 0 };
    }

    const dayOfMonth = Math.min(totalDays, Math.max(1, now.getDate()));
    const daysRemaining = Math.max(1, totalDays - dayOfMonth + 1);
    return {
      elapsedDays: dayOfMonth,
      daysRemaining,
      pacingFraction: dayOfMonth / totalDays,
    };
  }

  async getMonthlyBudget(
    userId: string,
    month?: string,
  ): Promise<MonthlyBudgetSummary> {
    await this.ensureBudgetColumns();

    const activeMonth =
      month && /^\d{4}-\d{2}$/.test(month)
        ? month
        : new Date().toISOString().substring(0, 7);

    const prefs = await loadUserPreferences(this.db, userId);
    const { startDate, endDate, totalDays } = this.getMonthDateRange(
      activeMonth,
      prefs.budgetStartDay,
    );
    const prevMonth = this.getPreviousMonth(activeMonth);
    const { daysRemaining, pacingFraction } = this.getMonthPacingInfo(
      activeMonth,
      totalDays,
    );

    // Prior 3-month window for historical averages & contiguous rollover chain
    const [activeYearNum, activeMonthNum] = activeMonth.split('-').map(Number);
    const prior3StartObj = new Date(activeYearNum, activeMonthNum - 4, 1);
    const prior3StartDate = `${prior3StartObj.getFullYear()}-${String(prior3StartObj.getMonth() + 1).padStart(2, '0')}-01`;
    const prior3Months = this.getPriorMonths(activeMonth, 3);
    const prior3MonthsSet = new Set(prior3Months);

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

    // Build month -> category -> budget metadata for contiguous multi-month rollover chains (up to 12m)
    const priorBudgetByMonthAndCat = new Map<
      string,
      Map<string, { budgetedAmount: number; rolloverEnabled: boolean }>
    >();
    const chainMonthsWindow = this.getPriorMonths(activeMonth, 12);
    const chainMonthsWindowSet = new Set(chainMonthsWindow);
    for (const pb of priorBudgets) {
      if (pb.type !== 'expense' || pb.month >= activeMonth || !chainMonthsWindowSet.has(pb.month)) {
        continue;
      }
      let mMap = priorBudgetByMonthAndCat.get(pb.month);
      if (!mMap) {
        mMap = new Map();
        priorBudgetByMonthAndCat.set(pb.month, mMap);
      }
      const catLower = pb.category.toLowerCase();
      if (!mMap.has(catLower)) {
        mMap.set(catLower, {
          budgetedAmount: Number(pb.budgetedAmount) || 0,
          rolloverEnabled: Boolean((pb as any).rolloverEnabled),
        });
      }
    }

    const neededRolloverMonths = new Set<string>(prior3Months);
    const prevMonthMap = priorBudgetByMonthAndCat.get(prevMonth);
    if (prevMonthMap) {
      for (const [catLower, meta] of prevMonthMap.entries()) {
        if (!meta.rolloverEnabled) continue;
        for (const m of chainMonthsWindow) {
          const entry = priorBudgetByMonthAndCat.get(m)?.get(catLower);
          if (!entry || !entry.rolloverEnabled) break;
          neededRolloverMonths.add(m);
        }
      }
    }
    const priorQueryMonths = Array.from(neededRolloverMonths).sort();
    const earliestPriorMonth = priorQueryMonths[0] || prior3Months[prior3Months.length - 1];
    const earliestStartDate =
      earliestPriorMonth && `${earliestPriorMonth}-01` < prior3StartDate
        ? `${earliestPriorMonth}-01`
        : prior3StartDate;

    // 2. Fetch all transactions for this user within this calendar month AND prior window
    const [monthTransactions, prior3Transactions] = await Promise.all([
      this.db
        .select({
          amount: transactions.amount,
          category: transactions.category,
          subCategory: transactions.subCategory,
          name: transactions.name,
          merchantName: transactions.merchantName,
          pending: transactions.pending,
          excludeFromBudget: transactions.excludeFromBudget,
        })
        .from(transactions)
        .innerJoin(accounts, eq(transactions.accountId, accounts.id))
        .where(
          and(
            eq(transactions.userId, userId),
            eq(accounts.isHidden, false),
            eq(transactions.isSplitParent, false),
            or(
              eq(transactions.budgetMonth, activeMonth),
              and(
                isNull(transactions.budgetMonth),
                gte(transactions.date, startDate),
                lte(transactions.date, endDate),
              ),
            ),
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
          budgetMonth: transactions.budgetMonth,
          pending: transactions.pending,
          excludeFromBudget: transactions.excludeFromBudget,
        })
        .from(transactions)
        .innerJoin(accounts, eq(transactions.accountId, accounts.id))
        .where(
          and(
            eq(transactions.userId, userId),
            eq(accounts.isHidden, false),
            eq(transactions.isSplitParent, false),
            or(
              inArray(transactions.budgetMonth, priorQueryMonths),
              and(
                isNull(transactions.budgetMonth),
                gte(transactions.date, earliestStartDate),
                lt(transactions.date, startDate),
              ),
            ),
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

    const goalEndMonthMap = await this.getGoalEndMonthMap(userId);
    const currentMonth = new Date().toISOString().substring(0, 7);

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
    const activeCustomCategoryNamesLower = new Set(
      activeCustomCategories.map((c) => c.name.toLowerCase()),
    );
    const systemExpenseNamesLower = new Set(
      SYSTEM_EXPENSE_CATEGORIES.map((c) => c.toLowerCase()),
    );

    const budgetMap = new Map<
      string,
      {
        budgetedAmount: number;
        type: string;
        rolloverEnabled: boolean;
        sinkingFundTarget: number | null;
      }
    >();
    const prevMonthBudgetMap = new Map<
      string,
      { budgetedAmount: number; rolloverEnabled: boolean }
    >();

    const visibleSavedBudgets: typeof savedBudgets = [];
    for (const b of savedBudgets) {
      if (b.type === 'expense') {
        const catLower = b.category.toLowerCase();
        const { expiredByDate, archivedOnly } = this.isGoalCategoryExpiredInMonth(
          catLower,
          activeMonth,
          goalEndMonthMap,
        );
        if (expiredByDate || (archivedOnly && activeMonth > currentMonth)) {
          continue;
        }
      }
      visibleSavedBudgets.push(b);
      budgetMap.set(`${b.type}:${b.category.toLowerCase()}`, {
        budgetedAmount: Number(b.budgetedAmount) || 0,
        type: b.type,
        rolloverEnabled: Boolean((b as any).rolloverEnabled),
        sinkingFundTarget:
          (b as any).sinkingFundTarget != null
            ? Number((b as any).sinkingFundTarget)
            : null,
      });
    }

    const carriedForwardRows: typeof savedBudgets = [];
    for (const pb of priorBudgets) {
      const catLower = pb.category.toLowerCase();
      const key = `${pb.type}:${catLower}`;
      if (pb.month === prevMonth && !prevMonthBudgetMap.has(key)) {
        prevMonthBudgetMap.set(key, {
          budgetedAmount: Number(pb.budgetedAmount) || 0,
          rolloverEnabled: Boolean((pb as any).rolloverEnabled),
        });
      }
      if (!budgetMap.has(key)) {
        if (pb.type === 'expense') {
          const { expiredByDate, archivedOnly } = this.isGoalCategoryExpiredInMonth(
            catLower,
            activeMonth,
            goalEndMonthMap,
          );
          const orphanedSinkingFund =
            (pb as any).sinkingFundTarget != null &&
            !systemExpenseNamesLower.has(catLower) &&
            !activeCustomCategoryNamesLower.has(catLower);
          if (expiredByDate || archivedOnly || orphanedSinkingFund) {
            continue;
          }
        }
        budgetMap.set(key, {
          budgetedAmount: Number(pb.budgetedAmount) || 0,
          type: pb.type,
          rolloverEnabled: Boolean((pb as any).rolloverEnabled),
          sinkingFundTarget:
            (pb as any).sinkingFundTarget != null
              ? Number((pb as any).sinkingFundTarget)
              : null,
        });
        carriedForwardRows.push(pb);
      }
    }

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

    // 3a. Fetch recurring streams (cached) to map committed monthly bills per category
    const recurringExpenseByCat = new Map<string, { amount: number; count: number }>();
    const recurringIncomeByCat = new Map<string, { amount: number; count: number }>();

    if (this.recurringService) {
      try {
        const recurring = await this.recurringService.getRecurringTransactions(userId);
        for (const stream of recurring.outflows || []) {
          if (!stream.isActive || stream.isDismissed) continue;
          const cat = resolveTxCategory({
            amount: stream.lastAmount,
            category: stream.category || null,
            subCategory: stream.subCategory || null,
            name: stream.description || stream.merchantName || null,
            merchantName: stream.merchantName || null,
          });
          const key = cat.toLowerCase();
          const monthlyAmt =
            (Number(stream.lastAmount) || 0) * getMonthlyMultiplier(stream.frequency);
          const cur = recurringExpenseByCat.get(key) || { amount: 0, count: 0 };
          cur.amount += monthlyAmt;
          cur.count += 1;
          recurringExpenseByCat.set(key, cur);
        }
        for (const stream of recurring.inflows || []) {
          if (!stream.isActive || stream.isDismissed) continue;
          const cat = resolveTxCategory({
            amount: -Math.abs(stream.lastAmount),
            category: stream.category || 'Direct Deposit / Income',
            subCategory: stream.subCategory || null,
            name: stream.description || stream.merchantName || null,
            merchantName: stream.merchantName || null,
          });
          const key = cat.toLowerCase();
          const monthlyAmt =
            (Number(stream.lastAmount) || 0) * getMonthlyMultiplier(stream.frequency);
          const cur = recurringIncomeByCat.get(key) || { amount: 0, count: 0 };
          cur.amount += monthlyAmt;
          cur.count += 1;
          recurringIncomeByCat.set(key, cur);
        }
      } catch (err) {
        this.logger.warn(`Could not enrich budget with recurring streams: ${err}`);
      }
    }

    // 3b. Aggregate actual amounts by normalized category (skipping excluded & transfer txs)
    const incomeCategoryNamesLower = new Set<string>([
      'direct deposit / income',
      'other income',
      'income',
      ...activeCustomCategories
        .filter((c) => c.group.toLowerCase() === 'income')
        .map((c) => c.name.toLowerCase()),
    ]);

    const actualIncomeMap = new Map<string, number>();
    const actualExpenseMap = new Map<string, number>();
    const normalizedTxCategories = new Map<(typeof monthTransactions)[number], string>();

    for (const tx of monthTransactions) {
      if ((tx as any).excludeFromBudget) continue;
      if (prefs.includePendingInBudget === false && (tx as any).pending) continue;
      if (isTransferOrCreditCardPayment(tx)) continue;

      const amt = Number(tx.amount) || 0;
      const cat = resolveTxCategory(tx);
      normalizedTxCategories.set(tx, cat);
      const catKey = cat.toLowerCase();

      if (amt < 0) {
        if (isExpenseCategoryRefund({ amount: amt, category: cat }, incomeCategoryNamesLower)) {
          actualExpenseMap.set(catKey, (actualExpenseMap.get(catKey) || 0) + amt);
        } else {
          actualIncomeMap.set(
            catKey,
            (actualIncomeMap.get(catKey) || 0) + Math.abs(amt),
          );
        }
      } else {
        actualExpenseMap.set(
          catKey,
          (actualExpenseMap.get(catKey) || 0) + amt,
        );
      }
    }

    // 3c. Aggregate prior 3-month totals & per-month expense actuals (for multi-month rollover)
    const priorIncomeMap = new Map<string, number>();
    const priorExpenseMap = new Map<string, number>();
    const priorExpenseByMonthAndCat = new Map<string, Map<string, number>>();
    const priorMonthsPresent = new Set<string>();

    for (const tx of prior3Transactions) {
      if ((tx as any).excludeFromBudget) continue;
      if (prefs.includePendingInBudget === false && (tx as any).pending) continue;
      if (isTransferOrCreditCardPayment(tx)) continue;
      const txMonth =
        (tx as any).budgetMonth || (tx.date ? String(tx.date).substring(0, 7) : '');
      const isInPrior3 = Boolean(txMonth && prior3MonthsSet.has(txMonth));
      if (isInPrior3) priorMonthsPresent.add(txMonth);
      const amt = Number(tx.amount) || 0;
      const cat = resolveTxCategory(tx);
      const catKey = cat.toLowerCase();

      const addPriorExpense = (val: number) => {
        if (isInPrior3) {
          priorExpenseMap.set(catKey, (priorExpenseMap.get(catKey) || 0) + val);
        }
        if (txMonth) {
          let monthExpMap = priorExpenseByMonthAndCat.get(txMonth);
          if (!monthExpMap) {
            monthExpMap = new Map();
            priorExpenseByMonthAndCat.set(txMonth, monthExpMap);
          }
          monthExpMap.set(catKey, (monthExpMap.get(catKey) || 0) + val);
        }
      };

      if (amt < 0) {
        if (isExpenseCategoryRefund({ amount: amt, category: cat }, incomeCategoryNamesLower)) {
          addPriorExpense(amt);
        } else if (isInPrior3) {
          priorIncomeMap.set(catKey, (priorIncomeMap.get(catKey) || 0) + Math.abs(amt));
        }
      } else {
        addPriorExpense(amt);
      }
    }
    const priorMonthsDivisor = Math.max(1, priorMonthsPresent.size);

    // 4. Build Income Categories List
    const incomeCatNames = new Set<string>();
    SYSTEM_INCOME_CATEGORIES.forEach((c) => {
      if (!excludedSystemNamesLower.has(c.toLowerCase())) {
        incomeCatNames.add(c);
      }
    });
    activeCustomCategories
      .filter((c) => c.group.toLowerCase() === 'income')
      .forEach((c) => incomeCatNames.add(c.name));
    visibleSavedBudgets
      .filter((b) => b.type === 'income')
      .forEach((b) => incomeCatNames.add(b.category));
    carriedForwardRows
      .filter((b) => b.type === 'income')
      .forEach((b) => incomeCatNames.add(b.category));
    for (const [tx, cat] of normalizedTxCategories.entries()) {
      if (
        Number(tx.amount) < 0 &&
        cat &&
        !isExpenseCategoryRefund({ amount: tx.amount, category: cat }, incomeCategoryNamesLower)
      ) {
        incomeCatNames.add(cat);
      }
    }

    const incomeCategories: CategoryBudgetEntry[] = Array.from(incomeCatNames).map(
      (cat) => {
        const key = `income:${cat.toLowerCase()}`;
        const meta = budgetMap.get(key);
        const budgeted = meta?.budgetedAmount || 0;
        const actual = actualIncomeMap.get(cat.toLowerCase()) || 0;
        const remaining = actual - budgeted;
        const percentSpent =
          budgeted > 0 ? Math.round((actual / budgeted) * 100) : 0;
        const threeMonthAvg =
          Math.round(((priorIncomeMap.get(cat.toLowerCase()) || 0) / priorMonthsDivisor) * 100) /
          100;
        const rec = recurringIncomeByCat.get(cat.toLowerCase());

        return {
          category: cat,
          type: 'income',
          budgeted,
          actual: Math.round(actual * 100) / 100,
          remaining: Math.round(remaining * 100) / 100,
          percentSpent,
          threeMonthAvg,
          committedRecurring: rec ? Math.round(rec.amount * 100) / 100 : 0,
          recurringCount: rec?.count || 0,
          isUnderfundedForRecurring: false,
          rolloverEnabled: false,
          rolloverBalance: 0,
          effectiveBudget: budgeted,
          sinkingFundTarget: null,
          projectedSpend: Math.round(actual * 100) / 100,
          safePerDay: 0,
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
    activeCustomCategories
      .filter((c) => c.group.toLowerCase() !== 'income')
      .forEach((c) => {
        const { expiredByDate, archivedOnly } = this.isGoalCategoryExpiredInMonth(
          c.name.toLowerCase(),
          activeMonth,
          goalEndMonthMap,
        );
        if (!expiredByDate && !archivedOnly) {
          expenseCatNames.add(c.name);
        }
      });
    visibleSavedBudgets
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
      const catLower = cat.toLowerCase();
      const key = `expense:${catLower}`;
      const meta = budgetMap.get(key);
      const budgeted = meta?.budgetedAmount || 0;
      const rolloverEnabled = meta?.rolloverEnabled || false;
      const sinkingFundTarget = meta?.sinkingFundTarget ?? null;

      // Positive carryover across contiguous prior months with rolloverEnabled
      let rolloverBalance = 0;
      const chain: Array<{ month: string; budgetedAmount: number }> = [];
      for (const m of chainMonthsWindow) {
        const mEntry = priorBudgetByMonthAndCat.get(m)?.get(catLower);
        if (!mEntry || !mEntry.rolloverEnabled) break;
        chain.push({ month: m, budgetedAmount: mEntry.budgetedAmount });
      }
      if (chain.length > 0) {
        chain.reverse(); // chronological order
        let carry = 0;
        for (const step of chain) {
          const mActual = priorExpenseByMonthAndCat.get(step.month)?.get(catLower) || 0;
          carry = Math.max(
            0,
            Math.round((step.budgetedAmount + carry - mActual) * 100) / 100,
          );
        }
        rolloverBalance = carry;
      }

      const effectiveBudget = Math.round((budgeted + rolloverBalance) * 100) / 100;
      const actual = actualExpenseMap.get(catLower) || 0;
      const remaining = effectiveBudget - actual;
      const percentSpent =
        effectiveBudget > 0 ? Math.round((Math.max(0, actual) / effectiveBudget) * 100) : 0;
      const threeMonthAvg =
        Math.round(((priorExpenseMap.get(catLower) || 0) / priorMonthsDivisor) * 100) /
        100;

      const rec = recurringExpenseByCat.get(catLower);
      const committedRecurring = rec ? Math.round(rec.amount * 100) / 100 : 0;
      const recurringCount = rec?.count || 0;
      const isUnderfundedForRecurring =
        committedRecurring > 0 && effectiveBudget > 0 && effectiveBudget < committedRecurring;

      // Projected end-of-month spend: committed recurring + paced discretionary
      let projectedSpend = actual;
      if (pacingFraction > 0 && pacingFraction < 1) {
        const paced = actual / pacingFraction;
        projectedSpend = Math.max(actual, committedRecurring, paced);
      } else if (pacingFraction === 0) {
        projectedSpend = Math.max(committedRecurring, threeMonthAvg);
      }

      const safePerDay =
        daysRemaining > 0
          ? Math.max(0, Math.round(((effectiveBudget - actual) / daysRemaining) * 100) / 100)
          : 0;

      return {
        category: cat,
        type: 'expense',
        budgeted,
        actual: Math.round(actual * 100) / 100,
        remaining: Math.round(remaining * 100) / 100,
        percentSpent,
        threeMonthAvg,
        committedRecurring,
        recurringCount,
        isUnderfundedForRecurring,
        rolloverEnabled,
        rolloverBalance,
        effectiveBudget,
        sinkingFundTarget,
        projectedSpend: Math.round(projectedSpend * 100) / 100,
        safePerDay,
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
    const totalEffectiveExpenses = expenseCategories.reduce(
      (sum, c) => sum + (c.effectiveBudget ?? c.budgeted),
      0,
    );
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

    const totalCommittedRecurring = expenseCategories.reduce(
      (sum, c) => sum + (c.committedRecurring || 0),
      0,
    );
    const projectedTotalExpenses = expenseCategories.reduce(
      (sum, c) => sum + (c.projectedSpend || 0),
      0,
    );
    const safeToSpendPerDay =
      daysRemaining > 0
        ? Math.max(
            0,
            Math.round(((totalEffectiveExpenses - totalActualExpenses) / daysRemaining) * 100) /
              100,
          )
        : 0;

    return {
      month: activeMonth,
      totalBudgetedIncome: Math.round(totalBudgetedIncome * 100) / 100,
      totalBudgetedExpenses: Math.round(totalBudgetedExpenses * 100) / 100,
      leftToBudget: Math.round(leftToBudget * 100) / 100,
      totalActualIncome: Math.round(totalActualIncome * 100) / 100,
      totalActualExpenses: Math.round(totalActualExpenses * 100) / 100,
      actualNetSavings: Math.round(actualNetSavings * 100) / 100,
      totalCommittedRecurring: Math.round(totalCommittedRecurring * 100) / 100,
      daysRemainingInMonth: daysRemaining,
      safeToSpendPerDay,
      projectedTotalExpenses: Math.round(projectedTotalExpenses * 100) / 100,
      incomeCategories,
      expenseCategories,
    };
  }

  async upsertBudget(
    userId: string,
    dto: UpdateBudgetDto,
  ): Promise<MonthlyBudgetSummary> {
    await this.ensureBudgetColumns();
    const month = dto.month;

    for (const entry of dto.entries) {
      const updateSet: Record<string, any> = {
        budgetedAmount: Number(entry.budgetedAmount) || 0,
        updatedAt: new Date(),
      };
      if (entry.rolloverEnabled !== undefined) {
        updateSet.rolloverEnabled = Boolean(entry.rolloverEnabled);
      }
      if (entry.sinkingFundTarget !== undefined) {
        updateSet.sinkingFundTarget = entry.sinkingFundTarget;
      }

      await this.db
        .insert(categoryBudgets)
        .values({
          userId,
          month,
          category: entry.category,
          subCategory: entry.subCategory || null,
          type: entry.type || 'expense',
          budgetedAmount: Number(entry.budgetedAmount) || 0,
          rolloverEnabled: Boolean(entry.rolloverEnabled),
          sinkingFundTarget: entry.sinkingFundTarget ?? null,
        })
        .onConflictDoUpdate({
          target: [
            categoryBudgets.userId,
            categoryBudgets.month,
            categoryBudgets.category,
            categoryBudgets.type,
          ],
          set: updateSet,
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

  private async propagateToFutureMonths(
    userId: string,
    currentMonth: string,
    entries: UpdateBudgetDto['entries'],
  ) {
    if (!entries || entries.length === 0) return;

    try {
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

      const next24 = this.getNextMonths(currentMonth, 24);
      next24.forEach((m) => futureMonthsSet.add(m));

      const futureMonths = Array.from(futureMonthsSet).sort();
      const goalEndMonthMap = await this.getGoalEndMonthMap(userId);

      const dedupedEntryMap = new Map<string, UpdateBudgetDto['entries'][number]>();
      for (const entry of entries) {
        dedupedEntryMap.set(`${entry.type || 'expense'}:${entry.category}`, entry);
      }

      const now = new Date();
      const rows = Array.from(dedupedEntryMap.values()).flatMap((entry) => {
        const catLower = entry.category.toLowerCase();
        const hasGoalCap = goalEndMonthMap.has(catLower);
        const endMonth = hasGoalCap ? goalEndMonthMap.get(catLower) : undefined;
        const allowedMonths =
          endMonth === '0000-00'
            ? []
            : endMonth
              ? futureMonths.filter((m) => m <= endMonth)
              : futureMonths;

        return allowedMonths.map((futureMonth) => ({
          userId,
          month: futureMonth,
          category: entry.category,
          subCategory: entry.subCategory || null,
          type: entry.type || 'expense',
          budgetedAmount: Number(entry.budgetedAmount) || 0,
          rolloverEnabled: Boolean(entry.rolloverEnabled),
          sinkingFundTarget: entry.sinkingFundTarget ?? null,
          updatedAt: now,
        }));
      });

      if (rows.length === 0) {
        return;
      }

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
              rolloverEnabled: sql`excluded.rollover_enabled`,
              sinkingFundTarget: sql`excluded.sinking_fund_target`,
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
    await this.ensureBudgetColumns();
    const prevMonth = this.getPreviousMonth(currentMonth);
    const prevSummary = await this.getMonthlyBudget(userId, prevMonth);
    const goalEndMonthMap = await this.getGoalEndMonthMap(userId);

    const toCopy = [
      ...prevSummary.incomeCategories
        .filter((c) => c.budgeted > 0)
        .map((c) => ({
          category: c.category,
          type: 'income' as const,
          budgetedAmount: c.budgeted,
          rolloverEnabled: false,
          sinkingFundTarget: null as number | null,
        })),
      ...prevSummary.expenseCategories
        .filter((c) => c.budgeted > 0)
        .filter((c) => {
          const { expiredByDate, archivedOnly } = this.isGoalCategoryExpiredInMonth(
            c.category.toLowerCase(),
            currentMonth,
            goalEndMonthMap,
          );
          return !expiredByDate && !archivedOnly;
        })
        .map((c) => ({
          category: c.category,
          type: 'expense' as const,
          budgetedAmount: c.budgeted,
          rolloverEnabled: Boolean(c.rolloverEnabled),
          sinkingFundTarget: c.sinkingFundTarget ?? null,
        })),
    ];

    for (const b of toCopy) {
      await this.db
        .insert(categoryBudgets)
        .values({
          userId,
          month: currentMonth,
          category: b.category,
          subCategory: null,
          type: b.type,
          budgetedAmount: b.budgetedAmount,
          rolloverEnabled: b.rolloverEnabled,
          sinkingFundTarget: b.sinkingFundTarget,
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
            rolloverEnabled: b.rolloverEnabled,
            sinkingFundTarget: b.sinkingFundTarget,
            updatedAt: new Date(),
          },
        });
    }

    if (toCopy.length > 0) {
      this.logger.log(
        `Copied ${toCopy.length} budget targets from ${prevMonth} to ${currentMonth}`,
      );
    }

    return this.getMonthlyBudget(userId, currentMonth);
  }

  /**
   * Smart Setup: auto-seeds a month's empty ($0) budget targets from active recurring
   * obligations + 3-month historical spending averages (rounded to nearest $5),
   * while preserving existing non-zero targets.
   */
  async smartSetupMonth(
    userId: string,
    month: string,
    adjustFuture: boolean = true,
  ): Promise<MonthlyBudgetSummary> {
    const current = await this.getMonthlyBudget(userId, month);
    const roundTo5 = (val: number) => Math.ceil(val / 5) * 5;

    const entries: UpdateBudgetDto['entries'] = [];

    for (const inc of current.incomeCategories) {
      if (inc.budgeted > 0) continue;
      const suggested = Math.max(
        inc.committedRecurring || 0,
        inc.threeMonthAvg || 0,
      );
      if (suggested > 0) {
        entries.push({
          category: inc.category,
          type: 'income',
          budgetedAmount: roundTo5(suggested),
        });
      }
    }

    for (const exp of current.expenseCategories) {
      if (exp.budgeted > 0) continue;
      const suggested = Math.max(
        exp.committedRecurring || 0,
        exp.threeMonthAvg || 0,
      );
      if (suggested > 0) {
        entries.push({
          category: exp.category,
          type: 'expense',
          budgetedAmount: roundTo5(suggested),
          rolloverEnabled: exp.rolloverEnabled,
          sinkingFundTarget: exp.sinkingFundTarget ?? null,
        });
      }
    }

    if (entries.length === 0) {
      return current;
    }

    return this.upsertBudget(userId, {
      month,
      entries,
      adjustFuture,
    });
  }

  /**
   * Returns all transactions belonging to a given budget envelope (month + normalized category),
   * including pending and excluded items so the user can inspect or toggle exclusions inline.
   */
  async getEnvelopeTransactions(
    userId: string,
    month?: string,
    category?: string,
  ): Promise<BudgetEnvelopeTransaction[]> {
    await this.ensureBudgetColumns();
    const activeMonth =
      month && /^\d{4}-\d{2}$/.test(month)
        ? month
        : new Date().toISOString().substring(0, 7);
    const prefs = await loadUserPreferences(this.db, userId);
    const { startDate, endDate } = this.getMonthDateRange(
      activeMonth,
      prefs.budgetStartDay,
    );
    const targetCategoryLower = (category || '').trim().toLowerCase();

    const [rows, allUserAndSystemCategories, exclusions] = await Promise.all([
      this.db
        .select({
          id: transactions.id,
          date: transactions.date,
          name: transactions.name,
          merchantName: transactions.merchantName,
          amount: transactions.amount,
          category: transactions.category,
          subCategory: transactions.subCategory,
          pending: transactions.pending,
          excludeFromBudget: transactions.excludeFromBudget,
          budgetMonth: transactions.budgetMonth,
          accountName: accounts.name,
        })
        .from(transactions)
        .innerJoin(accounts, eq(transactions.accountId, accounts.id))
        .where(
          and(
            eq(transactions.userId, userId),
            eq(accounts.isHidden, false),
            eq(transactions.isSplitParent, false),
            or(
              eq(transactions.budgetMonth, activeMonth),
              and(
                isNull(transactions.budgetMonth),
                gte(transactions.date, startDate),
                lte(transactions.date, endDate),
              ),
            ),
          ),
        )
        .orderBy(desc(transactions.date)),
      this.db
        .select()
        .from(categories)
        .where(or(isNull(categories.userId), eq(categories.userId, userId))),
      this.db
        .select()
        .from(userCategoryExclusions)
        .where(eq(userCategoryExclusions.userId, userId)),
    ]);

    const excludedCategoryIds = new Set(exclusions.map((e) => e.categoryId));
    const excludedSystemNamesLower = new Set(
      allUserAndSystemCategories
        .filter((c) => c.isSystem && excludedCategoryIds.has(c.id))
        .map((c) => c.name.toLowerCase()),
    );
    const activeCategoryNames = allUserAndSystemCategories
      .filter((c) => !c.isSystem || !excludedCategoryIds.has(c.id))
      .map((c) => c.name);

    const matched: BudgetEnvelopeTransaction[] = [];
    for (const tx of rows) {
      if (isTransferOrCreditCardPayment(tx)) continue;

      let normalized = normalizePlaidCategory({
        category: tx.category,
        subCategory: tx.subCategory,
        name: tx.name,
        merchantName: tx.merchantName,
        amount: tx.amount,
        activeCategories: activeCategoryNames,
      });
      if (excludedSystemNamesLower.has(normalized.toLowerCase())) {
        normalized = 'Uncategorized';
      }

      if (
        targetCategoryLower &&
        normalized.toLowerCase() !== targetCategoryLower
      ) {
        continue;
      }

      matched.push({
        id: tx.id,
        date: String(tx.date),
        name: tx.name,
        merchantName: tx.merchantName,
        amount: Number(tx.amount) || 0,
        category: normalized,
        subCategory: tx.subCategory,
        pending: Boolean(tx.pending),
        excludeFromBudget: Boolean((tx as any).excludeFromBudget),
        budgetMonth: (tx as any).budgetMonth ?? null,
        accountName: tx.accountName || undefined,
      });
    }

    return matched;
  }

  private getPriorMonths(activeMonth: string, count: number): string[] {
    const [year, month] = activeMonth.split('-').map(Number);
    const months: string[] = [];
    for (let i = 1; i <= count; i++) {
      const d = new Date(year, month - 1 - i, 1);
      months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    return months;
  }

  async toggleTransactionBudgetExclusion(
    userId: string,
    transactionId: string,
    excludeFromBudget: boolean,
  ) {
    await this.ensureBudgetColumns();
    await this.db
      .update(transactions)
      .set({
        excludeFromBudget: Boolean(excludeFromBudget),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(transactions.id, transactionId),
          eq(transactions.userId, userId),
        ),
      );
    return { success: true, id: transactionId, excludeFromBudget: Boolean(excludeFromBudget) };
  }

  async updateTransactionBudgetMonth(
    userId: string,
    transactionId: string,
    budgetMonth: string | null,
  ) {
    await this.ensureBudgetColumns();
    const nextMonth = budgetMonth?.trim() || null;
    await this.db
      .update(transactions)
      .set({
        budgetMonth: nextMonth,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(transactions.id, transactionId),
          eq(transactions.userId, userId),
        ),
      );
    return { success: true, id: transactionId, budgetMonth: nextMonth };
  }

  async removeBudgetCategory(
    userId: string,
    category: string,
    reassignTo?: string,
  ) {
    const oldTrimmed = category.trim();
    if (!oldTrimmed) {
      throw new BadRequestException('Category name is required');
    }

    const targetName = reassignTo?.trim() || 'Uncategorized';
    if (targetName.toLowerCase() === oldTrimmed.toLowerCase()) {
      throw new BadRequestException(
        'Replacement category must be different from the category being removed',
      );
    }

    const updatedTransactions = await this.db
      .update(transactions)
      .set({
        category: targetName,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(transactions.userId, userId),
          sql`lower(${transactions.category}) = lower(${oldTrimmed})`,
        ),
      )
      .returning({ id: transactions.id });

    const updatedRules = await this.db
      .update(categoryRules)
      .set({
        category: targetName,
      })
      .where(
        and(
          eq(categoryRules.userId, userId),
          sql`lower(${categoryRules.category}) = lower(${oldTrimmed})`,
        ),
      )
      .returning({ id: categoryRules.id });

    const deletedBudgets = await this.db
      .delete(categoryBudgets)
      .where(
        and(
          eq(categoryBudgets.userId, userId),
          sql`lower(${categoryBudgets.category}) = lower(${oldTrimmed})`,
        ),
      )
      .returning({ id: categoryBudgets.id });

    return {
      success: true,
      removedCategory: oldTrimmed,
      reassignedTo: targetName,
      updatedTransactionsCount: updatedTransactions.length,
      updatedRulesCount: updatedRules.length,
      deletedBudgetsCount: deletedBudgets.length,
    };
  }
}
