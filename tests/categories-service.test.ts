import { describe, it, expect, vi } from 'vitest';
import {
  BadRequestException,
  NotFoundException,
} from '../backend/node_modules/@nestjs/common/index.js';
import { CategoriesService } from '../backend/src/categories/categories.service';

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
function tableName(table: unknown): string {
  return (table as Record<symbol, string> | null)?.[DRIZZLE_NAME] ?? '';
}

function createMockDb(state: {
  categories?: any[];
  exclusions?: any[];
  rules?: any[];
  budgets?: any[];
  reassignedTxIds?: string[];
} = {}) {
  const inserted: Record<string, any[]> = {};
  const updated: Record<string, any[]> = {};
  const deleted: string[] = [];

  const recordInsert = (name: string, row: any) => {
    inserted[name] = inserted[name] || [];
    inserted[name].push(row);
    return { id: `${name}-${inserted[name].length}`, ...row };
  };

  let categorySelectCalls = 0;

  const db: any = {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => {
        const name = tableName(table);
        const makeWhereResult = () => {
          const promise = (async () => {
            if (name === 'categories') {
              return state.categories ?? [];
            }
            if (name === 'user_category_exclusions') {
              return state.exclusions ?? [];
            }
            if (name === 'category_rules') {
              return state.rules ?? [];
            }
            if (name === 'category_budgets') {
              return state.budgets ?? [];
            }
            return [];
          })();

          return Object.assign(promise, {
            limit: vi.fn(async () => {
              if (name === 'categories') {
                categorySelectCalls += 1;
                const rows = state.categories ?? [];
                return categorySelectCalls === 1 && rows.length === 0 ? [] : rows.slice(0, 1);
              }
              if (name === 'user_category_exclusions') {
                return (state.exclusions ?? []).slice(0, 1);
              }
              if (name === 'category_budgets') {
                return [];
              }
              return [];
            }),
            orderBy: vi.fn(async () => {
              if (name === 'category_rules') {
                return state.rules ?? [];
              }
              return [];
            }),
          });
        };

        return {
          where: vi.fn(() => makeWhereResult()),
        };
      }),
    })),
    insert: vi.fn((table: unknown) => {
      const name = tableName(table);
      return {
        values: vi.fn((row: any) => {
          const created = recordInsert(name, row);
          return Object.assign(Promise.resolve([created]), {
            returning: vi.fn(async () => [created]),
          });
        }),
      };
    }),
    update: vi.fn((table: unknown) => {
      const name = tableName(table);
      return {
        set: vi.fn((vals: any) => {
          updated[name] = updated[name] || [];
          updated[name].push(vals);
          return {
            where: vi.fn(() =>
              Object.assign(Promise.resolve([]), {
                returning: vi.fn(async () =>
                  name === 'transactions'
                    ? (state.reassignedTxIds ?? []).map((id) => ({ id }))
                    : [{ ...vals }],
                ),
              }),
            ),
          };
        }),
      };
    }),
    delete: vi.fn((table: unknown) => {
      const name = tableName(table);
      return {
        where: vi.fn(async () => {
          deleted.push(name);
          return [];
        }),
      };
    }),
  };

  return { db, inserted, updated, deleted };
}

describe('CategoriesService', () => {
  describe('createCategory', () => {
    it('rejects empty or whitespace-only category names', async () => {
      const { db } = createMockDb();
      const service = new CategoriesService(db);

      await expect(service.createCategory('user-1', { name: '' })).rejects.toThrow(
        BadRequestException,
      );
      await expect(service.createCategory('user-1', { name: '   ' })).rejects.toThrow(
        BadRequestException,
      );
    });

    it('creates a trimmed custom category with default attributes', async () => {
      const { db, inserted } = createMockDb();
      const service = new CategoriesService(db);

      const created = await service.createCategory('user-1', { name: '  Pets  ' });

      expect(inserted.categories).toHaveLength(1);
      expect(inserted.categories[0]).toEqual({
        userId: 'user-1',
        name: 'Pets',
        group: 'Custom Categories',
        color: '#6366f1',
        icon: 'tag',
        isSystem: false,
      });
      expect(created.name).toBe('Pets');
      expect(created.isSystem).toBe(false);
    });
  });

  describe('getCategories', () => {
    it('seeds defaults when missing and filters out excluded categories', async () => {
      const { db, inserted } = createMockDb({
        categories: [
          { id: 'sys-1', name: 'Groceries', isSystem: true, userId: null },
          { id: 'sys-2', name: 'Travel', isSystem: true, userId: null },
          { id: 'cust-1', name: 'Pets', isSystem: false, userId: 'user-1' },
        ],
        exclusions: [{ categoryId: 'sys-2' }],
      });
      const service = new CategoriesService(db);

      const result = await service.getCategories('user-1');

      expect(inserted.categories).toBeUndefined();
      expect(result.map((c: any) => c.id)).toEqual(['sys-1', 'cust-1']);
    });

    it('inserts system defaults when none exist', async () => {
      const { db, inserted } = createMockDb({ categories: [] });
      const service = new CategoriesService(db);

      await service.getCategories('user-1');

      expect(inserted.categories.length).toBeGreaterThan(0);
      expect(inserted.categories.every((c) => c.isSystem === true)).toBe(true);
    });
  });

  describe('deleteCategory', () => {
    it('throws NotFoundException when category does not exist', async () => {
      const { db } = createMockDb({ categories: [] });
      const service = new CategoriesService(db);

      await expect(service.deleteCategory('user-1', 'missing-id')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('throws BadRequestException when deleting another user custom category', async () => {
      const { db, deleted } = createMockDb({
        categories: [{ id: 'cat-1', userId: 'other-user', name: 'Private', isSystem: false }],
      });
      const service = new CategoriesService(db);

      await expect(service.deleteCategory('user-1', 'cat-1')).rejects.toThrow(
        BadRequestException,
      );
      expect(deleted).toHaveLength(0);
    });

    it('deletes owned custom category and reassigns transactions, rules, and budgets', async () => {
      const { db, deleted, updated } = createMockDb({
        categories: [{ id: 'cat-1', userId: 'user-1', name: 'OldCat', isSystem: false }],
        reassignedTxIds: ['tx-1', 'tx-2'],
        budgets: [],
      });
      const service = new CategoriesService(db);

      const result = await service.deleteCategory('user-1', 'cat-1', 'NewCat');

      expect(result).toEqual({
        success: true,
        deletedCategory: 'OldCat',
        reassignedTo: 'NewCat',
        reassignedCount: 2,
        isSystem: false,
      });
      expect(deleted).toContain('categories');
      expect(updated.transactions[0].category).toBe('NewCat');
      expect(updated.category_rules[0].category).toBe('NewCat');
    });

    it('excludes system default category instead of deleting it', async () => {
      const { db, inserted, deleted } = createMockDb({
        categories: [{ id: 'sys-1', userId: null, name: 'Travel', isSystem: true }],
        exclusions: [],
      });
      const service = new CategoriesService(db);

      const result = await service.deleteCategory('user-1', 'sys-1');

      expect(result.isSystem).toBe(true);
      expect(result.reassignedTo).toBe('Uncategorized');
      expect(inserted.user_category_exclusions).toEqual([
        { userId: 'user-1', categoryId: 'sys-1' },
      ]);
      expect(deleted).not.toContain('categories');
      expect(deleted).toContain('category_budgets');
    });
  });

  describe('updateCategory', () => {
    it('throws BadRequestException when editing another user custom category', async () => {
      const { db, updated } = createMockDb({
        categories: [{ id: 'cat-1', userId: 'other-user', name: 'Other', isSystem: false }],
      });
      const service = new CategoriesService(db);

      await expect(
        service.updateCategory('user-1', 'cat-1', { name: 'Hijacked' }),
      ).rejects.toThrow(BadRequestException);
      expect(updated.categories).toBeUndefined();
    });

    it('renames owned custom category and propagates to transactions and rules', async () => {
      const { db, updated } = createMockDb({
        categories: [
          {
            id: 'cat-1',
            userId: 'user-1',
            name: 'Coffee',
            group: 'Food',
            color: '#111111',
            icon: 'coffee',
            isSystem: false,
          },
        ],
        budgets: [{ id: 'b-1', month: '2026-06', type: 'expense' }],
      });
      const service = new CategoriesService(db);

      const result = await service.updateCategory('user-1', 'cat-1', {
        name: 'Cafes',
      });

      expect(result.name).toBe('Cafes');
      expect(updated.transactions[0].category).toBe('Cafes');
      expect(updated.category_rules[0].category).toBe('Cafes');
      expect(updated.category_budgets[0].category).toBe('Cafes');
    });
  });

  describe('restore and rules', () => {
    it('restores all or single default categories', async () => {
      const { db, deleted } = createMockDb();
      const service = new CategoriesService(db);

      await expect(service.restoreDefaultCategories('user-1')).resolves.toEqual({
        success: true,
      });
      await expect(service.restoreSingleCategory('user-1', 'sys-1')).resolves.toEqual({
        success: true,
      });

      expect(deleted).toEqual([
        'user_category_exclusions',
        'user_category_exclusions',
      ]);
    });

    it('lists and deletes category rules scoped to user', async () => {
      const rules = [{ id: 'r-1', userId: 'user-1', category: 'Groceries' }];
      const { db, deleted } = createMockDb({ rules });
      const service = new CategoriesService(db);

      await expect(service.getCategoryRules('user-1')).resolves.toEqual(rules);
      await expect(service.deleteCategoryRule('user-1', 'r-1')).resolves.toEqual({
        success: true,
      });
      expect(deleted).toEqual(['category_rules']);
    });
  });
});
