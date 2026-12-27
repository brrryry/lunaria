import { describe, it, expect, vi, afterEach } from 'vitest';
import { lastValueFrom, of } from '../backend/node_modules/rxjs/dist/cjs/index.js';
import { AuditInterceptor } from '../backend/src/common/audit.interceptor';

function createContext(req: Record<string, any>, statusCode = 200) {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
      getResponse: () => ({ statusCode }),
    }),
  } as any;
}

function createNext(payload: any = { ok: true }) {
  return {
    handle: () => of(payload),
  } as any;
}

function createDb(shouldFail = false) {
  const inserted: any[] = [];
  const values = vi.fn(async (row: any) => {
    if (shouldFail) {
      throw new Error('DB write failed');
    }
    inserted.push(row);
    return [row];
  });
  const insert = vi.fn(() => ({ values }));
  return { db: { insert } as any, insert, values, inserted };
}

async function flushAsync() {
  await new Promise((resolve) => setImmediate(resolve));
}

describe('AuditInterceptor', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('skips /health requests without logging', async () => {
    const { db, insert } = createDb();
    const interceptor = new AuditInterceptor(db);
    const result = await lastValueFrom(
      interceptor.intercept(
        createContext({ method: 'GET', url: '/api/health' }),
        createNext({ status: 'ok' }),
      ),
    );
    await flushAsync();

    expect(result).toEqual({ status: 'ok' });
    expect(insert).not.toHaveBeenCalled();
  });

  it('does not log unrelated routes', async () => {
    const { db, insert } = createDb();
    const interceptor = new AuditInterceptor(db);
    const result = await lastValueFrom(
      interceptor.intercept(
        createContext({ method: 'GET', url: '/api/widgets' }),
        createNext({ items: [] }),
      ),
    );
    await flushAsync();

    expect(result).toEqual({ items: [] });
    expect(insert).not.toHaveBeenCalled();
  });

  it.each(['/api/transactions', '/api/plaid/sync', '/api/accounts'])(
    'logs %s with verified authUser actorId and authMethod',
    async (url) => {
      const { db, inserted } = createDb();
      const interceptor = new AuditInterceptor(db);
      const req = {
        method: 'POST',
        url,
        route: { path: url },
        authUser: { id: 'user-123', authMethod: 'jwt' },
        ip: '127.0.0.1',
        headers: { 'user-agent': 'vitest-agent' },
        query: { limit: '10' },
        params: { id: 'abc' },
      };

      const result = await lastValueFrom(
        interceptor.intercept(createContext(req), createNext({ ok: true })),
      );
      await flushAsync();

      expect(result).toEqual({ ok: true });
      expect(inserted).toHaveLength(1);
      expect(inserted[0]).toEqual({
        actorId: 'user-123',
        action: `POST ${url}`,
        ipAddress: '127.0.0.1',
        userAgent: 'vitest-agent',
        metadata: {
          statusCode: 200,
          authMethod: 'jwt',
          paramKeys: ['id'],
          queryKeys: ['limit'],
        },
      });
    },
  );

  it('leaves actorId and authMethod null when unauthenticated', async () => {
    const { db, inserted } = createDb();
    const interceptor = new AuditInterceptor(db);
    const req = {
      method: 'GET',
      url: '/api/accounts',
      socket: { remoteAddress: '10.0.0.2' },
      headers: {},
      query: {},
      params: {},
    };

    await lastValueFrom(
      interceptor.intercept(createContext(req), createNext([])),
    );
    await flushAsync();

    expect(inserted).toHaveLength(1);
    expect(inserted[0].actorId).toBeNull();
    expect(inserted[0].ipAddress).toBe('10.0.0.2');
    expect(inserted[0].metadata.authMethod).toBeNull();
  });

  it('swallows DB insert errors without failing the response', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db, insert } = createDb(true);
    const interceptor = new AuditInterceptor(db);
    const req = {
      method: 'GET',
      url: '/api/transactions',
      authUser: { id: 'user-1', authMethod: 'api_key' },
      headers: {},
      query: {},
      params: {},
    };

    const result = await lastValueFrom(
      interceptor.intercept(createContext(req), createNext({ data: [1, 2] })),
    );
    await flushAsync();

    expect(result).toEqual({ data: [1, 2] });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledTimes(1);
  });
});
