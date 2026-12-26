import { describe, it, expect, beforeAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const backendDir = path.join(repoRoot, 'backend');
const backendDist = path.join(backendDir, 'dist');
const requireFromBackend = createRequire(path.join(backendDir, 'package.json'));

let ValidationPipe: any;
let ParseUUIDPipe: any;
let ROUTE_ARGS_METADATA: string;
let pipe: any;

let BudgetController: any;
let CategoriesController: any;
let TransactionsController: any;
let PlaidController: any;
let NotificationsController: any;
let WidgetsController: any;
let AgentController: any;
let StocksController: any;

function getBodyMetatype(controllerClass: any, methodName: string): any {
  const paramTypes: any[] =
    Reflect.getMetadata('design:paramtypes', controllerClass.prototype, methodName) || [];
  const routeArgs: Record<string, any> =
    Reflect.getMetadata(ROUTE_ARGS_METADATA, controllerClass, methodName) || {};

  const bodyEntry = Object.entries(routeArgs).find(([key]) => key.startsWith('3:'));
  expect(bodyEntry, `No @Body() metadata on ${controllerClass.name}.${methodName}`).toBeDefined();
  const [, meta] = bodyEntry!;
  return paramTypes[meta.index];
}

function getParamPipes(controllerClass: any, methodName: string, paramData: string): any[] {
  const routeArgs: Record<string, any> =
    Reflect.getMetadata(ROUTE_ARGS_METADATA, controllerClass, methodName) || {};

  const entry = Object.entries(routeArgs).find(
    ([key, meta]) => key.startsWith('5:') && meta.data === paramData,
  );
  expect(
    entry,
    `No @Param('${paramData}') metadata on ${controllerClass.name}.${methodName}`,
  ).toBeDefined();
  return entry![1].pipes || [];
}

function hasParseUUIDPipe(controllerClass: any, methodName: string, paramData: string): boolean {
  const pipes = getParamPipes(controllerClass, methodName, paramData);
  return pipes.some((p) => p === ParseUUIDPipe || p instanceof ParseUUIDPipe);
}

beforeAll(() => {
  requireFromBackend('reflect-metadata');
  const nestCommon = requireFromBackend('@nestjs/common');
  const nestConstants = requireFromBackend('@nestjs/common/constants');

  ValidationPipe = nestCommon.ValidationPipe;
  ParseUUIDPipe = nestCommon.ParseUUIDPipe;
  ROUTE_ARGS_METADATA = nestConstants.ROUTE_ARGS_METADATA;
  pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });

  const tscPath = requireFromBackend.resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [tscPath, '-p', path.join(backendDir, 'tsconfig.json')], {
    cwd: backendDir,
    stdio: 'pipe',
  });

  BudgetController = requireFromBackend(
    path.join(backendDist, 'budget/budget.controller.js'),
  ).BudgetController;
  CategoriesController = requireFromBackend(
    path.join(backendDist, 'categories/categories.controller.js'),
  ).CategoriesController;
  TransactionsController = requireFromBackend(
    path.join(backendDist, 'transactions/transactions.controller.js'),
  ).TransactionsController;
  PlaidController = requireFromBackend(
    path.join(backendDist, 'plaid/plaid.controller.js'),
  ).PlaidController;
  NotificationsController = requireFromBackend(
    path.join(backendDist, 'notifications/notifications.controller.js'),
  ).NotificationsController;
  WidgetsController = requireFromBackend(
    path.join(backendDist, 'widgets/widgets.controller.js'),
  ).WidgetsController;
  AgentController = requireFromBackend(
    path.join(backendDist, 'ai/agent.controller.js'),
  ).AgentController;
  StocksController = requireFromBackend(
    path.join(backendDist, 'stocks/stocks.controller.js'),
  ).StocksController;
}, 30000);

describe('Controller @Body() DTO metadata', () => {
  it('emits concrete DTO class constructors for all validated endpoints', () => {
    const cases: Array<[any, string]> = [
      [BudgetController, 'updateBudget'],
      [BudgetController, 'copyPreviousMonth'],
      [CategoriesController, 'createCategory'],
      [CategoriesController, 'updateCategory'],
      [TransactionsController, 'updateAccount'],
      [TransactionsController, 'updateCategory'],
      [PlaidController, 'exchangePublicToken'],
      [PlaidController, 'dismissRecurring'],
      [PlaidController, 'restoreRecurring'],
      [PlaidController, 'createManualRecurring'],
      [NotificationsController, 'subscribePush'],
      [NotificationsController, 'unsubscribePush'],
      [NotificationsController, 'updatePreferences'],
      [WidgetsController, 'saveLayout'],
      [AgentController, 'categorize'],
      [AgentController, 'setBudget'],
    ];

    const nonDtoConstructors = [Object, Array, String, Number, Boolean, undefined];
    for (const [ctrl, method] of cases) {
      const metatype = getBodyMetatype(ctrl, method);
      expect(metatype, `${ctrl.name}.${method} metatype`).toBeTypeOf('function');
      expect(
        nonDtoConstructors.includes(metatype),
        `${ctrl.name}.${method} should emit a concrete class constructor`,
      ).toBe(false);
    }
  });
});

describe('ValidationPipe enforcement', () => {
  it('validates BudgetController.updateBudget body', async () => {
    const metatype = getBodyMetatype(BudgetController, 'updateBudget');

    await expect(
      pipe.transform(
        {
          month: '2026-12',
          adjustFuture: true,
          entries: [
            { category: 'Groceries', subCategory: null, type: 'expense', budgetedAmount: 500 },
          ],
        },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform(
        { month: 'bad', entries: [] },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        {
          month: '2026-12',
          entries: [{ category: 'Groceries', type: 'expense', budgetedAmount: -10 }],
        },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    const tooManyEntries = Array.from({ length: 201 }, (_, i) => ({
      category: `Cat ${i}`,
      type: 'expense',
      budgetedAmount: 10,
    }));
    await expect(
      pipe.transform(
        { month: '2026-12', entries: tooManyEntries },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { month: '2026-12', entries: [], extraField: 'nope' },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();
  });

  it('validates BudgetController.copyPreviousMonth body', async () => {
    const metatype = getBodyMetatype(BudgetController, 'copyPreviousMonth');
    await expect(
      pipe.transform({ month: '2026-12' }, { type: 'body', metatype }),
    ).resolves.toBeDefined();
    await expect(
      pipe.transform({ month: '2026-1' }, { type: 'body', metatype }),
    ).rejects.toThrow();
  });

  it('validates PlaidController.exchangePublicToken body', async () => {
    const metatype = getBodyMetatype(PlaidController, 'exchangePublicToken');

    await expect(
      pipe.transform(
        {
          publicToken: 'public-sandbox-123',
          userId: '11111111-1111-4111-8111-111111111111',
          metadata: {
            institutionId: 'ins_109508',
            institutionName: 'Chase',
            accounts: [{ id: 'acc_1', name: 'Checking', mask: '0000', type: 'depository' }],
          },
        },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform(
        { metadata: { institutionId: 'ins_1' } },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { publicToken: 'public-sandbox-123', metadata: { institutionName: 'Bank' } },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { publicToken: 'public-sandbox-123' },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        {
          publicToken: 'public-sandbox-123',
          userId: '11111111-1111-4111-8111-111111111111',
          metadata: {
            institutionId: 'ins_109508',
            institutionName: 'Chase',
            accounts: [{ id: 'acc_1', name: 'Checking', mask: '0000', type: 'depository' }],
          },
          isAdmin: true,
        },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();
  });

  it('passes authenticated userId instead of spoofed body userId in PlaidController.exchangePublicToken', async () => {
    const authenticatedUserId = '22222222-2222-4222-8222-222222222222';
    const spoofedUserId = '99999999-9999-4999-8999-999999999999';
    const exchangePublicToken = vi.fn().mockResolvedValue({ itemId: 'item_1' });
    const ctrl = new PlaidController({ exchangePublicToken });
    const payload = {
      publicToken: 'public-sandbox-123',
      userId: spoofedUserId,
      metadata: {
        institutionId: 'ins_109508',
        institutionName: 'Chase',
        accounts: [{ id: 'acc_1', name: 'Checking', mask: '0000', type: 'depository' }],
      },
    };

    const routeArgs: Record<string, any> =
      Reflect.getMetadata(ROUTE_ARGS_METADATA, PlaidController, 'exchangePublicToken') || {};
    const entries = Object.entries(routeArgs);
    const bodyEntry = entries.find(([key]) => key.startsWith('3:'));
    const authEntry = entries.find(([key]) => !key.startsWith('3:'));
    const args: any[] = [];
    if (bodyEntry) {
      args[bodyEntry[1].index] = payload;
    }
    if (authEntry) {
      args[authEntry[1].index] = authenticatedUserId;
    }

    await ctrl.exchangePublicToken(...args);

    expect(exchangePublicToken).toHaveBeenCalledTimes(1);
    const serializedArgs = JSON.stringify(exchangePublicToken.mock.calls[0]);
    expect(serializedArgs).toContain(authenticatedUserId);
    expect(serializedArgs).not.toContain(spoofedUserId);
  });

  it('validates PlaidController.dismissRecurring body', async () => {
    const metatype = getBodyMetatype(PlaidController, 'dismissRecurring');

    await expect(
      pipe.transform({ streamId: 'stream_123' }, { type: 'body', metatype }),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform({}, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ streamId: '' }, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ streamId: 12345 }, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ streamId: 'stream_123', extraField: true }, { type: 'body', metatype }),
    ).rejects.toThrow();
  });

  it('validates PlaidController.restoreRecurring body', async () => {
    const metatype = getBodyMetatype(PlaidController, 'restoreRecurring');

    await expect(
      pipe.transform({ streamId: 'stream_123' }, { type: 'body', metatype }),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform({}, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ streamId: '' }, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ streamId: 12345 }, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ streamId: 'stream_123', extraField: true }, { type: 'body', metatype }),
    ).rejects.toThrow();
  });

  it('validates NotificationsController.subscribePush body', async () => {
    const metatype = getBodyMetatype(NotificationsController, 'subscribePush');

    await expect(
      pipe.transform(
        {
          platform: 'web',
          token: 'https://fcm.googleapis.com/fcm/send/abc123',
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          userAgent: 'Mozilla/5.0',
        },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform(
        {
          platform: 'web',
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        {
          platform: 'desktop',
          token: 'https://fcm.googleapis.com/fcm/send/abc123',
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
        },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        {
          platform: 'web',
          token: 'https://fcm.googleapis.com/fcm/send/abc123',
          endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
          keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
          extraField: true,
        },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();
  });

  it('validates NotificationsController.unsubscribePush body', async () => {
    const metatype = getBodyMetatype(NotificationsController, 'unsubscribePush');

    await expect(
      pipe.transform(
        { token: 'https://fcm.googleapis.com/fcm/send/abc123' },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform(
        { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123' },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { token: 'https://fcm.googleapis.com/fcm/send/abc123', extraField: true },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform({}, { type: 'body', metatype }),
    ).rejects.toThrow();
  });

  it('validates NotificationsController.updatePreferences body', async () => {
    const metatype = getBodyMetatype(NotificationsController, 'updatePreferences');

    await expect(
      pipe.transform(
        {
          emailEnabled: false,
          pushEnabled: true,
          emailAddress: '',
          depositMinAmount: '500.00',
          expenseMinAmount: 250,
        },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform(
        { emailAddress: 'alice@example.com' },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform(
        { emailAddress: 'not-an-email' },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { depositMinAmount: -5 },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { expenseMinAmount: '-10' },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { depositMinAmount: 'abc' },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { emailEnabled: 'yes' },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();
  });

  it('validates TransactionsController.updateAccount body', async () => {
    const metatype = getBodyMetatype(TransactionsController, 'updateAccount');

    await expect(
      pipe.transform({ isHidden: true }, { type: 'body', metatype }),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform({ creditLimit: 5000 }, { type: 'body', metatype }),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform({ creditLimit: null }, { type: 'body', metatype }),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform({ isHidden: 'yes' }, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ creditLimit: -100 }, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ creditLimit: 'abc' }, { type: 'body', metatype }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ isHidden: true, extraField: 'nope' }, { type: 'body', metatype }),
    ).rejects.toThrow();
  });

  it('validates TransactionsController.updateCategory body', async () => {
    const metatype = getBodyMetatype(TransactionsController, 'updateCategory');

    await expect(
      pipe.transform(
        { category: 'Groceries', subCategory: null, applyToAllMerchant: true },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform({ category: '' }, { type: 'body', metatype }),
    ).rejects.toThrow();
  });

  it('validates CategoriesController.createCategory and updateCategory bodies', async () => {
    const createMeta = getBodyMetatype(CategoriesController, 'createCategory');
    const updateMeta = getBodyMetatype(CategoriesController, 'updateCategory');

    await expect(
      pipe.transform(
        { name: 'Pets', group: 'Discretionary', color: '#10b981' },
        { type: 'body', metatype: createMeta },
      ),
    ).resolves.toBeDefined();
    await expect(
      pipe.transform({ name: '' }, { type: 'body', metatype: createMeta }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ color: '#6366f1' }, { type: 'body', metatype: updateMeta }),
    ).resolves.toBeDefined();
    await expect(
      pipe.transform({ name: '' }, { type: 'body', metatype: updateMeta }),
    ).rejects.toThrow();
  });

  it('validates WidgetsController.saveLayout body', async () => {
    const metatype = getBodyMetatype(WidgetsController, 'saveLayout');

    await expect(
      pipe.transform(
        {
          widgets: [
            {
              id: 'net_worth',
              type: 'net_worth',
              title: 'Net Worth Overview',
              size: 'full',
              order: 0,
              visible: true,
            },
          ],
        },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform(
        {
          widgets: [
            {
              id: 'bad',
              type: 'unknown_widget',
              title: 'Bad',
              size: 'md',
              order: 0,
              visible: true,
            },
          ],
        },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();
  });

  it('validates AgentController.categorize and setBudget bodies', async () => {
    const catMeta = getBodyMetatype(AgentController, 'categorize');
    const budgetMeta = getBodyMetatype(AgentController, 'setBudget');

    await expect(
      pipe.transform(
        {
          transactionId: '11111111-1111-4111-8111-111111111111',
          category: 'Food & Dining',
          applyToMerchant: false,
        },
        { type: 'body', metatype: catMeta },
      ),
    ).resolves.toBeDefined();
    await expect(
      pipe.transform(
        { transactionId: 'not-a-uuid', category: 'Food & Dining' },
        { type: 'body', metatype: catMeta },
      ),
    ).rejects.toThrow();

    await expect(
      pipe.transform(
        { month: '2026-12', category: 'Groceries', amount: 400, type: 'expense' },
        { type: 'body', metatype: budgetMeta },
      ),
    ).resolves.toBeDefined();
    await expect(
      pipe.transform(
        { month: 'invalid', category: 'Groceries', amount: 400 },
        { type: 'body', metatype: budgetMeta },
      ),
    ).rejects.toThrow();
  });

  it('validates PlaidController.createManualRecurring body', async () => {
    const metatype = getBodyMetatype(PlaidController, 'createManualRecurring');

    await expect(
      pipe.transform(
        {
          flowType: 'outflow',
          merchantName: 'Gym',
          frequency: 'MONTHLY',
          amount: 45,
        },
        { type: 'body', metatype },
      ),
    ).resolves.toBeDefined();

    await expect(
      pipe.transform(
        {
          flowType: 'outflow',
          merchantName: 'Gym',
          frequency: 'MONTHLY',
          amount: 0,
        },
        { type: 'body', metatype },
      ),
    ).rejects.toThrow();
  });
});

describe('ParseUUIDPipe placement', () => {
  it('enforces ParseUUIDPipe strictly on Postgres UUID params and skips non-UUID string params', () => {
    expect(hasParseUUIDPipe(CategoriesController, 'updateCategory', 'id')).toBe(true);
    expect(hasParseUUIDPipe(CategoriesController, 'deleteCategory', 'id')).toBe(true);
    expect(hasParseUUIDPipe(CategoriesController, 'restoreSingleCategory', 'id')).toBe(true);
    expect(hasParseUUIDPipe(CategoriesController, 'deleteCategoryRule', 'ruleId')).toBe(true);

    expect(hasParseUUIDPipe(TransactionsController, 'updateAccount', 'id')).toBe(true);
    expect(hasParseUUIDPipe(TransactionsController, 'deleteAccount', 'id')).toBe(true);
    expect(hasParseUUIDPipe(TransactionsController, 'updateCategory', 'id')).toBe(true);

    expect(hasParseUUIDPipe(PlaidController, 'removeItem', 'id')).toBe(true);
    expect(hasParseUUIDPipe(PlaidController, 'createUpdateLinkToken', 'itemId')).toBe(false);
    expect(hasParseUUIDPipe(PlaidController, 'updateModeSuccess', 'itemId')).toBe(false);
    expect(hasParseUUIDPipe(PlaidController, 'deleteManualRecurring', 'id')).toBe(false);

    expect(hasParseUUIDPipe(NotificationsController, 'markAsRead', 'id')).toBe(true);
    expect(hasParseUUIDPipe(NotificationsController, 'dismissNotification', 'id')).toBe(true);
  });
});

describe('Pagination query clamping', () => {
  it('clamps TransactionsController.getTransactions limit (1..2000) and offset (>= 0)', async () => {
    const getTransactions = vi.fn().mockResolvedValue({ items: [], total: 0 });
    const ctrl = new TransactionsController({ getTransactions });

    await ctrl.getTransactions('u1', undefined, undefined, undefined, undefined, undefined, '99999', '-10');
    expect(getTransactions).toHaveBeenLastCalledWith('u1', expect.objectContaining({ limit: 2000, offset: 0 }));

    await ctrl.getTransactions('u1', undefined, undefined, undefined, undefined, undefined, '0', '-1');
    expect(getTransactions).toHaveBeenLastCalledWith('u1', expect.objectContaining({ limit: 1, offset: 0 }));

    await ctrl.getTransactions('u1', undefined, undefined, undefined, undefined, undefined, '-5', 'abc');
    expect(getTransactions).toHaveBeenLastCalledWith('u1', expect.objectContaining({ limit: 1, offset: 0 }));

    await ctrl.getTransactions('u1', undefined, undefined, undefined, undefined, undefined, 'abc', '25');
    expect(getTransactions).toHaveBeenLastCalledWith('u1', expect.objectContaining({ limit: 50, offset: 25 }));
  });

  it('clamps StocksController.getActivity limit (1..500) and offset (>= 0)', async () => {
    const getInvestmentTransactions = vi.fn().mockResolvedValue([]);
    const ctrl = new StocksController({ getInvestmentTransactions });

    await ctrl.getActivity('u1', '99999', '-10');
    expect(getInvestmentTransactions).toHaveBeenLastCalledWith('u1', 500, 0);

    await ctrl.getActivity('u1', '0', '-1');
    expect(getInvestmentTransactions).toHaveBeenLastCalledWith('u1', 1, 0);

    await ctrl.getActivity('u1', '-5', 'abc');
    expect(getInvestmentTransactions).toHaveBeenLastCalledWith('u1', 1, 0);

    await ctrl.getActivity('u1', 'abc', '10');
    expect(getInvestmentTransactions).toHaveBeenLastCalledWith('u1', 50, 10);
  });
});
