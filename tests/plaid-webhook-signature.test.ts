import { describe, it, expect, vi, afterEach } from 'vitest';
import * as crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { UnauthorizedException } from '../backend/node_modules/@nestjs/common/index.js';
import { PlaidWebhookService } from '../backend/src/plaid/plaid-webhook.service';

function generateEcKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
    namedCurve: 'prime256v1',
  });
  const jwk = publicKey.export({ format: 'jwk' });
  return { publicKey, privateKey, jwk };
}

function sha256Hex(rawBody: string): string {
  return crypto.createHash('sha256').update(rawBody).digest('hex');
}

function signWebhookJwt(
  privateKey: crypto.KeyObject,
  rawBody: string,
  options: { kid?: string; iat?: number; requestBodySha256?: string | null } = {},
) {
  const now = Math.floor(Date.now() / 1000);
  const payload: Record<string, unknown> = {
    iat: options.iat ?? now,
  };
  if (options.requestBodySha256 !== null) {
    payload.request_body_sha256 = options.requestBodySha256 ?? sha256Hex(rawBody);
  }
  return jwt.sign(payload, privateKey, {
    algorithm: 'ES256',
    keyid: options.kid ?? 'key-1',
  });
}

function createService(keysById: Record<string, crypto.JsonWebKey>) {
  const webhookVerificationKeyGet = vi.fn(async ({ key_id }: { key_id: string }) => {
    const jwk = keysById[key_id];
    if (!jwk) {
      throw new Error(`Unknown kid: ${key_id}`);
    }
    return { data: { key: jwk } };
  });

  const service = new PlaidWebhookService(
    { client: { webhookVerificationKeyGet } } as any,
    {} as any,
    {} as any,
    {} as any,
    {} as any,
  );

  return { service, webhookVerificationKeyGet };
}

describe('PlaidWebhookService.verifyWebhookSignature', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    vi.restoreAllMocks();
  });

  it('accepts a valid ES256 signed JWT with matching rawBody SHA-256', async () => {
    const keyId = '11111111-1111-4111-8111-111111111111';
    const { privateKey, jwk } = generateEcKeyPair();
    const { service, webhookVerificationKeyGet } = createService({ [keyId]: jwk });
    const rawBody = JSON.stringify({ webhook_type: 'TRANSACTIONS', item_id: 'item-1' });
    const token = signWebhookJwt(privateKey, rawBody, { kid: keyId });

    await expect(service.verifyWebhookSignature(token, rawBody)).resolves.toBe(true);
    expect(webhookVerificationKeyGet).toHaveBeenCalledTimes(1);
    expect(webhookVerificationKeyGet).toHaveBeenCalledWith({ key_id: keyId });
  });

  it('rejects tampered rawBody', async () => {
    const { privateKey, jwk } = generateEcKeyPair();
    const { service } = createService({ 'key-1': jwk });
    const originalBody = JSON.stringify({ webhook_type: 'TRANSACTIONS', item_id: 'item-1' });
    const tamperedBody = JSON.stringify({ webhook_type: 'TRANSACTIONS', item_id: 'item-2' });
    const token = signWebhookJwt(privateKey, originalBody, { kid: 'key-1' });

    await expect(
      service.verifyWebhookSignature(token, tamperedBody),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects expired JWT with iat older than 5 minutes', async () => {
    const { privateKey, jwk } = generateEcKeyPair();
    const { service } = createService({ 'key-1': jwk });
    const rawBody = JSON.stringify({ webhook_type: 'ITEM', item_id: 'item-1' });
    const staleIat = Math.floor(Date.now() / 1000) - 360;
    const token = signWebhookJwt(privateKey, rawBody, { kid: 'key-1', iat: staleIat });

    await expect(
      service.verifyWebhookSignature(token, rawBody),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects JWT signed with a different EC key', async () => {
    const registered = generateEcKeyPair();
    const attacker = generateEcKeyPair();
    const { service } = createService({ 'key-1': registered.jwk });
    const rawBody = JSON.stringify({ webhook_type: 'TRANSACTIONS', item_id: 'item-1' });
    const forgedToken = signWebhookJwt(attacker.privateKey, rawBody, { kid: 'key-1' });

    await expect(
      service.verifyWebhookSignature(forgedToken, rawBody),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('caches key lookups per kid', async () => {
    const kidA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const kidB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const first = generateEcKeyPair();
    const second = generateEcKeyPair();
    const { service, webhookVerificationKeyGet } = createService({
      [kidA]: first.jwk,
      [kidB]: second.jwk,
    });
    const rawBody = JSON.stringify({ ok: true });

    const tokenA1 = signWebhookJwt(first.privateKey, rawBody, { kid: kidA });
    const tokenA2 = signWebhookJwt(first.privateKey, rawBody, { kid: kidA });
    const tokenB = signWebhookJwt(second.privateKey, rawBody, { kid: kidB });

    await expect(service.verifyWebhookSignature(tokenA1, rawBody)).resolves.toBe(true);
    await expect(service.verifyWebhookSignature(tokenA2, rawBody)).resolves.toBe(true);
    expect(webhookVerificationKeyGet).toHaveBeenCalledTimes(1);

    await expect(service.verifyWebhookSignature(tokenB, rawBody)).resolves.toBe(true);
    expect(webhookVerificationKeyGet).toHaveBeenCalledTimes(2);
    expect(webhookVerificationKeyGet).toHaveBeenNthCalledWith(2, { key_id: kidB });
  });

  it('rejects missing verification header in production', async () => {
    process.env.NODE_ENV = 'production';
    const { service } = createService({});

    await expect(service.verifyWebhookSignature(undefined, '{}')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects JWT missing request_body_sha256 claim', async () => {
    const { privateKey, jwk } = generateEcKeyPair();
    const { service } = createService({ 'key-1': jwk });
    const rawBody = JSON.stringify({ ok: true });
    const token = signWebhookJwt(privateKey, rawBody, {
      kid: 'key-1',
      requestBodySha256: null,
    });

    await expect(
      service.verifyWebhookSignature(token, rawBody),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('rejects malformed header without kid', async () => {
    const { service } = createService({});

    await expect(
      service.verifyWebhookSignature('not-a-jwt', '{}'),
    ).rejects.toThrow(UnauthorizedException);
  });
});
