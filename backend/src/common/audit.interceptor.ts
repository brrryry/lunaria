import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Inject,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { LunariaDb, auditLogs } from '@lunaria/db';
import { DATABASE_TOKEN } from '../database/database.module.js';

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    const url = String(req.url || '');
    if (url.includes('/health')) {
      return next.handle();
    }

    const action = `${req.method} ${req.route?.path || url}`;
    // SEC-08: Read verified actor attached upstream by the global AuthGuard
    const actorId: string | null = req.authUser?.id ? String(req.authUser.id) : null;
    const ipAddress = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers?.['user-agent'] || null;

    return next.handle().pipe(
      tap(async () => {
        if (
          url.includes('/transactions') ||
          url.includes('/plaid') ||
          url.includes('/accounts')
        ) {
          try {
            await this.db.insert(auditLogs).values({
              actorId,
              action,
              ipAddress: ipAddress ? String(ipAddress) : null,
              userAgent: userAgent ? String(userAgent) : null,
              metadata: {
                query: req.query,
                params: req.params,
                authMethod: req.authUser?.authMethod ?? null,
              },
            });
          } catch (err) {
            console.error('Failed to write audit log:', err);
          }
        }
      }),
    );
  }
}
