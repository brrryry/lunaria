import type {
  RecurringAmountStability,
  RecurringFrequency,
  RecurringStatus,
} from '@lunaria/types';

export interface DetectedRecurringPattern {
  frequency: RecurringFrequency;
  expectedIntervalDays: number;
  averageAmount: number;
  lastAmount: number;
  amountStability: RecurringAmountStability;
  confidence: number;
  status: RecurringStatus;
  isPossiblyCanceled: boolean;
  priceChangePercent: number | null;
  firstDate: string;
  lastDate: string;
  nextExpectedDate: string;
  daysUntilDue: number;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function getExpectedIntervalDays(freq: RecurringFrequency): number {
  switch (freq) {
    case 'WEEKLY':
      return 7;
    case 'BIWEEKLY':
      return 14;
    case 'SEMI_MONTHLY':
      return 15;
    case 'MONTHLY':
      return 30;
    case 'QUARTERLY':
      return 91;
    case 'ANNUALLY':
      return 365;
    default:
      return 30;
  }
}

export function getMonthlyMultiplier(freq: RecurringFrequency): number {
  switch (freq) {
    case 'WEEKLY':
      return 52 / 12;
    case 'BIWEEKLY':
      return 26 / 12;
    case 'SEMI_MONTHLY':
      return 2;
    case 'MONTHLY':
      return 1;
    case 'QUARTERLY':
      return 1 / 3;
    case 'ANNUALLY':
      return 1 / 12;
    default:
      return 1;
  }
}

/**
 * Normalizes noisy bank/Plaid merchant strings so recurring charges from the
 * same vendor with changing store numbers, dates, or reference suffixes group
 * together cleanly.
 */
export function normalizeMerchantKey(raw: string): string {
  let s = raw.trim().toLowerCase();
  if (!s) return '';

  // Strip common payment processor / transaction prefixes
  s = s.replace(
    /^(pos\s+debit|pos\s+purchase|debit\s+card|ach\s+debit|ach\s+credit|recurring\s+payment|autopay|sq\s*\*|tst\s*\*|pp\s*\*|paypal\s*\*|aplpay\s+)/i,
    '',
  );

  // Strip embedded dates like 03/26, 03/26/2026, 2026-03-26
  s = s.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ');
  s = s.replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ');

  // Strip store/reference numbers like "#1234", "store 042", "ref 987654", trailing long digits
  s = s.replace(/\b(?:store|unit|loc|ref|id|inv|order|acct|chk|txn)\s*#?\s*[a-z0-9-]*\d+[a-z0-9-]*\b/gi, ' ');
  s = s.replace(/#[a-z0-9-]+/gi, ' ');
  s = s.replace(/\*\s*(?=[a-z0-9]*\d)[a-z0-9]{4,}\b/gi, ' ');
  s = s.replace(/\b\d{4,}\b/g, ' ');

  // Replace non-alphanumeric separators with spaces and collapse
  s = s.replace(/[^a-z0-9]+/g, ' ').trim();
  return s;
}

function parseUtcDate(dateStr: string): number {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

function formatUtcDate(ts: number): string {
  return new Date(ts).toISOString().slice(0, 10);
}

function addMonthsUtc(dateStr: string, monthsToAdd: number, anchorDay?: number): string {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  const targetMonthIndex = (m - 1) + monthsToAdd;
  const targetYear = y + Math.floor(targetMonthIndex / 12);
  const targetMonth = ((targetMonthIndex % 12) + 12) % 12;
  const maxDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(anchorDay ?? d, maxDay);
  return formatUtcDate(Date.UTC(targetYear, targetMonth, clampedDay));
}

/**
 * Computes the next expected due date on or after `referenceDate` (defaults to today UTC)
 * by advancing from `lastDate` using the stream's cadence.
 */
export function computeNextExpectedDate(
  lastDate: string | undefined,
  frequency: RecurringFrequency,
  referenceDate: Date = new Date(),
  expectedDay?: number | null,
): { nextExpectedDate?: string; daysUntilDue?: number } {
  if (!lastDate || !/^\d{4}-\d{2}-\d{2}/.test(lastDate)) {
    return {};
  }

  const todayUtc = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate(),
  );

  let nextStr = lastDate.slice(0, 10);
  const stepOnce = (cur: string): string => {
    switch (frequency) {
      case 'WEEKLY':
        return formatUtcDate(parseUtcDate(cur) + 7 * MS_PER_DAY);
      case 'BIWEEKLY':
        return formatUtcDate(parseUtcDate(cur) + 14 * MS_PER_DAY);
      case 'SEMI_MONTHLY':
        return formatUtcDate(parseUtcDate(cur) + 15 * MS_PER_DAY);
      case 'MONTHLY':
        return addMonthsUtc(cur, 1, expectedDay ?? undefined);
      case 'QUARTERLY':
        return addMonthsUtc(cur, 3, expectedDay ?? undefined);
      case 'ANNUALLY':
        return addMonthsUtc(cur, 12, expectedDay ?? undefined);
      default:
        return addMonthsUtc(cur, 1, expectedDay ?? undefined);
    }
  };

  // Always advance at least one cycle from lastDate, and keep advancing if lastDate is old
  // up to a reasonable cap so stale streams don't spin infinitely.
  nextStr = stepOnce(nextStr);
  let guard = 0;
  while (parseUtcDate(nextStr) < todayUtc && guard < 60) {
    nextStr = stepOnce(nextStr);
    guard++;
  }

  const daysUntilDue = Math.round((parseUtcDate(nextStr) - todayUtc) / MS_PER_DAY);
  return { nextExpectedDate: nextStr, daysUntilDue };
}

export function computePriceChangePercent(
  amountsChronologicalDesc: number[],
  averageAmount: number,
): number | null {
  if (amountsChronologicalDesc.length < 3 || averageAmount <= 0) {
    return null;
  }
  const lastAmount = amountsChronologicalDesc[0];
  // Compare latest charge against the prior average (excluding latest) for clean hike detection
  const prior = amountsChronologicalDesc.slice(1);
  const priorAvg = prior.reduce((a, b) => a + b, 0) / prior.length;
  if (priorAvg <= 0) return null;

  const pct = ((lastAmount - priorAvg) / priorAvg) * 100;
  if (Math.abs(pct) < 5) return null;
  return Math.round(pct * 10) / 10;
}

export function isStreamPossiblyCanceled(
  lastDate: string | undefined,
  frequency: RecurringFrequency,
  referenceDate: Date = new Date(),
): boolean {
  if (!lastDate || !/^\d{4}-\d{2}-\d{2}/.test(lastDate)) return false;
  const todayUtc = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate(),
  );
  const daysSinceLast = Math.round((todayUtc - parseUtcDate(lastDate)) / MS_PER_DAY);
  const expected = getExpectedIntervalDays(frequency);
  // Grace period: > 1.5x expected interval (at least 14 days for weekly)
  const threshold = Math.max(14, Math.round(expected * 1.5));
  return daysSinceLast > threshold;
}

function mean(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function stdDev(values: number[], avg: number): number {
  if (values.length <= 1) return 0;
  const variance =
    values.reduce((sum, v) => sum + Math.pow(v - avg, 2), 0) / values.length;
  return Math.sqrt(variance);
}

/**
 * Classifies a merchant's transaction history into a recurring stream if it
 * satisfies cadence regularity and amount stability constraints.
 *
 * `dates` and `amounts` should be aligned (any order; sorted internally newest-first).
 */
export function detectRecurringPattern(
  dates: string[],
  amounts: number[],
  referenceDate: Date = new Date(),
): DetectedRecurringPattern | null {
  if (dates.length < 2 || dates.length !== amounts.length) return null;

  // Pair and sort newest-first, collapsing multiple same-day charges into one day total
  const byDay = new Map<string, number>();
  for (let i = 0; i < dates.length; i++) {
    const day = dates[i].slice(0, 10);
    const amt = Math.abs(Number(amounts[i]) || 0);
    if (amt < 0.5) continue;
    byDay.set(day, (byDay.get(day) || 0) + amt);
  }

  const sortedDays = Array.from(byDay.entries()).sort((a, b) =>
    b[0].localeCompare(a[0]),
  );
  if (sortedDays.length < 2) return null;

  const descDates = sortedDays.map(([d]) => d);
  const descAmounts = sortedDays.map(([, a]) => a);

  const intervals: number[] = [];
  for (let i = 0; i < descDates.length - 1; i++) {
    const diff = Math.round(
      (parseUtcDate(descDates[i]) - parseUtcDate(descDates[i + 1])) / MS_PER_DAY,
    );
    if (diff > 0) intervals.push(diff);
  }
  if (intervals.length === 0) return null;

  const avgInterval = mean(intervals);
  const intervalStd = stdDev(intervals, avgInterval);

  // Determine cadence bucket + max allowed interval jitter
  let frequency: RecurringFrequency | null = null;
  let maxJitterDays = 0;

  if (avgInterval >= 5 && avgInterval <= 9) {
    frequency = 'WEEKLY';
    maxJitterDays = 2.5;
  } else if (avgInterval >= 11 && avgInterval <= 17) {
    // Distinguish SEMI_MONTHLY (anchored around two days of month like 1st/15th) vs BIWEEKLY
    const daysOfMonth = descDates.map((d) => Number(d.slice(8, 10)));
    const hasEarlyAnchor = daysOfMonth.some((dom) => dom <= 3 || dom >= 28);
    const hasMidAnchor = daysOfMonth.some((dom) => dom >= 13 && dom <= 17);
    frequency = hasEarlyAnchor && hasMidAnchor && descDates.length >= 3
      ? 'SEMI_MONTHLY'
      : 'BIWEEKLY';
    maxJitterDays = 3.5;
  } else if (avgInterval >= 25 && avgInterval <= 35) {
    frequency = 'MONTHLY';
    maxJitterDays = 5.5;
  } else if (avgInterval >= 80 && avgInterval <= 102) {
    frequency = 'QUARTERLY';
    maxJitterDays = 10;
  } else if (avgInterval >= 340 && avgInterval <= 390) {
    frequency = 'ANNUALLY';
    maxJitterDays = 15;
  }

  if (!frequency) return null;
  if (intervals.length >= 2 && intervalStd > maxJitterDays) {
    return null;
  }

  // Amount consistency check: reject random discretionary merchants (e.g., Target $22 & $190)
  const avgAmt = mean(descAmounts);
  const amtStd = stdDev(descAmounts, avgAmt);
  const cv = avgAmt > 0 ? amtStd / avgAmt : 1;

  if (cv > 0.35 && descDates.length < 4) {
    return null;
  }
  // Even with 4+ occurrences, reject wildly erratic amounts unless it's a very tight cadence
  if (cv > 0.55) {
    return null;
  }

  // For weekly/biweekly with only 2 occurrences, require tight amount stability (<= 10%)
  // so two random coffee/grocery runs a week apart aren't flagged.
  if (
    (frequency === 'WEEKLY' || frequency === 'BIWEEKLY') &&
    descDates.length === 2 &&
    cv > 0.1
  ) {
    return null;
  }

  // For monthly with only 2 occurrences, require reasonably consistent amounts (<= 20%)
  if (frequency === 'MONTHLY' && descDates.length === 2 && cv > 0.2) {
    return null;
  }

  const amountStability: RecurringAmountStability = cv <= 0.08 ? 'fixed' : 'variable';

  // Confidence score (0..1)
  const countScore = Math.min(1, descDates.length / 4);
  const intervalScore = Math.max(0, 1 - intervalStd / (maxJitterDays * 1.5 || 1));
  const amountScore = Math.max(0, 1 - cv / 0.5);
  const confidence =
    Math.round((countScore * 0.4 + intervalScore * 0.35 + amountScore * 0.25) * 100) / 100;

  const status: RecurringStatus =
    descDates.length >= 3 && confidence >= 0.7
      ? 'MATURE'
      : 'EARLY_DETECTION';

  const lastDate = descDates[0];
  const firstDate = descDates[descDates.length - 1];
  const isPossiblyCanceled = isStreamPossiblyCanceled(lastDate, frequency, referenceDate);
  const priceChangePercent = computePriceChangePercent(descAmounts, avgAmt);
  const { nextExpectedDate, daysUntilDue } = computeNextExpectedDate(
    lastDate,
    frequency,
    referenceDate,
  );

  return {
    frequency,
    expectedIntervalDays: getExpectedIntervalDays(frequency),
    averageAmount: Math.round(avgAmt * 100) / 100,
    lastAmount: Math.round(descAmounts[0] * 100) / 100,
    amountStability,
    confidence,
    status,
    isPossiblyCanceled,
    priceChangePercent,
    firstDate,
    lastDate,
    nextExpectedDate: nextExpectedDate || lastDate,
    daysUntilDue: daysUntilDue ?? 0,
  };
}
