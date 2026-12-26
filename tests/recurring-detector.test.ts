import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeNextExpectedDate,
  computePriceChangePercent,
  detectRecurringPattern,
  isStreamPossiblyCanceled,
  normalizeMerchantKey,
} from '../backend/src/plaid/recurring-detector.util';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

describe('Recurring detector — merchant normalization', () => {
  it('groups noisy merchant descriptors with store numbers, dates, and prefixes', () => {
    expect(normalizeMerchantKey('NETFLIX.COM #1234')).toBe(
      normalizeMerchantKey('NETFLIX.COM #9876'),
    );
    expect(normalizeMerchantKey('POS DEBIT SPOTIFY 03/26')).toBe(
      normalizeMerchantKey('SPOTIFY 04/26'),
    );
    expect(normalizeMerchantKey('ATT*BILL PAYMENT REF 882910')).toBe('att bill payment');
  });
});

describe('Recurring detector — cadence, false-positive filtering & alerts', () => {
  const refDate = new Date('2026-06-15T12:00:00Z');

  it('detects fixed monthly subscriptions as MATURE and computes nextExpectedDate', () => {
    const pattern = detectRecurringPattern(
      ['2026-06-05', '2026-05-05', '2026-04-05', '2026-03-05'],
      [15.99, 15.99, 15.99, 15.99],
      refDate,
    );

    expect(pattern).not.toBeNull();
    expect(pattern!.frequency).toBe('MONTHLY');
    expect(pattern!.amountStability).toBe('fixed');
    expect(pattern!.status).toBe('MATURE');
    expect(pattern!.isPossiblyCanceled).toBe(false);
    expect(pattern!.nextExpectedDate).toBe('2026-07-05');
    expect(pattern!.daysUntilDue).toBe(20);
    expect(pattern!.priceChangePercent).toBeNull();
  });

  it('rejects false positives from irregular discretionary shopping (e.g. Target $22 & $190)', () => {
    const pattern = detectRecurringPattern(
      ['2026-06-01', '2026-05-02'],
      [190.0, 22.0],
      refDate,
    );
    expect(pattern).toBeNull();
  });

  it('rejects two random coffee runs a week apart with different totals', () => {
    const pattern = detectRecurringPattern(
      ['2026-06-10', '2026-06-03'],
      [14.5, 5.25],
      refDate,
    );
    expect(pattern).toBeNull();
  });

  it('detects QUARTERLY and ANNUALLY cadences across an 18-month window', () => {
    const quarterly = detectRecurringPattern(
      ['2026-06-01', '2026-03-02', '2025-12-01'],
      [95.0, 95.0, 95.0],
      refDate,
    );
    expect(quarterly?.frequency).toBe('QUARTERLY');
    expect(quarterly?.nextExpectedDate).toBe('2026-09-01');

    const annual = detectRecurringPattern(
      ['2026-05-10', '2025-05-10'],
      [139.0, 139.0],
      refDate,
    );
    expect(annual?.frequency).toBe('ANNUALLY');
    expect(annual?.nextExpectedDate).toBe('2027-05-10');
  });

  it('detects SEMI_MONTHLY payroll anchored around 1st and 15th', () => {
    const semi = detectRecurringPattern(
      ['2026-06-15', '2026-06-01', '2026-05-15', '2026-05-01'],
      [2500, 2500, 2500, 2500],
      refDate,
    );
    expect(semi?.frequency).toBe('SEMI_MONTHLY');
  });

  it('flags price hikes >= 5% and marks overdue streams as possibly canceled', () => {
    const hiked = detectRecurringPattern(
      ['2026-06-05', '2026-05-05', '2026-04-05', '2026-03-05'],
      [22.99, 15.99, 15.99, 15.99],
      refDate,
    );
    expect(hiked?.priceChangePercent).toBeGreaterThan(40);
    expect(computePriceChangePercent([22.99, 15.99, 15.99], 18.32)).toBeCloseTo(43.8, 1);

    expect(isStreamPossiblyCanceled('2026-03-01', 'MONTHLY', refDate)).toBe(true);
    expect(isStreamPossiblyCanceled('2026-06-01', 'MONTHLY', refDate)).toBe(false);
  });

  it('advances nextExpectedDate past referenceDate even when lastDate is older', () => {
    const res = computeNextExpectedDate('2026-04-20', 'MONTHLY', refDate);
    expect(res.nextExpectedDate).toBe('2026-06-20');
    expect(res.daysUntilDue).toBe(5);
  });
});

describe('Phase 1 — Frontend API_BASE proxy consolidation', () => {
  it('removes all hardcoded localhost:3001 fallbacks from website/src', () => {
    const srcDir = path.join(REPO_ROOT, 'website', 'src');
    const offenders: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
          const text = fs.readFileSync(full, 'utf8');
          if (text.includes('http://localhost:3001')) {
            offenders.push(path.relative(REPO_ROOT, full));
          }
        }
      }
    };

    walk(srcDir);
    expect(offenders).toEqual([]);
  });
});
