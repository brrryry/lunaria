import '../backend/node_modules/reflect-metadata/Reflect.js';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { lastValueFrom, of, throwError } from '../backend/node_modules/rxjs/dist/cjs/index.js';
import { PgDialect } from '../packages/db/node_modules/drizzle-orm/pg-core/index.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '../backend/node_modules/@nestjs/common/index.js';
import { IS_PUBLIC_KEY } from '../backend/src/auth/auth.decorators';
import { AuditInterceptor } from '../backend/src/common/audit.interceptor';
import { EncryptionService } from '../backend/src/common/encryption.service';
import { isDevOrTest } from '../backend/src/common/startup-config';
import { BudgetService } from '../backend/src/budget/budget.service';
import { CategoriesService } from '../backend/src/categories/categories.service';
import { NotificationsController } from '../backend/src/notifications/notifications.controller';
import { NotificationsService } from '../backend/src/notifications/notifications.service';
import { PlaidController } from '../backend/src/plaid/plaid.controller';
import { PlaidSyncService } from '../backend/src/plaid/plaid-sync.service';
import { PlaidWebhookService } from '../backend/src/plaid/plaid-webhook.service';

const VALID_KEY = 'x'.repeat(48);

function mockConfig(values: Record<string, string | undefined> = {}) {
  return {
    get: vi.fn((key: string) => values[key]),
  } as any;
}

describe('Phase 4 security hardening and DB batching', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalPlaidEnv = process.env.PLAID_ENV;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    delete process.env.PLAID_ENV;
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalPlaidEnv === undefined) {
      delete process.env.PLAID_ENV;
    } else {
      process.env.PLAID_ENV = originalPlaidEnv;
    }
    vi.restoreAllMocks();
  });

  describe('isDevOrTest fail-closed helper', () => {
    it('returns true only for development and test', () => {
      expect(isDevOrTest('development')).toBe(true);
      expect(isDevOrTest('test')).toBe(true);
      expect(isDevOrTest(undefined)).toBe(false);
      expect(isDevOrTest('')).toBe(false);
      expect(isDevOrTest('staging')).toBe(false);
      expect(isDevOrTest('production')).toBe(false);
      delete process.env.NODE_ENV;
      expect(isDevOrTest()).toBe(false);
    });
  });

  describe('EncryptionService', () => {
    it('throws outside dev/test for missing, short, or default keys', () => {
      for (const env of ['staging', 'production', undefined]) {
        if (env === undefined) {
          delete process.env.NODE_ENV;
        } else {
          process.env.NODE_ENV = env;
        }
        expect(() => new EncryptionService(mockConfig({}))).toThrow();
        expect(
          () => new EncryptionService(mockConfig({ ENCRYPTION_KEY: 'short' })),
        ).toThrow();
        expect(
          () =>
            new EncryptionService(
              mockConfig({ ENCRYPTION_KEY: '0123456789abcdef' + 'a'.repeat(32) }),
            ),
        ).toThrow();
        expect(
          () => new EncryptionService(mockConfig({ ENCRYPTION_KEY: VALID_KEY })),
        ).not.toThrow();
      }
    });

    it('rejects truncated IV or auth tag in decrypt and round-trips valid data', () => {
      const service = new EncryptionService(mockConfig({ ENCRYPTION_KEY: VALID_KEY }));
      const ciphertext = service.encrypt('access-sandbox-secret-token');
      expect(service.decrypt(ciphertext)).toBe('access-sandbox-secret-token');

      const [ivHex, tagHex, encHex] = ciphertext.split(':');
      expect(() => service.decrypt(`${ivHex.slice(0, 10)}:${tagHex}:${encHex}`)).toThrow(
        'Invalid ciphertext format',
      );
      expect(() => service.decrypt(`${ivHex}:${tagHex.slice(0, 16)}:${encHex}`)).toThrow(
        'Invalid ciphertext format',
      );
    });
  });

  describe('PlaidWebhookService and PlaidController webhook hardening', () => {
    function createWebhookService(webhookVerificationKeyGet = vi.fn()) {
      const plaidClient = { client: { webhookVerificationKeyGet } } as any;
      return new PlaidWebhookService(
        plaidClient,
        {} as any,
        {} as any,
        {} as any,
        {} as any,
      );
    }

    function createSignedWebhook(
      privateKey: crypto.KeyObject,
      kid: string,
      rawBody: string,
    ) {
      const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
      return jwt.sign({ request_body_sha256: bodyHash }, privateKey, {
        algorithm: 'ES256',
        header: { alg: 'ES256', kid },
      });
    }

    it('requires verification header when PLAID_ENV=production or NODE_ENV=staging', async () => {
      const service = createWebhookService();

      process.env.NODE_ENV = 'test';
      process.env.PLAID_ENV = 'production';
      await expect(service.verifyWebhookSignature(undefined, '{}')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      delete process.env.PLAID_ENV;
      process.env.NODE_ENV = 'staging';
      await expect(service.verifyWebhookSignature(undefined, '{}')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      process.env.NODE_ENV = 'test';
      await expect(service.verifyWebhookSignature(undefined, '{}')).resolves.toBe(true);
    });

    it('rejects non-ES256 alg and malformed kid before fetching key', async () => {
      const keyGet = vi.fn();
      const service = createWebhookService(keyGet);
      const validKid = '123e4567-e89b-12d3-a456-426614174000';

      const hs256Token = jwt.sign({ request_body_sha256: 'abc' }, 'secret', {
        algorithm: 'HS256',
        header: { alg: 'HS256', kid: validKid },
      });
      await expect(service.verifyWebhookSignature(hs256Token, '{}')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
      const badKidToken = jwt.sign({ request_body_sha256: 'abc' }, privateKey, {
        algorithm: 'ES256',
        header: { alg: 'ES256', kid: '../etc/passwd' },
      });
      await expect(service.verifyWebhookSignature(badKidToken, '{}')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );

      expect(keyGet).not.toHaveBeenCalled();
    });

    it('bounds keyCache at 50 entries by evicting oldest key', async () => {
      const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
        namedCurve: 'prime256v1',
      });
      const jwk = publicKey.export({ format: 'jwk' });
      const keyGet = vi.fn(async () => ({ data: { key: jwk } }));
      const service = createWebhookService(keyGet);
      const rawBody = JSON.stringify({ webhook_type: 'TRANSACTIONS' });

      for (let i = 0; i < 55; i++) {
        const kid = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
        const token = createSignedWebhook(privateKey, kid, rawBody);
        await expect(service.verifyWebhookSignature(token, rawBody)).resolves.toBe(true);
      }

      const cache = (service as any).keyCache as Map<string, unknown>;
      expect(cache.size).toBe(50);
      expect(cache.has('00000000-0000-4000-8000-000000000000')).toBe(false);
      expect(cache.has('00000000-0000-4000-8000-000000000054')).toBe(true);
    });

    it('rejects missing req.rawBody in PlaidController when verification is required', async () => {
      process.env.NODE_ENV = 'production';
      const plaidService = {
        verifyWebhookSignature: vi.fn(),
        handleWebhook: vi.fn(),
      };
      const controller = new PlaidController(plaidService as any);

      await expect(
        controller.handleWebhook({ rawBody: undefined }, 'header', { a: 1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(plaidService.verifyWebhookSignature).not.toHaveBeenCalled();
      expect(plaidService.handleWebhook).not.toHaveBeenCalled();
    });
  });

  describe('AuditInterceptor', () => {
    function createContext(url: string, statusCode = 200) {
      const req = {
        method: 'GET',
        url,
        route: { path: url.split('?')[0] },
        ip: '127.0.0.1',
        headers: { 'user-agent': 'vitest' },
        params: { id: 'secret-param-value' },
        query: { token: 'super-secret-query-value', page: '2' },
        authUser: { id: 'user-1', authMethod: 'jwt' },
      };
      const res = { statusCode };
      return {
        switchToHttp: () => ({
          getRequest: () => req,
          getResponse: () => res,
        }),
      } as any;
    }

    it('audits /auth, /budget, and /ai routes without persisting raw query values', async () => {
      const inserted: any[] = [];
      const db = {
        insert: vi.fn(() => ({
          values: vi.fn(async (row: any) => {
            inserted.push(row);
          }),
        })),
      };
      const interceptor = new AuditInterceptor(db as any);

      for (const path of [
        '/api/auth/session?token=super-secret-query-value',
        '/api/budget/monthly?token=super-secret-query-value',
        '/api/ai/chat?token=super-secret-query-value',
      ]) {
        await lastValueFrom(interceptor.intercept(createContext(path, 200), { handle: () => of('ok') }));
      }

      expect(inserted).toHaveLength(3);
      for (const row of inserted) {
        expect(row.metadata).toEqual({
          statusCode: 200,
          authMethod: 'jwt',
          paramKeys: ['id'],
          queryKeys: ['token', 'page'],
        });
        expect(JSON.stringify(row)).not.toContain('super-secret-query-value');
        expect(JSON.stringify(row)).not.toContain('secret-param-value');
      }
    });

    it('logs errors via catchError and rethrows original error', async () => {
      const inserted: any[] = [];
      const db = {
        insert: vi.fn(() => ({
          values: vi.fn(async (row: any) => {
            inserted.push(row);
          }),
        })),
      };
      const interceptor = new AuditInterceptor(db as any);
      const boom = new ForbiddenException('denied');

      await expect(
        lastValueFrom(
          interceptor.intercept(createContext('/api/categories/123?secret=xyz', 200), {
            handle: () => throwError(() => boom),
          }),
        ),
      ).rejects.toBe(boom);

      expect(inserted).toHaveLength(1);
      expect(inserted[0].metadata).toEqual({
        statusCode: 403,
        authMethod: 'jwt',
        errorName: 'ForbiddenException',
        paramKeys: ['id'],
        queryKeys: ['token', 'page'],
      });
    });
  });

  describe('NotificationsController and NotificationsService', () => {
    it('does not mark getVapidPublicKey as @Public()', () => {
      const isPublic = Reflect.getMetadata(
        IS_PUBLIC_KEY,
        NotificationsController.prototype.getVapidPublicKey,
      );
      expect(isPublic).toBeUndefined();
    });

    it('restricts updatePreferences emailAddress to own email, whitelist, or clearing', async () => {
      const updatedPayloads: any[] = [];
      const prefsRow = { id: 'pref-1', userId: 'user-1', emailAddress: null };
      const userRow = { email: 'Owner@Lunaria.Finance' };

      const db = {
        select: vi.fn((cols?: any) => ({
          from: vi.fn(() => ({
            where: vi.fn(() => ({
              limit: vi.fn(async () => (cols && 'email' in cols ? [userRow] : [prefsRow])),
            })),
          })),
        })),
        update: vi.fn(() => ({
          set: vi.fn((data: any) => {
            updatedPayloads.push(data);
            return {
              where: vi.fn(() => ({
                returning: vi.fn(async () => [{ ...prefsRow, ...data }]),
              })),
            };
          }),
        })),
      };

      const service = new NotificationsService(
        db as any,
        mockConfig({ AUTH_WHITELIST_EMAILS: 'spouse@lunaria.finance' }),
        {} as any,
      );

      await expect(
        service.updatePreferences('user-1', { emailAddress: 'attacker@evil.example' }),
      ).rejects.toBeInstanceOf(BadRequestException);

      await service.updatePreferences('user-1', { emailAddress: 'owner@lunaria.finance' });
      await service.updatePreferences('user-1', { emailAddress: 'SPOUSE@lunaria.finance' });
      await service.updatePreferences('user-1', { emailAddress: '' });
      await service.updatePreferences('user-1', { emailAddress: null });

      expect(updatedPayloads.map((p) => p.emailAddress)).toEqual([
        'owner@lunaria.finance',
        'SPOUSE@lunaria.finance',
        '',
        null,
      ]);
    });
  });

  describe('CategoriesService cross-tenant isolation', () => {
    it('returns 404 NotFoundException for another user category and scopes mutations by userId', async () => {
      const foreignCategory = {
        id: 'cat-foreign',
        userId: 'other-user',
        name: 'Private',
        group: 'Custom',
        color: '#000',
        icon: 'tag',
        isSystem: false,
      };
      const ownCategory = { ...foreignCategory, id: 'cat-own', userId: 'user-1' };

      const deleteWhereCalls: any[] = [];
      const updateWhereCalls: any[] = [];

      const db = {
        select: vi.fn(() => ({
          from: vi.fn(() => ({
            where: vi.fn(() => ({
              limit: vi.fn(async () => [foreignCategory]),
            })),
          })),
        })),
        delete: vi.fn(() => ({
          where: vi.fn(async (clause: any) => {
            deleteWhereCalls.push(clause);
          }),
        })),
        update: vi.fn(() => ({
          set: vi.fn(() => ({
            where: vi.fn((clause: any) => {
              updateWhereCalls.push(clause);
              return { returning: vi.fn(async () => []) };
            }),
          })),
        })),
      };

      const service = new CategoriesService(db as any);

      await expect(service.deleteCategory('user-1', 'cat-foreign')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      await expect(
        service.updateCategory('user-1', 'cat-foreign', { name: 'Hijacked' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(deleteWhereCalls).toHaveLength(0);
      expect(updateWhereCalls).toHaveLength(0);

      db.select = vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(async () => [ownCategory]),
          })),
        })),
      }));

      await service.deleteCategory('user-1', 'cat-own');
      await service.updateCategory('user-1', 'cat-own', { name: 'Private' });
      const dialect = new PgDialect();
      expect(deleteWhereCalls.length).toBeGreaterThanOrEqual(1);
      expect(updateWhereCalls.length).toBeGreaterThanOrEqual(1);
      expect(dialect.sqlToQuery(deleteWhereCalls[0]).sql).toContain('"user_id"');
      expect(dialect.sqlToQuery(deleteWhereCalls[0]).params).toEqual(['cat-own', 'user-1']);
      expect(dialect.sqlToQuery(updateWhereCalls[updateWhereCalls.length - 1]).sql).toContain('"user_id"');
      expect(dialect.sqlToQuery(updateWhereCalls[updateWhereCalls.length - 1]).params).toEqual(['cat-own', 'user-1']);
    });
  });

  describe('BudgetService.propagateToFutureMonths batching', () => {
    it('inserts all future rows in batched upsert call(s)', async () => {
      const insertBatches: any[] = [];
      const db = {
        select: vi.fn(() => ({
          from: vi.fn(() => ({
            where: vi.fn(async () => []),
          })),
        })),
        insert: vi.fn(() => ({
          values: vi.fn((vals: any) => {
            insertBatches.push(vals);
            return {
              onConflictDoUpdate: vi.fn(async () => undefined),
            };
          }),
        })),
      };

      const service = new BudgetService({} as any, db as any);
      await (service as any).propagateToFutureMonths('user-1', '2026-01', [
        { category: 'Groceries', type: 'expense', budgetedAmount: 600 },
        { category: 'Dining', type: 'expense', budgetedAmount: 250 },
        { category: 'Salary', type: 'income', budgetedAmount: 5000 },
      ]);

      expect(insertBatches).toHaveLength(1);
      expect(Array.isArray(insertBatches[0])).toBe(true);
      expect(insertBatches[0]).toHaveLength(72);
    });
  });

  describe('PlaidSyncService.syncInvestmentHoldings batching', () => {
    it('deletes and inserts holdings in bulk inside a transaction', async () => {
      const txDeleteCalls: any[] = [];
      const txInsertBatches: any[] = [];
      const tx = {
        delete: vi.fn(() => ({
          where: vi.fn(async (clause: any) => {
            txDeleteCalls.push(clause);
          }),
        })),
        insert: vi.fn(() => ({
          values: vi.fn((vals: any) => {
            txInsertBatches.push(vals);
            return {
              onConflictDoUpdate: vi.fn(async () => undefined),
            };
          }),
        })),
      };

      const db = {
        select: vi.fn(() => ({
          from: vi.fn(() => ({
            where: vi.fn(async () => [
              { id: 'acc-db-1', plaidAccountId: 'plaid-acc-1', plaidItemId: 'item-1' },
              { id: 'acc-db-2', plaidAccountId: 'plaid-acc-2', plaidItemId: 'item-1' },
            ]),
          })),
        })),
        transaction: vi.fn(async (fn: any) => fn(tx)),
      };

      const plaidClient = {
        client: {
          investmentsHoldingsGet: vi.fn(async () => ({
            data: {
              securities: [
                { security_id: 'sec-1', ticker_symbol: 'VTI', name: 'Vanguard Total Stock' },
                { security_id: 'sec-2', ticker_symbol: 'BND', name: 'Vanguard Total Bond' },
              ],
              holdings: [
                {
                  account_id: 'plaid-acc-1',
                  security_id: 'sec-1',
                  quantity: 10,
                  cost_basis: 2000,
                  institution_price: 250,
                  institution_value: 2500,
                  iso_currency_code: 'USD',
                },
                {
                  account_id: 'plaid-acc-2',
                  security_id: 'sec-2',
                  quantity: 5,
                  cost_basis: 350,
                  institution_price: 75,
                  institution_value: 375,
                  iso_currency_code: 'USD',
                },
              ],
            },
          })),
        },
      };

      const service = new PlaidSyncService(
        plaidClient as any,
        {} as any,
        {} as any,
        {} as any,
        db as any,
      );

      await service.syncInvestmentHoldings('item-1', 'token', 'user-1');

      expect(db.transaction).toHaveBeenCalledTimes(1);
      expect(txDeleteCalls).toHaveLength(1);
      expect(txInsertBatches).toHaveLength(1);
      expect(txInsertBatches[0]).toHaveLength(2);
    });
  });
});
