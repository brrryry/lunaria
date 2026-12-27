export const PRESET_COLORS = [
  '#6366f1', // Indigo
  '#38bdf8', // Sky
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#f43f5e', // Rose
  '#a855f7', // Purple
  '#ec4899', // Pink
  '#14b8a6', // Teal
  '#22c55e', // Green
  '#fbbf24', // Yellow
] as const;

export const CATEGORY_GROUPS = [
  'Living Expenses',
  'Food & Lifestyle',
  'Discretionary',
  'Financial',
  'Income',
  'Custom Categories',
] as const;

export type SettingsTab = 'appearance' | 'notifications' | 'categories' | 'system';

export interface SettingsViewProps {
  onRefreshData?: () => void;
  transactions?: any[];
}

export interface NotificationPreferences {
  emailEnabled: boolean;
  pushEnabled: boolean;
  inAppEnabled: boolean;
  emailAddress: string;

  accountDisconnected: boolean;
  accountDisconnectedEmail: boolean;
  accountDisconnectedPush: boolean;

  depositAlert: boolean;
  depositAlertEmail: boolean;
  depositAlertPush: boolean;
  depositMinAmount: string | number;

  expenseAlert: boolean;
  expenseAlertEmail: boolean;
  expenseAlertPush: boolean;
  expenseMinAmount: string | number;

  budgetExceeded: boolean;
  budgetExceededEmail: boolean;
  budgetExceededPush: boolean;

  [key: string]: any;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  emailEnabled: true,
  pushEnabled: true,
  inAppEnabled: true,
  emailAddress: '',

  accountDisconnected: true,
  accountDisconnectedEmail: true,
  accountDisconnectedPush: true,

  depositAlert: true,
  depositAlertEmail: true,
  depositAlertPush: true,
  depositMinAmount: '500.00',

  expenseAlert: true,
  expenseAlertEmail: true,
  expenseAlertPush: true,
  expenseMinAmount: '500.00',

  budgetExceeded: true,
  budgetExceededEmail: true,
  budgetExceededPush: true,
};
