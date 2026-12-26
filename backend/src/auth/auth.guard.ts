import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthService } from './auth.service.js';
import {
  ALLOW_AGENT_KEY,
  IS_PUBLIC_KEY,
  NO_DEV_BYPASS_KEY,
} from './auth.decorators.js';

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly authService: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const allowAgentKey = Boolean(
      this.reflector.getAllAndOverride<boolean>(ALLOW_AGENT_KEY, [
        context.getHandler(),
        context.getClass(),
      ]),
    );
    const noDevBypass = Boolean(
      this.reflector.getAllAndOverride<boolean>(NO_DEV_BYPASS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]),
    );

    const req = context.switchToHttp().getRequest();
    const user = await this.authService.authenticateRequest(req, {
      allowAgentKey,
      allowDevBypass: !noDevBypass,
    });
    req.authUser = user;
    return true;
  }
}
