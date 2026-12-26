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
  return {
    select: vi.fn().mockReturnValue({ from: fromFn }),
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
    it('accepts valid HS256 tokens created by createJwtToken and rejects none/HS384 tokens', () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const hs256Token = service.createJwtToken(mockUser);
      const decodedHeader = jwt.decode(hs256Token, { complete: true })?.header;
      expect(decodedHeader?.alg).toBe('HS256');
      expect(service.verifyToken(hs256Token).sub).toBe(mockUser.id);

      const noneToken = createUnsignedNoneToken({ sub: mockUser.id, email: mockUser.email });
      expect(() => service.verifyToken(noneToken)).toThrow(UnauthorizedException);

      const hs384Token = jwt.sign(
        { sub: mockUser.id, email: mockUser.email, name: mockUser.fullName },
        TEST_SECRET,
        { algorithm: 'HS384', expiresIn: '7d' },
      );
      expect(() => service.verifyToken(hs384Token)).toThrow(UnauthorizedException);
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

    it('accepts Google profiles when verified_email is true', async () => {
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
    it('rejects placeholder agent API key values and short keys', async () => {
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

      const shortKey = 'short-key-12345';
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
    it('sets HttpOnly lunaria_oauth_state cookie and passes matching state in Google auth URL', () => {
      const config = createMockConfig();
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
    });

    it('rejects missing or mismatched OAuth state and clears state cookie', async () => {
      const config = createMockConfig();
      const service = new AuthService(createMockDb(mockUser), config);
      const exchangeSpy = vi.spyOn(service, 'exchangeGoogleCode');
      const controller = new AuthController(service, config);

      const missingRes = createMockResponse();
      await controller.googleCallback(
        'auth-code',
        '',
        'some-state',
        { cookies: {} } as any,
        missingRes,
      );
      expect(missingRes.clearCookie).toHaveBeenCalledWith('lunaria_oauth_state', {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/api/auth/google/callback',
      });
      expect(missingRes.redirect).toHaveBeenCalledWith(
        'http://localhost:3000/auth/callback?error=invalid_oauth_state',
      );
      expect(exchangeSpy).not.toHaveBeenCalled();

      const mismatchRes = createMockResponse();
      await controller.googleCallback(
        'auth-code',
        '',
        'wrong-state',
        { cookies: { lunaria_oauth_state: 'expected-state' } } as any,
        mismatchRes,
      );
      expect(mismatchRes.clearCookie).toHaveBeenCalledWith('lunaria_oauth_state', {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/api/auth/google/callback',
      });
      expect(mismatchRes.redirect).toHaveBeenCalledWith(
        'http://localhost:3000/auth/callback?error=invalid_oauth_state',
      );
      expect(exchangeSpy).not.toHaveBeenCalled();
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

    it('rejects weak secrets, placeholder/short agent keys, and empty CORS_ORIGIN in production', async () => {
      process.env.NODE_ENV = 'production';
      const { validateProductionSecrets } = await import('../backend/src/common/startup-config');
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {
        throw new Error('process.exit called');
      }) as any);
      const logger = { error: vi.fn() } as any;

      const cases: Array<[string, Record<string, string | undefined>]> = [
        ['short JWT_SECRET', { JWT_SECRET: 'short-jwt-secret' }],
        ['short ENCRYPTION_KEY', { ENCRYPTION_KEY: 'short-enc-key' }],
        ['short LUNARIA_AGENT_API_KEY', { LUNARIA_AGENT_API_KEY: 'too-short-agent-key' }],
        ['placeholder LUNARIA_AGENT_API_KEY', { LUNARIA_AGENT_API_KEY: PLACEHOLDER_AGENT_KEY }],
        ['empty CORS_ORIGIN', { CORS_ORIGIN: '   ' }],
      ];

      for (const [label, override] of cases) {
        exitSpy.mockClear();
        logger.error.mockClear();
        expect(() => validateProductionSecrets(validProdConfig(override), logger), label).toThrow(
          'process.exit called',
        );
        expect(exitSpy, label).toHaveBeenCalledWith(1);
      }

      exitSpy.mockClear();
      expect(() => validateProductionSecrets(validProdConfig({ LUNARIA_AGENT_API_KEY: '' }), logger)).not.toThrow();
      expect(() => validateProductionSecrets(validProdConfig(), logger)).not.toThrow();
      expect(exitSpy).not.toHaveBeenCalled();
    });

    it('omits localhost origins in production and includes them outside production', async () => {
      const { resolveCorsOrigins } = await import('../backend/src/common/startup-config');
      const cfg = createMockConfig({ CORS_ORIGIN: 'https://app.lunaria.finance, https://m.lunaria.finance' });

      expect(resolveCorsOrigins(cfg, true)).toEqual([
        'https://app.lunaria.finance',
        'https://m.lunaria.finance',
      ]);
      expect(resolveCorsOrigins(createMockConfig({ CORS_ORIGIN: '' }), true)).toEqual([]);

      const devOrigins = resolveCorsOrigins(cfg, false);
      expect(devOrigins).toContain('http://localhost:3000');
      expect(devOrigins).toContain('http://localhost:3003');
      expect(devOrigins).toContain('http://127.0.0.1:3000');
      expect(devOrigins).toContain('http://127.0.0.1:3003');
      expect(devOrigins).toContain('https://app.lunaria.finance');
      expect(devOrigins).toContain('https://m.lunaria.finance');
    });
  });
});
