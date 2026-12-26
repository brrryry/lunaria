import { NestFactory } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import {
  resolveCorsOrigins,
  validateProductionSecrets,
} from './common/startup-config.js';

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const configService = app.get(ConfigService);

  // Trust first proxy hop (Nginx Proxy Manager / Docker bridge / Next.js)
  (app.getHttpAdapter().getInstance() as any).set('trust proxy', 1);

  // Fail hard if critical secrets are not configured in production
  validateProductionSecrets(configService, logger);

  const port = configService.get<number>('PORT') || 3001;
  const isProd = configService.get<string>('NODE_ENV') === 'production';

  // SEC-11: Security headers via helmet
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'https:'],
          connectSrc: ["'self'"],
          frameAncestors: ["'none'"],
        },
      },
      hsts: isProd
        ? { maxAge: 31536000, includeSubDomains: true, preload: true }
        : false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.enableCors({
    origin: resolveCorsOrigins(configService, isProd),
    credentials: true,
  });

  app.use(cookieParser());

  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  await app.listen(port);
  logger.log(`Lunaria API Gateway listening on http://localhost:${port}/api`);
}

bootstrap();
