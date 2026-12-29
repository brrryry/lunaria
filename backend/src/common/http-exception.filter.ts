import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { OpsAlertsService } from './ops-alerts.service.js';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly opsAlerts: OpsAlertsService) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const rawUrl = request?.originalUrl || request?.url || '/';
    const cleanPath = rawUrl.split('?')[0];
    const method = request?.method || 'UNKNOWN';
    const timestamp = new Date().toISOString();

    if (status >= 500) {
      const errMsg =
        exception instanceof Error ? exception.message : String(exception);
      const errStack = exception instanceof Error ? exception.stack : undefined;
      this.logger.error(`${method} ${cleanPath} -> ${status}: ${errMsg}`, errStack);

      void this.opsAlerts.notifyError({
        severity: 'error',
        title: `HTTP ${status} Internal Server Error`,
        message: errMsg || 'Unexpected server error',
        source: 'http-exception-filter',
        statusCode: status,
        path: cleanPath,
        method,
      });
    }

    if (exception instanceof HttpException) {
      const exceptionBody = exception.getResponse();
      if (exceptionBody && typeof exceptionBody === 'object') {
        response.status(status).json(exceptionBody);
        return;
      }
      response.status(status).json({
        statusCode: status,
        message: String(exceptionBody),
        timestamp,
        path: cleanPath,
      });
      return;
    }

    response.status(status).json({
      statusCode: status,
      message: 'Internal server error',
      timestamp,
      path: cleanPath,
    });
  }
}
