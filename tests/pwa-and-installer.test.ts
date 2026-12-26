import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import manifest from '../website/src/app/manifest';
import {
  buildLocalPostgresUrl,
  generateSecrets,
  normalizePlaidEnv,
  parseEnvContent,
  renderEnvFile,
  validatePostgresUrl,
  writeEnvSafely,
} from '../scripts/install-lib.mjs';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('PWA Manifest & Service Worker Contract', () => {
  it('returns a valid standalone PWA manifest with existing icon files on disk', () => {
    const m = manifest();
    expect(m.name).toContain('Lunaria');
    expect(m.short_name).toBe('Lunaria');
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBe('/');
    expect(Array.isArray(m.icons)).toBe(true);
    expect(m.icons!.length).toBeGreaterThanOrEqual(3);

    const sizes = new Set(m.icons!.map((i) => i.sizes));
    expect(sizes.has('192x192')).toBe(true);
    expect(sizes.has('512x512')).toBe(true);
    expect(m.icons!.some((i) => i.purpose === 'maskable')).toBe(true);

    for (const icon of m.icons!) {
      const fullPath = path.join(REPO_ROOT, 'website', 'public', icon.src.replace(/^\//, ''));
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.statSync(fullPath).size).toBeGreaterThan(1000);
    }
  });

  it('ships a syntax-valid sw.js that preserves Web Push and never caches /api/ or /auth/', () => {
    const swPath = path.join(REPO_ROOT, 'website', 'public', 'sw.js');
    const source = fs.readFileSync(swPath, 'utf8');

    // Parse-check syntax without executing browser globals
    expect(() => new vm.Script(source)).not.toThrow();

    expect(source).toContain("addEventListener('push'");
    expect(source).toContain("addEventListener('notificationclick'");
    expect(source).toContain("addEventListener('fetch'");
    expect(source).toContain("url.pathname.startsWith('/api/')");
    expect(source).toContain("url.pathname.startsWith('/auth/')");
    expect(source).toContain('/offline');
    expect(source).not.toContain('/favicon.ico');
  });
});

describe('BYOK Self-Hosted Installer Helpers (scripts/install-lib.mjs)', () => {
  it('generates strong cryptographic secrets and replaces weak defaults while preserving valid existing keys', () => {
    const fresh = generateSecrets({
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      JWT_SECRET: 'lunaria-super-secret-jwt-key-change-in-production',
      LUNARIA_AGENT_API_KEY: 'your_openclaw_agent_api_key_here',
    });

    expect(fresh.ENCRYPTION_KEY).toMatch(/^[0-9a-f]{64}$/);
    expect(fresh.ENCRYPTION_KEY.startsWith('0123456789abcdef')).toBe(false);
    expect(fresh.JWT_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(fresh.LUNARIA_AGENT_API_KEY.startsWith('lunaria_')).toBe(true);

    const preserved = generateSecrets(fresh);
    expect(preserved).toEqual(fresh);
  });

  it('validates PostgreSQL URLs strictly', () => {
    expect(validatePostgresUrl('').valid).toBe(false);
    expect(validatePostgresUrl('mysql://root:pw@localhost:3306/lunaria').valid).toBe(false);
    expect(validatePostgresUrl('postgresql://postgres:pw@localhost:5432').valid).toBe(false);

    const ok = validatePostgresUrl('postgresql://admin:s3cret@db.home.lan:5433/lunaria');
    expect(ok.valid).toBe(true);
    if (ok.valid) {
      expect(ok.host).toBe('db.home.lan');
      expect(ok.port).toBe(5433);
      expect(ok.user).toBe('admin');
      expect(ok.database).toBe('lunaria');
    }
  });

  it('builds local loopback PostgreSQL URLs and normalizes PLAID_ENV', () => {
    expect(
      buildLocalPostgresUrl({ user: 'postgres', password: 'p@ss', port: 5432, database: 'lunaria' }),
    ).toBe('postgresql://postgres:p%40ss@127.0.0.1:5432/lunaria');

    expect(normalizePlaidEnv('production')).toBe('production');
    expect(normalizePlaidEnv('PROD')).toBe('production');
    expect(normalizePlaidEnv('sandbox')).toBe('sandbox');
    expect(normalizePlaidEnv('anything-else')).toBe('sandbox');
  });

  it('renders parseable .env content and backs up existing .env files safely', () => {
    const secrets = generateSecrets();
    const rendered = renderEnvFile({
      DATABASE_URL: 'postgresql://postgres:pw@127.0.0.1:5432/lunaria',
      PLAID_CLIENT_ID: 'client_123',
      PLAID_SECRET: 'secret_456',
      PLAID_ENV: 'sandbox',
      AUTH_WHITELIST_EMAILS: 'owner@example.com',
      ...secrets,
    });

    const parsed = parseEnvContent(rendered);
    expect(parsed.DATABASE_URL).toBe('postgresql://postgres:pw@127.0.0.1:5432/lunaria');
    expect(parsed.PLAID_CLIENT_ID).toBe('client_123');
    expect(parsed.PLAID_SECRET).toBe('secret_456');
    expect(parsed.ENCRYPTION_KEY).toBe(secrets.ENCRYPTION_KEY);
    expect(parsed.NEXT_PUBLIC_API_URL).toBe('/api');
    expect(parsed.AUTH_WHITELIST_ENABLED).toBe('true');

    const openSelfHost = parseEnvContent(
      renderEnvFile({
        DATABASE_URL: 'postgresql://postgres:pw@127.0.0.1:5432/lunaria',
        ...secrets,
      }),
    );
    expect(openSelfHost.AUTH_WHITELIST_ENABLED).toBe('false');
    expect(openSelfHost.AUTH_WHITELIST_EMAILS).toBe('');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lunaria-install-test-'));
    try {
      const envFile = path.join(tmpDir, '.env');
      fs.writeFileSync(envFile, 'OLD=1\n');
      const { backupPath } = writeEnvSafely(envFile, rendered);
      expect(backupPath).not.toBeNull();
      expect(fs.readFileSync(backupPath!, 'utf8')).toBe('OLD=1\n');
      expect(fs.readFileSync(envFile, 'utf8')).toBe(rendered);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
