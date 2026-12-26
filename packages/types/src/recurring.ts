export type RecurringFrequency =
  | 'WEEKLY'
  | 'BIWEEKLY'
  | 'SEMI_MONTHLY'
  | 'MONTHLY'
  | 'QUARTERLY'
  | 'ANNUALLY'
  | 'UNKNOWN';

export type RecurringStatus =
  | 'MATURE'
  | 'EARLY_DETECTION'
  | 'TOMBSTONED'
  | 'UNKNOWN';

export type RecurringAmountStability = 'fixed' | 'variable';

export interface RecurringStreamItem {
  id: string; // unique streamId or generated heuristic id
  accountId?: string;
  accountName?: string;
  institutionName?: string;
  merchantName?: string;
  description: string;
  category?: string;
  subCategory?: string;
  frequency: RecurringFrequency;
  averageAmount: number;
  lastAmount: number;
  currency: string;
  firstDate?: string;
  lastDate?: string;
  nextExpectedDate?: string;
  daysUntilDue?: number;
  amountStability?: RecurringAmountStability;
  confidence?: number;
  isPossiblyCanceled?: boolean;
  priceChangePercent?: number | null;
  isUserConfirmed?: boolean;
  isActive: boolean;
  status: RecurringStatus;
  isDismissed?: boolean;
  source: 'plaid' | 'heuristic' | 'manual';
  transactionCount?: number;
  transactionIds?: string[];
}

export interface CreateManualRecurringDto {
  flowType: 'inflow' | 'outflow';
  merchantName: string;
  description?: string;
  category?: string;
  frequency: RecurringFrequency;
  amount: number;
  lastDate?: string;
}

export interface UpsertRecurringOverrideDto {
  streamId: string;
  merchantName?: string;
  category?: string;
  frequency?: RecurringFrequency;
  expectedAmount?: number;
  expectedDay?: number;
  confirmed?: boolean;
}

export interface RecurringSummary {
  totalMonthlyOutflow: number;
  totalMonthlyInflow: number;
  netMonthlyBurn: number;
  activeSubscriptionsCount: number;
  activeInflowStreamsCount: number;
  upcoming7DaysOutflow: number;
  upcoming30DaysOutflow: number;
  possiblyCanceledCount: number;
  priceIncreasedCount: number;
}

export interface RecurringTransactionsResponse {
  inflows: RecurringStreamItem[];
  outflows: RecurringStreamItem[];
  dismissed: RecurringStreamItem[];
  summary: RecurringSummary;
  cacheMeta?: {
    fromCache: boolean;
    fetchedAt?: string;
  };
}
