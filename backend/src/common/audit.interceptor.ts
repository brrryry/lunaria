import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  Inject,
} from '@nestjs/common';
import { Observable, throwError } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import { LunariaDb, auditLogs } from '@lunaria/db';
import { DATABASE_TOKEN } from '../database/database.module.js';

const AUDITED_PREFIXES = [
  '/auth',
  '/agent',
  '/ai',
  '/budget',
  '/categories',
  '/notifications',
  '/transactions',
  '/plaid',
  '/accounts',
];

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

    const pathOnly = url.split('?')[0];
    const isAudited = AUDITED_PREFIXES.some(
      (prefix) =>
        pathOnly === prefix ||
        pathOnly.startsWith(`${prefix}/`) ||
        pathOnly === `/api${prefix}` ||
        pathOnly.startsWith(`/api${prefix}/`),
    );

    const action = `${req.method} ${req.route?.path || pathOnly}`;
    const actorId: string | null = req.authUser?.id ? String(req.authUser.id) : null;
    const ipAddress = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers?.['user-agent'] || null;
    const paramKeys =
      req.params && typeof req.params === 'object' ? Object.keys(req.params) : [];
    const queryKeys =
      req.query && typeof req.query === 'object' ? Object.keys(req.query) : [];

    const writeAudit = async (metadata: Record<string, unknown>) => {
      if (!isAudited) return;
      try {
        await this.db.insert(auditLogs).values({
          actorId,
          action,
          ipAddress: ipAddress ? String(ipAddress) : null,
          userAgent: userAgent ? String(userAgent) : null,
          metadata,
        });
      } catch (err) {
        console.error('Failed to write audit log:', err);
      }
    };

    return next.handle().pipe(
      tap(() => {
        const res = context.switchToHttp().getResponse();
        void writeAudit({
          statusCode: res?.statusCode ?? null,
          authMethod: req.authUser?.authMethod ?? null,
          paramKeys,
          queryKeys,
        });
      }),
      catchError((err: any) => {
        const statusCode =
          typeof err?.getStatus === 'function'
            ? err.getStatus()
            : (err?.status ?? err?.statusCode ?? 500);
        void writeAudit({
          statusCode,
          authMethod: req.authUser?.authMethod ?? null,
          errorName: err?.name ? String(err.name) : 'Error',
          paramKeys,
          queryKeys,
        });
        return throwError(() => err);
      }),
    );
  }
}
