#!/usr/bin/env node
/**
 * control-lunaria.mjs — Isolated verification harness for Lunaria.
 *
 * Manages an ephemeral PostgreSQL instance, isolated NestJS backend, Next.js frontend,
 * and headless Chromium/Edge browser via Chrome DevTools Protocol (CDP).
 *
 * SAFETY: Refuses any non-loopback DATABASE_URL or the workspace .env DATABASE_URL
 * so verification runs can never touch a live/NAS production database.
 */

import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const VERIFY_ROOT = path.join(REPO_ROOT, 'tmp', 'verify-lunaria');
const RUNS_ROOT = path.join(VERIFY_ROOT, 'runs');
const EVIDENCE_ROOT = path.join(VERIFY_ROOT, 'evidence');
const LATEST_RUN_FILE = path.join(VERIFY_ROOT, 'latest-run.txt');

const requireFromDb = createRequire(path.join(REPO_ROOT, 'packages', 'db', 'package.json'));

// ---------------------------------------------------------------------------
// CLI Arg Parsing
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getGitCommit() {
  const res = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return res.status === 0 ? res.stdout.trim() : 'unknown';
}

function parseDotEnv(filePath) {
  const map = {};
  if (!fs.existsSync(filePath)) return map;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
    map[key] = val;
  }
  return map;
}

function assertSafeDatabaseUrl(dbUrl) {
  let parsed;
  try {
    parsed = new URL(dbUrl);
  } catch {
    throw new Error(`Invalid DATABASE_URL: ${dbUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== '127.0.0.1' && host !== 'localhost' && host !== '::1') {
    throw new Error(
      `REFUSED: DATABASE_URL host "${host}" is not loopback. Verification must never connect to a remote/NAS database.`,
    );
  }
  const rootEnv = parseDotEnv(path.join(REPO_ROOT, '.env'));
  if (rootEnv.DATABASE_URL && rootEnv.DATABASE_URL.trim() === dbUrl.trim()) {
    throw new Error(
      `REFUSED: Target DATABASE_URL matches workspace .env DATABASE_URL. Use an isolated disposable database.`,
    );
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function killPidTree(pid) {
  if (!pid || typeof pid !== 'number') return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // already dead
      }
    }
  }
}

function resolveRunId(flags) {
  const explicit = flags['run-id'] || process.env.LUNARIA_VERIFY_RUN_ID;
  if (explicit) return String(explicit);
  if (fs.existsSync(LATEST_RUN_FILE)) {
    const latest = fs.readFileSync(LATEST_RUN_FILE, 'utf8').trim();
    if (latest) return latest;
  }
  throw new Error('No --run-id provided and no active run found. Run "launch" first.');
}

function statePathFor(runId) {
  return path.join(RUNS_ROOT, runId, 'state.json');
}

function loadState(runId) {
  const p = statePathFor(runId);
  if (!fs.existsSync(p)) {
    throw new Error(`State file not found for run "${runId}": ${p}`);
  }
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

function saveState(state) {
  const p = statePathFor(state.runId);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(state, null, 2));
}

function findBrowserBinary() {
  if (process.env.LUNARIA_VERIFY_BROWSER && fs.existsSync(process.env.LUNARIA_VERIFY_BROWSER)) {
    return process.env.LUNARIA_VERIFY_BROWSER;
  }
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
            '/Applications/Chromium.app/Contents/MacOS/Chromium',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/microsoft-edge',
          ];

  for (const bin of candidates) {
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error(
    'No Chromium/Chrome/Edge browser binary found. Set LUNARIA_VERIFY_BROWSER to the browser executable path.',
  );
}

function pickPostgresImage() {
  const preferred = [
    'postgres:16-alpine',
    'timescale/timescaledb:latest-pg16',
    'postgres:16',
  ];
  for (const img of preferred) {
    const check = spawnSync('docker', ['image', 'inspect', img], { stdio: 'ignore' });
    if (check.status === 0) return img;
  }
  return 'postgres:16-alpine';
}

async function waitForPostgres(dbUrl, timeoutMs = 45000) {
  const postgres = requireFromDb('postgres');
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    const sql = postgres(dbUrl, { connect_timeout: 2, max: 1, onnotice: () => {} });
    try {
      const rows = await sql`SELECT 1 AS ok`;
      await sql.end({ timeout: 2 });
      if (rows?.[0]?.ok === 1) return;
    } catch (err) {
      lastErr = err;
      try {
        await sql.end({ timeout: 1 });
      } catch {
        // ignore
      }
    }
    await sleep(600);
  }
  throw new Error(`PostgreSQL did not become ready within ${timeoutMs}ms: ${lastErr?.message || lastErr}`);
}

async function waitForHttp(url, expectedStatuses, timeoutMs = 45000, predicate = null) {
  const deadline = Date.now() + timeoutMs;
  let lastInfo = 'no response';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: 'manual' });
      const text = await res.text();
      if (expectedStatuses.includes(res.status)) {
        if (!predicate || predicate(res, text)) {
          return { status: res.status, text };
        }
        lastInfo = `status=${res.status} predicate failed`;
      } else {
        lastInfo = `status=${res.status}`;
      }
    } catch (err) {
      lastInfo = err?.message || String(err);
    }
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${url} (${lastInfo})`);
}

function spawnDetached(command, args, opts) {
  const outFd = fs.openSync(opts.logFile, 'a');
  const child = spawn(command, args, {
    cwd: opts.cwd,
    env: opts.env,
    detached: true,
    stdio: ['ignore', outFd, outFd],
    windowsHide: true,
  });
  child.unref();
  fs.closeSync(outFd);
  return child.pid;
}

function runSyncOrThrow(command, args, opts, label) {
  const res = spawnSync(command, args, {
    cwd: opts.cwd || REPO_ROOT,
    env: opts.env || process.env,
    encoding: 'utf8',
    shell: opts.shell || false,
  });
  if (res.status !== 0) {
    throw new Error(
      `${label} failed (exit ${res.status}):\nSTDOUT:\n${res.stdout || ''}\nSTDERR:\n${res.stderr || ''}`,
    );
  }
  return res.stdout;
}

function runPnpmSync(args, opts, label) {
  if (process.platform === 'win32') {
    return runSyncOrThrow('cmd.exe', ['/d', '/s', '/c', `pnpm ${args.join(' ')}`], opts, label);
  }
  return runSyncOrThrow('pnpm', args, opts, label);
}

// ---------------------------------------------------------------------------
// CDP Client (Zero-dependency using Node 22+ native WebSocket)
// ---------------------------------------------------------------------------

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.ws = null;
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(new Error(`CDP WebSocket error: ${e.message || e}`)), {
        once: true,
      });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        } else {
          resolve(msg.result);
        }
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, awaitPromise = true) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res.exceptionDetails) {
      const detail =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        'JS evaluation error';
      throw new Error(detail);
    }
    return res.result?.value;
  }

  close() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
    }
  }
}

async function openPageCdp(state) {
  const listRes = await fetch(`http://127.0.0.1:${state.cdpPort}/json/list`);
  if (!listRes.ok) {
    throw new Error(`CDP endpoint unavailable on port ${state.cdpPort}`);
  }
  const targets = await listRes.json();
  let page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!page) {
    const newRes = await fetch(`http://127.0.0.1:${state.cdpPort}/json/new?about:blank`, {
      method: 'PUT',
    });
    page = await newRes.json();
  }
  const cdp = new CdpSession(page.webSocketDebuggerUrl);
  await cdp.connect();
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  return cdp;
}

// ---------------------------------------------------------------------------
// Commands: launch, doctor, cleanup
// ---------------------------------------------------------------------------

async function cmdLaunch(flags) {
  const runId = String(
    flags['run-id'] ||
      process.env.LUNARIA_VERIFY_RUN_ID ||
      `run-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${process.pid}`,
  );
  const runDir = path.join(RUNS_ROOT, runId);
  const evidenceDir = path.resolve(
    REPO_ROOT,
    flags['evidence-dir'] || path.join('tmp', 'verify-lunaria', 'evidence', runId),
  );
  fs.mkdirSync(runDir, { recursive: true });
  fs.mkdirSync(evidenceDir, { recursive: true });

  const pgPort = flags['pg-port'] ? Number(flags['pg-port']) : await getFreePort();
  const apiPort = flags['api-port'] ? Number(flags['api-port']) : await getFreePort();
  const webPort = flags['web-port'] ? Number(flags['web-port']) : await getFreePort();
  const cdpPort = flags['cdp-port'] ? Number(flags['cdp-port']) : await getFreePort();

  const state = {
    runId,
    gitCommit: getGitCommit(),
    startedAt: new Date().toISOString(),
    runDir,
    evidenceDir,
    pgPort,
    apiPort,
    webPort,
    cdpPort,
    webUrl: `http://127.0.0.1:${webPort}`,
    apiUrl: `http://127.0.0.1:${apiPort}/api`,
    databaseUrl: null,
    pgContainerName: null,
    backendPid: null,
    websitePid: null,
    browserPid: null,
    sessionCookie: null,
    sessionEmail: null,
  };

  try {
    // 1. Database (isolated ephemeral Docker Postgres OR explicitly validated loopback DB)
    if (flags['database-url']) {
      assertSafeDatabaseUrl(flags['database-url']);
      state.databaseUrl = flags['database-url'];
      console.log(`[launch] Using isolated loopback PostgreSQL: ${state.databaseUrl}`);
    } else {
      const dockerCheck = spawnSync('docker', ['info'], { encoding: 'utf8' });
      if (dockerCheck.status !== 0) {
        throw new Error(
          `Docker daemon is not running or inaccessible. Start Docker Desktop (or pass --database-url for an isolated loopback Postgres).\n${dockerCheck.stderr || ''}`,
        );
      }
      const image = pickPostgresImage();
      const containerName = `lunaria-verify-pg-${runId.replace(/[^a-zA-Z0-9_.-]/g, '-')}`;
      state.pgContainerName = containerName;
      state.databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/lunaria_verify`;
      assertSafeDatabaseUrl(state.databaseUrl);

      console.log(`[launch] Starting ephemeral PostgreSQL container ${containerName} (${image}) on 127.0.0.1:${pgPort}...`);
      runSyncOrThrow(
        'docker',
        [
          'run',
          '--rm',
          '-d',
          '--name',
          containerName,
          '-p',
          `127.0.0.1:${pgPort}:5432`,
          '-e',
          'POSTGRES_USER=postgres',
          '-e',
          'POSTGRES_PASSWORD=postgres',
          '-e',
          'POSTGRES_DB=lunaria_verify',
          image,
        ],
        { cwd: REPO_ROOT },
        'docker run postgres',
      );
    }

    saveState(state);
    console.log('[launch] Waiting for PostgreSQL to accept SQL queries...');
    await waitForPostgres(state.databaseUrl, 60000);

    // 2. Push Drizzle schema + seed demo user & baseline financial data
    const isolatedDbEnv = {
      ...process.env,
      DATABASE_URL: state.databaseUrl,
    };
    console.log('[launch] Pushing Drizzle schema to isolated database...');
    runPnpmSync(
      ['--filter', '@lunaria/db', 'exec', 'drizzle-kit', 'push', '--force', '--dialect=postgresql', '--schema=./src/schema/index.ts', `--url=${state.databaseUrl}`],
      { cwd: REPO_ROOT, env: isolatedDbEnv },
      'drizzle-kit push',
    );

    if (!flags['no-seed']) {
      console.log('[launch] Seeding demo user (demo@lunaria.finance), accounts, holdings, and transactions...');
      runSyncOrThrow(
        process.execPath,
        [path.join(REPO_ROOT, 'packages', 'db', 'scripts', 'seed.cjs')],
        { cwd: REPO_ROOT, env: isolatedDbEnv },
        'seed.cjs',
      );
    }

    // 3. Ensure workspace packages & backend are built
    const backendEntry = path.join(REPO_ROOT, 'backend', 'dist', 'main.js');
    const typesEntry = path.join(REPO_ROOT, 'packages', 'types', 'dist', 'index.js');
    const dbEntry = path.join(REPO_ROOT, 'packages', 'db', 'dist', 'index.js');
    if (flags.build || !fs.existsSync(typesEntry) || !fs.existsSync(dbEntry) || !fs.existsSync(backendEntry)) {
      console.log('[launch] Building @lunaria/types, @lunaria/db, and @lunaria/backend...');
      runPnpmSync(['--filter', '@lunaria/types', 'build'], { cwd: REPO_ROOT }, 'build @lunaria/types');
      runPnpmSync(['--filter', '@lunaria/db', 'build'], { cwd: REPO_ROOT }, 'build @lunaria/db');
      runPnpmSync(['--filter', '@lunaria/backend', 'build'], { cwd: REPO_ROOT }, 'build @lunaria/backend');
    }

    // 4. Spawn isolated Backend (NestJS)
    const isolatedEnv = {
      ...process.env,
      NODE_ENV: 'development',
      DATABASE_URL: state.databaseUrl,
      REDIS_URL: 'redis://127.0.0.1:1',
      REDIS_HOST: '127.0.0.1',
      REDIS_PORT: '1',
      REDIS_PASSWORD: '',
      PORT: String(apiPort),
      CORS_ORIGIN: `http://127.0.0.1:${webPort},http://localhost:${webPort}`,
      FRONTEND_URL: `http://127.0.0.1:${webPort}`,
      INTERNAL_API_URL: `http://127.0.0.1:${apiPort}`,
      NEXT_PUBLIC_API_URL: '/api',
      ALLOW_DEV_AUTH_BYPASS: 'true',
      AUTH_WHITELIST_EMAILS: 'demo@lunaria.finance',
      JWT_SECRET: `lunaria-verify-jwt-${runId}`,
      ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      PLAID_ENV: 'sandbox',
      PLAID_CLIENT_ID: 'verify_disabled',
      PLAID_SECRET: 'verify_disabled',
      PLAID_WEBHOOK_URL: `http://127.0.0.1:${apiPort}/api/plaid/webhook`,
      POLYGON_API_KEY: '',
      GEMINI_API_KEY: '',
      RESEND_API_KEY: '',
      VAPID_PUBLIC_KEY: '',
      VAPID_PRIVATE_KEY: '',
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: '',
      GOOGLE_CLIENT_ID: 'verify_disabled',
      GOOGLE_CLIENT_SECRET: 'verify_disabled',
      GOOGLE_CALLBACK_URL: `http://127.0.0.1:${webPort}/api/auth/google/callback`,
      LUNARIA_AGENT_API_KEY: `verify-agent-key-${runId}`,
      LUNARIA_AGENT_USER_EMAIL: 'demo@lunaria.finance',
    };

    console.log(`[launch] Starting Lunaria backend on http://127.0.0.1:${apiPort}/api...`);
    state.backendPid = spawnDetached(process.execPath, [backendEntry], {
      cwd: path.join(REPO_ROOT, 'backend'),
      env: isolatedEnv,
      logFile: path.join(runDir, 'backend.log'),
    });
    saveState(state);

    await waitForHttp(`http://127.0.0.1:${apiPort}/api/health`, [200], 45000, (_res, text) =>
      text.includes('"status":"ok"'),
    );
    await waitForHttp(`http://127.0.0.1:${apiPort}/api/auth/me`, [401], 15000);
    console.log('[launch] Backend /api/health is ok and auth guard is active.');

    // 5. Spawn isolated Website (Next.js dev server proxying /api -> isolated backend)
    const nextBin = path.join(REPO_ROOT, 'website', 'node_modules', 'next', 'dist', 'bin', 'next');
    console.log(`[launch] Starting Lunaria website on http://127.0.0.1:${webPort}...`);
    state.websitePid = spawnDetached(
      process.execPath,
      [nextBin, 'dev', '-H', '127.0.0.1', '-p', String(webPort)],
      {
        cwd: path.join(REPO_ROOT, 'website'),
        env: isolatedEnv,
        logFile: path.join(runDir, 'website.log'),
      },
    );
    saveState(state);

    await waitForHttp(`http://127.0.0.1:${webPort}/`, [200], 60000, (_res, text) =>
      text.includes('Lunaria'),
    );
    await waitForHttp(`http://127.0.0.1:${webPort}/api/auth/me`, [401], 20000);
    console.log('[launch] Website is ready and /api proxy to isolated backend verified.');

    // 6. Spawn headless Chromium/Edge browser with isolated profile
    const browserBin = findBrowserBinary();
    const profileDir = path.join(runDir, 'browser-profile');
    fs.mkdirSync(profileDir, { recursive: true });
    console.log(`[launch] Starting headless browser (${path.basename(browserBin)}) on CDP port ${cdpPort}...`);
    state.browserPid = spawnDetached(
      browserBin,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-networking',
        '--disable-sync',
        `--remote-debugging-address=127.0.0.1`,
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profileDir}`,
        '--window-size=1440,900',
        'about:blank',
      ],
      {
        cwd: runDir,
        env: process.env,
        logFile: path.join(runDir, 'browser.log'),
      },
    );
    saveState(state);

    await waitForHttp(`http://127.0.0.1:${cdpPort}/json/version`, [200], 30000);

    fs.mkdirSync(VERIFY_ROOT, { recursive: true });
    fs.writeFileSync(LATEST_RUN_FILE, runId);

    console.log(
      JSON.stringify(
        {
          ok: true,
          runId,
          gitCommit: state.gitCommit,
          webUrl: state.webUrl,
          apiUrl: state.apiUrl,
          cdpPort: state.cdpPort,
          databaseUrl: state.databaseUrl,
          evidenceDir: state.evidenceDir,
        },
        null,
        2,
      ),
    );
  } catch (err) {
    console.error(`[launch] Launch failed: ${err.message}. Running automatic teardown...`);
    await teardownState(state);
    throw err;
  }
}

async function cmdDoctor(flags) {
  const runId = resolveRunId(flags);
  const state = loadState(runId);
  const checks = [];
  let allOk = true;

  const record = (name, ok, detail) => {
    checks.push({ name, ok, detail });
    if (!ok) allOk = false;
  };

  // 1. Isolation check
  try {
    assertSafeDatabaseUrl(state.databaseUrl);
    record('db_isolation', true, state.databaseUrl);
  } catch (err) {
    record('db_isolation', false, err.message);
  }

  // 2. Git revision check
  const head = getGitCommit();
  record('git_commit', head === state.gitCommit, `launched=${state.gitCommit} head=${head}`);

  // 3. Process ownership / liveness
  record('backend_pid', isPidAlive(state.backendPid), `pid=${state.backendPid}`);
  record('website_pid', isPidAlive(state.websitePid), `pid=${state.websitePid}`);
  record('browser_pid', isPidAlive(state.browserPid), `pid=${state.browserPid}`);

  // 4. Docker container health (if Docker-managed)
  if (state.pgContainerName) {
    const inspect = spawnSync(
      'docker',
      ['inspect', '-f', '{{.State.Running}}', state.pgContainerName],
      { encoding: 'utf8' },
    );
    const running = inspect.status === 0 && inspect.stdout.trim() === 'true';
    record('pg_container', running, `${state.pgContainerName} running=${running}`);
  }

  // 5. DB read-only query
  const postgres = requireFromDb('postgres');
  const sql = postgres(state.databaseUrl, { connect_timeout: 3, max: 1, onnotice: () => {} });
  try {
    const [u] = await sql`SELECT email FROM users WHERE email = 'demo@lunaria.finance' LIMIT 1`;
    const [{ count: accCount }] = await sql`SELECT count(*)::int AS count FROM accounts`;
    const [{ count: txCount }] = await sql`SELECT count(*)::int AS count FROM transactions`;
    record('db_seeded', Boolean(u) && accCount > 0, `user=${u?.email || 'missing'} accounts=${accCount} transactions=${txCount}`);
  } catch (err) {
    record('db_seeded', false, err.message);
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }

  // 6. Backend /api/health + Website HTTP
  try {
    const hRes = await fetch(`${state.webUrl}/api/health`);
    const hBody = await hRes.json().catch(() => ({}));
    record('backend_health', hRes.status === 200 && hBody?.status === 'ok', `status=${hBody?.status} db=${hBody?.checks?.database}`);
  } catch (err) {
    record('backend_health', false, err.message);
  }
  try {
    const res = await fetch(`${state.webUrl}/`);
    record('website_http', res.status === 200, `${state.webUrl}/ -> HTTP ${res.status}`);
  } catch (err) {
    record('website_http', false, err.message);
  }

  // 7. Auth check (read-only)
  try {
    const unauth = await fetch(`${state.webUrl}/api/auth/me`);
    const unauthOk = unauth.status === 401;
    if (state.sessionCookie) {
      const authed = await fetch(`${state.webUrl}/api/auth/me`, {
        headers: { cookie: `lunaria_token=${state.sessionCookie}` },
      });
      const body = await authed.json().catch(() => ({}));
      const authedOk = authed.status === 200 && body?.user?.email === state.sessionEmail;
      record(
        'auth_session',
        unauthOk && authedOk,
        `unauth=${unauth.status} authed=${authed.status} email=${body?.user?.email || 'none'}`,
      );
    } else {
      record('auth_session', unauthOk, `unauth=${unauth.status} (not logged in yet; run "browser login")`);
    }
  } catch (err) {
    record('auth_session', false, err.message);
  }

  // 8. CDP health
  try {
    const res = await fetch(`http://127.0.0.1:${state.cdpPort}/json/version`);
    const v = await res.json();
    record('browser_cdp', res.ok, v.Browser || `HTTP ${res.status}`);
  } catch (err) {
    record('browser_cdp', false, err.message);
  }

  console.log(
    JSON.stringify(
      {
        ok: allOk,
        runId: state.runId,
        webUrl: state.webUrl,
        apiUrl: state.apiUrl,
        evidenceDir: state.evidenceDir,
        checks,
      },
      null,
      2,
    ),
  );
  if (!allOk) process.exit(1);
}

async function teardownState(state) {
  killPidTree(state.browserPid);
  killPidTree(state.websitePid);
  killPidTree(state.backendPid);

  if (state.pgContainerName) {
    spawnSync('docker', ['rm', '-f', state.pgContainerName], { stdio: 'ignore' });
  }

  // Brief wait on Windows for file locks in browser-profile to release
  await sleep(500);
  if (state.runDir && fs.existsSync(state.runDir)) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        fs.rmSync(state.runDir, { recursive: true, force: true });
        break;
      } catch {
        await sleep(500);
      }
    }
  }

  if (fs.existsSync(LATEST_RUN_FILE)) {
    const latest = fs.readFileSync(LATEST_RUN_FILE, 'utf8').trim();
    if (latest === state.runId) {
      fs.rmSync(LATEST_RUN_FILE, { force: true });
    }
  }
}

async function cmdCleanup(flags) {
  const runId = resolveRunId(flags);
  const state = loadState(runId);
  await teardownState(state);
  console.log(
    JSON.stringify(
      {
        ok: true,
        cleanedRunId: runId,
        removedScratchDir: state.runDir,
        removedContainer: state.pgContainerName,
        preservedEvidenceDir: state.evidenceDir,
      },
      null,
      2,
    ),
  );
}

// ---------------------------------------------------------------------------
// Browser Driving Commands
// ---------------------------------------------------------------------------

function resolveEvidencePath(state, targetPath) {
  const full = path.isAbsolute(targetPath)
    ? targetPath
    : path.join(state.evidenceDir, targetPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  return full;
}

const FIND_ELEMENT_HELPER = `
function isVisible(el) {
  if (!el || el.nodeType !== 1) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function getAccessibleName(el) {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria.trim();
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const txt = labelledBy.split(/\\s+/).map(id => document.getElementById(id)?.innerText || '').join(' ').trim();
    if (txt) return txt;
  }
  if (el.id) {
    const lbl = document.querySelector('label[for="' + CSS.escape(el.id) + '"]');
    if (lbl) return lbl.innerText.trim();
  }
  const parentLabel = el.closest('label');
  if (parentLabel) return parentLabel.innerText.trim();
  const title = el.getAttribute('title');
  if (title) return title.trim();
  const placeholder = el.getAttribute('placeholder');
  if (placeholder) return placeholder.trim();
  return (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
}

function matchesRole(el, role) {
  if (!role) return true;
  const r = role.toLowerCase();
  const explicit = (el.getAttribute('role') || '').toLowerCase();
  if (explicit === r) return true;
  const tag = el.tagName.toLowerCase();
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (r === 'button') return tag === 'button' || (tag === 'input' && ['button', 'submit', 'reset'].includes(type));
  if (r === 'link') return tag === 'a' && el.hasAttribute('href');
  if (r === 'textbox' || r === 'searchbox') return tag === 'textarea' || (tag === 'input' && !['checkbox', 'radio', 'button', 'submit', 'hidden'].includes(type));
  if (r === 'spinbutton') return tag === 'input' && type === 'number';
  if (r === 'combobox') return tag === 'select';
  if (r === 'checkbox') return tag === 'input' && type === 'checkbox';
  if (r === 'heading') return /^h[1-6]$/.test(tag);
  return false;
}

function findMatchingElements(opts) {
  if (opts.selector) {
    return Array.from(document.querySelectorAll(opts.selector)).filter(isVisible);
  }
  const all = Array.from(document.querySelectorAll('button, a, input, select, textarea, [role], h1, h2, h3, h4, label, div, span'));
  const matches = [];
  for (const el of all) {
    if (!isVisible(el)) continue;
    if (opts.role && !matchesRole(el, opts.role)) continue;
    if (opts.placeholder) {
      const ph = (el.getAttribute('placeholder') || '').toLowerCase();
      if (!ph.includes(opts.placeholder.toLowerCase())) continue;
      matches.push(el);
      continue;
    }
    if (opts.ariaLabel) {
      const al = (el.getAttribute('aria-label') || '').toLowerCase();
      if (!al.includes(opts.ariaLabel.toLowerCase())) continue;
      matches.push(el);
      continue;
    }
    if (opts.label) {
      const name = getAccessibleName(el).toLowerCase();
      const prevLabel = el.previousElementSibling?.innerText?.trim().toLowerCase() || '';
      const parentLabel = el.parentElement?.querySelector('label')?.innerText?.trim().toLowerCase() || '';
      if (!name.includes(opts.label.toLowerCase()) && !prevLabel.includes(opts.label.toLowerCase()) && !parentLabel.includes(opts.label.toLowerCase())) continue;
      matches.push(el);
      continue;
    }
    if (opts.name || opts.text) {
      const target = (opts.name || opts.text).toLowerCase();
      const accName = getAccessibleName(el).toLowerCase();
      const hit = opts.exact ? accName === target : accName.includes(target);
      if (!hit) continue;
      matches.push(el);
    }
  }
  // Prefer deepest/most specific elements when using --text without --role
  if (!opts.role && !opts.selector && opts.text) {
    return matches.filter(el => !matches.some(other => other !== el && el.contains(other)));
  }
  return matches;
}
`;

async function waitForPageLoad(cdp, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await cdp.evaluate('document.readyState');
    if (ready === 'complete') break;
    await sleep(150);
  }
  await sleep(300);
}

async function cmdBrowser(subArgs, flags) {
  const action = subArgs[0];
  if (!action) throw new Error('Missing browser action (goto, login, click, fill, select, press, wait, snapshot, screenshot, text, eval)');

  const runId = resolveRunId(flags);
  const state = loadState(runId);
  const cdp = await openPageCdp(state);

  try {
    if (action === 'goto') {
      const rawTarget = subArgs[1] || '/';
      const url = /^https?:\/\//i.test(rawTarget)
        ? rawTarget
        : `${state.webUrl}${rawTarget.startsWith('/') ? '' : '/'}${rawTarget}`;
      await cdp.send('Page.navigate', { url });
      await waitForPageLoad(cdp);
      const current = await cdp.evaluate('({ url: location.href, title: document.title })');
      console.log(JSON.stringify({ ok: true, ...current }, null, 2));
      return;
    }

    if (action === 'login') {
      const email = String(flags.email || 'demo@lunaria.finance');
      await cdp.send('Page.navigate', { url: `${state.webUrl}/` });
      await waitForPageLoad(cdp);

      const loginResult = await cdp.evaluate(`(async () => {
        const res = await fetch('/api/auth/demo-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ email: ${JSON.stringify(email)} }),
        });
        const data = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, token: data.token || null, email: data.user?.email || null };
      })()`);

      if (!loginResult?.ok || !loginResult?.token) {
        throw new Error(`Demo login failed: ${JSON.stringify(loginResult)}`);
      }

      state.sessionCookie = loginResult.token;
      state.sessionEmail = loginResult.email || email;
      saveState(state);

      await cdp.send('Page.reload', { ignoreCache: true });
      await waitForPageLoad(cdp);

      // Wait for authenticated shell (Sidebar + Dashboard greeting)
      const deadline = Date.now() + 20000;
      let loggedIn = false;
      while (Date.now() < deadline) {
        const text = await cdp.evaluate('document.body?.innerText || ""');
        if (text.includes('Dashboard') && text.includes('Transactions') && !text.includes('Continue with Google')) {
          loggedIn = true;
          break;
        }
        await sleep(250);
      }
      if (!loggedIn) {
        throw new Error('Browser did not reach authenticated Dashboard shell after demo-login');
      }
      console.log(JSON.stringify({ ok: true, email: state.sessionEmail, url: await cdp.evaluate('location.href') }, null, 2));
      return;
    }

    if (action === 'click') {
      const opts = {
        role: flags.role || null,
        name: flags.name || null,
        text: flags.text || null,
        selector: flags.selector || null,
        exact: Boolean(flags.exact),
        index: flags.index ? Number(flags.index) : 0,
      };
      const result = await cdp.evaluate(`(() => {
        ${FIND_ELEMENT_HELPER}
        const opts = ${JSON.stringify(opts)};
        const list = findMatchingElements(opts);
        const el = list[opts.index];
        if (!el) return { ok: false, count: list.length };
        el.scrollIntoView({ block: 'center', inline: 'center' });
        el.click();
        return { ok: true, count: list.length, tag: el.tagName, name: getAccessibleName(el) };
      })()`);
      if (!result?.ok) {
        throw new Error(`No visible element matched click options: ${JSON.stringify(opts)}`);
      }
      await sleep(250);
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (action === 'fill') {
      if (flags.value === undefined) throw new Error('browser fill requires --value');
      const opts = {
        role: flags.role || null,
        name: flags.name || null,
        placeholder: flags.placeholder || null,
        label: flags.label || null,
        ariaLabel: flags['aria-label'] || null,
        selector: flags.selector || null,
        index: flags.index ? Number(flags.index) : 0,
        value: String(flags.value),
        blur: Boolean(flags.blur),
      };
      const result = await cdp.evaluate(`(() => {
        ${FIND_ELEMENT_HELPER}
        const opts = ${JSON.stringify(opts)};
        const list = findMatchingElements(opts).filter(el => ['INPUT', 'TEXTAREA'].includes(el.tagName));
        const el = list[opts.index];
        if (!el) return { ok: false, count: list.length };
        el.scrollIntoView({ block: 'center' });
        el.focus();
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(el, opts.value);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        if (opts.blur) {
          el.blur();
          el.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
        }
        return { ok: true, count: list.length, tag: el.tagName, value: el.value };
      })()`);
      if (!result?.ok) {
        throw new Error(`No visible input matched fill options: ${JSON.stringify(opts)}`);
      }
      await sleep(250);
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (action === 'select') {
      if (flags.value === undefined) throw new Error('browser select requires --value');
      const opts = {
        label: flags.label || null,
        ariaLabel: flags['aria-label'] || null,
        selector: flags.selector || null,
        index: flags.index ? Number(flags.index) : 0,
        value: String(flags.value),
      };
      const result = await cdp.evaluate(`(() => {
        ${FIND_ELEMENT_HELPER}
        const opts = ${JSON.stringify(opts)};
        const list = findMatchingElements({ ...opts, role: opts.selector ? null : 'combobox' })
          .filter(el => el.tagName === 'SELECT');
        const el = list[opts.index];
        if (!el) return { ok: false, count: list.length };
        const byValue = Array.from(el.options).find(o => o.value === opts.value);
        const byText = Array.from(el.options).find(o => o.text.trim().toLowerCase() === opts.value.toLowerCase());
        const target = byValue || byText;
        if (!target) return { ok: false, error: 'Option not found', options: Array.from(el.options).map(o => o.value) };
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
        setter.call(el, target.value);
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, value: el.value, text: target.text };
      })()`);
      if (!result?.ok) {
        throw new Error(`Select failed: ${JSON.stringify(result)}`);
      }
      await sleep(250);
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (action === 'press') {
      const combo = String(flags.key || '');
      if (!combo) throw new Error('browser press requires --key');
      const parts = combo.split('+');
      const key = parts.pop();
      let modifiers = 0;
      for (const m of parts.map((p) => p.toLowerCase())) {
        if (m === 'alt') modifiers |= 1;
        if (m === 'control' || m === 'ctrl') modifiers |= 2;
        if (m === 'meta' || m === 'cmd' || m === 'command') modifiers |= 4;
        if (m === 'shift') modifiers |= 8;
      }
      const keyMap = {
        Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
        Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
        Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
        Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
      };
      const def = keyMap[key] || {
        key,
        code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
        windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
      };
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', modifiers, ...def });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', modifiers, ...def });
      await sleep(250);
      console.log(JSON.stringify({ ok: true, pressed: combo }, null, 2));
      return;
    }

    if (action === 'wait') {
      const timeoutMs = flags.timeout ? Number(flags.timeout) : 15000;
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const matched = await cdp.evaluate(`(() => {
          const text = document.body?.innerText || '';
          const wantText = ${JSON.stringify(flags.text || null)};
          const goneText = ${JSON.stringify(flags.gone || null)};
          const wantSel = ${JSON.stringify(flags.selector || null)};
          if (wantText && !text.includes(wantText)) return false;
          if (goneText && text.includes(goneText)) return false;
          if (wantSel && !document.querySelector(wantSel)) return false;
          return true;
        })()`);
        if (matched) {
          console.log(JSON.stringify({ ok: true }, null, 2));
          return;
        }
        await sleep(200);
      }
      throw new Error(`Timed out after ${timeoutMs}ms waiting for ${JSON.stringify(flags)}`);
    }

    if (action === 'snapshot') {
      const outPath = resolveEvidencePath(state, String(flags.path || 'snapshot.aria.txt'));
      await cdp.send('Accessibility.enable');
      const { nodes } = await cdp.send('Accessibility.getFullAXTree');
      const meta = await cdp.evaluate('({ url: location.href, title: document.title })');
      const nodeMap = new Map(nodes.map((n) => [n.nodeId, n]));
      const lines = [
        `# URL: ${meta.url}`,
        `# Title: ${meta.title}`,
        `# CapturedAt: ${new Date().toISOString()}`,
        '',
      ];

      function walk(nodeId, depth) {
        const node = nodeMap.get(nodeId);
        if (!node) return;
        const role = node.role?.value || '';
        const name = node.name?.value || '';
        const val = node.value?.value;
        const skip = node.ignored || role === 'none' || role === 'generic' || role === 'InlineTextBox';
        if (!skip && (role || name)) {
          const indent = '  '.repeat(depth);
          const props = [];
          if (name) props.push(JSON.stringify(name));
          if (val !== undefined && val !== '' && val !== name) props.push(`value=${JSON.stringify(val)}`);
          for (const p of node.properties || []) {
            if (['checked', 'expanded', 'selected', 'disabled', 'level'].includes(p.name) && p.value?.value !== undefined) {
              props.push(`${p.name}=${p.value.value}`);
            }
          }
          lines.push(`${indent}- ${role}${props.length ? ' ' + props.join(' ') : ''}`);
        }
        const nextDepth = skip ? depth : depth + 1;
        for (const childId of node.childIds || []) {
          walk(childId, nextDepth);
        }
      }

      if (nodes.length > 0) walk(nodes[0].nodeId, 0);
      fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
      console.log(JSON.stringify({ ok: true, path: outPath, lines: lines.length }, null, 2));
      return;
    }

    if (action === 'screenshot') {
      const outPath = resolveEvidencePath(state, String(flags.path || 'screenshot.png'));
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: Boolean(flags['full-page']),
      });
      fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
      console.log(JSON.stringify({ ok: true, path: outPath, bytes: fs.statSync(outPath).size }, null, 2));
      return;
    }

    if (action === 'text') {
      const out = await cdp.evaluate('({ url: location.href, title: document.title, text: document.body?.innerText || "" })');
      console.log(JSON.stringify(out, null, 2));
      return;
    }

    if (action === 'eval') {
      const val = await cdp.evaluate(String(flags.expr || 'null'));
      console.log(JSON.stringify({ ok: true, value: val }, null, 2));
      return;
    }

    throw new Error(`Unknown browser action: ${action}`);
  } finally {
    cdp.close();
  }
}

// ---------------------------------------------------------------------------
// API & DB Read/Proof Commands
// ---------------------------------------------------------------------------

async function cmdApi(subArgs, flags) {
  const method = (subArgs[0] || 'GET').toUpperCase();
  const apiPath = subArgs[1];
  if (!apiPath) throw new Error('Usage: api <METHOD> <path> [--body <json>] [--unauth]');

  const runId = resolveRunId(flags);
  const state = loadState(runId);
  const url = `${state.webUrl}/api${apiPath.startsWith('/') ? '' : '/'}${apiPath}`;
  const headers = { 'Content-Type': 'application/json' };
  if (!flags.unauth && state.sessionCookie) {
    headers.cookie = `lunaria_token=${state.sessionCookie}`;
  }
  const res = await fetch(url, {
    method,
    headers,
    body: flags.body ? String(flags.body) : undefined,
  });
  const text = await res.text();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // keep raw text
  }
  console.log(JSON.stringify({ status: res.status, ok: res.ok, url, body: parsed }, null, 2));
  if (!res.ok && !flags['allow-error']) process.exit(1);
}

async function cmdDb(subArgs, flags) {
  const query = subArgs.join(' ').trim();
  if (!query) throw new Error('Usage: db "<SQL query>"');

  const runId = resolveRunId(flags);
  const state = loadState(runId);
  assertSafeDatabaseUrl(state.databaseUrl);

  const postgres = requireFromDb('postgres');
  const sql = postgres(state.databaseUrl, { connect_timeout: 5, max: 1, onnotice: () => {} });
  try {
    const rows = await sql.unsafe(query);
    console.log(JSON.stringify({ ok: true, rowCount: rows.length, rows }, null, 2));
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Entrypoint
// ---------------------------------------------------------------------------

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0];

  if (!cmd || flags.help || flags.h) {
    console.log(`Usage: node control-lunaria.mjs <command> [args] [flags]

Commands:
  launch   [--run-id <id>] [--web-port <n>] [--api-port <n>] [--pg-port <n>] [--cdp-port <n>]
           [--database-url <loopback-url>] [--evidence-dir <path>] [--build] [--no-seed]
  doctor   [--run-id <id>]
  browser  goto <path|url> | login [--email <email>] | click | fill | select | press | wait | snapshot | screenshot | text | eval
  api      <METHOD> <path> [--body <json>] [--unauth] [--allow-error]
  db       "<SQL>"
  cleanup  [--run-id <id>]
`);
    process.exit(0);
  }

  switch (cmd) {
    case 'launch':
      await cmdLaunch(flags);
      break;
    case 'doctor':
      await cmdDoctor(flags);
      break;
    case 'browser':
      await cmdBrowser(positional.slice(1), flags);
      break;
    case 'api':
      await cmdApi(positional.slice(1), flags);
      break;
    case 'db':
      await cmdDb(positional.slice(1), flags);
      break;
    case 'cleanup':
      await cmdCleanup(flags);
      break;
    default:
      throw new Error(`Unknown command: ${cmd}`);
  }
}

main().catch((err) => {
  console.error(err?.stack || err?.message || String(err));
  process.exit(1);
});
