import { describe, it, expect } from 'vitest';
import { SYSTEM_DEFAULT_CATEGORIES } from '../packages/types/src/category';
import { buildSeedDataset, assertSafeSeedTarget } from '../packages/db/src/seed-data';

describe('Plaid-Free Seed Dataset & Seed Safety Hygiene', () => {
  const ANCHOR = '2026-10-18';

  it('produces identical deterministic datasets for the same anchorDate without DB or Plaid', () => {
    const a = buildSeedDataset({ anchorDate: ANCHOR });
    const b = buildSeedDataset({ anchorDate: ANCHOR });
    expect(a).toEqual(b);
    expect(a.anchorDate).toBe(ANCHOR);
  });

  it('marks all seeded institutions as local_seed with non-Plaid identifiers', () => {
    const data = buildSeedDataset({ anchorDate: ANCHOR });
    expect(data.institutions.length).toBeGreaterThanOrEqual(4);
    for (const inst of data.institutions) {
      expect(inst.status).toBe('local_seed');
      expect(inst.itemId).toMatch(/^item_seed_/);
      expect(inst.accessTokenEncrypted).toMatch(/^local_seed_/);
    }
  });

  it('covers all account types plus credit limit and hidden account edge cases', () => {
    const data = buildSeedDataset({ anchorDate: ANCHOR });
    const types = new Set(data.accounts.map((a) => a.type));
    expect(types).toEqual(new Set(['depository', 'credit', 'investment', 'loan']));
    expect(data.accounts.some((a) => a.isHidden)).toBe(true);
    expect(data.accounts.some((a) => a.type === 'credit' && a.creditLimit === null)).toBe(true);
    expect(data.accounts.some((a) => a.type === 'credit' && (a.creditLimit ?? 0) > 0)).toBe(true);
  });

  it('uses only canonical system categories, custom categories, or Uncategorized on transactions', () => {
    const data = buildSeedDataset({ anchorDate: ANCHOR });
    const allowed = new Set<string>([
      ...SYSTEM_DEFAULT_CATEGORIES.map((c) => c.name),
      ...data.customCategories.map((c) => c.name),
      'Uncategorized',
    ]);
    for (const tx of data.transactions) {
      expect(allowed.has(tx.category)).toBe(true);
      expect(tx.date <= ANCHOR).toBe(true);
    }
  });

  it('spans 3 calendar months and includes recurring, unreviewed, pending, and transfer fixtures', () => {
    const data = buildSeedDataset({ anchorDate: ANCHOR });
    const months = new Set(data.transactions.map((t) => t.date.slice(0, 7)));
    expect(months).toEqual(new Set(['2026-08', '2026-09', '2026-10']));

    const netflixCount = data.transactions.filter((t) => t.merchantName === 'Netflix').length;
    expect(netflixCount).toBe(3);

    const unreviewed = data.transactions.filter((t) => t.category === 'Uncategorized');
    expect(unreviewed.length).toBeGreaterThanOrEqual(3);

    const pendingWithNotes = data.transactions.filter(
      (t) => t.pending && t.notes && t.tags.length > 0,
    );
    expect(pendingWithNotes.length).toBeGreaterThanOrEqual(1);

    const transfers = data.transactions.filter((t) => t.tags.includes('transfer'));
    expect(transfers.length).toBe(2);
    expect(transfers[0].amount + transfers[1].amount).toBe(0);
  });

  it('populates budgets, holdings, 90-day portfolio snapshots, investment activity, recurring streams, and notifications', () => {
    const data = buildSeedDataset({ anchorDate: ANCHOR });
    expect(data.budgets.some((b) => b.month === '2026-10')).toBe(true);
    expect(data.budgets.some((b) => b.month === '2026-09')).toBe(true);
    expect(data.holdings.length).toBeGreaterThanOrEqual(5);
    for (const h of data.holdings) {
      expect(h.costBasis).toBeGreaterThan(h.quantity * 10);
    }
    expect(data.portfolioSnapshots.length).toBe(90);
    expect(data.investmentTransactions.length).toBeGreaterThanOrEqual(8);
    expect(data.manualRecurring.length).toBeGreaterThanOrEqual(2);
    expect(data.notifications.some((n) => !n.isRead)).toBe(true);
    expect(data.widgets.length).toBe(7);
  });

  describe('assertSafeSeedTarget production guard', () => {
    it('refuses non-loopback hosts like NAS databases by default', () => {
      expect(() =>
        assertSafeSeedTarget('postgresql://postgres:pw@bryan-nas.gkhomenetwork.lan:5433/lunaria', {
          nodeEnv: 'development',
        }),
      ).toThrow(/not loopback/i);
    });

    it('refuses NODE_ENV=production even for localhost', () => {
      expect(() =>
        assertSafeSeedTarget('postgresql://postgres:postgres@127.0.0.1:5432/lunaria', {
          nodeEnv: 'production',
        }),
      ).toThrow(/production/i);
    });

    it('permits loopback databases in non-production', () => {
      expect(() =>
        assertSafeSeedTarget('postgresql://postgres:postgres@127.0.0.1:5432/lunaria_verify', {
          nodeEnv: 'development',
        }),
      ).not.toThrow();
      expect(() =>
        assertSafeSeedTarget('postgresql://postgres:postgres@localhost:5432/lunaria', {
          nodeEnv: 'test',
        }),
      ).not.toThrow();
    });

    it('permits remote host only when allowRemote is explicitly set outside production', () => {
      expect(() =>
        assertSafeSeedTarget('postgresql://postgres:pw@staging-db.local:5432/lunaria', {
          nodeEnv: 'development',
          allowRemote: true,
        }),
      ).not.toThrow();
    });
  });
});
