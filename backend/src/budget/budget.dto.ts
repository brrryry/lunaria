import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class UpdateBudgetEntryClassDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  category!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  subCategory?: string | null;

  @IsIn(['income', 'expense'])
  type!: 'income' | 'expense';

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  budgetedAmount!: number;

  @IsOptional()
  @IsBoolean()
  rolloverEnabled?: boolean;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  sinkingFundTarget?: number | null;
}

export class UpdateBudgetClassDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  month!: string;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => UpdateBudgetEntryClassDto)
  entries!: UpdateBudgetEntryClassDto[];

  @IsOptional()
  @IsBoolean()
  adjustFuture?: boolean;
}

export class CopyPreviousMonthDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  month!: string;
}

export class SmartSetupBudgetDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  month!: string;

  @IsOptional()
  @IsBoolean()
  adjustFuture?: boolean;
}

export class ToggleTransactionBudgetExclusionDto {
  @IsBoolean()
  excludeFromBudget!: boolean;
}

export class UpdateTransactionBudgetMonthDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}$/)
  budgetMonth?: string | null;
}

export class RemoveBudgetCategoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  category!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reassignTo?: string;
}
