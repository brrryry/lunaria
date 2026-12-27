import type { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { isWhitelistEnabled } from '../auth/whitelist.util.js';

const DEV_CORS_ORIGINS = [
  'http://localhost:3000',
  'http://localhost:3003',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3003',
];

const PLACEHOLDER_AGENT_API_KEY = 'your_openclaw_agent_api_key_here';

export function isDevOrTest(...args: [env?: string | undefined]): boolean {
  const env = args.length > 0 ? args[0] : process.env.NODE_ENV;
  return env === 'development' || env === 'test';
}

export function resolveCorsOrigins(
  configService: ConfigService,
  isProd: boolean,
): string[] {
  const configuredOrigins = (configService.get<string>('CORS_ORIGIN') || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (isProd) {
    return configuredOrigins;
  }

  return [...DEV_CORS_ORIGINS, ...configuredOrigins];
}

export function validateProductionSecrets(
  configService: ConfigService,
  logger: Logger,
): void {
  if (isDevOrTest()) return;

  const errors: string[] = [];

  const jwtSecret = configService.get<string>('JWT_SECRET') || '';
  if (!jwtSecret || jwtSecret.length < 32 || jwtSecret.includes('lunaria-super-secret')) {
    errors.push('JWT_SECRET must be set to a cryptographically random value of at least 32 characters in production');
  }

  const encKey = configService.get<string>('ENCRYPTION_KEY') || '';
  if (!encKey || encKey.length < 32 || encKey.startsWith('0123456789abcdef')) {
    errors.push('ENCRYPTION_KEY must be set to a cryptographically random value of at least 32 characters in production (all stored Plaid tokens depend on this)');
  }

  const agentApiKey = (configService.get<string>('LUNARIA_AGENT_API_KEY') || '').trim();
  if (
    agentApiKey &&
    (agentApiKey.length < 32 ||
      agentApiKey === PLACEHOLDER_AGENT_API_KEY ||
      agentApiKey.startsWith('your_'))
  ) {
    errors.push('LUNARIA_AGENT_API_KEY must be a non-placeholder value of at least 32 characters when set in production');
  }

  const dbUrl = configService.get<string>('DATABASE_URL') || '';
  if (!dbUrl || dbUrl.includes('postgres:postgres@')) {
    errors.push('DATABASE_URL must be set with non-default credentials in production');
  }

  const allowBypass = configService.get<string>('ALLOW_DEV_AUTH_BYPASS');
  if (allowBypass === 'true') {
    errors.push('ALLOW_DEV_AUTH_BYPASS must be set to false in production');
  }

  const whitelistEnabled = isWhitelistEnabled(
    configService.get<string>('AUTH_WHITELIST_ENABLED'),
  );
  const whitelist = configService.get<string>('AUTH_WHITELIST_EMAILS') || '';
  if (whitelistEnabled && !whitelist.trim()) {
    errors.push(
      'AUTH_WHITELIST_EMAILS must be set to restrict access to authorized family/user emails in production (or set AUTH_WHITELIST_ENABLED=false for open self-hosted mode)',
    );
  }

  const corsOrigins = resolveCorsOrigins(configService, true);
  if (corsOrigins.length === 0) {
    errors.push('CORS_ORIGIN must be set to at least one allowed origin in production');
  }

  if (errors.length > 0) {
    logger.error('=== FATAL: PRODUCTION SECRETS NOT CONFIGURED ===');
    for (const err of errors) {
      logger.error(`  - ${err}`);
    }
    logger.error('Generate secrets with: openssl rand -hex 32');
    process.exit(1);
  }
}
