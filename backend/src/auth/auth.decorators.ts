import {
  SetMetadata,
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

export const IS_PUBLIC_KEY = 'lunaria:isPublic';
export const ALLOW_AGENT_KEY = 'lunaria:allowAgentKey';
export const NO_DEV_BYPASS_KEY = 'lunaria:noDevBypass';

export type AuthMethod = 'jwt' | 'agent_key' | 'dev_bypass';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  currency: string;
  authMethod: AuthMethod;
}

/**
 * Marks a controller or route handler as publicly accessible without user auth.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Permits static LUNARIA_AGENT_API_KEY authentication (in addition to JWT/cookie)
 * on a controller or route handler.
 */
export const AllowAgentKey = () => SetMetadata(ALLOW_AGENT_KEY, true);

/**
 * Requires an explicit JWT/cookie credential and disallows ALLOW_DEV_AUTH_BYPASS
 * fallback (used on session introspection endpoints like /auth/me and /auth/session).
 */
export const NoDevBypass = () => SetMetadata(NO_DEV_BYPASS_KEY, true);

/**
 * Injects the verified AuthenticatedUser attached by the global AuthGuard.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest();
    if (!req?.authUser) {
      throw new UnauthorizedException('User authentication required');
    }
    return req.authUser as AuthenticatedUser;
  },
);

/**
 * Injects the verified user UUID attached by the global AuthGuard.
 */
export const CurrentUserId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const req = ctx.switchToHttp().getRequest();
    if (!req?.authUser?.id) {
      throw new UnauthorizedException('User authentication required');
    }
    return req.authUser.id as string;
  },
);
