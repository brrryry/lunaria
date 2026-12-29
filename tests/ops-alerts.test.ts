import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BadRequestException, HttpException, HttpStatus } from '../backend/node_modules/@nestjs/common';
import { OpsAlertsService } from '../backend/src/common/ops-alerts.service';
import { AllExceptionsFilter } from '../backend/src/common/http-exception.filter';

describe('OpsAlertsService', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    delete process.env.OPS_ALERT_WEBHOOK_URL;
    delete process.env.OPS_ALERT_COOLDOWN_MS;
  });

  it('is a safe no-op when OPS_ALERT_WEBHOOK_URL is not configured', async () => {
    const fetchSpy = vi.fn();
    global.fetch = fetchSpy as any;

    const service = new OpsAlertsService({ get: () => '' } as any);
    expect(service.isConfigured()).toBe(false);

    const sent = await service.notifyError({
      title: 'Test Error',
      message: 'Something broke',
      source: 'test',
      statusCode: 500,
      path: '/api/test',
    });

    expect(sent).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('formats Discord webhook embeds when targeting discord.com', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 204 });
    global.fetch = fetchSpy as any;

    const service = new OpsAlertsService({
      get: (key: string) =>
        key === 'OPS_ALERT_WEBHOOK_URL'
          ? 'https://discord.com/api/webhooks/123/abc'
          : undefined,
    } as any);

    expect(service.isConfigured()).toBe(true);

    const sent = await service.notifyError({
      severity: 'error',
      title: 'HTTP 500 Internal Server Error',
      message: 'Database connection refused',
      source: 'http-exception-filter',
      statusCode: 500,
      method: 'GET',
      path: '/api/budget',
    });

    expect(sent).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.content).toContain('[lunaria-backend]');
    expect(body.embeds).toHaveLength(1);
    expect(body.embeds[0].description).toBe('Database connection refused');
  });

  it('formats Slack webhook payloads when targeting hooks.slack.com', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchSpy as any;

    const service = new OpsAlertsService({
      get: (key: string) =>
        key === 'OPS_ALERT_WEBHOOK_URL'
          ? 'https://hooks.slack.com/services/T00/B00/XXX'
          : undefined,
    } as any);

    const sent = await service.notifyError({
      title: 'HTTP 500 Internal Server Error',
      message: 'Timeout reached',
      source: 'http-exception-filter',
      statusCode: 500,
      method: 'POST',
      path: '/api/plaid/sync',
    });

    expect(sent).toBe(true);
    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.text).toContain('Timeout reached');
    expect(body.text).toContain('POST /api/plaid/sync');
  });

  it('formats generic JSON payloads and deduplicates identical errors within cooldown', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchSpy as any;

    const service = new OpsAlertsService({
      get: (key: string) =>
        key === 'OPS_ALERT_WEBHOOK_URL'
          ? 'https://alerts.example.com/hook'
          : key === 'OPS_ALERT_COOLDOWN_MS'
            ? '300000'
            : undefined,
    } as any);

    const first = await service.notifyError({
      title: 'Crash',
      message: 'Repeated failure',
      source: 'http-exception-filter',
      statusCode: 500,
      path: '/api/transactions',
    });
    const second = await service.notifyError({
      title: 'Crash',
      message: 'Repeated failure',
      source: 'http-exception-filter',
      statusCode: 500,
      path: '/api/transactions',
    });

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [, init] = fetchSpy.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(body.service).toBe('lunaria-backend');
    expect(body.path).toBe('/api/transactions');
  });

  it('swallows network errors without throwing', async () => {
    const fetchSpy = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    global.fetch = fetchSpy as any;

    const service = new OpsAlertsService({
      get: (key: string) =>
        key === 'OPS_ALERT_WEBHOOK_URL'
          ? 'https://alerts.example.com/hook'
          : undefined,
    } as any);

    const sent = await service.notifyError({
      title: 'Crash',
      message: 'Oops',
      source: 'test',
    });

    expect(sent).toBe(false);
  });
});

describe('AllExceptionsFilter', () => {
  function createMockHost(url: string, method = 'GET') {
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const host = {
      switchToHttp: () => ({
        getResponse: () => ({ status }),
        getRequest: () => ({ originalUrl: url, url, method }),
      }),
    } as any;
    return { host, status, json };
  }

  it('sends an ops alert for 500 errors and strips query strings from the path', () => {
    const notifyError = vi.fn().mockResolvedValue(true);
    const filter = new AllExceptionsFilter({ notifyError } as any);
    const { host, status, json } = createMockHost('/api/plaid/exchange?token=secret123', 'POST');

    filter.catch(new Error('DB connection lost'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        message: 'Internal server error',
        path: '/api/plaid/exchange',
      }),
    );
    expect(notifyError).toHaveBeenCalledTimes(1);
    expect(notifyError).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 500,
        path: '/api/plaid/exchange',
        method: 'POST',
        message: 'DB connection lost',
      }),
    );
  });

  it('does not alert for 4xx HttpExceptions and preserves the original response payload', () => {
    const notifyError = vi.fn().mockResolvedValue(true);
    const filter = new AllExceptionsFilter({ notifyError } as any);
    const { host, status, json } = createMockHost('/api/budget', 'PUT');

    const exc = new BadRequestException({
      statusCode: 400,
      message: ['month must match /^\\d{4}-\\d{2}$/'],
      error: 'Bad Request',
    });

    filter.catch(exc, host);

    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith({
      statusCode: 400,
      message: ['month must match /^\\d{4}-\\d{2}$/'],
      error: 'Bad Request',
    });
    expect(notifyError).not.toHaveBeenCalled();
  });

  it('alerts when an explicit 5xx HttpException is thrown', () => {
    const notifyError = vi.fn().mockResolvedValue(true);
    const filter = new AllExceptionsFilter({ notifyError } as any);
    const { host, status } = createMockHost('/api/health', 'GET');

    filter.catch(
      new HttpException({ status: 'degraded' }, HttpStatus.SERVICE_UNAVAILABLE),
      host,
    );

    expect(status).toHaveBeenCalledWith(503);
    expect(notifyError).toHaveBeenCalledTimes(1);
    expect(notifyError).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 503,
        path: '/api/health',
      }),
    );
  });
});
