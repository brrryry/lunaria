import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { TransactionRuleMatchField } from '@lunaria/types';

export class CreateCategoryClassDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  group?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  icon?: string;
}

export class UpdateCategoryClassDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  group?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  color?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  icon?: string;
}

export class CreateTransactionRuleClassDto {
  @IsOptional()
  @IsIn(['merchant', 'name', 'any'])
  matchField?: TransactionRuleMatchField;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  matchValue!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  assignCategory?: string;

  @IsOptional()
  @IsBoolean()
  excludeFromBudget?: boolean;
}
