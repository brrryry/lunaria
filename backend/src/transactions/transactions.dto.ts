import {
  IsBoolean,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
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
