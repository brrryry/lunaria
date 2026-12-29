import {
  Controller,
  Get,
  Inject,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import { sql } from 'drizzle-orm';
import { LunariaDb } from '@lunaria/db';
import { DATABASE_TOKEN } from '../database/database.module.js';
import { OpsAlertsService } from '../common/ops-alerts.service.js';
import { Public } from '../auth/auth.decorators.js';
import {
  getWhitelistStatus,
  isWhitelistEnabled,
} from '../auth/whitelist.util.js';

@Controller('health')
export class HealthController {
  constructor(
    @Inject(DATABASE_TOKEN)
    private readonly db: LunariaDb,
    private readonly configService: ConfigService,
    @Optional()
    private readonly opsAlerts?: OpsAlertsService,
  ) {}

  @Public()
  @SkipThrottle()
  @Get()
  async checkHealth() {
    const rawWhitelist =
      this.configService.get<string>('AUTH_WHITELIST_EMAILS') || '';
    const whitelistEnabled = isWhitelistEnabled(
      this.configService.get<string>('AUTH_WHITELIST_ENABLED'),
    );
    const isProd = process.env.NODE_ENV === 'production';
    const authWhitelist = getWhitelistStatus(
      rawWhitelist,
      isProd,
      whitelistEnabled,
    );

    let dbUp = false;
    try {
      await Promise.race([
        this.db.execute(sql`SELECT 1`),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('DB health timeout')), 2000),
        ),
      ]);
      dbUp = true;
    } catch {
      dbUp = false;
    }

    const payload = {
      status: dbUp ? 'ok' : 'degraded',
      service: 'lunaria-backend',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      checks: {
        database: dbUp ? 'up' : 'down',
        authWhitelist,
        opsAlertsConfigured: Boolean(this.opsAlerts?.isConfigured()),
      },
    };

    if (!dbUp) {
      throw new ServiceUnavailableException(payload);
    }

    return payload;
  }
}
