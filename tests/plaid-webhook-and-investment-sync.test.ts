import { describe, it, expect, vi, afterEach } from 'vitest';
import { PlaidApi } from 'plaid';
import { PlaidService } from '../backend/src/plaid/plaid.service';
import { PlaidClientService } from '../backend/src/plaid/plaid-client.service';
import { PlaidLinkService } from '../backend/src/plaid/plaid-link.service';
import { PlaidSyncService } from '../backend/src/plaid/plaid-sync.service';
import { PlaidWebhookService } from '../backend/src/plaid/plaid-webhook.service';
import { PlaidRecurringService } from '../backend/src/plaid/plaid-recurring.service';

const TEST_USER_ID = '11111111-1111-1111-1111-111111111111';

function createService(configValues: Record<string, string | undefined> = {}) {
  const config = {
    get: vi.fn((key: string) => {
      if (key in configValues) return configValues[key];
      if (key === 'PLAID_CLIENT_ID') return 'test-client-id';
      if (key === 'PLAID_SECRET') return 'test-secret';
      if (key === 'PLAID_ENV') return 'sandbox';
      return undefined;
    }),
  };

  const encryption = {
    decrypt: vi.fn((enc: string) => `decrypted:${enc}`),
    encrypt: vi.fn((plain: string) => `encrypted:${plain}`),
  };

  const authService = {
    getUser: vi.fn(async (id: string) => ({ id })),
  };

  const stocksService = {
    recordDailySnapshot: vi.fn(),
    backfillHistoricalSnapshots: vi.fn(),
    reconstructHistoricalSnapshots: vi.fn(),
  };

  const notificationsService = {
    evaluateLiveAlerts: vi.fn(),
    handleNewTransaction: vi.fn(),
    checkBudgetExceededAlerts: vi.fn(),
  };

  const mockItem = {
    id: '22222222-2222-2222-2222-222222222222',
    userId: TEST_USER_ID,
    itemId: 'plaid-item-123',
    accessTokenEncrypted: 'enc-access-token',
    institutionId: 'ins_109508',
    institutionName: 'First Platypus Bank',
    status: 'active',
  };

  const db = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => [mockItem]),
      })),
    })),
  };

  const plaidClient = new PlaidClientService(config as any);
  const syncService = new PlaidSyncService(
    plaidClient,
    encryption as any,
    stocksService as any,
    notificationsService as any,
    db as any,
  );
  const linkService = new PlaidLinkService(
    config as any,
    plaidClient,
    encryption as any,
    authService as any,
    syncService,
    db as any,
  );
  const webhookService = new PlaidWebhookService(
    plaidClient,
    encryption as any,
    notificationsService as any,
    syncService,
    db as any,
  );
  const recurringService = new PlaidRecurringService(
    plaidClient,
    encryption as any,
    db as any,
  );

  const service = new PlaidService(
    linkService,
    syncService,
    webhookService,
    recurringService,
  );

  return { service, mockItem };
}

describe('PlaidService webhook registration and investment sync window', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('createLinkToken', () => {
    it('passes trimmed webhook URL when PLAID_WEBHOOK_URL is a valid https URL', async () => {
      const linkTokenSpy = vi
        .spyOn(PlaidApi.prototype, 'linkTokenCreate')
        .mockResolvedValue({ data: { link_token: 'link-sandbox-abc' } } as any);

      const { service } = createService({
        PLAID_WEBHOOK_URL: '  https://api.lunaria.money/api/plaid/webhook  ',
      });

      const result = await service.createLinkToken(TEST_USER_ID);

      expect(result.linkToken).toBe('link-sandbox-abc');
      expect(linkTokenSpy).toHaveBeenCalledTimes(1);
      const payload = linkTokenSpy.mock.calls[0][0] as any;
      expect(payload.webhook).toBe('https://api.lunaria.money/api/plaid/webhook');
    });

    it('passes webhook URL when PLAID_WEBHOOK_URL is a valid http URL', async () => {
      const linkTokenSpy = vi
        .spyOn(PlaidApi.prototype, 'linkTokenCreate')
        .mockResolvedValue({ data: { link_token: 'link-sandbox-http' } } as any);

      const { service } = createService({
        PLAID_WEBHOOK_URL: 'http://localhost:3001/api/plaid/webhook',
      });

      await service.createLinkToken(TEST_USER_ID);

      const payload = linkTokenSpy.mock.calls[0][0] as any;
      expect(payload.webhook).toBe('http://localhost:3001/api/plaid/webhook');
    });

    it.each([
      ['unset', undefined],
      ['empty string', ''],
      ['whitespace only', '   '],
      ['malformed URL', 'not-a-valid-url'],
      ['non-http protocol', 'ftp://example.com/webhook'],
    ])('omits webhook when PLAID_WEBHOOK_URL is %s', async (_label, webhookValue) => {
      const linkTokenSpy = vi
        .spyOn(PlaidApi.prototype, 'linkTokenCreate')
        .mockResolvedValue({ data: { link_token: 'link-sandbox-no-hook' } } as any);

      const { service } = createService({
        PLAID_WEBHOOK_URL: webhookValue,
      });

      await service.createLinkToken(TEST_USER_ID);

      expect(linkTokenSpy).toHaveBeenCalledTimes(1);
      const payload = linkTokenSpy.mock.calls[0][0] as any;
      expect('webhook' in payload).toBe(false);
    });
  });

  describe('createUpdateLinkToken', () => {
    it('passes trimmed webhook URL when PLAID_WEBHOOK_URL is configured', async () => {
      const linkTokenSpy = vi
        .spyOn(PlaidApi.prototype, 'linkTokenCreate')
        .mockResolvedValue({ data: { link_token: 'link-sandbox-update' } } as any);

      const { service, mockItem } = createService({
        PLAID_WEBHOOK_URL: '  https://api.lunaria.money/api/plaid/webhook  ',
      });

      const result = await service.createUpdateLinkToken(TEST_USER_ID, mockItem.id);

      expect(result.linkToken).toBe('link-sandbox-update');
      expect(linkTokenSpy).toHaveBeenCalledTimes(1);
      const payload = linkTokenSpy.mock.calls[0][0] as any;
      expect(payload.webhook).toBe('https://api.lunaria.money/api/plaid/webhook');
      expect(payload.access_token).toBe('decrypted:enc-access-token');
      expect(payload.products).toBeUndefined();
    });

    it('omits webhook when PLAID_WEBHOOK_URL is unset or empty', async () => {
      const linkTokenSpy = vi
        .spyOn(PlaidApi.prototype, 'linkTokenCreate')
        .mockResolvedValue({ data: { link_token: 'link-sandbox-update-no-hook' } } as any);

      const { service, mockItem } = createService({
        PLAID_WEBHOOK_URL: '   ',
      });

      await service.createUpdateLinkToken(TEST_USER_ID, mockItem.id);

      expect(linkTokenSpy).toHaveBeenCalledTimes(1);
      const payload = linkTokenSpy.mock.calls[0][0] as any;
      expect('webhook' in payload).toBe(false);
    });
  });

  describe('syncInvestmentTransactions', () => {
    it('requests a rolling 730-day start_date relative to current date rather than hardcoded 2024-01-01', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-15T12:00:00.000Z'));

      const invTxSpy = vi
        .spyOn(PlaidApi.prototype, 'investmentsTransactionsGet')
        .mockResolvedValue({
          data: {
            investment_transactions: [],
            total_investment_transactions: 0,
          },
        } as any);

      const { service, mockItem } = createService();

      await service.syncInvestmentTransactions(
        mockItem.id,
        'access-sandbox-token',
        TEST_USER_ID,
      );

      expect(invTxSpy).toHaveBeenCalledTimes(1);
      const request = invTxSpy.mock.calls[0][0];
      expect(request.end_date).toBe('2026-08-15');
      expect(request.start_date).toBe('2024-08-15');
      expect(request.start_date).not.toBe('2024-01-01');
    });

    it('advances the rolling 730-day window as the current date advances', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2027-06-10T18:30:00.000Z'));

      const invTxSpy = vi
        .spyOn(PlaidApi.prototype, 'investmentsTransactionsGet')
        .mockResolvedValue({
          data: {
            investment_transactions: [],
            total_investment_transactions: 0,
          },
        } as any);

      const { service, mockItem } = createService();

      await service.syncInvestmentTransactions(
        mockItem.id,
        'access-sandbox-token',
        TEST_USER_ID,
      );

      expect(invTxSpy).toHaveBeenCalledTimes(1);
      const request = invTxSpy.mock.calls[0][0];
      expect(request.end_date).toBe('2027-06-10');
      expect(request.start_date).toBe('2025-06-10');
    });
  });
});
