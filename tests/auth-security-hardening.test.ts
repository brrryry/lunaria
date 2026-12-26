import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { UnauthorizedException } from '../backend/node_modules/@nestjs/common/index.js';
import { AuthService } from '../backend/src/auth/auth.service';

vi.mock('express', () => ({ Request: class {}, Response: class {} }));

import { AuthController } from '../backend/src/auth/auth.controller';

const TEST_SECRET = 'lunaria-test-secret-key-with-plenty-of-length-12345';
const VALID_PROD_JWT_SECRET = 'a'.repeat(48);
const VALID_PROD_ENC_KEY = 'b'.repeat(48);
const VALID_PROD_AGENT_KEY = 'c'.repeat(48);
const PLACEHOLDER_AGENT_KEY = 'your_openclaw_agent_api_key_here';

interface MockUserRow {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  googleId: string | null;
  authProvider: string;
  currency: string;
  createdAt: Date;
  updatedAt: Date;
}

const mockUser: MockUserRow = {
  id: 'f47ac10b-58cc-4372-a567-0e02b2c3d479',
  email: 'user@lunaria.finance',
  fullName: 'Jordan Bell',
  avatarUrl: 'https://lh3.googleusercontent.com/a/photo.jpg',
  googleId: '109823487123984',
  authProvider: 'google',
  currency: 'USD',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-01T00:00:00Z'),
};

function createMockConfig(overrides: Record<string, string | undefined> = {}) {
  const map: Record<string, string | undefined> = {
    JWT_SECRET: TEST_SECRET,
    GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'test-client-secret',
    GOOGLE_CALLBACK_URL: 'http://localhost:3001/api/auth/google/callback',
    FRONTEND_URL: 'http://localhost:3000',
    AUTH_WHITELIST_EMAILS: 'user@lunaria.finance',
    ALLOW_DEV_AUTH_BYPASS: 'false',
    LUNARIA_AGENT_API_KEY: 'super-secret-agent-key-1234',
    LUNARIA_AGENT_USER_EMAIL: 'user@lunaria.finance',
    ...overrides,
  };
  return {
    get: vi.fn((key: string) => map[key]),
  } as any;
}

function createMockDb(userResult: MockUserRow | null = mockUser) {
  const limitFn = vi.fn().mockResolvedValue(userResult ? [userResult] : []);
  const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
  const whereFn = vi.fn().mockReturnValue({ limit: limitFn });
  const fromFn = vi.fn().mockReturnValue({
    where: whereFn,
    orderBy: orderByFn,
    limit: limitFn,
  });
  const returningFn = vi.fn().mockResolvedValue(userResult ? [userResult] : []);
  const updateWhereFn = vi.fn().mockReturnValue({ returning: returningFn });
  const setFn = vi.fn().mockReturnValue({ where: updateWhereFn });
  return {
    select: vi.fn().mockReturnValue({ from: fromFn }),
    update: vi.fn().mockReturnValue({ set: setFn }),
  } as any;
}

function createMockResponse() {
  return {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
    redirect: vi.fn(),
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as any;
}

function createUnsignedNoneToken(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.`;
}

function tamperJwtPayload(token: string, patch: Record<string, unknown>): string {
  const [header, payload, signature] = token.split('.');
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  const modified = Buffer.from(JSON.stringify({ ...decoded, ...patch })).toString('base64url');
  return `${header}.${modified}.${signature}`;
}

function mockGoogleFetch(userInfo: Record<string, unknown>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('oauth2.googleapis.com/token')) {
      return new Response(JSON.stringify({ access_token: 'mock-access-token' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('googleapis.com/oauth2/v2/userinfo')) {
      return new Response(JSON.stringify(userInfo), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('not found', { status: 404 });
  });
}

describe('Auth, OAuth CSRF, secret validation, cookie clearing, and CORS hardening', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalAgentKey = process.env.LUNARIA_AGENT_API_KEY;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    delete process.env.LUNARIA_AGENT_API_KEY;
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalAgentKey === undefined) {
      delete process.env.LUNARIA_AGENT_API_KEY;
    } else {
      process.env.LUNARIA_AGENT_API_KEY = originalAgentKey;
    }
    vi.restoreAllMocks();
  });

  describe('AuthService JWT algorithm pinning', () => {
    it('accepts valid HS256 tokens created by createJwtToken', () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const hs256Token = service.createJwtToken(mockUser);
      const decodedHeader = jwt.decode(hs256Token, { complete: true })?.header;
      expect(decodedHeader?.alg).toBe('HS256');
      expect(service.verifyToken(hs256Token).sub).toBe(mockUser.id);
    });

    it('rejects alg none tokens', () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const noneToken = createUnsignedNoneToken({ sub: mockUser.id, email: mockUser.email });
      expect(() => service.verifyToken(noneToken)).toThrow(UnauthorizedException);
    });

    it('rejects HS384 tokens signed with the same secret', () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const hs384Token = jwt.sign(
        { sub: mockUser.id, email: mockUser.email, name: mockUser.fullName },
        TEST_SECRET,
        { algorithm: 'HS384', expiresIn: '7d' },
      );
      expect(() => service.verifyToken(hs384Token)).toThrow(UnauthorizedException);
    });

    it('rejects tokens with tampered payloads', () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const validToken = service.createJwtToken(mockUser);
      const tamperedToken = tamperJwtPayload(validToken, { email: 'attacker@example.com' });
      expect(() => service.verifyToken(tamperedToken)).toThrow(UnauthorizedException);
    });
  });

  describe('AuthService.exchangeGoogleCode email verification', () => {
    it('rejects Google profiles when verified_email is false', async () => {
      mockGoogleFetch({
        id: 'google-123',
        email: 'user@lunaria.finance',
        name: 'Jordan Bell',
        picture: 'https://example.com/pic.png',
        verified_email: false,
      });

      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      await expect(service.exchangeGoogleCode('auth-code')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('rejects Google profiles when verified_email is missing', async () => {
      mockGoogleFetch({
        id: 'google-123',
        email: 'user@lunaria.finance',
        name: 'Jordan Bell',
        picture: 'https://example.com/pic.png',
      });

      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      await expect(service.exchangeGoogleCode('auth-code')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('rejects Google profiles when verified_email is string "true"', async () => {
      mockGoogleFetch({
        id: 'google-123',
        email: 'user@lunaria.finance',
        name: 'Jordan Bell',
        picture: 'https://example.com/pic.png',
        verified_email: 'true',
      });

      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      await expect(service.exchangeGoogleCode('auth-code')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('accepts Google profiles when verified_email is boolean true', async () => {
      mockGoogleFetch({
        id: 'google-123',
        email: 'user@lunaria.finance',
        name: 'Jordan Bell',
        picture: 'https://example.com/pic.png',
        verified_email: true,
      });

      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const profile = await service.exchangeGoogleCode('auth-code');
      expect(profile).toEqual({
        googleId: 'google-123',
        email: 'user@lunaria.finance',
        name: 'Jordan Bell',
        avatarUrl: 'https://example.com/pic.png',
      });
    });
  });

  describe('AuthService.authenticateRequest agent key hardening', () => {
    it('rejects placeholder agent API key values and keys shorter than 16 chars', async () => {
      const placeholderService = new AuthService(
        createMockDb(mockUser),
        createMockConfig({ LUNARIA_AGENT_API_KEY: PLACEHOLDER_AGENT_KEY }),
      );
      await expect(
        placeholderService.authenticateRequest(
          { headers: { 'x-api-key': PLACEHOLDER_AGENT_KEY } },
          { allowAgentKey: true },
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      const prefixedPlaceholder = 'your_custom_agent_secret_value_12345';
      const prefixedService = new AuthService(
        createMockDb(mockUser),
        createMockConfig({ LUNARIA_AGENT_API_KEY: prefixedPlaceholder }),
      );
      await expect(
        prefixedService.authenticateRequest(
          { headers: { 'x-api-key': prefixedPlaceholder } },
          { allowAgentKey: true },
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      const shortKey = 'a'.repeat(15);
      const shortService = new AuthService(
        createMockDb(mockUser),
        createMockConfig({ LUNARIA_AGENT_API_KEY: shortKey }),
      );
      await expect(
        shortService.authenticateRequest(
          { headers: { 'x-api-key': shortKey } },
          { allowAgentKey: true },
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('accepts a valid 16-char agent key via x-api-key', async () => {
      const agentKey = 'k'.repeat(16);
      const service = new AuthService(
        createMockDb(mockUser),
        createMockConfig({ LUNARIA_AGENT_API_KEY: agentKey }),
      );

      const authUser = await service.authenticateRequest(
        { headers: { 'x-api-key': agentKey } },
        { allowAgentKey: true },
      );
      expect(authUser.authMethod).toBe('agent_key');
    });

    it('rejects agent key sent via Authorization Bearer header and accepts x-api-key', async () => {
      const agentKey = 'super-secret-agent-key-1234';
      const service = new AuthService(
        createMockDb(mockUser),
        createMockConfig({ LUNARIA_AGENT_API_KEY: agentKey }),
      );

      await expect(
        service.authenticateRequest(
          { headers: { authorization: `Bearer ${agentKey}` } },
          { allowAgentKey: true },
        ),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      const authUser = await service.authenticateRequest(
        { headers: { 'x-api-key': agentKey } },
        { allowAgentKey: true },
      );
      expect(authUser.authMethod).toBe('agent_key');
    });
  });

  describe('AuthController OAuth CSRF state and redirect/cookie hardening', () => {
    it('sets HttpOnly SameSite=Lax lunaria_oauth_state cookie, matching state, and configured redirect_uri', () => {
      const callbackUrl = 'https://api.lunaria.finance/api/auth/google/callback';
      const config = createMockConfig({ GOOGLE_CALLBACK_URL: callbackUrl });
      const service = new AuthService(createMockDb(mockUser), config);
      const controller = new AuthController(service, config);
      const res = createMockResponse();

      controller.googleAuth(res);

      expect(res.cookie).toHaveBeenCalledTimes(1);
      const [cookieName, cookieValue, cookieOptions] = res.cookie.mock.calls[0];
      expect(cookieName).toBe('lunaria_oauth_state');
      expect(cookieValue).toMatch(/^[0-9a-f]{64}$/);
      expect(cookieOptions).toEqual({
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/api/auth/google/callback',
        maxAge: 10 * 60 * 1000,
      });

      expect(res.redirect).toHaveBeenCalledTimes(1);
      const redirectUrl = new URL(res.redirect.mock.calls[0][0]);
      expect(redirectUrl.searchParams.get('state')).toBe(cookieValue);
      expect(redirectUrl.searchParams.get('redirect_uri')).toBe(callbackUrl);

      const attackerRes = createMockResponse();
      (controller.googleAuth as any)(attackerRes, {
        query: { redirect_uri: 'https://evil.example/callback' },
        redirect_uri: 'https://evil.example/callback',
      });
      const attackerRedirectUrl = new URL(attackerRes.redirect.mock.calls[0][0]);
      expect(attackerRedirectUrl.searchParams.get('redirect_uri')).toBe(callbackUrl);
    });

    it('clears state cookie and rejects invalid OAuth state without exchanging code', async () => {
      const config = createMockConfig();
      const service = new AuthService(createMockDb(mockUser), config);
      const exchangeSpy = vi.spyOn(service, 'exchangeGoogleCode');
      const controller = new AuthController(service, config);
      const expectedClearOptions = {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/api/auth/google/callback',
      };

      const invalidCases: Array<[string, string, any]> = [
        ['missing cookie', 'some-state', { cookies: {} }],
        ['undefined req.cookies', 'some-state', {}],
        ['empty cookie string', 'some-state', { cookies: { lunaria_oauth_state: '' } }],
        ['empty query state', '', { cookies: { lunaria_oauth_state: 'a'.repeat(64) } }],
        ['empty cookie and empty query state', '', { cookies: { lunaria_oauth_state: '' } }],
        ['mismatched state', 'wrong-state', { cookies: { lunaria_oauth_state: 'expected-state' } }],
      ];

      for (const [label, queryState, req] of invalidCases) {
        exchangeSpy.mockClear();
        const res = createMockResponse();
        await controller.googleCallback('auth-code', '', queryState, req, res);

        expect(res.clearCookie, label).toHaveBeenCalledWith(
          'lunaria_oauth_state',
          expectedClearOptions,
        );
        expect(res.redirect, label).toHaveBeenCalledWith(
          'http://localhost:3000/auth/callback?error=invalid_oauth_state',
        );
        expect(exchangeSpy, label).not.toHaveBeenCalled();
      }
    });

    it('accepts matching OAuth state, clears state cookie, and omits email from unauthorized_email redirect', async () => {
      const config = createMockConfig({ AUTH_WHITELIST_EMAILS: 'approved@lunaria.finance' });
      const service = new AuthService(createMockDb(mockUser), config);
      vi.spyOn(service, 'exchangeGoogleCode').mockResolvedValue({
        googleId: 'g-1',
        email: 'outsider@example.com',
        name: 'Outsider',
        avatarUrl: null,
      });
      const controller = new AuthController(service, config);
      const res = createMockResponse();
      const state = 'a'.repeat(64);

      await controller.googleCallback(
        'auth-code',
        '',
        state,
        { cookies: { lunaria_oauth_state: state } } as any,
        res,
      );

      expect(res.clearCookie).toHaveBeenCalledWith('lunaria_oauth_state', {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/api/auth/google/callback',
      });
      expect(res.redirect).toHaveBeenCalledWith(
        'http://localhost:3000/auth/callback?error=unauthorized_email',
      );
    });

    it('sets HttpOnly Secure SameSite=Lax path=/ lunaria_token cookie on authorized login in production', async () => {
      process.env.NODE_ENV = 'production';
      const config = createMockConfig({
        FRONTEND_URL: 'https://app.lunaria.finance',
        AUTH_WHITELIST_EMAILS: mockUser.email,
      });
      const service = new AuthService(createMockDb(mockUser), config);
      vi.spyOn(service, 'exchangeGoogleCode').mockResolvedValue({
        googleId: mockUser.googleId!,
        email: mockUser.email,
        name: mockUser.fullName,
        avatarUrl: mockUser.avatarUrl,
      });
      const controller = new AuthController(service, config);
      const res = createMockResponse();
      const state = 'f'.repeat(64);

      await controller.googleCallback(
        'auth-code',
        '',
        state,
        { cookies: { lunaria_oauth_state: state } } as any,
        res,
      );

      expect(res.clearCookie).toHaveBeenCalledWith('lunaria_oauth_state', {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/api/auth/google/callback',
      });
      expect(res.cookie).toHaveBeenCalledWith(
        'lunaria_token',
        expect.any(String),
        expect.objectContaining({
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          path: '/',
        }),
      );
      const [, token] = res.cookie.mock.calls.find(([name]: [string]) => name === 'lunaria_token');
      expect(service.verifyToken(token).sub).toBe(mockUser.id);
    });

    it('clears lunaria_token with matching cookie attributes on logout', async () => {
      process.env.NODE_ENV = 'production';
      const config = createMockConfig();
      const service = new AuthService(createMockDb(mockUser), config);
      const controller = new AuthController(service, config);
      const res = createMockResponse();

      await controller.logout(res);

      expect(res.clearCookie).toHaveBeenCalledWith('lunaria_token', {
        path: '/',
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
      });
    });
  });

  describe('Startup production secrets and CORS origin resolution', () => {
    function validProdConfig(overrides: Record<string, string | undefined> = {}) {
      return createMockConfig({
        JWT_SECRET: VALID_PROD_JWT_SECRET,
        ENCRYPTION_KEY: VALID_PROD_ENC_KEY,
        DATABASE_URL: 'postgres://lunaria:strongpassword@db:5432/lunaria',
        ALLOW_DEV_AUTH_BYPASS: 'false',
        AUTH_WHITELIST_EMAILS: 'owner@lunaria.finance',
        LUNARIA_AGENT_API_KEY: VALID_PROD_AGENT_KEY,
        CORS_ORIGIN: 'https://app.lunaria.finance, https://admin.lunaria.finance',
        ...overrides,
      });
    }

    it('skips production secret validation outside production', async () => {
      const { validateProductionSecrets } = await import('../backend/src/common/startup-config');
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
        throw new Error('process.exit called');
      }) as any);
      const logger = { error: vi.fn() } as any;
      const insecureConfig = createMockConfig({
        JWT_SECRET: '',
        ENCRYPTION_KEY: '',
        DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/lunaria',
        ALLOW_DEV_AUTH_BYPASS: 'true',
        AUTH_WHITELIST_EMAILS: '',
        CORS_ORIGIN: '',
      });

      for (const env of ['development', 'test']) {
        process.env.NODE_ENV = env;
        exitSpy.mockClear();
        expect(() => validateProductionSecrets(insecureConfig, logger), env).not.toThrow();
        expect(exitSpy, env).not.toHaveBeenCalled();
      }
    });

    it.each<Array<[string, Record<string, string | undefined>]>[number]>([
      ['missing JWT_SECRET', { JWT_SECRET: undefined }],
      ['short JWT_SECRET', { JWT_SECRET: 'a'.repeat(31) }],
      ['default JWT_SECRET substring >= 32 chars', { JWT_SECRET: 'prefix-lunaria-super-secret-' + 'x'.repeat(20) }],
      ['missing ENCRYPTION_KEY', { ENCRYPTION_KEY: undefined }],
      ['short ENCRYPTION_KEY', { ENCRYPTION_KEY: 'b'.repeat(31) }],
      ['default ENCRYPTION_KEY prefix >= 32 chars', { ENCRYPTION_KEY: '0123456789abcdef' + 'z'.repeat(32) }],
      ['short LUNARIA_AGENT_API_KEY', { LUNARIA_AGENT_API_KEY: 'c'.repeat(31) }],
      ['placeholder LUNARIA_AGENT_API_KEY', { LUNARIA_AGENT_API_KEY: PLACEHOLDER_AGENT_KEY }],
      ['your_ prefix LUNARIA_AGENT_API_KEY >= 32 chars', { LUNARIA_AGENT_API_KEY: 'your_' + 'x'.repeat(40) }],
      ['missing DATABASE_URL', { DATABASE_URL: undefined }],
      ['default DATABASE_URL credentials', { DATABASE_URL: 'postgres://postgres:postgres@db:5432/lunaria' }],
      ['ALLOW_DEV_AUTH_BYPASS true', { ALLOW_DEV_AUTH_BYPASS: 'true' }],
      ['empty AUTH_WHITELIST_EMAILS', { AUTH_WHITELIST_EMAILS: '' }],
      ['whitespace AUTH_WHITELIST_EMAILS', { AUTH_WHITELIST_EMAILS: '   ' }],
      ['empty CORS_ORIGIN', { CORS_ORIGIN: '' }],
      ['whitespace CORS_ORIGIN', { CORS_ORIGIN: '   ' }],
    ])('exits with code 1 in production when %s', async (label, override) => {
      process.env.NODE_ENV = 'production';
      const { validateProductionSecrets } = await import('../backend/src/common/startup-config');
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
        throw new Error('process.exit called');
      }) as any);
      const logger = { error: vi.fn() } as any;

      expect(() => validateProductionSecrets(validProdConfig(override), logger), label).toThrow(
        'process.exit called',
      );
      expect(exitSpy, label).toHaveBeenCalledWith(1);
    });

    it('passes in production when LUNARIA_AGENT_API_KEY is unset, empty, or valid', async () => {
      process.env.NODE_ENV = 'production';
      const { validateProductionSecrets } = await import('../backend/src/common/startup-config');
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
        throw new Error('process.exit called');
      }) as any);
      const logger = { error: vi.fn() } as any;

      expect(() => validateProductionSecrets(validProdConfig({ LUNARIA_AGENT_API_KEY: undefined }), logger)).not.toThrow();
      expect(() => validateProductionSecrets(validProdConfig({ LUNARIA_AGENT_API_KEY: '' }), logger)).not.toThrow();
      expect(() => validateProductionSecrets(validProdConfig(), logger)).not.toThrow();
      expect(exitSpy).not.toHaveBeenCalled();
    });

    it('omits default localhost origins in production, trims whitespace, and filters blanks', async () => {
      const { resolveCorsOrigins } = await import('../backend/src/common/startup-config');
      const mixedCfg = createMockConfig({
        CORS_ORIGIN: ' https://a.com , ,   , https://b.com ',
      });

      const prodOrigins = resolveCorsOrigins(mixedCfg, true);
      expect(prodOrigins).toEqual(['https://a.com', 'https://b.com']);
      expect(prodOrigins).not.toContain('http://localhost:3000');
      expect(prodOrigins).not.toContain('http://127.0.0.1:3003');
      expect(resolveCorsOrigins(createMockConfig({ CORS_ORIGIN: '' }), true)).toEqual([]);
    });

    it('includes localhost dev origins outside production alongside trimmed configured origins', async () => {
      const { resolveCorsOrigins } = await import('../backend/src/common/startup-config');
      const devCfg = createMockConfig({ CORS_ORIGIN: ' https://a.com , , https://b.com ' });
      const devOrigins = resolveCorsOrigins(devCfg, false);
      expect(devOrigins).toContain('http://localhost:3000');
      expect(devOrigins).toContain('http://localhost:3003');
      expect(devOrigins).toContain('http://127.0.0.1:3000');
      expect(devOrigins).toContain('http://127.0.0.1:3003');
      expect(devOrigins).toContain('https://a.com');
      expect(devOrigins).toContain('https://b.com');
      expect(devOrigins).not.toContain('');
    });
  });
});
