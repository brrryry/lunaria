import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import type { AppTabId } from '@lunaria/types';

export class UpdateUserPreferencesDto {
  @IsOptional()
  @IsIn(['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY'])
  currency?: string;

  @IsOptional()
  @IsBoolean()
  hideCents?: boolean;

  @IsOptional()
  @IsIn(['comfortable', 'compact'])
  density?: 'comfortable' | 'compact';

  @IsOptional()
  @IsIn([
    'dashboard',
    'transactions',
    'recurring',
    'investments',
    'budget',
    'cashflow',
    'accounts',
  ])
  defaultTab?: AppTabId;

  @IsOptional()
  @IsBoolean()
  showCopilot?: boolean;

  @IsOptional()
  @IsBoolean()
  privacyMode?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(28)
  budgetStartDay?: number;

  @IsOptional()
  @IsBoolean()
  includePendingInBudget?: boolean;

  @IsOptional()
  @IsInt()
  @Min(50)
  @Max(95)
  budgetWarningThreshold?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  recurringPriceHikeThreshold?: number;

  @IsOptional()
  @IsIn([7, 14, 30])
  recurringUpcomingWindowDays?: 7 | 14 | 30;

  @IsOptional()
  @IsBoolean()
  hidePossiblyCanceledRecurring?: boolean;

  @IsOptional()
  @IsIn([0, 1, 6, 24])
  plaidSyncIntervalHours?: 0 | 1 | 6 | 24;
}
