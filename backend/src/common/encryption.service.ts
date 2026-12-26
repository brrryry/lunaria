import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import { isDevOrTest } from './startup-config.js';

@Injectable()
export class EncryptionService {
  private readonly key: Buffer;

  constructor(private readonly configService: ConfigService) {
    const configuredKey = this.configService.get<string>('ENCRYPTION_KEY') || '';
    if (
      !isDevOrTest() &&
      (!configuredKey ||
        configuredKey.length < 32 ||
        configuredKey.startsWith('0123456789abcdef'))
    ) {
      throw new Error(
        'ENCRYPTION_KEY must be set to a cryptographically random value of at least 32 characters',
      );
    }
    const rawKey =
      configuredKey ||
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    // Ensure exactly 32 bytes for AES-256 regardless of raw passphrase or hex format
    this.key = createHash('sha256').update(rawKey).digest();
  }

  encrypt(plaintext: string): string {
    const iv = randomBytes(12); // 96 bits IV for AES-GCM
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);

    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf8'),
      cipher.final(),
    ]);

    const tag = cipher.getAuthTag();

    // Format: iv:tag:encrypted
    return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
  }

  decrypt(ciphertext: string): string {
    const parts = ciphertext.split(':');
    if (parts.length !== 3) {
      throw new Error('Invalid ciphertext format');
    }

    const [ivHex, tagHex, encryptedHex] = parts;
    const iv = Buffer.from(ivHex, 'hex');
    const tag = Buffer.from(tagHex, 'hex');
    const encrypted = Buffer.from(encryptedHex, 'hex');

    if (iv.length !== 12 || tag.length !== 16) {
      throw new Error('Invalid ciphertext format');
    }

    const decipher = createDecipheriv('aes-256-gcm', this.key, iv, {
      authTagLength: 16,
    });
    decipher.setAuthTag(tag);

    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);

    return decrypted.toString('utf8');
  }
}
