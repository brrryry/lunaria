import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

function toOptionalFiniteNumber({ value }: { value: unknown }) {
  if (value === undefined || value === null) return value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? NaN : Number(trimmed);
  }
  return value;
}

export class PushSubscriptionKeysDto {
  @IsOptional()
  @IsString()
  @MaxLength(512)
  p256dh?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  auth?: string;
}

export class PushSubscriptionClassDto {
  @IsIn(['web'])
  platform!: 'web';

  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  token!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  endpoint?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => PushSubscriptionKeysDto)
  keys?: PushSubscriptionKeysDto;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;
}

export class UnsubscribePushDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2048)
  token!: string;
}

export class UpdatePreferencesClassDto {
  @IsOptional()
  @IsBoolean()
  emailEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  pushEnabled?: boolean;

  @IsOptional()
  @IsBoolean()
  inAppEnabled?: boolean;

  @ValidateIf((o) => o.emailAddress !== undefined && o.emailAddress !== null && o.emailAddress !== '')
  @IsEmail()
  @MaxLength(320)
  emailAddress?: string;

  @IsOptional()
  @IsBoolean()
  accountDisconnected?: boolean;

  @IsOptional()
  @IsBoolean()
  accountDisconnectedEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  accountDisconnectedPush?: boolean;

  @IsOptional()
  @IsBoolean()
  depositAlert?: boolean;

  @IsOptional()
  @IsBoolean()
  depositAlertEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  depositAlertPush?: boolean;

  @Transform(toOptionalFiniteNumber)
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  depositMinAmount?: number | string;

  @IsOptional()
  @IsBoolean()
  expenseAlert?: boolean;

  @IsOptional()
  @IsBoolean()
  expenseAlertEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  expenseAlertPush?: boolean;

  @Transform(toOptionalFiniteNumber)
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  expenseMinAmount?: number | string;

  @IsOptional()
  @IsBoolean()
  txNeedReview?: boolean;

  @IsOptional()
  @IsBoolean()
  txNeedReviewEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  txNeedReviewPush?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptImportError?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptImportErrorEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptImportErrorPush?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptImported?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptImportedEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptImportedPush?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptMatched?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptMatchedEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  receiptMatchedPush?: boolean;

  @IsOptional()
  @IsBoolean()
  dailyTopMovers?: boolean;

  @IsOptional()
  @IsBoolean()
  dailyTopMoversEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  dailyTopMoversPush?: boolean;

  @IsOptional()
  @IsBoolean()
  budgetExceeded?: boolean;

  @IsOptional()
  @IsBoolean()
  budgetExceededEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  budgetExceededPush?: boolean;
}
