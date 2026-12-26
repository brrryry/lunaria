import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isCurrentTransactionDate,
  NotificationsService,
} from '../backend/src/notifications/notifications.service';

const DRIZZLE_NAME = Symbol.for('drizzle:Name');
function tableName(table: unknown): string {
  return (table as Record<symbol, string> | null)?.[DRIZZLE_NAME] ?? '';
}

function buildPrefs(overrides: Record<string, any> = {}) {
  return {
    userId: 'user-1',
    emailEnabled: true,
    pushEnabled: true,
    inAppEnabled: true,
    emailAddress: 'user@example.com',
    accountDisconnected: true,
    accountDisconnectedEmail: true,
    accountDisconnectedPush: true,
    depositAlert: true,
    depositAlertEmail: true,
    depositAlertPush: true,
    depositMinAmount: '500.00',
    expenseAlert: true,
    expenseAlertEmail: true,
    expenseAlertPush: true,
    expenseMinAmount: '500.00',
    txNeedReview: true,
    txNeedReviewEmail: true,
    txNeedReviewPush: true,
    receiptImportError: true,
    receiptImportErrorEmail: true,
    receiptImportErrorPush: true,
    receiptImported: true,
    receiptImportedEmail: true,
    receiptImportedPush: true,
    receiptMatched: true,
    receiptMatchedEmail: true,
    receiptMatchedPush: true,
    dailyTopMovers: true,
    dailyTopMoversEmail: true,
    dailyTopMoversPush: true,
    budgetExceeded: true,
    budgetExceededEmail: true,
    budgetExceededPush: true,
    ...overrides,
  };
}

function createMockDb(options: {
  prefs?: Record<string, any> | null;
  existingNotification?: Record<string, any> | null;
} = {}) {
  const insertedNotifications: any[] = [];
  const insertedPrefs: any[] = [];

  const db: any = {
    select: vi.fn(() => ({
      from: vi.fn((table: unknown) => ({
        where: vi.fn(() => ({
          limit: vi.fn(async () => {
            const name = tableName(table);
            if (name === 'notification_preferences') {
              return options.prefs ? [options.prefs] : [];
            }
            if (name === 'notifications') {
              return options.existingNotification ? [options.existingNotification] : [];
            }
            if (name === 'users') {
              return [{ email: 'fallback@example.com' }];
            }
            return [];
          }),
        })),
      })),
    })),
    insert: vi.fn((table: unknown) => ({
      values: vi.fn((row: any) => ({
        returning: vi.fn(async () => {
          const name = tableName(table);
          const created = { id: 'created-1', ...row };
          if (name === 'notification_preferences') {
            insertedPrefs.push(created);
          } else if (name === 'notifications') {
            insertedNotifications.push(created);
          }
          return [created];
        }),
      })),
    })),
  };

  return { db, insertedNotifications, insertedPrefs };
}

function createService(dbOptions: Parameters<typeof createMockDb>[0] = {}) {
  const { db, insertedNotifications, insertedPrefs } = createMockDb(dbOptions);
  const configService = { get: vi.fn(() => undefined) };
  const pushService = { sendPushToUser: vi.fn(async () => undefined) };
  const service = new NotificationsService(db, configService as any, pushService as any);
  return { service, db, pushService, insertedNotifications, insertedPrefs };
}

describe('isCurrentTransactionDate', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns true for today, 1 day ago, 2 days ago, and 1 day ahead', () => {
    expect(isCurrentTransactionDate('2026-06-15')).toBe(true);
    expect(isCurrentTransactionDate('2026-06-14')).toBe(true);
    expect(isCurrentTransactionDate('2026-06-13')).toBe(true);
    expect(isCurrentTransactionDate('2026-06-16')).toBe(true);
  });

  it('returns false for dates older than maxAgeDays or more than 1 day ahead', () => {
    expect(isCurrentTransactionDate('2026-06-12')).toBe(false);
    expect(isCurrentTransactionDate('2026-06-17')).toBe(false);
  });

  it('returns false for null, undefined, empty, and invalid strings', () => {
    expect(isCurrentTransactionDate(null)).toBe(false);
    expect(isCurrentTransactionDate(undefined)).toBe(false);
    expect(isCurrentTransactionDate('')).toBe(false);
    expect(isCurrentTransactionDate('not-a-date')).toBe(false);
  });
});

describe('NotificationsService', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('getPreferences', () => {
    it('returns existing preferences without inserting', async () => {
      const existing = buildPrefs({ depositMinAmount: '1250.00' });
      const { service, insertedPrefs } = createService({ prefs: existing });

      const result = await service.getPreferences('user-1');

      expect(result).toBe(existing);
      expect(insertedPrefs).toHaveLength(0);
    });

    it('initializes default preferences when none exist', async () => {
      const { service, insertedPrefs } = createService({ prefs: null });

      const result = await service.getPreferences('user-1');

      expect(insertedPrefs).toHaveLength(1);
      expect(result.userId).toBe('user-1');
      expect(result.emailEnabled).toBe(true);
      expect(result.pushEnabled).toBe(true);
      expect(result.inAppEnabled).toBe(true);
      expect(result.depositMinAmount).toBe('500.00');
      expect(result.expenseMinAmount).toBe('500.00');
    });
  });

  describe('handleNewTransaction', () => {
    it('skips historical transactions without querying preferences', async () => {
      const { service, db, insertedNotifications } = createService({ prefs: buildPrefs() });

      const result = await service.handleNewTransaction('user-1', {
        plaidTransactionId: 'tx-old',
        amount: 900,
        name: 'Old Store',
        date: '2026-06-12',
      });

      expect(result).toBeNull();
      expect(db.select).not.toHaveBeenCalled();
      expect(insertedNotifications).toHaveLength(0);
    });

    it('dispatches a deposit alert for inflows meeting the threshold', async () => {
      const { service, insertedNotifications, pushService } = createService({
        prefs: buildPrefs({ depositMinAmount: '500.00' }),
      });

      const result = await service.handleNewTransaction('user-1', {
        plaidTransactionId: 'tx-dep-1',
        amount: -750,
        name: 'Payroll ACH',
        merchantName: 'Acme Corp',
        date: '2026-06-15',
      });

      expect(result).not.toBeNull();
      expect(insertedNotifications).toHaveLength(1);
      expect(insertedNotifications[0].type).toBe('deposit_alert');
      expect(insertedNotifications[0].metadata.txKey).toBe('deposit-alert-tx-dep-1');
      expect(pushService.sendPushToUser).toHaveBeenCalledTimes(1);
    });

    it('dispatches an expense alert for outflows meeting the threshold', async () => {
      const { service, insertedNotifications } = createService({
        prefs: buildPrefs({ expenseMinAmount: '500.00' }),
      });

      const result = await service.handleNewTransaction('user-1', {
        plaidTransactionId: 'tx-exp-1',
        amount: 640,
        name: 'Flight Booking',
        merchantName: 'Delta',
        date: '2026-06-14',
      });

      expect(result).not.toBeNull();
      expect(insertedNotifications).toHaveLength(1);
      expect(insertedNotifications[0].type).toBe('expense_alert');
      expect(insertedNotifications[0].metadata.txKey).toBe('expense-alert-tx-exp-1');
    });

    it('deduplicates alerts when a matching notification already exists', async () => {
      const { service, insertedNotifications, pushService } = createService({
        prefs: buildPrefs(),
        existingNotification: { id: 'notif-existing', metadata: { txKey: 'expense-alert-pending-1' } },
      });

      const result = await service.handleNewTransaction('user-1', {
        plaidTransactionId: 'tx-posted-1',
        pendingTransactionId: 'pending-1',
        amount: 800,
        name: 'Hotel',
        date: '2026-06-15',
      });

      expect(result).toBeNull();
      expect(insertedNotifications).toHaveLength(0);
      expect(pushService.sendPushToUser).not.toHaveBeenCalled();
    });

    it('skips transactions below threshold amounts', async () => {
      const { service, insertedNotifications } = createService({
        prefs: buildPrefs({ expenseMinAmount: '500.00', depositMinAmount: '500.00' }),
      });

      await expect(
        service.handleNewTransaction('user-1', {
          plaidTransactionId: 'tx-small-exp',
          amount: 120,
          name: 'Coffee Shop',
          date: '2026-06-15',
        }),
      ).resolves.toBeNull();

      await expect(
        service.handleNewTransaction('user-1', {
          plaidTransactionId: 'tx-small-dep',
          amount: -200,
          name: 'Refund',
          date: '2026-06-15',
        }),
      ).resolves.toBeNull();

      expect(insertedNotifications).toHaveLength(0);
    });
  });

  describe('dispatchNotification', () => {
    it('suppresses notifications when category toggle is disabled', async () => {
      const { service, insertedNotifications, pushService } = createService({
        prefs: buildPrefs({ budgetExceeded: false }),
      });

      const result = await service.dispatchNotification('user-1', {
        type: 'budget_exceeded',
        title: 'Budget Exceeded',
        message: 'Over budget',
      });

      expect(result).toBeNull();
      expect(insertedNotifications).toHaveLength(0);
      expect(pushService.sendPushToUser).not.toHaveBeenCalled();
    });

    it('suppresses deposit and expense alerts below configured minimum amount', async () => {
      const { service, insertedNotifications, pushService } = createService({
        prefs: buildPrefs({ depositMinAmount: '1000.00', expenseMinAmount: '750.00' }),
      });

      await expect(
        service.dispatchNotification('user-1', {
          type: 'deposit_alert',
          title: 'Deposit',
          message: 'Small deposit',
          amount: 500,
        }),
      ).resolves.toBeNull();

      await expect(
        service.dispatchNotification('user-1', {
          type: 'expense_alert',
          title: 'Expense',
          message: 'Small expense',
          amount: 749.99,
        }),
      ).resolves.toBeNull();

      expect(insertedNotifications).toHaveLength(0);
      expect(pushService.sendPushToUser).not.toHaveBeenCalled();
    });

    it('respects per-channel toggles for in-app and push delivery', async () => {
      const { service, insertedNotifications, pushService } = createService({
        prefs: buildPrefs({
          inAppEnabled: false,
          pushEnabled: true,
          expenseAlertPush: false,
          emailEnabled: false,
        }),
      });

      const result = await service.dispatchNotification('user-1', {
        type: 'expense_alert',
        title: 'Expense',
        message: 'Big purchase',
        amount: 900,
      });

      expect(result).toBeNull();
      expect(insertedNotifications).toHaveLength(0);
      expect(pushService.sendPushToUser).not.toHaveBeenCalled();
    });

    it('sends push without inserting in-app when only push is enabled', async () => {
      const { service, insertedNotifications, pushService } = createService({
        prefs: buildPrefs({
          inAppEnabled: false,
          emailEnabled: false,
          pushEnabled: true,
          expenseAlertPush: true,
        }),
      });

      const result = await service.dispatchNotification('user-1', {
        type: 'expense_alert',
        title: 'Expense',
        message: 'Big purchase',
        amount: 900,
        metadata: { txId: '1' },
      });

      expect(result).toBeNull();
      expect(insertedNotifications).toHaveLength(0);
      expect(pushService.sendPushToUser).toHaveBeenCalledWith('user-1', {
        title: 'Expense',
        message: 'Big purchase',
        metadata: { txId: '1' },
      });
    });
  });
});
