import { describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const LUNARIA_SCRIPT = path.join(REPO_ROOT, 'openclaw-skill', 'lunaria.sh');
const DEPLOY_SCRIPT = path.join(REPO_ROOT, 'scripts', 'deploy-nas.sh');
const DOCKERIGNORE_FILE = path.join(REPO_ROOT, '.dockerignore');
const DOCKER_COMPOSE_FILE = path.join(REPO_ROOT, 'docker-compose.yml');

interface CapturedRequest {
  method: string | undefined;
  url: string | undefined;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function runBash(
  scriptPath: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('bash', [scriptPath, ...args], { env });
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

async function withTestServer<T>(
  fn: (baseUrl: string, requests: CapturedRequest[]) => Promise<T>,
): Promise<T> {
  const requests: CapturedRequest[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      requests.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  if (!address || typeof address === 'string') {
    server.close();
    throw new Error('Failed to bind ephemeral test HTTP server');
  }

  try {
    return await fn(`http://127.0.0.1:${address.port}/api`, requests);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function extractComposeServiceBlock(composeText: string, serviceName: string): string {
  const lines = composeText.split(/\r?\n/);
  const startIdx = lines.findIndex((line) => line === `  ${serviceName}:`);
  if (startIdx === -1) {
    throw new Error(`Service "${serviceName}" not found in docker-compose.yml`);
  }
  const block: string[] = [];
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[a-zA-Z0-9_-]+:/.test(line) || /^  [a-zA-Z0-9_-]+:/.test(line)) {
      break;
    }
    block.push(line);
  }
  return block.join('\n');
}

describe('Docker configuration hardening', () => {
  it('excludes .env files while allowing .env.example in .dockerignore', () => {
    const lines = fs
      .readFileSync(DOCKERIGNORE_FILE, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('#'));

    expect(lines).toContain('.env');
    expect(lines).toContain('.env.*');
    expect(lines).toContain('!.env.example');
    expect(lines.indexOf('!.env.example')).toBeGreaterThan(lines.indexOf('.env.*'));
  });

  it('removes env_file from website service and binds port 3003 to loopback', () => {
    const compose = fs.readFileSync(DOCKER_COMPOSE_FILE, 'utf8');
    const websiteBlock = extractComposeServiceBlock(compose, 'website');

    expect(websiteBlock).not.toMatch(/^\s*env_file:/m);
    expect(websiteBlock).toMatch(/^\s*-\s*["']?127\.0\.0\.1:3003:3000["']?\s*$/m);
    expect(websiteBlock).not.toMatch(/^\s*-\s*["']?3003:3000["']?\s*$/m);
    expect(websiteBlock).toContain('NODE_ENV=production');
    expect(websiteBlock).toContain('PORT=3000');
    expect(websiteBlock).toContain('INTERNAL_API_URL=${INTERNAL_API_URL:-http://backend:3001}');
  });
});

describe('scripts/deploy-nas.sh hardening', () => {
  it('passes bash -n syntax check', () => {
    const check = spawnSync('bash', ['-n', DEPLOY_SCRIPT], { encoding: 'utf8' });
    expect(check.status).toBe(0);
    expect(check.stderr).toBe('');
  });

  it('uses StrictHostKeyChecking=accept-new and refuses to copy .env.example', () => {
    const content = fs.readFileSync(DEPLOY_SCRIPT, 'utf8');

    expect(content).not.toContain('StrictHostKeyChecking=no');
    expect(content).toContain('StrictHostKeyChecking=accept-new');
    expect(content).not.toContain('cp .env.example .env');
    expect(content).toMatch(/printf\s+-v\s+REMOTE_NAS_PATH\s+'%q'\s+"\$NAS_PATH"/);
    expect(content).not.toContain("'${NAS_PATH}'");
    expect(content).toMatch(/if\s+\[\s*!\s*-f\s+\.env\s*\];\s*then[\s\S]*?exit 1/);
  });
});

describe('openclaw-skill/lunaria.sh hardening', () => {
  it('passes bash -n syntax check', () => {
    const check = spawnSync('bash', ['-n', LUNARIA_SCRIPT], { encoding: 'utf8' });
    expect(check.status).toBe(0);
    expect(check.stderr).toBe('');
  });

  it('safely JSON-encodes categorize payloads with quotes, backslashes, newlines, and injection attempts', async () => {
    await withTestServer(async (baseUrl, requests) => {
      const injectedCategory = 'Dining","applyToMerchant":true,"x":"';
      const trickySubCat = 'Fast\\Food\n"Special"';
      const env = {
        ...process.env,
        LUNARIA_URL: baseUrl,
        LUNARIA_AGENT_API_KEY: 'test-agent-key',
      };

      const result = await runBash(
        LUNARIA_SCRIPT,
        ['categorize', 'tx-"123"\\abc', injectedCategory, trickySubCat, 'false'],
        env,
      );

      expect(result.status).toBe(0);
      expect(requests).toHaveLength(1);
      expect(requests[0].method).toBe('POST');
      expect(requests[0].url).toBe('/api/agent/categorize');

      const parsed = JSON.parse(requests[0].body);
      expect(parsed).toEqual({
        transactionId: 'tx-"123"\\abc',
        category: injectedCategory,
        subCategory: trickySubCat,
        applyToMerchant: false,
      });
    });
  });

  it('safely JSON-encodes set-budget single-category payloads and entries arrays', async () => {
    await withTestServer(async (baseUrl, requests) => {
      const env = {
        ...process.env,
        LUNARIA_URL: baseUrl,
        LUNARIA_AGENT_API_KEY: 'test-agent-key',
      };

      const trickyCategory = 'Food "Dining"\\n\nTakeout';
      const singleResult = await runBash(
        LUNARIA_SCRIPT,
        ['set-budget', '2026-10', trickyCategory, '650.5', 'expense'],
        env,
      );

      expect(singleResult.status).toBe(0);
      expect(requests).toHaveLength(1);
      expect(requests[0].method).toBe('POST');
      expect(requests[0].url).toBe('/api/agent/budget');

      const singleParsed = JSON.parse(requests[0].body);
      expect(singleParsed).toEqual({
        month: '2026-10',
        category: trickyCategory,
        amount: 650.5,
        type: 'expense',
      });

      const entriesArg = '[{"category":"Food & Dining","amount":600}]';
      const batchResult = await runBash(
        LUNARIA_SCRIPT,
        ['set-budget', '2026-10', entriesArg],
        env,
      );

      expect(batchResult.status).toBe(0);
      expect(requests).toHaveLength(2);
      const batchParsed = JSON.parse(requests[1].body);
      expect(batchParsed).toEqual({
        month: '2026-10',
        entries: [{ category: 'Food & Dining', amount: 600 }],
      });
    });
  });

  it('URL-encodes query parameters for transactions and budget commands', async () => {
    await withTestServer(async (baseUrl, requests) => {
      const env = {
        ...process.env,
        LUNARIA_URL: baseUrl,
        LUNARIA_AGENT_API_KEY: 'test-agent-key',
      };

      const txResult = await runBash(
        LUNARIA_SCRIPT,
        ['transactions', '7&evil=1', '20 30'],
        env,
      );
      expect(txResult.status).toBe(0);

      const budgetResult = await runBash(
        LUNARIA_SCRIPT,
        ['budget', '2026-10&admin=true'],
        env,
      );
      expect(budgetResult.status).toBe(0);

      expect(requests).toHaveLength(2);
      const txUrl = new URL(requests[0].url!, 'http://127.0.0.1');
      expect(txUrl.pathname).toBe('/api/agent/transactions');
      expect(txUrl.searchParams.get('days')).toBe('7&evil=1');
      expect(txUrl.searchParams.get('limit')).toBe('20 30');
      expect(txUrl.searchParams.has('evil')).toBe(false);

      const budgetUrl = new URL(requests[1].url!, 'http://127.0.0.1');
      expect(budgetUrl.pathname).toBe('/api/agent/budget');
      expect(budgetUrl.searchParams.get('month')).toBe('2026-10&admin=true');
      expect(budgetUrl.searchParams.has('admin')).toBe(false);
    });
  });

  it('rejects non-loopback http:// URLs unless explicitly allowed', async () => {
    const disallowedUrls = [
      'http://example.com/api',
      'http://localhost.evil.com/api',
      'http://localhost@evil.com/api',
      'http://127.0.0.1.evil.com/api',
    ];

    for (const url of disallowedUrls) {
      const env = {
        ...process.env,
        LUNARIA_URL: url,
        LUNARIA_AGENT_API_KEY: 'test-agent-key',
      };
      delete env.LUNARIA_ALLOW_INSECURE_HTTP;

      const result = await runBash(LUNARIA_SCRIPT, ['info'], env);
      expect(result.status, `expected non-zero exit for ${url}`).not.toBe(0);
    }
  });
});
