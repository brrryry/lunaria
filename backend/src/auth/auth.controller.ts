import {
  Body,
  Controller,
  Get,
  Logger,
  NotFoundException,
  Param,
  Post,
  Query,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Response } from 'express';
import { AuthService } from './auth.service.js';
import {
  AuthenticatedUser,
  CurrentUser,
  NoDevBypass,
  Public,
} from './auth.decorators.js';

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
  googleAuth(
    @Res() res: Response,
    @Query('redirect_to') redirectTo?: string,
  ) {
    try {
      const url = this.authService.generateGoogleAuthUrl(redirectTo);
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
    @Query('state') _state: string,
    @Res() res: Response,
  ) {
    const callbackUrl = this.sanitizeCallbackUrl();
    const separator = callbackUrl.includes('?') ? '&' : '?';

    if (error || !code) {
      const safeError = error === 'access_denied' ? 'access_denied' : 'oauth_error';
      return res.redirect(`${callbackUrl}${separator}error=${safeError}`);
    }

    try {
      const profile = await this.authService.exchangeGoogleCode(code);

      if (!this.authService.isEmailWhitelisted(profile.email)) {
        return res.redirect(
          `${callbackUrl}${separator}error=unauthorized_email&email=${encodeURIComponent(
            profile.email,
          )}`,
        );
      }

      const user = await this.authService.upsertGoogleUser(profile);
      const token = this.authService.createJwtToken(user);

      // SEC-06: Set HttpOnly, Secure, SameSite=Lax cookie directly on server response.
      const isProd = process.env.NODE_ENV === 'production';
      res.cookie('lunaria_token', token, {
        httpOnly: true,
        secure: isProd,
        sameSite: 'lax',
        path: '/',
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
    res.clearCookie('lunaria_token', { path: '/' });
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
