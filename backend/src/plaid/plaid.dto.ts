import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDefined,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { RecurringFrequency } from '@lunaria/types';

export class ExchangePublicTokenAccountDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  id?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  mask?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  type?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  subtype?: string;
}

export class ExchangePublicTokenMetadataDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  institutionId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  institutionName?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ExchangePublicTokenAccountDto)
  accounts?: ExchangePublicTokenAccountDto[];
}

export class ExchangePublicTokenDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  publicToken!: string;

  @IsDefined()
  @ValidateNested()
  @Type(() => ExchangePublicTokenMetadataDto)
  metadata!: ExchangePublicTokenMetadataDto;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  userId?: string;
}

export class DismissRecurringDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  streamId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  merchantName?: string;
}

export class RestoreRecurringDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  streamId!: string;
}

export class CreateManualRecurringClassDto {
  @IsIn(['inflow', 'outflow'])
  flowType!: 'inflow' | 'outflow';

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  merchantName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @IsIn([
    'WEEKLY',
    'BIWEEKLY',
    'SEMI_MONTHLY',
    'MONTHLY',
    'QUARTERLY',
    'ANNUALLY',
    'UNKNOWN',
  ])
  frequency!: RecurringFrequency;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.01)
  @Max(1_000_000_000)
  amount!: number;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  lastDate?: string;
}

export class UpsertRecurringOverrideClassDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  streamId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  merchantName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  category?: string;

  @IsOptional()
  @IsIn([
    'WEEKLY',
    'BIWEEKLY',
    'SEMI_MONTHLY',
    'MONTHLY',
    'QUARTERLY',
    'ANNUALLY',
    'UNKNOWN',
  ])
  frequency?: RecurringFrequency;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.01)
  @Max(1_000_000_000)
  expectedAmount?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(31)
  expectedDay?: number;

  @IsOptional()
  @IsBoolean()
  confirmed?: boolean;
}
