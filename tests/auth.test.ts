import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  isEmailWhitelisted,
  isWhitelistEnabled,
  parseEmailWhitelist,
  getWhitelistStatus,
} from '../backend/src/auth/whitelist.util';
import { AuthService } from '../backend/src/auth/auth.service';
import { AuthGuard } from '../backend/src/auth/auth.guard';
import {
  ALLOW_AGENT_KEY,
  IS_PUBLIC_KEY,
  NO_DEV_BYPASS_KEY,
} from '../backend/src/auth/auth.decorators';
import { HealthController } from '../backend/src/health/health.controller';

const TEST_SECRET = 'lunaria-test-secret-key-12345';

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
    AUTH_WHITELIST_EMAILS: 'user@lunaria.finance, admin@lunaria.finance',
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
    execute: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
  } as any;
}

describe('Unified Authentication, Whitelist & Health', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.restoreAllMocks();
  });

  describe('Canonical Email Whitelist Algorithm (whitelist.util)', () => {
    const whitelist = 'admin@lunaria.finance, authorized@example.com, CEO@INVEST.COM';

    it('parses and normalizes comma-separated emails', () => {
      expect(parseEmailWhitelist('  A@B.com , , c@d.ORG ')).toEqual([
        'a@b.com',
        'c@d.org',
      ]);
    });

    it('permits emails present in the whitelist (case-insensitive)', () => {
      expect(isEmailWhitelisted('admin@lunaria.finance', whitelist, false)).toBe(true);
      expect(isEmailWhitelisted('AUTHORIZED@example.com', whitelist, false)).toBe(true);
      expect(isEmailWhitelisted('ceo@invest.com', whitelist, true)).toBe(true);
    });

    it('blocks emails not in the whitelist', () => {
      expect(isEmailWhitelisted('stranger@gmail.com', whitelist, false)).toBe(false);
      expect(isEmailWhitelisted('attacker@hacker.io', whitelist, true)).toBe(false);
      expect(isEmailWhitelisted('fake-admin@lunaria.finance.co', whitelist, false)).toBe(false);
    });

    it('permits all emails when whitelist is empty in development', () => {
      expect(isEmailWhitelisted('anybody@gmail.com', '', false)).toBe(true);
      expect(isEmailWhitelisted('user@yahoo.com', '  ,  ', false)).toBe(true);
    });

    it('denies all emails when whitelist is empty in production', () => {
      expect(isEmailWhitelisted('anybody@gmail.com', '', true)).toBe(false);
      expect(isEmailWhitelisted('user@yahoo.com', '  ,  ', true)).toBe(false);
    });

    it('reports non-sensitive whitelist posture for /api/health', () => {
      expect(getWhitelistStatus('', false)).toEqual({
        mode: 'development',
        enabled: true,
        configured: false,
        enforced: false,
      });
      expect(getWhitelistStatus('', true)).toEqual({
        mode: 'production',
        enabled: true,
        configured: false,
        enforced: true,
      });
      expect(getWhitelistStatus('a@b.com', false)).toEqual({
        mode: 'development',
        enabled: true,
        configured: true,
        enforced: true,
      });
      expect(getWhitelistStatus('', true, false)).toEqual({
        mode: 'production',
        enabled: false,
        configured: false,
        enforced: false,
      });
    });

    it('permits any authenticated email in production when AUTH_WHITELIST_ENABLED=false (self-hosted mode)', () => {
      expect(isWhitelistEnabled(undefined)).toBe(true);
      expect(isWhitelistEnabled('true')).toBe(true);
      expect(isWhitelistEnabled('false')).toBe(false);
      expect(isEmailWhitelisted('selfhost@gmail.com', '', true, false)).toBe(true);
      expect(isEmailWhitelisted('selfhost@gmail.com', 'only-admin@example.com', true, false)).toBe(true);
    });
  });

  describe('AuthService.authenticateRequest', () => {
    it('authenticates via Authorization: Bearer JWT and enforces whitelist', async () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const token = service.createJwtToken(mockUser);

      const authUser = await service.authenticateRequest({
        headers: { authorization: `Bearer ${token}` },
      });

      expect(authUser).toEqual({
        id: mockUser.id,
        email: mockUser.email,
        fullName: mockUser.fullName,
        avatarUrl: mockUser.avatarUrl,
        currency: 'USD',
        authMethod: 'jwt',
      });
    });

    it('authenticates via HttpOnly cookie without needing Authorization header mutation', async () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const token = service.createJwtToken(mockUser);

      const authUser = await service.authenticateRequest({
        headers: { cookie: `other=1; lunaria_token=${token}` },
      });
      expect(authUser.id).toBe(mockUser.id);
      expect(authUser.authMethod).toBe('jwt');
    });

    it('rejects valid JWT if user email was removed from AUTH_WHITELIST_EMAILS', async () => {
      const service = new AuthService(
        createMockDb(mockUser),
        createMockConfig({ AUTH_WHITELIST_EMAILS: 'someone-else@lunaria.finance' }),
      );
      const token = service.createJwtToken(mockUser);

      await expect(
        service.authenticateRequest({
          headers: { authorization: `Bearer ${token}` },
        }),
      ).rejects.toMatchObject({ status: 401 });
    });

    it('rejects tampered JWT tokens', async () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());
      const token = service.createJwtToken(mockUser);
      const tampered = token.slice(0, -5) + 'abcde';

      await expect(
        service.authenticateRequest({
          headers: { authorization: `Bearer ${tampered}` },
        }),
      ).rejects.toMatchObject({ status: 401 });
    });

    it('allows agent API key only when allowAgentKey=true and enforces whitelist', async () => {
      const service = new AuthService(createMockDb(mockUser), createMockConfig());

      // Denied on normal routes
      await expect(
        service.authenticateRequest(
          { headers: { 'x-api-key': 'super-secret-agent-key-1234' } },
          { allowAgentKey: false },
        ),
      ).rejects.toMatchObject({ status: 401 });

      // Allowed on @AllowAgentKey() routes
      const agentUser = await service.authenticateRequest(
        { headers: { 'x-api-key': 'super-secret-agent-key-1234' } },
        { allowAgentKey: true },
      );
      expect(agentUser.id).toBe(mockUser.id);
      expect(agentUser.authMethod).toBe('agent_key');

      // Wrong key rejected
      await expect(
        service.authenticateRequest(
          { headers: { 'x-api-key': 'wrong-key-value-123456' } },
          { allowAgentKey: true },
        ),
      ).rejects.toMatchObject({ status: 401 });
    });

    it('respects allowDevBypass=false (@NoDevBypass) even when ALLOW_DEV_AUTH_BYPASS=true', async () => {
      const service = new AuthService(
        createMockDb(mockUser),
        createMockConfig({ ALLOW_DEV_AUTH_BYPASS: 'true' }),
      );

      // Blocked when allowDevBypass is false (e.g., /auth/me)
      await expect(
        service.authenticateRequest({}, { allowDevBypass: false }),
      ).rejects.toMatchObject({ status: 401 });

      // Allowed on normal dev data routes
      const devUser = await service.authenticateRequest({}, { allowDevBypass: true });
      expect(devUser.authMethod).toBe('dev_bypass');
    });

    it('disables dev bypass in production even if ALLOW_DEV_AUTH_BYPASS=true', async () => {
      process.env.NODE_ENV = 'production';
      const service = new AuthService(
        createMockDb(mockUser),
        createMockConfig({ ALLOW_DEV_AUTH_BYPASS: 'true' }),
      );

      await expect(
        service.authenticateRequest({}, { allowDevBypass: true }),
      ).rejects.toMatchObject({ status: 401 });
    });
  });

  describe('AuthGuard metadata behavior', () => {
    function mockExecutionContext(req: Record<string, any> = {}) {
      return {
        getHandler: () => () => {},
        getClass: () => class {},
        switchToHttp: () => ({ getRequest: () => req }),
      } as any;
    }

    it('bypasses authentication when @Public() metadata is present', async () => {
      const reflector = {
        getAllAndOverride: vi.fn((key: string) => key === IS_PUBLIC_KEY),
      } as any;
      const authService = { authenticateRequest: vi.fn() } as any;
      const guard = new AuthGuard(reflector, authService);

      const allowed = await guard.canActivate(mockExecutionContext());
      expect(allowed).toBe(true);
      expect(authService.authenticateRequest).not.toHaveBeenCalled();
    });

    it('attaches req.authUser and passes allowAgentKey/allowDevBypass flags', async () => {
      const reflector = {
        getAllAndOverride: vi.fn((key: string) => {
          if (key === IS_PUBLIC_KEY) return false;
          if (key === ALLOW_AGENT_KEY) return true;
          if (key === NO_DEV_BYPASS_KEY) return true;
          return false;
        }),
      } as any;
      const authService = {
        authenticateRequest: vi.fn().mockResolvedValue({
          id: mockUser.id,
          email: mockUser.email,
          fullName: mockUser.fullName,
          avatarUrl: null,
          currency: 'USD',
          authMethod: 'agent_key',
        }),
      } as any;

      const req: Record<string, any> = {};
      const guard = new AuthGuard(reflector, authService);
      const allowed = await guard.canActivate(mockExecutionContext(req));

      expect(allowed).toBe(true);
      expect(authService.authenticateRequest).toHaveBeenCalledWith(req, {
        allowAgentKey: true,
        allowDevBypass: false,
      });
      expect(req.authUser.id).toBe(mockUser.id);
    });
  });

  describe('HealthController (/api/health)', () => {
    it('returns ok status and whitelist posture when database is reachable', async () => {
      const controller = new HealthController(
        createMockDb(),
        createMockConfig({ AUTH_WHITELIST_EMAILS: 'owner@lunaria.finance' }),
      );

      const res = await controller.checkHealth();
      expect(res.status).toBe('ok');
      expect(res.service).toBe('lunaria-backend');
      expect(res.checks.database).toBe('up');
      expect(res.checks.authWhitelist).toEqual({
        mode: 'development',
        enabled: true,
        configured: true,
        enforced: true,
      });
      // Must never leak actual emails
      expect(JSON.stringify(res)).not.toContain('owner@lunaria.finance');
    });

    it('throws 503 ServiceUnavailableException when database check fails', async () => {
      const brokenDb = {
        execute: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
      } as any;
      const controller = new HealthController(brokenDb, createMockConfig());

      await expect(controller.checkHealth()).rejects.toMatchObject({
        status: 503,
      });
    });
  });
});
