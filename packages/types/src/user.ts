export type AppTabId =
  | 'dashboard'
  | 'transactions'
  | 'recurring'
  | 'investments'
  | 'budget'
  | 'cashflow'
  | 'accounts';

export interface UserPreferences {
  // Display / UX
  currency: string;
  hideCents: boolean;
  density: 'comfortable' | 'compact';
  defaultTab: AppTabId;
  showCopilot: boolean;
  privacyMode: boolean;
  // Budget functional
  budgetStartDay: number; // 1..28
  includePendingInBudget: boolean;
  budgetWarningThreshold: number; // 50..95
  // Recurring functional
  recurringPriceHikeThreshold: number; // 1..50
  recurringUpcomingWindowDays: 7 | 14 | 30;
  hidePossiblyCanceledRecurring: boolean;
  // Sync cadence
  plaidSyncIntervalHours: 0 | 1 | 6 | 24;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  currency: 'USD',
  hideCents: false,
  density: 'comfortable',
  defaultTab: 'dashboard',
  showCopilot: true,
  privacyMode: false,
  budgetStartDay: 1,
  includePendingInBudget: true,
  budgetWarningThreshold: 80,
  recurringPriceHikeThreshold: 5,
  recurringUpcomingWindowDays: 30,
  hidePossiblyCanceledRecurring: false,
  plaidSyncIntervalHours: 1,
};

export interface User {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string | null;
  googleId?: string | null;
  authProvider: string;
  currency: string;
  preferences?: UserPreferences;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserSession {
  userId: string;
  email: string;
  token?: string;
  user?: User;
}
