import { Inject, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  LunariaDb,
  accounts,
  categories,
  categoryBudgets,
  categoryRules,
  manualRecurringStreams,
  recurringStreamOverrides,
  transactionRules,
  transactions,
  users,
  UserRow,
} from '@lunaria/db';
import { desc, eq, or } from 'drizzle-orm';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { UserPreferences } from '@lunaria/types';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { AuthenticatedUser, AuthMethod } from './auth.decorators.js';
import {
  ensureUserPreferencesColumn,
  loadUserPreferences,
  normalizeUserPreferences,
} from '../common/user-preferences.util.js';
import {
  isEmailWhitelisted as checkEmailWhitelisted,
  isWhitelistEnabled,
} from './whitelist.util.js';

export interface JwtPayload {
  sub: string;
  email: string;
  name: string;
  avatarUrl?: string | null;
}

export interface AuthRequestLike {
  headers?: Record<string, string | string[] | undefined>;
  cookies?: Record<string, string | undefined>;
  query?: Record<string, any>;
  body?: Record<string, any>;
}

function getHeader(req: AuthRequestLike, name: string): string | undefined {
  const raw = req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0];
  return typeof raw === 'string' ? raw : undefined;
}

function timingSafeSecretEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly jwtSecret: string;
  private readonly googleClientId: string;
  private readonly googleClientSecret: string;
  private readonly googleCallbackUrl: string;

  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
    private readonly configService: ConfigService,
  ) {
    this.jwtSecret =
      this.configService.get<string>('JWT_SECRET') ||
      'lunaria-super-secret-default-key-change-in-prod';
    this.googleClientId =
      this.configService.get<string>('GOOGLE_CLIENT_ID') || '';
    this.googleClientSecret =
      this.configService.get<string>('GOOGLE_CLIENT_SECRET') || '';
    this.googleCallbackUrl =
      this.configService.get<string>('GOOGLE_CALLBACK_URL') ||
      'http://localhost:3001/api/auth/google/callback';
  }

  createJwtToken(user: UserRow): string {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      name: user.fullName,
      avatarUrl: user.avatarUrl,
    };
    // SEC-07: Reduced from 30d to 7d to limit the damage window of a stolen token.
    return jwt.sign(payload, this.jwtSecret, { algorithm: 'HS256', expiresIn: '7d' });
  }

  isEmailWhitelisted(email: string): boolean {
    const rawWhitelist =
      this.configService.get<string>('AUTH_WHITELIST_EMAILS') || '';
    const whitelistEnabled = isWhitelistEnabled(
      this.configService.get<string>('AUTH_WHITELIST_ENABLED'),
    );
    const isProd = process.env.NODE_ENV === 'production';
    const allowed = checkEmailWhitelisted(
      email,
      rawWhitelist,
      isProd,
      whitelistEnabled,
    );
    if (!allowed && isProd && whitelistEnabled && !rawWhitelist.trim()) {
      this.logger.error(
        'CRITICAL: AUTH_WHITELIST_EMAILS is empty in production. Denying all login attempts to prevent unauthorized public access.',
      );
    }
    return allowed;
  }

  verifyToken(token: string): JwtPayload {
    try {
      return jwt.verify(token, this.jwtSecret, { algorithms: ['HS256'] }) as JwtPayload;
    } catch {
      throw new UnauthorizedException('Invalid or expired authentication token');
    }
  }

  private toAuthenticatedUser(
    user: UserRow,
    authMethod: AuthMethod,
  ): AuthenticatedUser {
    if (!this.isEmailWhitelisted(user.email)) {
      throw new UnauthorizedException('UNAUTHORIZED_EMAIL');
    }
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl ?? null,
      currency: user.currency || 'USD',
      authMethod,
    };
  }

  async generateDemoSession(email?: string) {
    if (
      process.env.NODE_ENV === 'production' ||
      this.configService.get<string>('ALLOW_DEV_AUTH_BYPASS') !== 'true'
    ) {
      throw new UnauthorizedException('Demo session is disabled in production');
    }

    // SEC-04: Explicit email is required in dev mode.
    if (!email) {
      throw new UnauthorizedException(
        'An explicit email body parameter is required for dev session generation',
      );
    }

    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    if (!this.isEmailWhitelisted(user.email)) {
      throw new UnauthorizedException('UNAUTHORIZED_EMAIL');
    }

    const token = this.createJwtToken(user);
    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        avatarUrl: user.avatarUrl,
        currency: user.currency,
        token,
      },
    };
  }

  async upsertGoogleUser(profile: {
    googleId: string;
    email: string;
    name: string;
    avatarUrl?: string | null;
  }): Promise<UserRow> {
    const existing = await this.db
      .select()
      .from(users)
      .where(or(eq(users.googleId, profile.googleId), eq(users.email, profile.email)))
      .limit(1);

    if (existing.length > 0) {
      const user = existing[0];
      const [updated] = await this.db
        .update(users)
        .set({
          googleId: profile.googleId,
          fullName: profile.name || user.fullName,
          avatarUrl: profile.avatarUrl || user.avatarUrl,
          authProvider: 'google',
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id))
        .returning();
      return updated;
    }

    const [created] = await this.db
      .insert(users)
      .values({
        email: profile.email,
        fullName: profile.name || 'Lunaria User',
        avatarUrl: profile.avatarUrl || null,
        googleId: profile.googleId,
        authProvider: 'google',
        currency: 'USD',
      })
      .returning();

    return created;
  }

  generateGoogleAuthUrl(state?: string): string {
    if (!this.googleClientId) {
      throw new Error(
        'GOOGLE_CLIENT_ID is not configured in .env. Please configure Google OAuth credentials.',
      );
    }

    const rootUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
    const params = new URLSearchParams({
      client_id: this.googleClientId,
      redirect_uri: this.googleCallbackUrl,
      response_type: 'code',
      scope: 'openid email profile',
      access_type: 'offline',
      prompt: 'consent',
      ...(state ? { state } : {}),
    });

    return `${rootUrl}?${params.toString()}`;
  }

  async exchangeGoogleCode(code: string) {
    const tokenUrl = 'https://oauth2.googleapis.com/token';
    const body = new URLSearchParams({
      code,
      client_id: this.googleClientId,
      client_secret: this.googleClientSecret,
      redirect_uri: this.googleCallbackUrl,
      grant_type: 'authorization_code',
    });

    const tokenRes = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      const errorText = await tokenRes.text();
      this.logger.error(`Failed to exchange Google OAuth code: ${errorText}`);
      throw new UnauthorizedException('Failed to exchange Google OAuth authorization code');
    }

    const tokenData = await tokenRes.json();
    const accessToken = tokenData.access_token;

    const userInfoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (!userInfoRes.ok) {
      throw new UnauthorizedException('Failed to fetch user profile from Google');
    }

    const userInfo = await userInfoRes.json();
    if (userInfo.verified_email !== true) {
      throw new UnauthorizedException('Google email is not verified');
    }
    return {
      googleId: userInfo.id,
      email: userInfo.email,
      name: userInfo.name || userInfo.email,
      avatarUrl: userInfo.picture || null,
    };
  }

  extractToken(
    authHeader?: string,
    cookieHeader?: string,
    parsedCookieToken?: string,
  ): string | null {
    if (authHeader && authHeader.startsWith('Bearer ')) {
      return authHeader.substring(7).trim();
    }
    if (parsedCookieToken && parsedCookieToken.trim()) {
      return parsedCookieToken.trim();
    }
    if (authHeader && authHeader.includes('lunaria_token=')) {
      const match = authHeader.match(/(?:^|;\s*)lunaria_token=([^;]+)/);
      if (match) return decodeURIComponent(match[1].trim());
    }
    if (cookieHeader) {
      const match = cookieHeader.match(/(?:^|;\s*)lunaria_token=([^;]+)/);
      if (match) return decodeURIComponent(match[1].trim());
    }
    return null;
  }

  /**
   * Single unified request authentication pipeline used by the global AuthGuard.
   * Enforces the canonical email whitelist algorithm across all auth methods.
   */
  async authenticateRequest(
    req: AuthRequestLike,
    options: { allowAgentKey?: boolean; allowDevBypass?: boolean } = {},
  ): Promise<AuthenticatedUser> {
    const authHeader = getHeader(req, 'authorization');
    const cookieHeader = getHeader(req, 'cookie');
    const apiKeyHeader = getHeader(req, 'x-api-key');
    const parsedCookieToken = req.cookies?.['lunaria_token'];

    // 1. Agent API Key authentication (only on @AllowAgentKey() endpoints)
    if (options.allowAgentKey) {
      const agentKey = (
        this.configService.get<string>('LUNARIA_AGENT_API_KEY') ||
        process.env.LUNARIA_AGENT_API_KEY ||
        ''
      ).trim();

      const isPlaceholderAgentKey =
        agentKey === 'your_openclaw_agent_api_key_here' ||
        agentKey.startsWith('your_');

      if (agentKey.length >= 16 && !isPlaceholderAgentKey) {
        const keyCandidate = (apiKeyHeader || '').trim();

        if (keyCandidate && timingSafeSecretEqual(keyCandidate, agentKey)) {
          const targetEmail = (
            this.configService.get<string>('LUNARIA_AGENT_USER_EMAIL') ||
            process.env.LUNARIA_AGENT_USER_EMAIL ||
            ''
          )
            .trim()
            .toLowerCase();

          let targetUser: UserRow | undefined;
          if (targetEmail) {
            const [found] = await this.db
              .select()
              .from(users)
              .where(eq(users.email, targetEmail))
              .limit(1);
            targetUser = found;
          } else if (process.env.NODE_ENV !== 'production') {
            const [oldest] = await this.db
              .select()
              .from(users)
              .orderBy(users.createdAt)
              .limit(1);
            targetUser = oldest;
          }

          if (!targetUser) {
            throw new UnauthorizedException(
              'Agent target user not configured or not found',
            );
          }
          return this.toAuthenticatedUser(targetUser, 'agent_key');
        }
      }
    }

    // 2. JWT Authorization Bearer header OR HttpOnly session cookie
    const token = this.extractToken(authHeader, cookieHeader, parsedCookieToken);
    if (token) {
      const payload = this.verifyToken(token);
      if (payload?.sub) {
        const user = await this.getUser(payload.sub);
        if (!user) {
          throw new UnauthorizedException('User no longer exists');
        }
        return this.toAuthenticatedUser(user, 'jwt');
      }
    }

    // 3. Strict Dev-Only bypass (ONLY when explicitly enabled outside production and permitted by route)
    const allowDevBypass =
      options.allowDevBypass !== false &&
      process.env.NODE_ENV !== 'production' &&
      this.configService.get<string>('ALLOW_DEV_AUTH_BYPASS') === 'true';

    if (allowDevBypass) {
      const providedUserId =
        (typeof req.body?.userId === 'string' && req.body.userId) ||
        (typeof req.query?.userId === 'string' && req.query.userId) ||
        getHeader(req, 'x-user-id');

      const isUuid = Boolean(
        providedUserId &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            providedUserId,
          ),
      );

      let bypassUser: UserRow | null = null;
      if (isUuid && providedUserId) {
        this.logger.warn(
          `[DEV ONLY] Authenticating via unverified UUID parameter: ${providedUserId}`,
        );
        bypassUser = await this.getUser(providedUserId);
      }

      if (!bypassUser) {
        const [firstUser] = await this.db
          .select()
          .from(users)
          .orderBy(users.createdAt)
          .limit(1);
        if (firstUser) {
          this.logger.warn(
            `[DEV ONLY] Authenticating via database first-user fallback: ${firstUser.id}`,
          );
          bypassUser = firstUser;
        }
      }

      if (bypassUser) {
        return this.toAuthenticatedUser(bypassUser, 'dev_bypass');
      }
    }

    throw new UnauthorizedException('User authentication required');
  }

  async getUser(id: string): Promise<UserRow | null> {
    const res = await this.db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);

    return res[0] || null;
  }

  async getUserPreferences(userId: string): Promise<UserPreferences> {
    return loadUserPreferences(this.db, userId);
  }

  async updateUserPreferences(
    userId: string,
    patch: Partial<UserPreferences>,
  ): Promise<UserPreferences> {
    await ensureUserPreferencesColumn(this.db);
    const existing = await this.getUser(userId);
    if (!existing) {
      throw new NotFoundException('User not found');
    }

    const current = normalizeUserPreferences(
      existing.preferences,
      existing.currency,
    );
    const merged: UserPreferences = {
      ...current,
      ...patch,
    };

    await this.db
      .update(users)
      .set({
        preferences: merged as any,
        ...(patch.currency ? { currency: patch.currency } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    return merged;
  }

  /**
   * Exports all user-owned financial records as a portable JSON backup.
   * Never includes encrypted Plaid access tokens or auth secrets.
   */
  async exportUserData(userId: string) {
    const user = await this.getUser(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const [
      userAccounts,
      userTransactions,
      userBudgets,
      userCategories,
      userCategoryRules,
      userManualRecurring,
      userRecurringOverrides,
      userTxRules,
    ] = await Promise.all([
      this.db
        .select({
          id: accounts.id,
          name: accounts.name,
          officialName: accounts.officialName,
          mask: accounts.mask,
          type: accounts.type,
          subtype: accounts.subtype,
          currentBalance: accounts.currentBalance,
          availableBalance: accounts.availableBalance,
          creditLimit: accounts.creditLimit,
          isoCurrencyCode: accounts.isoCurrencyCode,
          institutionName: accounts.institutionName,
          isHidden: accounts.isHidden,
          lastSyncedAt: accounts.lastSyncedAt,
        })
        .from(accounts)
        .where(eq(accounts.userId, userId)),
      this.db
        .select()
        .from(transactions)
        .where(eq(transactions.userId, userId))
        .orderBy(desc(transactions.date)),
      this.db
        .select()
        .from(categoryBudgets)
        .where(eq(categoryBudgets.userId, userId)),
      this.db
        .select()
        .from(categories)
        .where(eq(categories.userId, userId)),
      this.db
        .select()
        .from(categoryRules)
        .where(eq(categoryRules.userId, userId)),
      this.db
        .select()
        .from(manualRecurringStreams)
        .where(eq(manualRecurringStreams.userId, userId)),
      this.db
        .select()
        .from(recurringStreamOverrides)
        .where(eq(recurringStreamOverrides.userId, userId))
        .catch(() => []),
      this.db
        .select()
        .from(transactionRules)
        .where(eq(transactionRules.userId, userId))
        .catch(() => []),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      version: 1,
      profile: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        currency: user.currency,
        preferences: normalizeUserPreferences(user.preferences, user.currency),
      },
      accounts: userAccounts,
      transactions: userTransactions,
      categoryBudgets: userBudgets,
      categories: userCategories,
      categoryRules: userCategoryRules,
      transactionRules: userTxRules,
      manualRecurringStreams: userManualRecurring,
      recurringStreamOverrides: userRecurringOverrides,
    };
  }
}
