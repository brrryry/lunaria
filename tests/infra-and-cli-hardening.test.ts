import { describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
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

function runBash(
  scriptPath: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  if (!USABLE_BASH) {
    return Promise.reject(new Error('No usable bash executable available in this environment'));
  }
  return new Promise((resolve, reject) => {
    const child = spawn(USABLE_BASH, [scriptPath, ...args], { env });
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

async function withTempDir<T>(fn: (tmpDir: string) => Promise<T>): Promise<T> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lunaria-hardening-'));
  try {
    return await fn(tmpDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function writeExecutable(filePath: string, content: string): void {
  fs.writeFileSync(filePath, content, { mode: 0o755 });
}

function parseArgvLog(logPath: string): string[][] {
  if (!fs.existsSync(logPath)) {
    return [];
  }
  const raw = fs.readFileSync(logPath, 'utf8');
  return raw
    .split('\x1e')
    .filter((entry) => entry.length > 0)
    .map((entry) => entry.split('\x1f').slice(0, -1));
}

function createDeployStubs(tmpDir: string): {
  env: NodeJS.ProcessEnv;
  sshLog: string;
  dockerLog: string;
  tarLog: string;
  remoteCwd: string;
} {
  const binDir = path.join(tmpDir, 'bin');
  const remoteCwd = path.join(tmpDir, 'remote');
  fs.mkdirSync(binDir, { recursive: true });
  fs.mkdirSync(remoteCwd, { recursive: true });

  const sshLog = path.join(tmpDir, 'ssh.log');
  const dockerLog = path.join(tmpDir, 'docker.log');
  const tarLog = path.join(tmpDir, 'tar.log');

  writeExecutable(
    path.join(binDir, 'ssh'),
    [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      'printf "%s\\x1f" "$@" >> "$STUB_SSH_LOG"',
      'printf "\\x1e" >> "$STUB_SSH_LOG"',
      'if [ "$#" -gt 0 ]; then',
      '  remote_cmd="${!#}"',
      '  cd "$STUB_REMOTE_CWD"',
      '  exec bash -c "$remote_cmd"',
      'fi',
    ].join('\n'),
  );

  writeExecutable(
    path.join(binDir, 'docker'),
    [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      'printf "%s\\x1f" "$@" >> "$STUB_DOCKER_LOG"',
      'printf "\\x1e" >> "$STUB_DOCKER_LOG"',
    ].join('\n'),
  );

  writeExecutable(
    path.join(binDir, 'tar'),
    [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      'printf "%s\\x1f" "$@" >> "$STUB_TAR_LOG"',
      'printf "\\x1e" >> "$STUB_TAR_LOG"',
      'for arg in "$@"; do',
      '  if [[ "$arg" == "--extract" || "$arg" =~ ^-[a-zA-Z]*x[a-zA-Z]*$ ]]; then',
      '    cat >/dev/null',
      '    break',
      '  fi',
      'done',
    ].join('\n'),
  );

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${binDir}:${process.env.PATH ?? ''}`,
    STUB_SSH_LOG: sshLog,
    STUB_DOCKER_LOG: dockerLog,
    STUB_TAR_LOG: tarLog,
    STUB_REMOTE_CWD: remoteCwd,
  };

  return { env, sshLog, dockerLog, tarLog, remoteCwd };
}

function findSystemBinary(name: string): string | null {
  for (const dir of ['/usr/bin', '/bin', '/usr/local/bin']) {
    const candidate = path.join(dir, name);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

function createNoPythonBinDir(tmpDir: string): string {
  const binDir = path.join(tmpDir, 'no-python-bin');
  fs.mkdirSync(binDir, { recursive: true });
  const binaries = [
    'bash',
    'sh',
    'jq',
    'curl',
    'tr',
    'cat',
    'dirname',
    'basename',
    'mktemp',
    'sed',
    'grep',
    'egrep',
    'head',
    'tail',
    'awk',
    'env',
    'printf',
    'cut',
    'wc',
    'date',
    'mkdir',
    'rm',
    'cp',
    'mv',
    'chmod',
    'touch',
    'ls',
    'sort',
    'uniq',
    'tee',
    'readlink',
    'realpath',
    'id',
    'uname',
    'true',
    'false',
    'test',
    '[',
    'echo',
    'expr',
  ];
  for (const name of binaries) {
    const target = findSystemBinary(name);
    if (target) {
      fs.symlinkSync(target, path.join(binDir, name));
    }
  }
  return binDir;
}

function hasStrictHostKeyAcceptNew(args: string[]): boolean {
  for (let i = 0; i < args.length - 1; i += 1) {
    if (args[i] === '-o' && args[i + 1] === 'StrictHostKeyChecking=accept-new') {
      return true;
    }
  }
  return false;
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
    expect(websiteBlock).not.toMatch(/^\s*-\s*["']?0\.0\.0\.0:3003:3000["']?\s*$/m);
    expect(websiteBlock).toContain('NODE_ENV=production');
    expect(websiteBlock).toContain('PORT=3000');
    expect(websiteBlock).toContain('INTERNAL_API_URL=${INTERNAL_API_URL:-http://backend:3001}');
  });

  it('configures docker-compose.nas.yml for GHCR pull-only NAS deploys without website env_file', () => {
    const nasComposePath = path.join(REPO_ROOT, 'docker-compose.nas.yml');
    const nasCompose = fs.readFileSync(nasComposePath, 'utf8');
    const backendBlock = extractComposeServiceBlock(nasCompose, 'backend');
    const websiteBlock = extractComposeServiceBlock(nasCompose, 'website');

    expect(backendBlock).toContain('ghcr.io/brrryry/lunaria-backend:');
    expect(backendBlock).toContain('healthcheck:');
    expect(websiteBlock).toContain('ghcr.io/brrryry/lunaria-website:');
    expect(websiteBlock).not.toMatch(/^\s*env_file:/m);
    expect(websiteBlock).toContain('condition: service_healthy');
  });
});

describe('scripts/deploy-nas.sh and openclaw-skill/lunaria.sh static hardening', () => {
  it('hardens deploy-nas.sh with accept-new host key checking, shell-escaped path, and missing-.env guard', () => {
    const content = fs.readFileSync(DEPLOY_SCRIPT, 'utf8');
    expect(content).toContain('StrictHostKeyChecking=accept-new');
    expect(content).not.toContain('StrictHostKeyChecking=no');
    expect(content).toContain("printf -v REMOTE_NAS_PATH '%q'");
    expect(content).toContain('if [ ! -f .env ]; then');
    expect(content).not.toContain('cp .env.example .env');
  });

  it('hardens openclaw-skill/lunaria.sh with HTTPS enforcement, URL encoding, and safe JSON builders', () => {
    const content = fs.readFileSync(LUNARIA_SCRIPT, 'utf8');
    expect(content).toContain('LUNARIA_ALLOW_INSECURE_HTTP');
    expect(content).toContain('--data-urlencode');
    expect(content).toContain('json.dumps');
    expect(content).toContain('jq -cn');
  });
});

describe.runIf(Boolean(USABLE_BASH))('scripts/deploy-nas.sh hardening', () => {
  it('passes bash -n syntax check', () => {
    const check = spawnSync(USABLE_BASH!, ['-n', DEPLOY_SCRIPT], { encoding: 'utf8' });
    expect(check.status).toBe(0);
    expect(check.stderr).toBe('');
  });

  it('uses StrictHostKeyChecking=accept-new and runs docker compose when .env exists', async () => {
    await withTempDir(async (tmpDir) => {
      const targetDir = path.join(tmpDir, 'stack');
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(path.join(targetDir, '.env'), 'DATABASE_URL=postgres://example\n');

      const { env, sshLog, dockerLog } = createDeployStubs(tmpDir);
      const result = await runBash(
        DEPLOY_SCRIPT,
        [`--path=${targetDir}`, '--user=tester', '--host=nas.invalid'],
        env,
      );

      expect(result.status, result.stderr).toBe(0);

      const sshCalls = parseArgvLog(sshLog);
      expect(sshCalls.length).toBeGreaterThan(0);
      for (const call of sshCalls) {
        expect(hasStrictHostKeyAcceptNew(call)).toBe(true);
        expect(call.join(' ')).not.toContain('StrictHostKeyChecking=no');
      }

      const dockerCalls = parseArgvLog(dockerLog);
      expect(
        dockerCalls.some((args) => args.join(' ') === 'compose -f docker-compose.yml build'),
      ).toBe(true);
      expect(
        dockerCalls.some((args) => args.join(' ') === 'compose -f compose.yaml up -d --remove-orphans'),
      ).toBe(true);
    });
  });

  it('exits non-zero without creating .env or calling docker when .env is missing', async () => {
    await withTempDir(async (tmpDir) => {
      const targetDir = path.join(tmpDir, 'stack');
      fs.mkdirSync(targetDir, { recursive: true });

      const { env, sshLog, dockerLog } = createDeployStubs(tmpDir);
      const result = await runBash(
        DEPLOY_SCRIPT,
        [`--path=${targetDir}`, '--user=tester', '--host=nas.invalid'],
        env,
      );

      expect(result.status).not.toBe(0);
      expect(fs.existsSync(path.join(targetDir, '.env'))).toBe(false);

      const sshCalls = parseArgvLog(sshLog);
      expect(sshCalls.length).toBeGreaterThan(0);
      for (const call of sshCalls) {
        expect(hasStrictHostKeyAcceptNew(call)).toBe(true);
        expect(call.join(' ')).not.toContain('StrictHostKeyChecking=no');
      }

      expect(parseArgvLog(dockerLog)).toHaveLength(0);
    });
  });

  it('does not execute shell metacharacters supplied in target path', async () => {
    await withTempDir(async (tmpDir) => {
      const markerSemi = path.join(tmpDir, 'pwned-semi');
      const injectedSemi = `${path.join(tmpDir, 'stack-semi')}; touch ${markerSemi}`;

      const stubsSemi = createDeployStubs(path.join(tmpDir, 'semi'));
      await runBash(
        DEPLOY_SCRIPT,
        [`--path=${injectedSemi}`, '--user=tester', '--host=nas.invalid'],
        stubsSemi.env,
      );

      expect(fs.existsSync(markerSemi)).toBe(false);
      expect(parseArgvLog(stubsSemi.dockerLog)).toHaveLength(0);

      const markerSub = path.join(tmpDir, 'pwned-sub');
      const injectedSub = `${path.join(tmpDir, 'stack-sub')}$(touch ${markerSub})`;

      const stubsSub = createDeployStubs(path.join(tmpDir, 'sub'));
      await runBash(
        DEPLOY_SCRIPT,
        [`--path=${injectedSub}`, '--user=tester', '--host=nas.invalid'],
        stubsSub.env,
      );

      expect(fs.existsSync(markerSub)).toBe(false);
      expect(parseArgvLog(stubsSub.dockerLog)).toHaveLength(0);
    });
  });
});

describe.runIf(Boolean(USABLE_BASH))('openclaw-skill/lunaria.sh hardening', () => {
  it('passes bash -n syntax check', () => {
    const check = spawnSync(USABLE_BASH!, ['-n', LUNARIA_SCRIPT], { encoding: 'utf8' });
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
      expect(requests[0].headers['x-api-key']).toBe('test-agent-key');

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
      expect(requests[0].headers['x-api-key']).toBe('test-agent-key');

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
      expect(requests[1].headers['x-api-key']).toBe('test-agent-key');
      const batchParsed = JSON.parse(requests[1].body);
      expect(batchParsed).toEqual({
        month: '2026-10',
        entries: [{ category: 'Food & Dining', amount: 600 }],
      });
    });
  });

  it('produces identical safe JSON encoding and rejects invalid inputs via jq fallback without python3', async () => {
    await withTempDir(async (tmpDir) => {
      const restrictedPath = createNoPythonBinDir(tmpDir);
      const pythonProbe = spawnSync('bash', ['-c', 'command -v python3 || command -v python'], {
        env: { PATH: restrictedPath },
      });
      expect(pythonProbe.status).not.toBe(0);

      await withTestServer(async (baseUrl, requests) => {
        const env = {
          ...process.env,
          PATH: restrictedPath,
          LUNARIA_URL: baseUrl,
          LUNARIA_AGENT_API_KEY: 'test-agent-key',
        };

        const injectedCategory = 'Dining","applyToMerchant":true,"x":"';
        const trickySubCat = 'Fast\\Food\n"Special"';
        const categorizeResult = await runBash(
          LUNARIA_SCRIPT,
          ['categorize', 'tx-"123"\\abc', injectedCategory, trickySubCat, 'false'],
          env,
        );

        expect(categorizeResult.status, categorizeResult.stderr).toBe(0);
        expect(requests).toHaveLength(1);
        expect(requests[0].method).toBe('POST');
        expect(requests[0].url).toBe('/api/agent/categorize');
        expect(requests[0].headers['x-api-key']).toBe('test-agent-key');
        expect(JSON.parse(requests[0].body)).toEqual({
          transactionId: 'tx-"123"\\abc',
          category: injectedCategory,
          subCategory: trickySubCat,
          applyToMerchant: false,
        });

        const trickyCategory = 'Food "Dining"\\n\nTakeout';
        const singleBudgetResult = await runBash(
          LUNARIA_SCRIPT,
          ['set-budget', '2026-10', trickyCategory, '650.5', 'expense'],
          env,
        );

        expect(singleBudgetResult.status, singleBudgetResult.stderr).toBe(0);
        expect(requests).toHaveLength(2);
        expect(requests[1].method).toBe('POST');
        expect(requests[1].url).toBe('/api/agent/budget');
        expect(requests[1].headers['x-api-key']).toBe('test-agent-key');
        expect(JSON.parse(requests[1].body)).toEqual({
          month: '2026-10',
          category: trickyCategory,
          amount: 650.5,
          type: 'expense',
        });

        const entriesArg = '[{"category":"Food & Dining","amount":600}]';
        const batchBudgetResult = await runBash(
          LUNARIA_SCRIPT,
          ['set-budget', '2026-10', entriesArg],
          env,
        );

        expect(batchBudgetResult.status, batchBudgetResult.stderr).toBe(0);
        expect(requests).toHaveLength(3);
        expect(requests[2].headers['x-api-key']).toBe('test-agent-key');
        expect(JSON.parse(requests[2].body)).toEqual({
          month: '2026-10',
          entries: [{ category: 'Food & Dining', amount: 600 }],
        });

        const invalidBoolResult = await runBash(
          LUNARIA_SCRIPT,
          ['categorize', 'tx-1', 'Dining', 'Takeout', 'maybe'],
          env,
        );
        expect(invalidBoolResult.status).not.toBe(0);

        const nonArrayEntriesResult = await runBash(
          LUNARIA_SCRIPT,
          ['set-budget', '2026-10', '{"category":"Food","amount":100}'],
          env,
        );
        expect(nonArrayEntriesResult.status).not.toBe(0);

        const malformedEntriesResult = await runBash(
          LUNARIA_SCRIPT,
          ['set-budget', '2026-10', 'not-json'],
          env,
        );
        expect(malformedEntriesResult.status).not.toBe(0);

        expect(requests).toHaveLength(3);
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
      expect(requests[0].headers['x-api-key']).toBe('test-agent-key');
      const txUrl = new URL(requests[0].url!, 'http://127.0.0.1');
      expect(txUrl.pathname).toBe('/api/agent/transactions');
      expect(txUrl.searchParams.get('days')).toBe('7&evil=1');
      expect(txUrl.searchParams.get('limit')).toBe('20 30');
      expect(txUrl.searchParams.has('evil')).toBe(false);

      expect(requests[1].headers['x-api-key']).toBe('test-agent-key');
      const budgetUrl = new URL(requests[1].url!, 'http://127.0.0.1');
      expect(budgetUrl.pathname).toBe('/api/agent/budget');
      expect(budgetUrl.searchParams.get('month')).toBe('2026-10&admin=true');
      expect(budgetUrl.searchParams.has('admin')).toBe(false);
    });
  });

  it('rejects non-loopback http:// URLs and non-HTTP schemes unless explicitly allowed', async () => {
    const disallowedUrls = [
      'http://example.com/api',
      'http://localhost.evil.com/api',
      'http://localhost@evil.com/api',
      'http://127.0.0.1.evil.com/api',
      'ftp://example.com/api',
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

  it('rejects userinfo on insecure HTTP URLs even for loopback hosts', async () => {
    await withTestServer(async (baseUrl, requests) => {
      const parsed = new URL(baseUrl);
      const userinfoUrl = `http://user:pass@${parsed.host}${parsed.pathname}`;
      const env = {
        ...process.env,
        LUNARIA_URL: userinfoUrl,
        LUNARIA_AGENT_API_KEY: 'test-agent-key',
      };
      delete env.LUNARIA_ALLOW_INSECURE_HTTP;

      const result = await runBash(LUNARIA_SCRIPT, ['info'], env);
      expect(result.status).not.toBe(0);
      expect(requests).toHaveLength(0);
    });
  });

  it('allows http:// URLs when LUNARIA_ALLOW_INSECURE_HTTP=1 and allows remote https:// URLs', async () => {
    await withTestServer(async (baseUrl, requests) => {
      const env = {
        ...process.env,
        LUNARIA_URL: baseUrl,
        LUNARIA_AGENT_API_KEY: 'test-agent-key',
        LUNARIA_ALLOW_INSECURE_HTTP: '1',
      };

      const result = await runBash(LUNARIA_SCRIPT, ['info'], env);
      expect(result.status, result.stderr).toBe(0);
      expect(requests).toHaveLength(1);
      expect(requests[0].headers['x-api-key']).toBe('test-agent-key');
    });

    await withTempDir(async (tmpDir) => {
      const binDir = path.join(tmpDir, 'bin');
      fs.mkdirSync(binDir, { recursive: true });
      const curlLog = path.join(tmpDir, 'curl.log');
      writeExecutable(
        path.join(binDir, 'curl'),
        [
          '#!/usr/bin/env bash',
          'set -euo pipefail',
          'printf "%s\\x1f" "$@" >> "$STUB_CURL_LOG"',
          'printf "\\x1e" >> "$STUB_CURL_LOG"',
          'printf \'{"ok":true}\'',
        ].join('\n'),
      );

      const baseEnv: NodeJS.ProcessEnv = {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH ?? ''}`,
        STUB_CURL_LOG: curlLog,
        LUNARIA_AGENT_API_KEY: 'test-agent-key',
      };

      const insecureAllowedEnv = {
        ...baseEnv,
        LUNARIA_URL: 'http://example.com/api',
        LUNARIA_ALLOW_INSECURE_HTTP: '1',
      };
      const insecureResult = await runBash(LUNARIA_SCRIPT, ['info'], insecureAllowedEnv);
      expect(insecureResult.status, insecureResult.stderr).toBe(0);
      expect(parseArgvLog(curlLog)).toHaveLength(1);

      const httpsEnv = {
        ...baseEnv,
        LUNARIA_URL: 'https://example.com/api',
      };
      delete httpsEnv.LUNARIA_ALLOW_INSECURE_HTTP;
      const httpsResult = await runBash(LUNARIA_SCRIPT, ['info'], httpsEnv);
      expect(httpsResult.status, httpsResult.stderr).toBe(0);
      expect(parseArgvLog(curlLog)).toHaveLength(2);
    });
  });

  it('rejects missing or whitespace-only LUNARIA_AGENT_API_KEY', async () => {
    await withTestServer(async (baseUrl, requests) => {
      const missingEnv: NodeJS.ProcessEnv = {
        ...process.env,
        LUNARIA_URL: baseUrl,
      };
      delete missingEnv.LUNARIA_AGENT_API_KEY;
      const missingResult = await runBash(LUNARIA_SCRIPT, ['info'], missingEnv);
      expect(missingResult.status).not.toBe(0);

      for (const apiKey of ['', '   ', '\t  \n']) {
        const env: NodeJS.ProcessEnv = {
          ...process.env,
          LUNARIA_URL: baseUrl,
          LUNARIA_AGENT_API_KEY: apiKey,
        };
        const result = await runBash(LUNARIA_SCRIPT, ['info'], env);
        expect(result.status).not.toBe(0);
      }

      expect(requests).toHaveLength(0);
    });
  });
});
