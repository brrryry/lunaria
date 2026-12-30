import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class UpdateAccountDto {
  @IsOptional()
  @IsBoolean()
  isHidden?: boolean;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  creditLimit?: number | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  institutionName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  subtype?: string | null;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-1_000_000_000)
  @Max(1_000_000_000)
  currentBalance?: number;
}

export class CreateManualAccountDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  institutionName!: string;

  @IsIn(['depository', 'credit', 'loan', 'investment', 'other'])
  type!: 'depository' | 'credit' | 'loan' | 'investment' | 'other';

  @IsOptional()
  @IsString()
  @MaxLength(60)
  subtype?: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-1_000_000_000)
  @Max(1_000_000_000)
  currentBalance!: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  creditLimit?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  isoCurrencyCode?: string;
}

export class CreateManualTransactionDto {
  @IsUUID()
  accountId!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  merchantName?: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-1_000_000_000)
  @Max(1_000_000_000)
  amount!: number;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;

  @IsOptional()
  @IsBoolean()
  adjustAccountBalance?: boolean;
}

export class UpdateTransactionNotesDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class SplitTransactionItemDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-1_000_000_000)
  @Max(1_000_000_000)
  amount!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  category!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string | null;
}

export class SplitTransactionDto {
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SplitTransactionItemDto)
  splits!: SplitTransactionItemDto[];
}

export class UpdateTransactionCategoryClassDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  category!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  subCategory?: string | null;

  @IsOptional()
  @IsBoolean()
  applyToAllMerchant?: boolean;
}

export class UpdateTransactionGoalDto {
  @IsOptional()
  @IsString()
  goalId?: string | null;

  @IsOptional()
  @IsString()
  goalBudgetItemId?: string | null;

  @IsOptional()
  @IsBoolean()
  excludeFromBudget?: boolean;
}
