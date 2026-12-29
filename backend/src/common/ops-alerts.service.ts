import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

export interface OpsAlertPayload {
  severity?: 'error' | 'warning' | 'info';
  title: string;
  message: string;
  source: string;
  statusCode?: number;
  path?: string;
  method?: string;
}

@Injectable()
export class OpsAlertsService {
  private readonly logger = new Logger(OpsAlertsService.name);
  private readonly webhookUrl: string;
  private readonly cooldownMs: number;
  private readonly lastSentByFingerprint = new Map<string, number>();

  constructor(
    @Optional()
    private readonly configService?: ConfigService,
  ) {
    this.webhookUrl = (
      this.configService?.get<string>('OPS_ALERT_WEBHOOK_URL') ||
      process.env.OPS_ALERT_WEBHOOK_URL ||
      ''
    ).trim();
    const rawCooldown = Number(
      this.configService?.get<string>('OPS_ALERT_COOLDOWN_MS') ||
        process.env.OPS_ALERT_COOLDOWN_MS ||
        300_000,
    );
    this.cooldownMs = Number.isFinite(rawCooldown) && rawCooldown >= 0 ? rawCooldown : 300_000;
  }

  isConfigured(): boolean {
    return Boolean(this.webhookUrl);
  }

  async notifyError(alert: OpsAlertPayload): Promise<boolean> {
    if (!this.webhookUrl) {
      return false;
    }

    const now = Date.now();
    const fingerprint = `${alert.source}:${alert.statusCode ?? ''}:${alert.path ?? ''}:${alert.message.slice(0, 80)}`;
    const lastSent = this.lastSentByFingerprint.get(fingerprint);
    if (lastSent !== undefined && now - lastSent < this.cooldownMs) {
      return false;
    }

    if (this.lastSentByFingerprint.size >= 200) {
      this.lastSentByFingerprint.clear();
    }
    this.lastSentByFingerprint.set(fingerprint, now);

    const payload = this.formatWebhookPayload(alert);

    try {
      const response = await fetch(this.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        this.logger.warn(
          `Ops alert webhook returned HTTP ${response.status} for ${alert.source}`,
        );
        return false;
      }
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Failed to send ops alert webhook: ${msg}`);
      return false;
    }
  }

  private formatWebhookPayload(alert: OpsAlertPayload): Record<string, unknown> {
    const severity = alert.severity || 'error';
    const timestamp = new Date().toISOString();
    const safeMessage = alert.message.slice(0, 1000);
    const routeLabel =
      alert.method && alert.path
        ? `${alert.method} ${alert.path}`
        : alert.path || undefined;

    if (
      this.webhookUrl.includes('discord.com/api/webhooks') ||
      this.webhookUrl.includes('discordapp.com/api/webhooks')
    ) {
      const color =
        severity === 'error' ? 0xef4444 : severity === 'warning' ? 0xf59e0b : 0x10b981;
      const fields: Array<{ name: string; value: string; inline: boolean }> = [
        { name: 'Source', value: alert.source, inline: true },
      ];
      if (alert.statusCode !== undefined) {
        fields.push({ name: 'Status', value: String(alert.statusCode), inline: true });
      }
      if (routeLabel) {
        fields.push({ name: 'Route', value: routeLabel, inline: false });
      }

      return {
        content: `[lunaria-backend] ${alert.title}`,
        embeds: [
          {
            title: alert.title,
            description: safeMessage,
            color,
            fields,
            timestamp,
          },
        ],
      };
    }

    if (this.webhookUrl.includes('hooks.slack.com')) {
      const details = [
        `*[lunaria-backend] ${alert.title}*`,
        safeMessage,
        `Source: \`${alert.source}\`${alert.statusCode !== undefined ? ` | Status: \`${alert.statusCode}\`` : ''}${routeLabel ? ` | Route: \`${routeLabel}\`` : ''}`,
      ].join('\n');
      return { text: details };
    }

    return {
      service: 'lunaria-backend',
      severity,
      title: alert.title,
      message: safeMessage,
      source: alert.source,
      statusCode: alert.statusCode,
      path: alert.path,
      method: alert.method,
      timestamp,
    };
  }
}
