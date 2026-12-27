import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const GOAL_TYPES = ['savings', 'purchase', 'debt_payoff', 'trip'] as const;
const FUNDING_MODES = ['account', 'envelope', 'manual'] as const;

export class CreateGoalDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsIn(GOAL_TYPES)
  type?: (typeof GOAL_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(40)
  icon?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  color?: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(1)
  @Max(1_000_000_000)
  targetAmount!: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate?: string | null;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100_000_000)
  monthlyContribution?: number | null;

  @IsOptional()
  @IsIn(FUNDING_MODES)
  fundingMode?: (typeof FUNDING_MODES)[number];

  @IsOptional()
  @IsUUID()
  linkedAccountId?: string | null;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(1)
  @Max(100)
  accountAllocationPercent?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  linkedBudgetCategory?: string | null;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  manualAmount?: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  tripStartDate?: string | null;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  tripEndDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  tripCurrency?: string | null;

  @IsOptional()
  @IsBoolean()
  seedDefaultTripItems?: boolean;
}

export class UpdateGoalDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsIn(GOAL_TYPES)
  type?: (typeof GOAL_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(40)
  icon?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  color?: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(1)
  @Max(1_000_000_000)
  targetAmount?: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate?: string | null;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100_000_000)
  monthlyContribution?: number | null;

  @IsOptional()
  @IsIn(FUNDING_MODES)
  fundingMode?: (typeof FUNDING_MODES)[number];

  @IsOptional()
  @IsUUID()
  linkedAccountId?: string | null;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(1)
  @Max(100)
  accountAllocationPercent?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  linkedBudgetCategory?: string | null;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  manualAmount?: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  tripStartDate?: string | null;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  tripEndDate?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  tripCurrency?: string | null;

  @IsOptional()
  @IsBoolean()
  isArchived?: boolean;
}

export class CreateGoalBudgetItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100_000_000)
  plannedAmount!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;
}

export class UpdateGoalBudgetItemDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100_000_000)
  plannedAmount?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;
}

export class SyncGoalBudgetDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}$/)
  month?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  categoryName?: string;
}

export class BatchTagGoalTransactionsDto {
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  transactionIds!: string[];

  @IsOptional()
  @IsUUID()
  goalBudgetItemId?: string | null;

  @IsOptional()
  @IsBoolean()
  excludeFromBudget?: boolean;
}
