import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AuthService } from '../backend/src/auth/auth.service';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const LUNARIA_SCRIPT = path.join(REPO_ROOT, 'openclaw-skill', 'lunaria.sh');
const OPENCLAW_README = path.join(REPO_ROOT, 'openclaw-skill', 'README.md');
const OPENCLAW_SKILL = path.join(REPO_ROOT, 'openclaw-skill', 'SKILL.md');

function resolveUsableBash(): string | null {
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Git\\bin\\bash.exe',
          'C:\\Program Files\\Git\\usr\\bin\\bash.exe',
          'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
          'bash',
        ]
      : ['bash'];

  for (const candidate of candidates) {
    if (
      process.platform === 'win32' &&
      path.isAbsolute(candidate) &&
      !fs.existsSync(candidate)
    ) {
      continue;
    }
    const probe = spawnSync(candidate, ['-c', 'echo ok'], {
      encoding: 'utf8',
      timeout: 5000,
    });
    if (!probe.error && probe.status === 0 && probe.stdout.trim() === 'ok') {
      return candidate;
    }
  }

  return null;
}

const USABLE_BASH = resolveUsableBash();

function runScript(
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  if (!USABLE_BASH) {
    return Promise.reject(new Error('No usable bash executable available in this environment'));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(USABLE_BASH, [LUNARIA_SCRIPT, ...args], { env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

interface FakeUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  currency: string;
  createdAt: Date;
}

function extractParamValues(node: unknown, out: unknown[] = []): unknown[] {
  if (!node || typeof node !== 'object') return out;
  const record = node as Record<string, unknown>;
  if (Array.isArray(record.queryChunks)) {
    for (const chunk of record.queryChunks) {
      extractParamValues(chunk, out);
    }
    return out;
  }
  if ('value' in record && !Array.isArray(record.value)) {
    out.push(record.value);
  }
  return out;
}

function createFakeDb(rows: FakeUser[]) {
  const queriedEmails: string[] = [];

  const db = {
    select: () => ({
      from: () => ({
        where: (condition: unknown) => {
          const params = extractParamValues(condition);
          const emailParam = params.find((p): p is string => typeof p === 'string');
          if (emailParam !== undefined) {
            queriedEmails.push(emailParam);
          }
          return {
            limit: async (n: number) =>
              rows
                .filter((r) => r.email.toLowerCase() === (emailParam ?? '').toLowerCase())
                .slice(0, n),
          };
        },
        orderBy: () => ({
          limit: async (n: number) =>
            [...rows]
              .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
              .slice(0, n),
        }),
        limit: async (n: number) => rows.slice(0, n),
      }),
    }),
  };

  return { db, queriedEmails };
}

function createFakeConfig(values: Record<string, string | undefined>) {
  return {
    get: <T = string>(key: string): T | undefined => values[key] as T | undefined,
  };
}

describe('Agent authentication defaults', () => {
  const originalAgentKey = process.env.LUNARIA_AGENT_API_KEY;
  const originalAgentEmail = process.env.LUNARIA_AGENT_USER_EMAIL;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.NODE_ENV = 'test';
    delete process.env.LUNARIA_AGENT_API_KEY;
    delete process.env.LUNARIA_AGENT_USER_EMAIL;
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalAgentKey === undefined) {
      delete process.env.LUNARIA_AGENT_API_KEY;
    } else {
      process.env.LUNARIA_AGENT_API_KEY = originalAgentKey;
    }
    if (originalAgentEmail === undefined) {
      delete process.env.LUNARIA_AGENT_USER_EMAIL;
    } else {
      process.env.LUNARIA_AGENT_USER_EMAIL = originalAgentEmail;
    }
  });

  it('resolves the primary user without querying a hardcoded personal email when LUNARIA_AGENT_USER_EMAIL is unset', async () => {
    const { db, queriedEmails } = createFakeDb([
      {
        id: 'primary-user-id',
        email: 'owner@example.com',
        fullName: 'Primary Owner',
        avatarUrl: null,
        currency: 'USD',
        createdAt: new Date('2025-01-01T00:00:00Z'),
      },
      {
        id: 'leaked-personal-user-id',
        email: 'thisisbryanchan@gmail.com',
        fullName: 'Personal Account',
        avatarUrl: null,
        currency: 'USD',
        createdAt: new Date('2025-02-01T00:00:00Z'),
      },
    ]);

    const config = createFakeConfig({
      LUNARIA_AGENT_API_KEY: 'test-agent-key-123456',
    });

    const authService = new AuthService(db as any, config as any);
    const authUser = await authService.authenticateRequest(
      { headers: { 'x-api-key': 'test-agent-key-123456' } },
      { allowAgentKey: true },
    );

    expect(queriedEmails).not.toContain('thisisbryanchan@gmail.com');
    expect(queriedEmails).toHaveLength(0);
    expect(authUser.id).toBe('primary-user-id');
    expect(authUser.authMethod).toBe('agent_key');
  });

  it('resolves the configured email user when LUNARIA_AGENT_USER_EMAIL is explicitly set', async () => {
    const { db, queriedEmails } = createFakeDb([
      {
        id: 'primary-user-id',
        email: 'owner@example.com',
        fullName: 'Primary Owner',
        avatarUrl: null,
        currency: 'USD',
        createdAt: new Date('2025-01-01T00:00:00Z'),
      },
      {
        id: 'configured-agent-user-id',
        email: 'agent@example.com',
        fullName: 'Configured Agent',
        avatarUrl: null,
        currency: 'USD',
        createdAt: new Date('2025-03-01T00:00:00Z'),
      },
    ]);

    const config = createFakeConfig({
      LUNARIA_AGENT_API_KEY: 'test-agent-key-123456',
      LUNARIA_AGENT_USER_EMAIL: '  Agent@Example.com  ',
    });

    const authService = new AuthService(db as any, config as any);
    const authUser = await authService.authenticateRequest(
      { headers: { 'x-api-key': 'test-agent-key-123456' } },
      { allowAgentKey: true },
    );

    expect(queriedEmails).toEqual(['agent@example.com']);
    expect(authUser.id).toBe('configured-agent-user-id');
    expect(authUser.authMethod).toBe('agent_key');
  });
});

describe('openclaw-skill static hygiene and key guard', () => {
  it('removes hardcoded personal paths and default API keys from openclaw-skill files', () => {
    const script = fs.readFileSync(LUNARIA_SCRIPT, 'utf8');
    const readme = fs.readFileSync(OPENCLAW_README, 'utf8');
    const skill = fs.readFileSync(OPENCLAW_SKILL, 'utf8');

    for (const content of [script, readme, skill]) {
      expect(content).not.toContain('lunaria_sec_53709a29af6c6dca6ef9050c4da79eb4');
      expect(content).not.toContain('/home/kitsu_');
    }

    const keyCheckIndex = script.indexOf('${API_KEY//[[:space:]]/}');
    const curlProbeIndex = script.indexOf('curl -s');
    expect(keyCheckIndex).toBeGreaterThan(-1);
    expect(curlProbeIndex).toBeGreaterThan(keyCheckIndex);
  });
});

describe.skipIf(!USABLE_BASH)('openclaw-skill/lunaria.sh API key requirement', () => {
  it('exits non-zero with a JSON error and makes no request when LUNARIA_AGENT_API_KEY is unset', async () => {
    const receivedHeaders: Array<http.IncomingHttpHeaders> = [];
    const server = http.createServer((req, res) => {
      receivedHeaders.push(req.headers);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Failed to bind ephemeral test HTTP server');
    }

    try {
      const env = { ...process.env, LUNARIA_URL: `http://127.0.0.1:${address.port}/api` };
      delete env.LUNARIA_AGENT_API_KEY;

      const result = await runScript(['info'], env);

      expect(result.status).not.toBe(0);
      expect(receivedHeaders).toHaveLength(0);

      const output = (result.stdout || result.stderr).trim();
      const parsed = JSON.parse(output);
      expect(typeof parsed.error).toBe('string');
      expect(parsed.error).toContain('LUNARIA_AGENT_API_KEY');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('exits non-zero with a JSON error and makes no request when LUNARIA_AGENT_API_KEY is whitespace only', async () => {
    const receivedHeaders: Array<http.IncomingHttpHeaders> = [];
    const server = http.createServer((req, res) => {
      receivedHeaders.push(req.headers);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Failed to bind ephemeral test HTTP server');
    }

    try {
      const env = {
        ...process.env,
        LUNARIA_URL: `http://127.0.0.1:${address.port}/api`,
        LUNARIA_AGENT_API_KEY: '   \t  ',
      };

      const result = await runScript(['info'], env);

      expect(result.status).not.toBe(0);
      expect(receivedHeaders).toHaveLength(0);

      const output = (result.stdout || result.stderr).trim();
      const parsed = JSON.parse(output);
      expect(typeof parsed.error).toBe('string');
      expect(parsed.error).toContain('LUNARIA_AGENT_API_KEY');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('sends the provided LUNARIA_AGENT_API_KEY header when configured', async () => {
    const receivedHeaders: Array<http.IncomingHttpHeaders> = [];
    const server = http.createServer((req, res) => {
      receivedHeaders.push(req.headers);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Failed to bind ephemeral test HTTP server');
    }

    try {
      const env = {
        ...process.env,
        LUNARIA_URL: `http://127.0.0.1:${address.port}/api`,
        LUNARIA_AGENT_API_KEY: 'custom-runtime-agent-key',
      };

      const result = await runScript(['info'], env);

      expect(result.status).toBe(0);
      expect(receivedHeaders).toHaveLength(1);
      expect(receivedHeaders[0]['x-api-key']).toBe('custom-runtime-agent-key');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
