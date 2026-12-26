import { Inject, Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import {
  LunariaDb,
  categories,
  userCategoryExclusions,
  categoryRules,
  transactionRules,
  transactions,
  categoryBudgets,
} from '@lunaria/db';
import { eq, or, isNull, and, desc, inArray, sql } from 'drizzle-orm';
import { DATABASE_TOKEN } from '../database/database.module.js';
import {
  SYSTEM_DEFAULT_CATEGORIES,
  type CreateCategoryDto,
  type CreateTransactionRuleDto,
  type TransactionRuleMatchField,
  type UpdateCategoryDto,
} from '@lunaria/types';

export function matchTransactionRule(
  rule: { matchField: string; matchValue: string; enabled?: boolean },
  tx: { name?: string | null; merchantName?: string | null },
): boolean {
  if (rule.enabled === false) return false;
  const needle = (rule.matchValue || '').trim().toLowerCase();
  if (!needle) return false;
  const field = (rule.matchField || 'any') as TransactionRuleMatchField;
  const merchant = (tx.merchantName || '').toLowerCase();
  const name = (tx.name || '').toLowerCase();

  if (field === 'merchant') return merchant.includes(needle);
  if (field === 'name') return name.includes(needle);
  return merchant.includes(needle) || name.includes(needle);
}

@Injectable()
export class CategoriesService {
  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  async ensureDefaultCategories() {
    const existing = await this.db
      .select()
      .from(categories)
      .where(eq(categories.isSystem, true))
      .limit(1);

    if (existing.length === 0) {
      for (const cat of SYSTEM_DEFAULT_CATEGORIES) {
        await this.db.insert(categories).values({
          name: cat.name,
          group: cat.group,
          color: cat.color,
          icon: cat.icon,
          isSystem: true,
        });
      }
    }
  }

  /**
   * Returns active categories for the given user (all defaults minus any excluded, plus user's custom categories)
   */
  async getCategories(userId: string) {
    await this.ensureDefaultCategories();

    // 1. Get user exclusions
    const exclusions = await this.db
      .select({ categoryId: userCategoryExclusions.categoryId })
      .from(userCategoryExclusions)
      .where(eq(userCategoryExclusions.userId, userId));

    const excludedIds = new Set(exclusions.map((e) => e.categoryId));

    // 2. Fetch all system defaults and user-created categories
    const allCategories = await this.db
      .select()
      .from(categories)
      .where(or(isNull(categories.userId), eq(categories.userId, userId)));

    // 3. Filter out excluded categories
    return allCategories.filter((c) => !excludedIds.has(c.id));
  }

  /**
   * Returns default categories that the user has excluded/hidden
   */
  async getExcludedCategories(userId: string) {
    const exclusions = await this.db
      .select({
        id: categories.id,
        name: categories.name,
        group: categories.group,
        color: categories.color,
        icon: categories.icon,
        isSystem: categories.isSystem,
        createdAt: userCategoryExclusions.createdAt,
      })
      .from(userCategoryExclusions)
      .innerJoin(categories, eq(userCategoryExclusions.categoryId, categories.id))
      .where(eq(userCategoryExclusions.userId, userId));

    return exclusions;
  }

  async createCategory(userId: string, dto: CreateCategoryDto) {
    if (!dto.name?.trim()) {
      throw new BadRequestException('Category name is required');
    }

    const [created] = await this.db
      .insert(categories)
      .values({
        userId,
        name: dto.name.trim(),
        group: dto.group?.trim() || 'Custom Categories',
        color: dto.color || '#6366f1',
        icon: dto.icon || 'tag',
        isSystem: false,
      })
      .returning();

    return created;
  }

  /**
   * Deletes a custom category or excludes a system default category for the user,
   * with optional reassignment of existing transactions and memory rules.
   */
  async deleteCategory(userId: string, categoryId: string, reassignToCategoryName?: string) {
    const [target] = await this.db
      .select()
      .from(categories)
      .where(eq(categories.id, categoryId))
      .limit(1);

    if (!target) {
      throw new NotFoundException('Category not found');
    }

    const oldName = target.name;
    const targetCategoryName = reassignToCategoryName?.trim() || 'Uncategorized';

    if (target.isSystem) {
      // For system default categories: add to user exclusions so it's hidden for this user
      const [existingExclusion] = await this.db
        .select()
        .from(userCategoryExclusions)
        .where(
          and(
            eq(userCategoryExclusions.userId, userId),
            eq(userCategoryExclusions.categoryId, categoryId),
          ),
        )
        .limit(1);

      if (!existingExclusion) {
        await this.db.insert(userCategoryExclusions).values({
          userId,
          categoryId,
        });
      }
    } else {
      // For custom categories: verify ownership and delete
      if (target.userId !== userId) {
        throw new BadRequestException('Cannot delete category belonging to another user');
      }

      await this.db.delete(categories).where(eq(categories.id, categoryId));
    }

    // Reassign transactions for this user currently tagged with the old category
    let reassignedCount = 0;
    if (oldName) {
      const updateResult = await this.db
        .update(transactions)
        .set({
          category: targetCategoryName,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(transactions.userId, userId),
            eq(transactions.category, oldName),
          ),
        )
        .returning({ id: transactions.id });

      reassignedCount = updateResult.length;

      // Also update learned merchant rules
      await this.db
        .update(categoryRules)
        .set({
          category: targetCategoryName,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(categoryRules.userId, userId),
            eq(categoryRules.category, oldName),
          ),
        );

      await this.migrateCategoryBudgets(userId, oldName, targetCategoryName);
    }

    return {
      success: true,
      deletedCategory: oldName,
      reassignedTo: targetCategoryName,
      reassignedCount,
      isSystem: target.isSystem,
    };
  }

  /**
   * Restores all excluded default categories for the user
   */
  async restoreDefaultCategories(userId: string) {
    await this.db
      .delete(userCategoryExclusions)
      .where(eq(userCategoryExclusions.userId, userId));

    return { success: true };
  }

  /**
   * Restores a single excluded category
   */
  async restoreSingleCategory(userId: string, categoryId: string) {
    await this.db
      .delete(userCategoryExclusions)
      .where(
        and(
          eq(userCategoryExclusions.userId, userId),
          eq(userCategoryExclusions.categoryId, categoryId),
        ),
      );

    return { success: true };
  }

  /**
   * Updates an existing category (or converts a system default into a user customized category)
   */
  async updateCategory(userId: string, categoryId: string, dto: UpdateCategoryDto) {
    const [target] = await this.db
      .select()
      .from(categories)
      .where(eq(categories.id, categoryId))
      .limit(1);

    if (!target) {
      throw new NotFoundException('Category not found');
    }

    const oldName = target.name;
    const newName = dto.name?.trim() || target.name;

    if (target.isSystem) {
      // If user is editing a system default category:
      // Exclude the default category for this user, and create a custom user category with updated attributes
      await this.deleteCategory(userId, categoryId, newName);

      const [customCopy] = await this.db
        .insert(categories)
        .values({
          userId,
          name: newName,
          group: dto.group?.trim() || target.group,
          color: dto.color || target.color,
          icon: dto.icon || target.icon,
          isSystem: false,
        })
        .returning();

      return customCopy;
    }

    // If it's the user's custom category:
    if (target.userId !== userId) {
      throw new BadRequestException('Cannot edit category belonging to another user');
    }

    const [updated] = await this.db
      .update(categories)
      .set({
        name: newName,
        group: dto.group?.trim() || target.group,
        color: dto.color || target.color,
        icon: dto.icon || target.icon,
        updatedAt: new Date(),
      })
      .where(eq(categories.id, categoryId))
      .returning();

    // If name changed, synchronize transactions and rules
    if (oldName !== newName) {
      await this.db
        .update(transactions)
        .set({ category: newName })
        .where(
          and(
            eq(transactions.userId, userId),
            eq(transactions.category, oldName),
          ),
        );

      await this.db
        .update(categoryRules)
        .set({
          category: newName,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(categoryRules.userId, userId),
            eq(categoryRules.category, oldName),
          ),
        );

      await this.migrateCategoryBudgets(userId, oldName, newName);
    }

    return updated;
  }

  /**
   * Safely migrates or removes categoryBudgets rows when a category is renamed or deleted.
   */
  private async migrateCategoryBudgets(
    userId: string,
    oldName: string,
    newName: string,
  ) {
    if (oldName === newName) return;

    if (newName === 'Uncategorized') {
      await this.db
        .delete(categoryBudgets)
        .where(
          and(
            eq(categoryBudgets.userId, userId),
            eq(categoryBudgets.category, oldName),
          ),
        );
      return;
    }

    const oldBudgets = await this.db
      .select()
      .from(categoryBudgets)
      .where(
        and(
          eq(categoryBudgets.userId, userId),
          eq(categoryBudgets.category, oldName),
        ),
      );

    for (const ob of oldBudgets) {
      const [existingTarget] = await this.db
        .select()
        .from(categoryBudgets)
        .where(
          and(
            eq(categoryBudgets.userId, userId),
            eq(categoryBudgets.category, newName),
            eq(categoryBudgets.month, ob.month),
            eq(categoryBudgets.type, ob.type),
          ),
        )
        .limit(1);

      if (existingTarget) {
        await this.db
          .delete(categoryBudgets)
          .where(eq(categoryBudgets.id, ob.id));
      } else {
        await this.db
          .update(categoryBudgets)
          .set({ category: newName, updatedAt: new Date() })
          .where(eq(categoryBudgets.id, ob.id));
      }
    }
  }

  /**
   * Fetches active learned auto-categorization merchant memory rules
   */
  async getCategoryRules(userId: string) {
    return this.db
      .select()
      .from(categoryRules)
      .where(eq(categoryRules.userId, userId))
      .orderBy(desc(categoryRules.updatedAt));
  }

  private transactionRulesTableEnsured = false;

  private async ensureTransactionRulesTable() {
    if (this.transactionRulesTableEnsured) return;
    if (typeof (this.db as any)?.execute !== 'function') {
      this.transactionRulesTableEnsured = true;
      return;
    }
    try {
      await this.db.execute(sql`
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
        ALTER TABLE transactions
          ADD COLUMN IF NOT EXISTS exclude_from_budget BOOLEAN NOT NULL DEFAULT FALSE;
      `);
      this.transactionRulesTableEnsured = true;
    } catch {
      // non-fatal
    }
  }

  /**
   * Deletes a learned auto-categorization rule
   */
  async deleteCategoryRule(userId: string, ruleId: string) {
    await this.db
      .delete(categoryRules)
      .where(and(eq(categoryRules.userId, userId), eq(categoryRules.id, ruleId)));

    return { success: true };
  }

  async getRules(userId: string) {
    await this.ensureTransactionRulesTable();
    return this.db
      .select()
      .from(transactionRules)
      .where(eq(transactionRules.userId, userId))
      .orderBy(desc(transactionRules.createdAt));
  }

  async createRule(userId: string, dto: CreateTransactionRuleDto) {
    await this.ensureTransactionRulesTable();
    const matchValue = dto.matchValue?.trim();
    if (!matchValue) {
      throw new BadRequestException('Match text is required');
    }
    if (!dto.assignCategory?.trim() && !dto.excludeFromBudget) {
      throw new BadRequestException(
        'Provide either a target category or enable excludeFromBudget',
      );
    }

    const [created] = await this.db
      .insert(transactionRules)
      .values({
        userId,
        matchField: dto.matchField || 'any',
        matchValue,
        assignCategory: dto.assignCategory?.trim() || null,
        excludeFromBudget: Boolean(dto.excludeFromBudget),
        enabled: true,
      })
      .returning();

    return created;
  }

  async deleteRule(userId: string, id: string) {
    await this.ensureTransactionRulesTable();
    await this.db
      .delete(transactionRules)
      .where(and(eq(transactionRules.userId, userId), eq(transactionRules.id, id)));
    return { success: true, id };
  }

  async applyRulesToExistingTransactions(userId: string) {
    await this.ensureTransactionRulesTable();
    const rules = await this.db
      .select()
      .from(transactionRules)
      .where(and(eq(transactionRules.userId, userId), eq(transactionRules.enabled, true)));

    if (rules.length === 0) {
      return { updatedCount: 0 };
    }

    const userTx = await this.db
      .select({
        id: transactions.id,
        name: transactions.name,
        merchantName: transactions.merchantName,
        category: transactions.category,
        excludeFromBudget: transactions.excludeFromBudget,
      })
      .from(transactions)
      .where(eq(transactions.userId, userId));

    let updatedCount = 0;
    for (const tx of userTx) {
      let nextCategory: string | undefined;
      let nextExclude: boolean | undefined;

      for (const rule of rules) {
        if (!matchTransactionRule(rule, tx)) continue;
        if (rule.assignCategory && rule.assignCategory !== tx.category) {
          nextCategory = rule.assignCategory;
        }
        if (rule.excludeFromBudget && !tx.excludeFromBudget) {
          nextExclude = true;
        }
      }

      if (nextCategory !== undefined || nextExclude !== undefined) {
        await this.db
          .update(transactions)
          .set({
            ...(nextCategory !== undefined ? { category: nextCategory } : {}),
            ...(nextExclude !== undefined ? { excludeFromBudget: nextExclude } : {}),
            updatedAt: new Date(),
          })
          .where(and(eq(transactions.id, tx.id), eq(transactions.userId, userId)));
        updatedCount++;
      }
    }

    return { updatedCount };
  }
}
