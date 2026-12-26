import {
  Body,
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import crypto from 'crypto';
import { Request, Response } from 'express';
import { AuthService } from './auth.service.js';
import { UpdateUserPreferencesDto } from './preferences.dto.js';
import {
  AuthenticatedUser,
  CurrentUser,
  NoDevBypass,
  Public,
} from './auth.decorators.js';

const OAUTH_STATE_COOKIE = 'lunaria_oauth_state';
const OAUTH_STATE_MAX_AGE_MS = 10 * 60 * 1000;

function timingSafeStateEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

@Controller('auth')
export class AuthController {
  private readonly frontendUrl: string;
  private readonly logger = new Logger(AuthController.name);

  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {
    this.frontendUrl =
      this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000';
  }

  private getOauthStateCookieOptions() {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/api/auth/google/callback',
    };
  }

  private getSessionCookieOptions() {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax' as const,
      path: '/',
    };
  }

  /**
   * SEC-05: Always redirect to the canonical frontend callback path — ignore any external state.
   */
  private sanitizeCallbackUrl(): string {
    return `${this.frontendUrl}/auth/callback`;
  }

  private toPublicProfile(user: AuthenticatedUser) {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      currency: user.currency,
    };
  }

  @Public()
  @Get('google')
  googleAuth(@Res() res: Response) {
    try {
      const nonce = crypto.randomBytes(32).toString('hex');
      res.cookie(OAUTH_STATE_COOKIE, nonce, {
        ...this.getOauthStateCookieOptions(),
        maxAge: OAUTH_STATE_MAX_AGE_MS,
      });
      const url = this.authService.generateGoogleAuthUrl(nonce);
      return res.redirect(url);
    } catch (err: any) {
      return res.status(400).json({
        error: 'Google OAuth not configured',
        message: err.message,
      });
    }
  }

  @Public()
  @Get('google/callback')
  async googleCallback(
    @Query('code') code: string,
    @Query('error') error: string,
    @Query('state') state: string,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const callbackUrl = this.sanitizeCallbackUrl();
    const separator = callbackUrl.includes('?') ? '&' : '?';

    const storedState = req.cookies?.[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, this.getOauthStateCookieOptions());

    if (
      typeof storedState !== 'string' ||
      storedState.length === 0 ||
      typeof state !== 'string' ||
      state.length === 0 ||
      !timingSafeStateEqual(storedState, state)
    ) {
      return res.redirect(`${callbackUrl}${separator}error=invalid_oauth_state`);
    }

    if (error || !code) {
      const safeError = error === 'access_denied' ? 'access_denied' : 'oauth_error';
      return res.redirect(`${callbackUrl}${separator}error=${safeError}`);
    }

    try {
      const profile = await this.authService.exchangeGoogleCode(code);

      if (!this.authService.isEmailWhitelisted(profile.email)) {
        return res.redirect(`${callbackUrl}${separator}error=unauthorized_email`);
      }

      const user = await this.authService.upsertGoogleUser(profile);
      const token = this.authService.createJwtToken(user);

      // SEC-06: Set HttpOnly, Secure, SameSite=Lax cookie directly on server response.
      res.cookie('lunaria_token', token, {
        ...this.getSessionCookieOptions(),
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      return res.redirect(callbackUrl);
    } catch (err: any) {
      this.logger.error(`Google OAuth callback error: ${err?.message}`, err?.stack);
      return res.redirect(`${callbackUrl}${separator}error=authentication_failed`);
    }
  }

  @NoDevBypass()
  @Get('me')
  getMe(@CurrentUser() user: AuthenticatedUser) {
    return {
      user: this.toPublicProfile(user),
      authenticated: true,
    };
  }

  @NoDevBypass()
  @Get('session')
  getSession(@CurrentUser() user: AuthenticatedUser) {
    return {
      user: this.toPublicProfile(user),
      authenticated: true,
    };
  }

  @NoDevBypass()
  @Get('preferences')
  getPreferences(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getUserPreferences(user.id);
  }

  @NoDevBypass()
  @Patch('preferences')
  updatePreferences(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateUserPreferencesDto,
  ) {
    return this.authService.updateUserPreferences(user.id, dto);
  }

  @NoDevBypass()
  @Get('export')
  async exportData(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ) {
    const payload = await this.authService.exportUserData(user.id);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="lunaria-backup-${stamp}.json"`,
    );
    return payload;
  }

  @Public()
  @Post('demo-login')
  async demoLogin(
    @Body() body: { email?: string } | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    // SEC-10: Disabled in production even if ALLOW_DEV_AUTH_BYPASS is accidentally set.
    if (process.env.NODE_ENV === 'production') {
      throw new NotFoundException();
    }
    const session = await this.authService.generateDemoSession(body?.email);
    if (session?.token) {
      res.cookie('lunaria_token', session.token, {
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/',
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
    }
    return session;
  }

  @Public()
  @Post('logout')
  async logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie('lunaria_token', this.getSessionCookieOptions());
    return { success: true };
  }

  @NoDevBypass()
  @Get('user/:id')
  async getUser(
    @Param('id') id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
  ) {
    if (currentUser.id !== id) {
      throw new UnauthorizedException('Forbidden: cannot access other user profiles');
    }
    return this.toPublicProfile(currentUser);
  }
}
