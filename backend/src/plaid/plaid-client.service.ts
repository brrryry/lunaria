import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Configuration, PlaidApi, PlaidEnvironments } from 'plaid';

@Injectable()
export class PlaidClientService {
  private readonly logger = new Logger(PlaidClientService.name);
  readonly client: PlaidApi;

  constructor(private readonly config: ConfigService) {
    const clientId = this.config.get<string>('PLAID_CLIENT_ID');
    const secret = this.config.get<string>('PLAID_SECRET');
    const rawEnv = (this.config.get<string>('PLAID_ENV') || 'sandbox').toLowerCase();

    let basePath = PlaidEnvironments.sandbox;
    if (rawEnv === 'production') {
      basePath = PlaidEnvironments.production;
    } else if (rawEnv === 'development') {
      this.logger.warn(
        'PLAID_ENV is configured as "development". Plaid has retired the development environment. Defaulting to sandbox. Set PLAID_ENV=production for live production.',
      );
      basePath = PlaidEnvironments.sandbox;
    }

    this.logger.log(`Initialized Plaid client on: ${basePath} (PLAID_ENV=${rawEnv})`);

    const configuration = new Configuration({
      basePath,
      baseOptions: {
        headers: {
          'PLAID-CLIENT-ID': clientId || '',
          'PLAID-SECRET': secret || '',
        },
      },
    });

    this.client = new PlaidApi(configuration);
  }
}
