import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StocksService } from '../backend/src/stocks/stocks.service';
import { PortfolioHoldingsService } from '../backend/src/stocks/portfolio-holdings.service';
import { PortfolioSnapshotsService } from '../backend/src/stocks/portfolio-snapshots.service';
import { PortfolioPerformanceService } from '../backend/src/stocks/portfolio-performance.service';
import { NetWorthService } from '../backend/src/stocks/net-worth.service';

const DRIZZLE_NAME = Symbol.for('drizzle:Name');

function getTableName(table: unknown): string {
  if (!table || typeof table !== 'object') return '';
  return String((table as Record<symbol, unknown>)[DRIZZLE_NAME] ?? '');
}

interface StoredAccount {
  id: string;
  userId: string;
  name: string;
  institutionName: string;
  type: string;
  currentBalance: number;
  isHidden: boolean;
}

interface StoredPortfolioSnapshot {
  userId: string;
  accountId: string;
  date: string;
  balance: number;
  source: string;
}

interface StoredPriceSnapshot {
  time: Date;
  ticker: string;
  price: number;
  source: string;
}

interface StoredHolding {
  id: string;
  userId: string;
  accountId: string;
  securityId: string;
  tickerSymbol: string | null;
  name: string;
  quantity: number;
  costBasis: number | null;
  institutionPrice: number;
  institutionValue: number;
  currency: string;
  lastUpdated: Date;
  createdAt: Date;
}

interface StoredInvestmentTx {
  id: string;
  userId: string;
  accountId: string;
  securityId: string | null;
  date: string;
  name: string;
  quantity: number;
  price: number;
  amount: number;
  fees: number;
  type: string;
  subtype: string | null;
  currency: string;
  createdAt: Date;
}

function extractParams(node: unknown, out: unknown[] = []): unknown[] {
  if (!node || typeof node !== 'object') return out;
  const obj = node as Record<string, unknown>;
  if ('value' in obj && !('queryChunks' in obj)) {
    out.push(obj.value);
    return out;
  }
  if (Array.isArray(obj.queryChunks)) {
    for (const chunk of obj.queryChunks) {
      extractParams(chunk, out);
    }
  }
  return out;
}

function createInMemoryDb(seed?: {
  accounts?: StoredAccount[];
  portfolioSnapshots?: StoredPortfolioSnapshot[];
  priceSnapshots?: StoredPriceSnapshot[];
  securityHoldings?: StoredHolding[];
  investmentTransactions?: StoredInvestmentTx[];
}) {
  const state = {
    accounts: [...(seed?.accounts ?? [])],
    portfolioSnapshots: [...(seed?.portfolioSnapshots ?? [])],
    priceSnapshots: [...(seed?.priceSnapshots ?? [])],
    securityHoldings: [...(seed?.securityHoldings ?? [])],
    investmentTransactions: [...(seed?.investmentTransactions ?? [])],
  };

  const executeSelect = (
    selection: Record<string, unknown> | undefined,
    table: unknown,
    whereExpr: unknown,
    hasInnerJoinAccounts: boolean,
    hasGroupBy: boolean,
  ): unknown[] => {
    const params = extractParams(whereExpr);
    const tableName = getTableName(table);

    if (tableName === 'accounts') {
      const userId = params.find((p): p is string => typeof p === 'string' && p.startsWith('user-'));
      return state.accounts.filter((a) => {
        if (userId && a.userId !== userId) return false;
        if (params.includes('investment') && a.type !== 'investment') return false;
        if (params.includes(false) && a.isHidden !== false) return false;
        return true;
      });
    }

    if (tableName === 'investment_transactions') {
      const userId = params.find((p): p is string => typeof p === 'string' && p.startsWith('user-'));
      const accountId = params.find((p): p is string => typeof p === 'string' && p.startsWith('acc-'));
      const matching = state.investmentTransactions.filter((tx) => {
        if (userId && tx.userId !== userId) return false;
        if (accountId && tx.accountId !== accountId) return false;
        return true;
      });
      if (selection && 'minDate' in selection) {
        const dates = matching.map((tx) => tx.date).sort();
        return [{ minDate: dates[0] ?? null }];
      }
      return matching.sort((a, b) => a.date.localeCompare(b.date));
    }

    if (tableName === 'security_holdings') {
      const userId = params.find((p): p is string => typeof p === 'string' && p.startsWith('user-'));
      const accountId = params.find((p): p is string => typeof p === 'string' && p.startsWith('acc-'));
      return state.securityHoldings
        .filter((h) => {
          if (userId && h.userId !== userId) return false;
          if (accountId && h.accountId !== accountId) return false;
          if (hasInnerJoinAccounts) {
            const acc = state.accounts.find((a) => a.id === h.accountId);
            if (!acc || acc.isHidden) return false;
          }
          return true;
        })
        .map((h) => {
          const acc = state.accounts.find((a) => a.id === h.accountId);
          return {
            ...h,
            accountName: acc?.name ?? '',
            institutionName: acc?.institutionName ?? '',
          };
        });
    }

    if (tableName === 'portfolio_snapshots') {
      const userId = params.find((p): p is string => typeof p === 'string' && p.startsWith('user-'));
      const accountId = params.find((p): p is string => typeof p === 'string' && p.startsWith('acc-'));
      const dateParam = params.find(
        (p): p is string => typeof p === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p),
      );
      const matching = state.portfolioSnapshots.filter((snap) => {
        if (userId && snap.userId !== userId) return false;
        if (accountId && snap.accountId !== accountId) return false;
        if (dateParam && snap.date < dateParam) return false;
        if (hasInnerJoinAccounts) {
          const acc = state.accounts.find((a) => a.id === snap.accountId);
          if (!acc) return false;
          if (params.includes('investment') && acc.type !== 'investment') return false;
          if (params.includes(false) && acc.isHidden) return false;
        }
        return true;
      });

      if (selection && 'count' in selection) {
        return [{ count: matching.length }];
      }

      if (hasGroupBy && selection && 'total' in selection) {
        const totalsByDate = new Map<string, number>();
        for (const snap of matching) {
          totalsByDate.set(snap.date, (totalsByDate.get(snap.date) ?? 0) + snap.balance);
        }
        return [...totalsByDate.entries()]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, total]) => ({ date, total }));
      }

      return matching.sort((a, b) => a.date.localeCompare(b.date));
    }

    if (tableName === 'price_snapshots') {
      const ticker = params.find(
        (p): p is string => typeof p === 'string' && /^[A-Z]{1,6}$/.test(p),
      );
      const dates = params.filter((p): p is Date => p instanceof Date).sort((a, b) => a.getTime() - b.getTime());
      const startTs = dates[0];
      const endTs = dates[dates.length - 1];
      return state.priceSnapshots
        .filter((row) => {
          if (ticker && row.ticker !== ticker) return false;
          if (startTs && row.time.getTime() < startTs.getTime()) return false;
          if (endTs && dates.length > 1 && row.time.getTime() > endTs.getTime()) return false;
          return true;
        })
        .sort((a, b) => a.time.getTime() - b.time.getTime());
    }

    return [];
  };

  const db = {
    select(selection?: Record<string, unknown>) {
      let table: unknown;
      let whereExpr: unknown;
      let hasInnerJoinAccounts = false;
      let hasGroupBy = false;

      const builder: Record<string, unknown> = {
        from(t: unknown) {
          table = t;
          return builder;
        },
        innerJoin(joinTable: unknown) {
          if (getTableName(joinTable) === 'accounts') hasInnerJoinAccounts = true;
          return builder;
        },
        where(expr: unknown) {
          whereExpr = expr;
          return builder;
        },
        groupBy() {
          hasGroupBy = true;
          return builder;
        },
        orderBy() {
          return builder;
        },
        limit() {
          return builder;
        },
        offset() {
          return builder;
        },
        then(resolve: (value: unknown[]) => unknown, reject?: (err: unknown) => unknown) {
          try {
            return Promise.resolve(
              executeSelect(selection, table, whereExpr, hasInnerJoinAccounts, hasGroupBy),
            ).then(resolve, reject);
          } catch (err) {
            return Promise.reject(err).then(resolve, reject);
          }
        },
      };
      return builder;
    },

    insert(table: unknown) {
      const tableName = getTableName(table);
      return {
        values(rows: unknown) {
          const list = Array.isArray(rows) ? rows : [rows];

          const applyInsert = (mode: 'insert' | 'upsert' | 'ignore') => {
            if (tableName === 'portfolio_snapshots') {
              for (const raw of list as StoredPortfolioSnapshot[]) {
                const idx = state.portfolioSnapshots.findIndex(
                  (s) => s.accountId === raw.accountId && s.date === raw.date,
                );
                if (idx >= 0) {
                  if (mode === 'upsert') {
                    state.portfolioSnapshots[idx] = { ...state.portfolioSnapshots[idx], balance: raw.balance };
                  }
                } else {
                  state.portfolioSnapshots.push({
                    userId: raw.userId,
                    accountId: raw.accountId,
                    date: raw.date,
                    balance: raw.balance,
                    source: raw.source ?? 'plaid',
                  });
                }
              }
            } else if (tableName === 'price_snapshots') {
              for (const raw of list as StoredPriceSnapshot[]) {
                state.priceSnapshots.push({
                  time: raw.time instanceof Date ? raw.time : new Date(raw.time),
                  ticker: raw.ticker,
                  price: raw.price,
                  source: raw.source ?? 'polygon',
                });
              }
            }
          };

          let applied = false;
          const runOnce = (mode: 'insert' | 'upsert' | 'ignore') => {
            if (!applied) {
              applied = true;
              applyInsert(mode);
            }
            return Promise.resolve([]);
          };

          return {
            onConflictDoUpdate() {
              return runOnce('upsert');
            },
            onConflictDoNothing() {
              return runOnce('ignore');
            },
            then(resolve: (value: unknown[]) => unknown, reject?: (err: unknown) => unknown) {
              return runOnce('insert').then(resolve, reject);
            },
          };
        },
      };
    },

    delete(table: unknown) {
      const tableName = getTableName(table);
      return {
        where(expr: unknown) {
          const params = extractParams(expr);
          if (tableName === 'portfolio_snapshots') {
            const userId = params.find((p): p is string => typeof p === 'string' && p.startsWith('user-'));
            const accountId = params.find((p): p is string => typeof p === 'string' && p.startsWith('acc-'));
            state.portfolioSnapshots = state.portfolioSnapshots.filter(
              (s) => !((!userId || s.userId === userId) && (!accountId || s.accountId === accountId)),
            );
          }
          return Promise.resolve([]);
        },
      };
    },
  };

  return { db: db as any, state };
}

function createConfig(values: Record<string, string | undefined>): any {
  return {
    get: <T = string>(key: string) => values[key] as T,
  };
}

function createService(config: any, db: any): StocksService {
  const holdingsService = new PortfolioHoldingsService(db);
  const snapshotsService = new PortfolioSnapshotsService(db);
  const performanceService = new PortfolioPerformanceService(
    config,
    db,
    holdingsService,
    snapshotsService,
  );
  const netWorthService = new NetWorthService(db);
  return new StocksService(
    holdingsService,
    snapshotsService,
    performanceService,
    netWorthService,
  );
}

function isoDaysAgo(daysAgo: number): string {
  const d = new Date();
  d.setUTCHours(12, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().split('T')[0];
}

function dateMs(dateStr: string): number {
  return new Date(`${dateStr}T05:00:00.000Z`).getTime();
}

describe('StocksService portfolio history and Polygon.io benchmarks', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('computes deterministic portfolio curve and returns directly from real portfolio_snapshots (excluding hidden accounts)', async () => {
    const userId = 'user-real-history';
    const dates = [isoDaysAgo(12), isoDaysAgo(9), isoDaysAgo(6), isoDaysAgo(3), isoDaysAgo(0)];
    const balances = [10000, 10400, 9800, 11200, 12000];

    const { db } = createInMemoryDb({
      accounts: [
        {
          id: 'acc-active',
          userId,
          name: 'Brokerage',
          institutionName: 'Fidelity',
          type: 'investment',
          currentBalance: 12000,
          isHidden: false,
        },
        {
          id: 'acc-hidden',
          userId,
          name: 'Hidden 401k',
          institutionName: 'Fidelity',
          type: 'investment',
          currentBalance: 50000,
          isHidden: true,
        },
      ],
      portfolioSnapshots: [
        ...dates.map((date, idx) => ({
          userId,
          accountId: 'acc-active',
          date,
          balance: balances[idx],
          source: 'plaid',
        })),
        ...dates.map((date) => ({
          userId,
          accountId: 'acc-hidden',
          date,
          balance: 50000,
          source: 'plaid',
        })),
      ],
    });

    const service = createService(createConfig({ POLYGON_API_KEY: undefined }), db);
    const first = await service.getPortfolioHistory(userId, '1M');
    const second = await service.getPortfolioHistory(userId, '1M');

    expect(first.startingValue).toBe(10000);
    expect(first.currentValue).toBe(12000);
    expect(first.changeAmount).toBe(2000);
    expect(first.changePercent).toBe(20);

    expect(first.history.map((p) => p.timestamp)).toEqual(dates);
    expect(first.history.map((p) => p.value)).toEqual(balances);
    expect(first.history.map((p) => p.percent)).toEqual([0, 4, -2, 12, 20]);
    expect(second.history).toEqual(first.history);
  });

  it('fetches SPY/VTI/BND from Polygon.io, caches to price_snapshots, forward-fills weekends, and computes exact benchmark % and alpha', async () => {
    const userId = 'user-polygon';
    const today = new Date();
    today.setUTCHours(12, 0, 0, 0);
    const dayOfWeek = today.getUTCDay();
    const daysSinceTuesday = (dayOfWeek - 2 + 7) % 7;
    const tue = new Date(today);
    tue.setUTCDate(tue.getUTCDate() - daysSinceTuesday);
    const fmt = (offsetFromTue: number) => {
      const d = new Date(tue);
      d.setUTCDate(d.getUTCDate() + offsetFromTue);
      return d.toISOString().split('T')[0];
    };
    const friDate = fmt(-4);
    const satDate = fmt(-3);
    const sunDate = fmt(-2);
    const monDate = fmt(-1);
    const tueDate = fmt(0);
    const todayStr = today.toISOString().split('T')[0];

    const snapshotDates =
      todayStr === tueDate
        ? [friDate, satDate, sunDate, monDate, tueDate]
        : [friDate, satDate, sunDate, monDate, tueDate, todayStr];
    const snapshotBalances =
      todayStr === tueDate
        ? [10000, 10000, 10000, 10500, 11000]
        : [10000, 10000, 10000, 10500, 11000, 11000];

    const { db, state } = createInMemoryDb({
      accounts: [
        {
          id: 'acc-1',
          userId,
          name: 'IRA',
          institutionName: 'Vanguard',
          type: 'investment',
          currentBalance: 11000,
          isHidden: false,
        },
      ],
      portfolioSnapshots: snapshotDates.map((date, idx) => ({
        userId,
        accountId: 'acc-1',
        date,
        balance: snapshotBalances[idx],
        source: 'plaid',
      })),
    });

    const polygonBars: Record<string, Array<{ t: number; c: number }>> = {
      SPY: [
        { t: dateMs(friDate), c: 500 },
        { t: dateMs(monDate), c: 510 },
        { t: dateMs(tueDate), c: 525 },
      ],
      VTI: [
        { t: dateMs(friDate), c: 250 },
        { t: dateMs(monDate), c: 255 },
        { t: dateMs(tueDate), c: 260 },
      ],
      BND: [
        { t: dateMs(friDate), c: 100 },
        { t: dateMs(monDate), c: 100.5 },
        { t: dateMs(tueDate), c: 101 },
      ],
    };

    const fetchMock = vi.fn(async (input: string | URL) => {
      const url = String(input);
      const match = url.match(/\/v2\/aggs\/ticker\/([A-Z]+)\/range\/1\/day\//);
      const ticker = match?.[1] ?? '';
      const results = polygonBars[ticker] ?? [];
      return {
        ok: true,
        status: 200,
        json: async () => ({ ticker, status: 'OK', results }),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(createConfig({ POLYGON_API_KEY: 'test-polygon-key' }), db);
    const result = await service.getPortfolioHistory(userId, '1M');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const requestedUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(requestedUrls.some((u) => u.includes('/ticker/SPY/range/1/day/') && u.includes('apiKey=test-polygon-key'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('/ticker/VTI/range/1/day/') && u.includes('apiKey=test-polygon-key'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('/ticker/BND/range/1/day/') && u.includes('apiKey=test-polygon-key'))).toBe(true);

    expect(state.priceSnapshots.filter((r) => r.ticker === 'SPY' && r.source === 'polygon')).toHaveLength(3);
    expect(state.priceSnapshots.filter((r) => r.ticker === 'VTI' && r.source === 'polygon')).toHaveLength(3);
    expect(state.priceSnapshots.filter((r) => r.ticker === 'BND' && r.source === 'polygon')).toHaveLength(3);

    const byDate = new Map(result.history.map((pt) => [pt.timestamp, pt]));
    expect(byDate.get(friDate)?.sp500Percent).toBe(0);
    expect(byDate.get(satDate)?.sp500Percent).toBe(0);
    expect(byDate.get(sunDate)?.sp500Percent).toBe(0);
    expect(byDate.get(satDate)?.usStocksPercent).toBe(0);
    expect(byDate.get(sunDate)?.usBondsPercent).toBe(0);

    expect(byDate.get(monDate)?.sp500Percent).toBe(2);
    expect(byDate.get(monDate)?.usStocksPercent).toBe(2);
    expect(byDate.get(monDate)?.usBondsPercent).toBe(0.5);
    expect(byDate.get(tueDate)?.sp500Percent).toBe(5);
    expect(byDate.get(tueDate)?.usStocksPercent).toBe(4);
    expect(byDate.get(tueDate)?.usBondsPercent).toBe(1);

    expect(result.benchmarks).toEqual({
      sp500: { name: 'S&P 500', ticker: 'SPY', changePercent: 5, alpha: 5 },
      usStocks: { name: 'US Total Stock Market', ticker: 'VTI', changePercent: 4, alpha: 6 },
      usBonds: { name: 'US Aggregate Bond Market', ticker: 'BND', changePercent: 1, alpha: 9 },
    });

    if (daysSinceTuesday <= 3) {
      fetchMock.mockClear();
      const cached = await service.getPortfolioHistory(userId, '1M');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(cached.benchmarks).toEqual(result.benchmarks);
    }
  });

  it.each([undefined, '', 'your_polygon_api_key'])(
    'returns null benchmarks and null per-point benchmark percentages when POLYGON_API_KEY is %j and no cached snapshots exist',
    async (apiKey) => {
      const userId = 'user-no-polygon';
      const dates = [isoDaysAgo(5), isoDaysAgo(2), isoDaysAgo(0)];
      const balances = [10000, 10200, 10500];

      const { db } = createInMemoryDb({
        accounts: [
          {
            id: 'acc-1',
            userId,
            name: 'Brokerage',
            institutionName: 'Schwab',
            type: 'investment',
            currentBalance: 10500,
            isHidden: false,
          },
        ],
        portfolioSnapshots: dates.map((date, idx) => ({
          userId,
          accountId: 'acc-1',
          date,
          balance: balances[idx],
          source: 'plaid',
        })),
      });

      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const service = createService(createConfig({ POLYGON_API_KEY: apiKey }), db);
      const result = await service.getPortfolioHistory(userId, '1M');

      expect(fetchMock).not.toHaveBeenCalled();
      expect(result.benchmarks).toEqual({
        sp500: null,
        usStocks: null,
        usBonds: null,
      });
      expect(result.history.length).toBeGreaterThan(0);
      for (const pt of result.history) {
        expect(pt.sp500Percent).toBeNull();
        expect(pt.usStocksPercent).toBeNull();
        expect(pt.usBondsPercent).toBeNull();
      }
    },
  );

  it('does not fabricate random-walk historical snapshots when holdings and transactions are empty', async () => {
    const userId = 'user-empty-holdings';
    const { db, state } = createInMemoryDb();

    const service = createService(createConfig({ POLYGON_API_KEY: undefined }), db);
    await service.reconstructHistoricalSnapshots(userId, 'acc-empty', 5000, 30);

    expect(state.portfolioSnapshots).toHaveLength(1);
    expect(state.portfolioSnapshots[0].date).toBe(isoDaysAgo(0));
    expect(state.portfolioSnapshots[0].balance).toBe(5000);
  });

  it('returns null benchmarks when Polygon.io fails and no cached snapshots exist', async () => {
    const userId = 'user-polygon-fail';
    const dates = [isoDaysAgo(4), isoDaysAgo(2), isoDaysAgo(0)];
    const balances = [10000, 10500, 11000];

    const { db } = createInMemoryDb({
      accounts: [
        {
          id: 'acc-1',
          userId,
          name: 'Brokerage',
          institutionName: 'Fidelity',
          type: 'investment',
          currentBalance: 11000,
          isHidden: false,
        },
      ],
      portfolioSnapshots: dates.map((date, idx) => ({
        userId,
        accountId: 'acc-1',
        date,
        balance: balances[idx],
        source: 'plaid',
      })),
    });

    const fetchMock = vi.fn(async () => ({ ok: false, status: 429, json: async () => ({}) }) as Response);
    vi.stubGlobal('fetch', fetchMock);

    const service = createService(createConfig({ POLYGON_API_KEY: 'test-polygon-key' }), db);
    const result = await service.getPortfolioHistory(userId, '1M');

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.benchmarks).toEqual({ sp500: null, usStocks: null, usBonds: null });
    expect(result.history.every((pt) => pt.sp500Percent === null && pt.usStocksPercent === null && pt.usBondsPercent === null)).toBe(true);
  });

  it('downsamples long snapshot series to at most 90 points while preserving first and last dates and values', async () => {
    const userId = 'user-long-history';
    const totalDays = 150;
    const snapshots = Array.from({ length: totalDays }, (_, i) => {
      const daysAgo = totalDays - 1 - i;
      return {
        userId,
        accountId: 'acc-long',
        date: isoDaysAgo(daysAgo),
        balance: 10000 + i * 10,
        source: 'plaid',
      };
    });
    const lastBalance = snapshots[snapshots.length - 1].balance;

    const { db } = createInMemoryDb({
      accounts: [
        {
          id: 'acc-long',
          userId,
          name: 'Long Brokerage',
          institutionName: 'Fidelity',
          type: 'investment',
          currentBalance: lastBalance,
          isHidden: false,
        },
      ],
      portfolioSnapshots: snapshots,
    });

    const service = createService(createConfig({ POLYGON_API_KEY: undefined }), db);
    const result = await service.getPortfolioHistory(userId, '1Y');

    expect(result.history.length).toBeLessThanOrEqual(90);
    expect(result.history[0].timestamp).toBe(snapshots[0].date);
    expect(result.history[0].value).toBe(10000);
    expect(result.history[0].percent).toBe(0);
    expect(result.history[result.history.length - 1].timestamp).toBe(snapshots[snapshots.length - 1].date);
    expect(result.history[result.history.length - 1].value).toBe(lastBalance);
    expect(result.startingValue).toBe(10000);
    expect(result.currentValue).toBe(lastBalance);
  });

  it('uses Time-Weighted Return so external contributions do not inflate portfolio return', async () => {
    const userId = 'user-twr-contrib';
    const contribDate = isoDaysAgo(10);
    const days = Array.from({ length: 26 }, (_, i) => isoDaysAgo(25 - i));

    // Flat market: $20,000 before contribDate -> buy $10,000 -> $30,000 (0% return, not +50%)
    const { db: flatDb } = createInMemoryDb({
      accounts: [
        {
          id: 'acc-twr',
          userId,
          name: '401k',
          institutionName: 'Fidelity',
          type: 'investment',
          currentBalance: 30000,
          isHidden: false,
        },
      ],
      portfolioSnapshots: days.map((date) => ({
        userId,
        accountId: 'acc-twr',
        date,
        balance: date < contribDate ? 20000 : 30000,
        source: 'plaid',
      })),
      investmentTransactions: [
        {
          id: 'tx-contrib-1',
          userId,
          accountId: 'acc-twr',
          securityId: 'sec-fxaix',
          date: contribDate,
          name: 'Contribution Buy',
          quantity: 100,
          price: 100,
          amount: 10000,
          fees: 0,
          type: 'buy',
          subtype: 'buy',
          currency: 'USD',
          createdAt: new Date(),
        },
      ],
    });

    const flatService = createService(createConfig({ POLYGON_API_KEY: undefined }), flatDb);
    const flatResult = await flatService.getPortfolioHistory(userId, '1M');
    expect(flatResult.changeAmount).toBe(10000);
    expect(flatResult.changePercent).toBe(0);
    expect(flatResult.history.every((p) => p.percent === 0)).toBe(true);

    // +10% market gain after $10,000 contribution: $20k -> $30k -> $33k => +10% TWR
    const gainDate = isoDaysAgo(2);
    const { db: gainDb } = createInMemoryDb({
      accounts: [
        {
          id: 'acc-twr-gain',
          userId,
          name: '401k',
          institutionName: 'Fidelity',
          type: 'investment',
          currentBalance: 33000,
          isHidden: false,
        },
      ],
      portfolioSnapshots: days.map((date) => ({
        userId,
        accountId: 'acc-twr-gain',
        date,
        balance: date < contribDate ? 20000 : date < gainDate ? 30000 : 33000,
        source: 'plaid',
      })),
      investmentTransactions: [
        {
          id: 'tx-contrib-2',
          userId,
          accountId: 'acc-twr-gain',
          securityId: 'sec-fxaix',
          date: contribDate,
          name: 'Contribution Buy',
          quantity: 100,
          price: 100,
          amount: 10000,
          fees: 0,
          type: 'buy',
          subtype: 'buy',
          currency: 'USD',
          createdAt: new Date(),
        },
      ],
    });

    const gainService = createService(createConfig({ POLYGON_API_KEY: undefined }), gainDb);
    const gainResult = await gainService.getPortfolioHistory(userId, '1M');
    expect(gainResult.changePercent).toBe(10);
    expect(gainResult.history[gainResult.history.length - 1].percent).toBe(10);
  });

  it('treats dividend reinvestments (DRIP) as investment return rather than external cash flow', async () => {
    const userId = 'user-twr-drip';
    const dripDate = isoDaysAgo(5);
    const days = Array.from({ length: 26 }, (_, i) => isoDaysAgo(25 - i));

    const { db } = createInMemoryDb({
      accounts: [
        {
          id: 'acc-drip',
          userId,
          name: 'Brokerage',
          institutionName: 'Vanguard',
          type: 'investment',
          currentBalance: 10500,
          isHidden: false,
        },
      ],
      portfolioSnapshots: days.map((date) => ({
        userId,
        accountId: 'acc-drip',
        date,
        balance: date < dripDate ? 10000 : 10500,
        source: 'plaid',
      })),
      investmentTransactions: [
        {
          id: 'tx-drip-1',
          userId,
          accountId: 'acc-drip',
          securityId: 'sec-vti',
          date: dripDate,
          name: 'VTI Dividend Reinvestment',
          quantity: 2,
          price: 250,
          amount: 500,
          fees: 0,
          type: 'buy',
          subtype: 'dividend reinvestment',
          currency: 'USD',
          createdAt: new Date(),
        },
      ],
    });

    const service = createService(createConfig({ POLYGON_API_KEY: undefined }), db);
    const result = await service.getPortfolioHistory(userId, '1M');
    expect(result.changePercent).toBe(5);
  });

  it('reconstructHistoricalSnapshots includes fully-sold securities and uninvested cash residual', async () => {
    const userId = 'user-sold-sec';
    const sellDate = isoDaysAgo(2);
    const priorDate = isoDaysAgo(4);
    const todayDate = isoDaysAgo(0);

    const { db, state } = createInMemoryDb({
      securityHoldings: [
        {
          id: 'hold-1',
          userId,
          accountId: 'acc-sold',
          securityId: 'sec-held',
          tickerSymbol: 'VTI',
          name: 'Vanguard Total Stock',
          quantity: 10,
          costBasis: 2000,
          institutionPrice: 250,
          institutionValue: 2500,
          currency: 'USD',
          lastUpdated: new Date(),
          createdAt: new Date(),
        },
      ],
      investmentTransactions: [
        {
          id: 'tx-sell-old',
          userId,
          accountId: 'acc-sold',
          securityId: 'sec-sold',
          date: sellDate,
          name: 'Sold AAPL',
          quantity: 5,
          price: 200,
          amount: -1000,
          fees: 0,
          type: 'sell',
          subtype: 'sell',
          currency: 'USD',
          createdAt: new Date(),
        },
      ],
    });

    // Account has $2,500 in VTI + $1,500 cash residual = $4,000 total
    const service = createService(createConfig({ POLYGON_API_KEY: undefined }), db);
    await service.reconstructHistoricalSnapshots(userId, 'acc-sold', 4000, 5);

    const byDate = new Map(state.portfolioSnapshots.map((s) => [s.date, s.balance]));
    // Today: full $4,000
    expect(byDate.get(todayDate)).toBe(4000);
    // Prior to sale: $2,500 VTI + $1,000 sold AAPL + $1,500 cash residual = $5,000
    expect(byDate.get(priorDate)).toBe(5000);
  });
});
