import { describe, it, expect, vi } from 'vitest';
import { EncryptionService } from '../backend/src/common/encryption.service';

function createConfig(encryptionKey?: string) {
  return {
    get: vi.fn((key: string) =>
      key === 'ENCRYPTION_KEY' ? encryptionKey : undefined,
    ),
  } as any;
}

describe('EncryptionService', () => {
  const service = new EncryptionService(createConfig('test-encryption-key-alpha-123456'));

  it('round-trips ASCII, unicode, and empty strings', () => {
    const samples = [
      'access-sandbox-token-12345',
      'hello 🌍 café 日本語',
      '',
    ];

    for (const plaintext of samples) {
      const encrypted = service.encrypt(plaintext);
      expect(encrypted).not.toBe(plaintext);
      expect(encrypted.split(':')).toHaveLength(3);
      expect(service.decrypt(encrypted)).toBe(plaintext);
    }
  });

  it('uses a unique IV per encryption', () => {
    const first = service.encrypt('same-secret-value');
    const second = service.encrypt('same-secret-value');

    expect(first).not.toBe(second);
    expect(first.split(':')[0]).not.toBe(second.split(':')[0]);
    expect(service.decrypt(first)).toBe('same-secret-value');
    expect(service.decrypt(second)).toBe('same-secret-value');
  });

  it('throws on tampered ciphertext', () => {
    const [iv, tag, data] = service.encrypt('sensitive-payload').split(':');
    const flipped = (parseInt(data.slice(0, 2), 16) ^ 0xff)
      .toString(16)
      .padStart(2, '0');
    const tampered = `${iv}:${tag}:${flipped}${data.slice(2)}`;

    expect(() => service.decrypt(tampered)).toThrow();
  });

  it('throws on tampered auth tag', () => {
    const [iv, tag, data] = service.encrypt('sensitive-payload').split(':');
    const flipped = (parseInt(tag.slice(0, 2), 16) ^ 0xff)
      .toString(16)
      .padStart(2, '0');
    const tampered = `${iv}:${flipped}${tag.slice(2)}:${data}`;

    expect(() => service.decrypt(tampered)).toThrow();
  });

  it('throws on malformed ciphertext format', () => {
    expect(() => service.decrypt('not-valid')).toThrow('Invalid ciphertext format');
    expect(() => service.decrypt('only:two')).toThrow('Invalid ciphertext format');
    expect(() => service.decrypt('a:b:c:d')).toThrow('Invalid ciphertext format');
  });

  it('throws when decrypting with a different key', () => {
    const otherService = new EncryptionService(createConfig('different-encryption-key-beta-999'));
    const encrypted = service.encrypt('access-token-secret');

    expect(() => otherService.decrypt(encrypted)).toThrow();
  });
});
