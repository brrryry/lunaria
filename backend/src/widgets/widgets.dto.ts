import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import type { WidgetSize, WidgetType } from '@lunaria/types';

export class WidgetConfigDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  id!: string;

  @IsIn([
    'net_worth',
    'spending_summary',
    'cash_flow',
    'recent_transactions',
    'investments_overview',
    'investment_graph',
    'budget_progress',
    'recurring_expenses',
    'goals_snapshot',
    'account_balances',
  ])
  type!: WidgetType;

  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @IsIn(['sm', 'md', 'lg', 'full'])
  size!: WidgetSize;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1000)
  order!: number;

  @IsBoolean()
  visible!: boolean;

  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;
}

export class SaveWidgetsLayoutDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => WidgetConfigDto)
  widgets!: WidgetConfigDto[];
}
