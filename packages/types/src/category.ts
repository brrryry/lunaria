export interface Category {
  id: string;
  userId?: string | null;
  name: string;
  group: string;
  color: string;
  icon?: string | null;
  isSystem: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface CreateCategoryDto {
  name: string;
  group?: string;
  color?: string;
  icon?: string;
}

export interface UpdateCategoryDto {
  name?: string;
  group?: string;
  color?: string;
  icon?: string;
}

export interface DeleteCategoryDto {
  reassignTo?: string;
}

export interface CategoryRule {
  id: string;
  userId: string;
  merchantName?: string | null;
  transactionName?: string | null;
  category: string;
  subCategory?: string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface SystemCategoryDefinition {
  name: string;
  group: string;
  color: string;
  icon: string;
}

export const SYSTEM_DEFAULT_CATEGORIES: readonly SystemCategoryDefinition[] = [
  { name: 'Housing & Rent', group: 'Living Expenses', color: '#6366f1', icon: 'home' },
  { name: 'Food & Dining', group: 'Food & Lifestyle', color: '#38bdf8', icon: 'coffee' },
  { name: 'Groceries', group: 'Living Expenses', color: '#10b981', icon: 'shopping-cart' },
  { name: 'Shopping & Tech', group: 'Discretionary', color: '#f43f5e', icon: 'laptop' },
  { name: 'Auto & Transport', group: 'Living Expenses', color: '#fbbf24', icon: 'car' },
  { name: 'Travel', group: 'Food & Lifestyle', color: '#a855f7', icon: 'plane' },
  { name: 'Utilities & Bills', group: 'Living Expenses', color: '#14b8a6', icon: 'zap' },
  { name: 'Entertainment', group: 'Discretionary', color: '#ec4899', icon: 'tv' },
  { name: 'Direct Deposit / Income', group: 'Income', color: '#22c55e', icon: 'arrow-down-circle' },
  { name: 'Savings & Investments', group: 'Financial', color: '#3b82f6', icon: 'trending-up' },
] as const;

export interface UpdateTransactionCategoryDto {
  category: string;
  subCategory?: string;
  applyToAllMerchant?: boolean;
}

export type TransactionRuleMatchField = 'merchant' | 'name' | 'any';

export interface TransactionRule {
  id: string;
  userId: string;
  matchField: TransactionRuleMatchField;
  matchValue: string;
  assignCategory?: string | null;
  excludeFromBudget: boolean;
  enabled: boolean;
  createdAt: Date | string;
}

export interface CreateTransactionRuleDto {
  matchField?: TransactionRuleMatchField;
  matchValue: string;
  assignCategory?: string;
  excludeFromBudget?: boolean;
}

