import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LunariaDb,
  accounts,
  categories,
  categoryBudgets,
  goalBudgetItems,
  goals,
  transactions,
} from '@lunaria/db';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type {
  GoalBudgetItemProgress,
  GoalFundingMode,
  GoalPaceStatus,
  GoalProgress,
  GoalType,
} from '@lunaria/types';
import { DATABASE_TOKEN } from '../database/database.module.js';
import {
  BatchTagGoalTransactionsDto,
  CreateGoalBudgetItemDto,
  CreateGoalDto,
  SyncGoalBudgetDto,
  UpdateGoalBudgetItemDto,
  UpdateGoalDto,
} from './goals.dto.js';

const DEFAULT_TRIP_TEMPLATE = [
  { name: 'Flights & Airfare', ratio: 0.28 },
  { name: 'Lodging & Stays', ratio: 0.32 },
  { name: 'Transit & Rail', ratio: 0.1 },
  { name: 'Food & Dining', ratio: 0.18 },
  { name: 'Activities & Shopping', ratio: 0.12 },
];

function computeMonthsRemaining(targetDate: string | null): number | null {
  if (!targetDate) return null;
  const target = new Date(`${targetDate}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const months =
    (target.getUTCFullYear() - now.getUTCFullYear()) * 12 +
    (target.getUTCMonth() - now.getUTCMonth());
  return Math.max(1, months);
}

function addMonthsIso(monthsToAdd: number): string {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + monthsToAdd, 1),
  );
  return d.toISOString().slice(0, 10);
}

@Injectable()
export class GoalsService {
  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  private async ensureOwnedGoal(userId: string, goalId: string) {
    const [goal] = await this.db
      .select()
      .from(goals)
      .where(and(eq(goals.id, goalId), eq(goals.userId, userId)))
      .limit(1);

    if (!goal) {
      throw new NotFoundException(`Goal ${goalId} not found`);
    }
    return goal;
  }

  private async cleanupFutureGoalBudgets(
    userId: string,
    categoryName: string,
    afterMonth: string,
    excludeGoalId?: string,
  ) {
    const otherGoals = await this.db
      .select({
        id: goals.id,
        targetDate: goals.targetDate,
        tripStartDate: goals.tripStartDate,
        isArchived: goals.isArchived,
      })
      .from(goals)
      .where(
        and(
          eq(goals.userId, userId),
          eq(goals.isArchived, false),
          sql`lower(${goals.linkedBudgetCategory}) = lower(${categoryName})`,
        ),
      );

    let effectiveAfterMonth: string | null = afterMonth;
    for (const og of otherGoals) {
      if (excludeGoalId && og.id === excludeGoalId) continue;
      const rawDate = og.targetDate || og.tripStartDate;
      if (!rawDate) {
        effectiveAfterMonth = null;
        break;
      }
      const ogMonth = String(rawDate).slice(0, 7);
      if (ogMonth > effectiveAfterMonth) {
        effectiveAfterMonth = ogMonth;
      }
    }

    if (!effectiveAfterMonth) return;

    await this.db
      .delete(categoryBudgets)
      .where(
        and(
          eq(categoryBudgets.userId, userId),
          sql`lower(${categoryBudgets.category}) = lower(${categoryName})`,
          eq(categoryBudgets.type, 'expense'),
          gt(categoryBudgets.month, effectiveAfterMonth),
        ),
      );
  }

  async listGoals(userId: string): Promise<GoalProgress[]> {
    const [userGoals, items, userAccounts, userBudgets, goalTxs] = await Promise.all([
      this.db
        .select()
        .from(goals)
        .where(and(eq(goals.userId, userId), eq(goals.isArchived, false)))
        .orderBy(asc(goals.createdAt)),
      this.db
        .select()
        .from(goalBudgetItems)
        .where(eq(goalBudgetItems.userId, userId))
        .orderBy(asc(goalBudgetItems.sortOrder), asc(goalBudgetItems.createdAt)),
      this.db
        .select({
          id: accounts.id,
          name: accounts.name,
          officialName: accounts.officialName,
          currentBalance: accounts.currentBalance,
        })
        .from(accounts)
        .where(eq(accounts.userId, userId)),
      this.db
        .select({
          category: categoryBudgets.category,
          budgetedAmount: categoryBudgets.budgetedAmount,
        })
        .from(categoryBudgets)
        .where(eq(categoryBudgets.userId, userId)),
      this.db
        .select({
          id: transactions.id,
          goalId: transactions.goalId,
          goalBudgetItemId: transactions.goalBudgetItemId,
          amount: transactions.amount,
        })
        .from(transactions)
        .where(and(eq(transactions.userId, userId), sql`${transactions.goalId} IS NOT NULL`)),
    ]);

    const accountMap = new Map(userAccounts.map((a) => [a.id, a]));
    const itemsByGoal = new Map<string, typeof items>();
    for (const item of items) {
      const list = itemsByGoal.get(item.goalId) ?? [];
      list.push(item);
      itemsByGoal.set(item.goalId, list);
    }

    const envelopeSums = new Map<string, number>();
    for (const b of userBudgets) {
      const key = b.category.toLowerCase();
      envelopeSums.set(key, (envelopeSums.get(key) ?? 0) + (Number(b.budgetedAmount) || 0));
    }

    return userGoals.map((g) => {
      const fundingMode = (g.fundingMode as GoalFundingMode) || 'manual';
      const linkedAcc = g.linkedAccountId ? accountMap.get(g.linkedAccountId) : undefined;
      const alloc = Math.min(100, Math.max(1, Number(g.accountAllocationPercent) || 100));
      const manual = Number(g.manualAmount) || 0;

      let currentSaved = manual;
      if (fundingMode === 'account' && linkedAcc) {
        const bal = Math.max(0, Number(linkedAcc.currentBalance) || 0);
        currentSaved = bal * (alloc / 100) + manual;
      } else if (fundingMode === 'envelope' && g.linkedBudgetCategory) {
        currentSaved = (envelopeSums.get(g.linkedBudgetCategory.toLowerCase()) ?? 0) + manual;
      }

      const matchingTxs = goalTxs.filter((t) => t.goalId === g.id);
      const totalSpent = matchingTxs.reduce(
        (sum, t) => sum + (Number(t.amount) > 0 ? Number(t.amount) : 0),
        0,
      );

      const goalItems = itemsByGoal.get(g.id) ?? [];
      const budgetItems: GoalBudgetItemProgress[] = goalItems.map((it) => {
        const itemTxs = matchingTxs.filter((t) => t.goalBudgetItemId === it.id);
        const actualSpent = itemTxs.reduce(
          (sum, t) => sum + (Number(t.amount) > 0 ? Number(t.amount) : 0),
          0,
        );
        return {
          id: it.id,
          name: it.name,
          plannedAmount: Number(it.plannedAmount) || 0,
          actualSpent: Math.round(actualSpent * 100) / 100,
          remaining: Math.round(((Number(it.plannedAmount) || 0) - actualSpent) * 100) / 100,
          transactionCount: itemTxs.length,
          sortOrder: it.sortOrder,
        };
      });

      const targetAmount = Number(g.targetAmount) || 0;
      const remainingToSave = Math.max(0, targetAmount - currentSaved);
      const percentSaved =
        targetAmount > 0 ? Math.min(100, Math.round((currentSaved / targetAmount) * 100)) : 0;

      const monthsRemaining = computeMonthsRemaining(g.targetDate);
      const recommendedMonthly =
        monthsRemaining !== null && remainingToSave > 0
          ? Math.ceil((remainingToSave / monthsRemaining) * 100) / 100
          : remainingToSave === 0
            ? 0
            : null;

      const monthlyContribution =
        g.monthlyContribution !== null && g.monthlyContribution !== undefined
          ? Number(g.monthlyContribution)
          : null;

      let paceStatus: GoalPaceStatus = 'no_date';
      if (remainingToSave <= 0) {
        paceStatus = 'completed';
      } else if (monthsRemaining !== null && recommendedMonthly !== null) {
        if (monthlyContribution !== null) {
          paceStatus = monthlyContribution + 0.01 >= recommendedMonthly ? 'on_track' : 'behind';
        } else {
          paceStatus = 'behind';
        }
      }

      const activePace =
        monthlyContribution && monthlyContribution > 0 ? monthlyContribution : recommendedMonthly;
      const projectedCompletionDate =
        remainingToSave <= 0
          ? new Date().toISOString().slice(0, 10)
          : activePace && activePace > 0
            ? addMonthsIso(Math.ceil(remainingToSave / activePace))
            : null;

      return {
        id: g.id,
        name: g.name,
        type: (g.type as GoalType) || 'savings',
        icon: g.icon,
        color: g.color,
        targetAmount,
        currentSaved: Math.round(currentSaved * 100) / 100,
        totalSpent: Math.round(totalSpent * 100) / 100,
        remainingToSave: Math.round(remainingToSave * 100) / 100,
        percentSaved,
        targetDate: g.targetDate ?? null,
        monthsRemaining,
        recommendedMonthly,
        monthlyContribution,
        paceStatus,
        projectedCompletionDate,
        fundingMode,
        linkedAccountId: g.linkedAccountId ?? null,
        linkedAccountName: linkedAcc ? linkedAcc.officialName || linkedAcc.name : null,
        accountAllocationPercent: alloc,
        linkedBudgetCategory: g.linkedBudgetCategory ?? null,
        manualAmount: manual,
        tripStartDate: g.tripStartDate ?? null,
        tripEndDate: g.tripEndDate ?? null,
        tripCurrency: g.tripCurrency ?? null,
        budgetItems,
      };
    });
  }

  async createGoal(userId: string, dto: CreateGoalDto): Promise<GoalProgress> {
    if (dto.linkedAccountId) {
      const [acc] = await this.db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.id, dto.linkedAccountId), eq(accounts.userId, userId)))
        .limit(1);
      if (!acc) {
        throw new BadRequestException('Linked account not found');
      }
    }

    const type: GoalType = dto.type || 'savings';
    const [created] = await this.db
      .insert(goals)
      .values({
        userId,
        name: dto.name.trim(),
        type,
        icon: dto.icon || (type === 'trip' ? 'plane' : 'target'),
        color: dto.color || (type === 'trip' ? '#0ea5e9' : '#a855f7'),
        targetAmount: dto.targetAmount,
        targetDate: dto.targetDate ?? dto.tripStartDate ?? null,
        monthlyContribution: dto.monthlyContribution ?? null,
        fundingMode: dto.fundingMode || (dto.linkedAccountId ? 'account' : 'manual'),
        linkedAccountId: dto.linkedAccountId ?? null,
        accountAllocationPercent: dto.accountAllocationPercent ?? 100,
        linkedBudgetCategory: dto.linkedBudgetCategory ?? null,
        manualAmount: dto.manualAmount ?? 0,
        tripStartDate: dto.tripStartDate ?? null,
        tripEndDate: dto.tripEndDate ?? null,
        tripCurrency: dto.tripCurrency?.trim().toUpperCase() || null,
      })
      .returning();

    if (type === 'trip' && dto.seedDefaultTripItems !== false) {
      const rows = DEFAULT_TRIP_TEMPLATE.map((item, idx) => ({
        goalId: created.id,
        userId,
        name: item.name,
        plannedAmount: Math.round(dto.targetAmount * item.ratio),
        sortOrder: idx,
      }));
      await this.db.insert(goalBudgetItems).values(rows);
    }

    const all = await this.listGoals(userId);
    const found = all.find((g) => g.id === created.id);
    if (!found) throw new NotFoundException('Created goal not found');
    return found;
  }

  async updateGoal(userId: string, goalId: string, dto: UpdateGoalDto): Promise<GoalProgress> {
    const existing = await this.ensureOwnedGoal(userId, goalId);

    if (dto.linkedAccountId) {
      const [acc] = await this.db
        .select({ id: accounts.id })
        .from(accounts)
        .where(and(eq(accounts.id, dto.linkedAccountId), eq(accounts.userId, userId)))
        .limit(1);
      if (!acc) {
        throw new BadRequestException('Linked account not found');
      }
    }

    await this.db
      .update(goals)
      .set({
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.icon !== undefined ? { icon: dto.icon } : {}),
        ...(dto.color !== undefined ? { color: dto.color } : {}),
        ...(dto.targetAmount !== undefined ? { targetAmount: dto.targetAmount } : {}),
        ...(dto.targetDate !== undefined ? { targetDate: dto.targetDate } : {}),
        ...(dto.monthlyContribution !== undefined
          ? { monthlyContribution: dto.monthlyContribution }
          : {}),
        ...(dto.fundingMode !== undefined ? { fundingMode: dto.fundingMode } : {}),
        ...(dto.linkedAccountId !== undefined ? { linkedAccountId: dto.linkedAccountId } : {}),
        ...(dto.accountAllocationPercent !== undefined
          ? { accountAllocationPercent: dto.accountAllocationPercent }
          : {}),
        ...(dto.linkedBudgetCategory !== undefined
          ? { linkedBudgetCategory: dto.linkedBudgetCategory }
          : {}),
        ...(dto.manualAmount !== undefined ? { manualAmount: dto.manualAmount } : {}),
        ...(dto.tripStartDate !== undefined ? { tripStartDate: dto.tripStartDate } : {}),
        ...(dto.tripEndDate !== undefined ? { tripEndDate: dto.tripEndDate } : {}),
        ...(dto.tripCurrency !== undefined
          ? { tripCurrency: dto.tripCurrency ? dto.tripCurrency.trim().toUpperCase() : null }
          : {}),
        ...(dto.isArchived !== undefined ? { isArchived: dto.isArchived } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(goals.id, goalId), eq(goals.userId, userId)));

    if (dto.isArchived === true && existing.linkedBudgetCategory) {
      const currentMonth = new Date().toISOString().slice(0, 7);
      await this.cleanupFutureGoalBudgets(userId, existing.linkedBudgetCategory, currentMonth, goalId);
    }

    const all = await this.listGoals(userId);
    const found = all.find((g) => g.id === goalId);
    if (!found) {
      throw new NotFoundException(`Goal ${goalId} not found`);
    }

    const linkedCat = found.linkedBudgetCategory || existing.linkedBudgetCategory;
    if (linkedCat) {
      const currentMonth = new Date().toISOString().slice(0, 7);
      const endMonth = (found.targetDate || found.tripStartDate)?.slice(0, 7) ?? null;

      if (dto.targetDate !== undefined || dto.tripStartDate !== undefined) {
        if (endMonth) {
          await this.cleanupFutureGoalBudgets(userId, linkedCat, endMonth, goalId);
        }
      }

      if (dto.monthlyContribution !== undefined && dto.isArchived !== true) {
        if (!endMonth || currentMonth <= endMonth) {
          await this.db
            .update(categoryBudgets)
            .set({
              budgetedAmount: Math.max(0, found.monthlyContribution ?? 0),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(categoryBudgets.userId, userId),
                eq(categoryBudgets.month, currentMonth),
                sql`lower(${categoryBudgets.category}) = lower(${linkedCat})`,
                eq(categoryBudgets.type, 'expense'),
              ),
            );
        }
      }
    }

    return found;
  }

  async deleteGoal(userId: string, goalId: string) {
    const existing = await this.ensureOwnedGoal(userId, goalId);
    await this.db.delete(goals).where(and(eq(goals.id, goalId), eq(goals.userId, userId)));

    if (existing.linkedBudgetCategory) {
      const [otherGoal] = await this.db
        .select({ id: goals.id })
        .from(goals)
        .where(
          and(
            eq(goals.userId, userId),
            sql`lower(${goals.linkedBudgetCategory}) = lower(${existing.linkedBudgetCategory})`,
          ),
        )
        .limit(1);

      if (!otherGoal) {
        const currentMonth = new Date().toISOString().slice(0, 7);
        await this.db
          .delete(categoryBudgets)
          .where(
            and(
              eq(categoryBudgets.userId, userId),
              sql`lower(${categoryBudgets.category}) = lower(${existing.linkedBudgetCategory})`,
              eq(categoryBudgets.type, 'expense'),
              gt(categoryBudgets.month, currentMonth),
            ),
          );

        await this.db
          .delete(categories)
          .where(
            and(
              eq(categories.userId, userId),
              eq(categories.isSystem, false),
              eq(categories.group, 'Savings & Goals'),
              sql`lower(${categories.name}) = lower(${existing.linkedBudgetCategory})`,
            ),
          );
      }
    }

    return { deleted: true, id: goalId };
  }

  async createBudgetItem(userId: string, goalId: string, dto: CreateGoalBudgetItemDto) {
    await this.ensureOwnedGoal(userId, goalId);
    const [created] = await this.db
      .insert(goalBudgetItems)
      .values({
        goalId,
        userId,
        name: dto.name.trim(),
        plannedAmount: dto.plannedAmount,
        sortOrder: dto.sortOrder ?? 0,
      })
      .returning();
    return created;
  }

  async updateBudgetItem(
    userId: string,
    goalId: string,
    itemId: string,
    dto: UpdateGoalBudgetItemDto,
  ) {
    await this.ensureOwnedGoal(userId, goalId);
    const [updated] = await this.db
      .update(goalBudgetItems)
      .set({
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.plannedAmount !== undefined ? { plannedAmount: dto.plannedAmount } : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(goalBudgetItems.id, itemId),
          eq(goalBudgetItems.goalId, goalId),
          eq(goalBudgetItems.userId, userId),
        ),
      )
      .returning();

    if (!updated) {
      throw new NotFoundException(`Budget item ${itemId} not found`);
    }
    return updated;
  }

  async deleteBudgetItem(userId: string, goalId: string, itemId: string) {
    await this.ensureOwnedGoal(userId, goalId);
    await this.db
      .delete(goalBudgetItems)
      .where(
        and(
          eq(goalBudgetItems.id, itemId),
          eq(goalBudgetItems.goalId, goalId),
          eq(goalBudgetItems.userId, userId),
        ),
      );
    return { deleted: true, id: itemId };
  }

  async syncToMonthlyBudget(userId: string, goalId: string, dto: SyncGoalBudgetDto) {
    const all = await this.listGoals(userId);
    const goal = all.find((g) => g.id === goalId);
    if (!goal) {
      throw new NotFoundException(`Goal ${goalId} not found`);
    }

    const month = dto.month || new Date().toISOString().slice(0, 7);
    const categoryName = (
      dto.categoryName ||
      goal.linkedBudgetCategory ||
      `Goal: ${goal.name}`
    ).trim();
    const contribution = Math.max(
      0,
      goal.monthlyContribution ?? goal.recommendedMonthly ?? 0,
    );

    // Ensure custom category exists so BudgetView displays metadata cleanly
    const [existingCat] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(
        and(
          eq(categories.userId, userId),
          sql`lower(${categories.name}) = lower(${categoryName})`,
        ),
      )
      .limit(1);

    if (!existingCat) {
      await this.db.insert(categories).values({
        userId,
        name: categoryName,
        group: 'Savings & Goals',
        color: goal.color || '#a855f7',
        icon: goal.icon || 'target',
      });
    }

    const [existingBudget] = await this.db
      .select({ id: categoryBudgets.id })
      .from(categoryBudgets)
      .where(
        and(
          eq(categoryBudgets.userId, userId),
          eq(categoryBudgets.month, month),
          eq(categoryBudgets.category, categoryName),
          eq(categoryBudgets.type, 'expense'),
        ),
      )
      .limit(1);

    if (existingBudget) {
      await this.db
        .update(categoryBudgets)
        .set({
          budgetedAmount: contribution,
          rolloverEnabled: true,
          sinkingFundTarget: goal.targetAmount,
          updatedAt: new Date(),
        })
        .where(eq(categoryBudgets.id, existingBudget.id));
    } else {
      await this.db.insert(categoryBudgets).values({
        userId,
        month,
        category: categoryName,
        type: 'expense',
        budgetedAmount: contribution,
        rolloverEnabled: true,
        sinkingFundTarget: goal.targetAmount,
      });
    }

    await this.db
      .update(goals)
      .set({
        linkedBudgetCategory: categoryName,
        updatedAt: new Date(),
      })
      .where(and(eq(goals.id, goalId), eq(goals.userId, userId)));

    const endMonth = (goal.targetDate || goal.tripStartDate)?.slice(0, 7) ?? null;
    if (endMonth) {
      await this.cleanupFutureGoalBudgets(userId, categoryName, endMonth, goalId);
    }

    return {
      synced: true,
      month,
      category: categoryName,
      budgetedAmount: contribution,
      sinkingFundTarget: goal.targetAmount,
      targetMonth: endMonth,
    };
  }

  async getGoalTransactions(userId: string, goalId: string) {
    await this.ensureOwnedGoal(userId, goalId);
    return this.db
      .select()
      .from(transactions)
      .where(and(eq(transactions.userId, userId), eq(transactions.goalId, goalId)))
      .orderBy(desc(transactions.date));
  }

  async getSuggestedTransactions(userId: string, goalId: string) {
    const goal = await this.ensureOwnedGoal(userId, goalId);
    if (!goal.tripStartDate || !goal.tripEndDate) {
      return [];
    }
    return this.db
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, userId),
          isNull(transactions.goalId),
          gte(transactions.date, goal.tripStartDate),
          lte(transactions.date, goal.tripEndDate),
        ),
      )
      .orderBy(desc(transactions.date))
      .limit(100);
  }

  async batchTagTransactions(
    userId: string,
    goalId: string,
    dto: BatchTagGoalTransactionsDto,
  ) {
    const goal = await this.ensureOwnedGoal(userId, goalId);
    if (dto.transactionIds.length === 0) {
      return { updatedCount: 0 };
    }

    if (dto.goalBudgetItemId) {
      const [item] = await this.db
        .select({ id: goalBudgetItems.id })
        .from(goalBudgetItems)
        .where(
          and(
            eq(goalBudgetItems.id, dto.goalBudgetItemId),
            eq(goalBudgetItems.goalId, goalId),
            eq(goalBudgetItems.userId, userId),
          ),
        )
        .limit(1);
      if (!item) {
        throw new BadRequestException('Budget item not found on this goal');
      }
    }

    const excludeFromBudget = dto.excludeFromBudget ?? goal.type === 'trip';

    const updated = await this.db
      .update(transactions)
      .set({
        goalId,
        goalBudgetItemId: dto.goalBudgetItemId ?? null,
        excludeFromBudget,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(transactions.userId, userId),
          inArray(transactions.id, dto.transactionIds),
        ),
      )
      .returning({ id: transactions.id });

    return { updatedCount: updated.length };
  }
}
