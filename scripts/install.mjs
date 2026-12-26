#!/usr/bin/env node
/**
 * Lunaria Self-Hosted BYOK Interactive Installer
 *
 * Usage:
 *   node scripts/install.mjs
 *   pnpm setup
 *
 * Flags:
 *   --dry-run            Validate prerequisites and preview configuration without modifying files/DB
 *   --skip-install       Skip running `pnpm install`
 *   --skip-db-push       Skip running Drizzle schema push
 *   --seed               Automatically seed Plaid-free demo data
 *   --no-seed            Skip demo data seeding without prompting
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  buildLocalPostgresUrl,
  generateSecrets,
  normalizePlaidEnv,
  parseEnvContent,
  renderEnvFile,
  validatePostgresUrl,
  writeEnvSafely,
} from './install-lib.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');
const ENV_PATH = path.join(REPO_ROOT, '.env');

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has('--dry-run');
const SKIP_INSTALL = args.has('--skip-install');
const SKIP_DB_PUSH = args.has('--skip-db-push');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasCommand(cmd, versionArgs = ['--version']) {
  const bin = process.platform === 'win32' && cmd === 'pnpm' ? 'pnpm.cmd' : cmd;
  const res = spawnSync(bin, versionArgs, { encoding: 'utf8' });
  return res.status === 0;
}

function runInherited(cmd, cmdArgs, extraEnv = {}) {
  const bin = process.platform === 'win32' && cmd === 'pnpm' ? 'pnpm.cmd' : cmd;
  const res = spawnSync(bin, cmdArgs, {
    cwd: REPO_ROOT,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error(`Command failed (${cmd} ${cmdArgs.join(' ')}) with exit code ${res.status}`);
  }
}

async function testPostgresConnection(dbUrl, timeoutMs = 30000) {
  const requireFromDb = createRequire(path.join(REPO_ROOT, 'packages', 'db', 'package.json'));
  const postgres = requireFromDb('postgres');
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    const sql = postgres(dbUrl, { connect_timeout: 3, max: 1, onnotice: () => {} });
    try {
      const rows = await sql`SELECT 1 AS ok`;
      await sql.end({ timeout: 2 });
      if (rows?.[0]?.ok === 1) return { ok: true };
    } catch (err) {
      lastError = err;
      await sql.end({ timeout: 1 }).catch(() => {});
    }
    await sleep(750);
  }
  return { ok: false, error: lastError?.message || String(lastError) };
}

function startLocalDockerPostgres({ user, password, database, port }) {
  const dockerOk = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
  if (!dockerOk) {
    throw new Error(
      'Docker daemon is not running or Docker is not installed. Start Docker Desktop/daemon, or re-run and choose Option 2 (existing PostgreSQL server).',
    );
  }

  const containerName = 'lunaria-postgres';
  const inspect = spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', containerName], {
    encoding: 'utf8',
  });

  if (inspect.status === 0) {
    if (inspect.stdout.trim() === 'true') {
      console.log(`   ✓ Local PostgreSQL container "${containerName}" is already running.`);
      return;
    }
    console.log(`   ↻ Starting existing PostgreSQL container "${containerName}"...`);
    runInherited('docker', ['start', containerName]);
    return;
  }

  console.log(`   🐳 Creating local PostgreSQL 16 container "${containerName}" on 127.0.0.1:${port}...`);
  runInherited('docker', [
    'run',
    '-d',
    '--name',
    containerName,
    '--restart',
    'unless-stopped',
    '-p',
    `127.0.0.1:${port}:5432`,
    '-e',
    `POSTGRES_USER=${user}`,
    '-e',
    `POSTGRES_PASSWORD=${password}`,
    '-e',
    `POSTGRES_DB=${database}`,
    '-v',
    'lunaria_postgres_data:/var/lib/postgresql/data',
    'postgres:16-alpine',
  ]);
}

async function promptText(rl, label, defaultValue = '') {
  const hint = defaultValue ? ` [${defaultValue}]` : '';
  const answer = (await rl.question(`${label}${hint}: `)).trim();
  return answer || defaultValue;
}

async function promptYesNo(rl, label, defaultYes = true) {
  const suffix = defaultYes ? ' [Y/n]' : ' [y/N]';
  const answer = (await rl.question(`${label}${suffix}: `)).trim().toLowerCase();
  if (!answer) return defaultYes;
  return answer === 'y' || answer === 'yes';
}

async function main() {
  console.log('\n==============================================================');
  console.log(' 🌙 Lunaria — Self-Hosted BYOK Setup Wizard');
  console.log('==============================================================\n');

  // 1. Prerequisite checks
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  if (nodeMajor < 20) {
    throw new Error(`Node.js v20+ is required (found v${process.versions.node}).`);
  }
  console.log(`✓ Node.js v${process.versions.node}`);

  if (!hasCommand('pnpm')) {
    throw new Error(
      'pnpm is not installed. Run "corepack enable && corepack prepare pnpm@10.12.1 --activate" and retry.',
    );
  }
  console.log('✓ pnpm detected');

  const existingEnv = fs.existsSync(ENV_PATH)
    ? parseEnvContent(fs.readFileSync(ENV_PATH, 'utf8'))
    : {};
  const secrets = generateSecrets(existingEnv);

  const rl = readline.createInterface({ input, output });

  try {
    // 2. Database Configuration
    console.log('\n--- Step 1/4: PostgreSQL Database ---');
    console.log('  1) Initialize a new local PostgreSQL 16 server (via Docker, loopback only)');
    console.log('  2) Connect an existing PostgreSQL server (custom DATABASE_URL)');
    const dbChoice = await promptText(rl, 'Choose database setup (1 or 2)', '1');

    let pgUser = existingEnv.POSTGRES_USER || 'postgres';
    let pgPassword = existingEnv.POSTGRES_PASSWORD || '';
    let pgDb = existingEnv.POSTGRES_DB || 'lunaria';
    let pgPort = 5432;
    let databaseUrl = '';
    let initLocalSql = dbChoice !== '2';

    if (initLocalSql) {
      pgUser = await promptText(rl, 'Local PostgreSQL username', pgUser);
      if (!pgPassword || pgPassword === 'postgres') {
        pgPassword = crypto.randomBytes(16).toString('hex');
      }
      pgPassword = await promptText(rl, 'Local PostgreSQL password (auto-generated if blank)', pgPassword);
      pgDb = await promptText(rl, 'Local PostgreSQL database name', pgDb);
      pgPort = Number(await promptText(rl, 'Local PostgreSQL port', '5432')) || 5432;
      databaseUrl = buildLocalPostgresUrl({
        user: pgUser,
        password: pgPassword,
        host: '127.0.0.1',
        port: pgPort,
        database: pgDb,
      });
    } else {
      while (true) {
        const raw = await promptText(
          rl,
          'Existing PostgreSQL DATABASE_URL',
          existingEnv.DATABASE_URL || 'postgresql://postgres:postgres@127.0.0.1:5432/lunaria',
        );
        const check = validatePostgresUrl(raw);
        if (check.valid) {
          databaseUrl = check.url;
          pgUser = check.user;
          pgPassword = check.password;
          pgDb = check.database;
          pgPort = check.port;
          break;
        }
        console.log(`  ⚠️  ${check.error}`);
      }
    }

    // 3. Plaid API Keys (BYOK)
    console.log('\n--- Step 2/4: Plaid API Credentials (BYOK) ---');
    console.log('Get free Sandbox or Production keys at https://dashboard.plaid.com/developers/keys');
    console.log('(Press Enter to skip and run Lunaria in Plaid-free demo mode)');
    const plaidClientId = await promptText(rl, 'PLAID_CLIENT_ID', existingEnv.PLAID_CLIENT_ID || '');
    let plaidSecret = '';
    let plaidEnv = normalizePlaidEnv(existingEnv.PLAID_ENV || 'sandbox');
    let plaidWebhookUrl = existingEnv.PLAID_WEBHOOK_URL || '';

    if (plaidClientId) {
      plaidSecret = await promptText(rl, 'PLAID_SECRET', existingEnv.PLAID_SECRET || '');
      plaidEnv = normalizePlaidEnv(
        await promptText(rl, 'PLAID_ENV (sandbox or production)', plaidEnv),
      );
      plaidWebhookUrl = await promptText(
        rl,
        'PLAID_WEBHOOK_URL (optional public https://.../api/plaid/webhook)',
        plaidWebhookUrl,
      );
    }

    // 4. Auth & Optional Whitelist
    console.log('\n--- Step 3/4: Authentication (Whitelist Optional for Self-Hosting) ---');
    const ownerEmail = await promptText(
      rl,
      'Optional email whitelist (comma-separated; leave blank to disable whitelist)',
      existingEnv.AUTH_WHITELIST_EMAILS || '',
    );
    const whitelistEnabled = ownerEmail.trim().length > 0 ? 'true' : 'false';
    const googleClientId = await promptText(
      rl,
      'GOOGLE_CLIENT_ID (optional; leave blank for local dev login)',
      existingEnv.GOOGLE_CLIENT_ID || '',
    );
    const googleClientSecret = googleClientId
      ? await promptText(rl, 'GOOGLE_CLIENT_SECRET', existingEnv.GOOGLE_CLIENT_SECRET || '')
      : '';
    const allowDevBypass = googleClientId ? 'false' : 'true';

    // 5. Optional BYOK Integrations
    console.log('\n--- Step 4/4: Optional BYOK Add-ons (Enter to skip) ---');
    const geminiApiKey = await promptText(
      rl,
      'GEMINI_API_KEY (AI Financial Copilot)',
      existingEnv.GEMINI_API_KEY || '',
    );
    const polygonApiKey = await promptText(
      rl,
      'POLYGON_API_KEY (Live stock & benchmark quotes)',
      existingEnv.POLYGON_API_KEY || '',
    );
    const resendApiKey = await promptText(
      rl,
      'RESEND_API_KEY (Email alerts)',
      existingEnv.RESEND_API_KEY || '',
    );

    const shouldSeed = args.has('--seed')
      ? true
      : args.has('--no-seed')
        ? false
        : await promptYesNo(
            rl,
            'Seed Plaid-free demo accounts, budgets, and 3 months of transactions?',
            !plaidClientId,
          );

    rl.close();

    const envConfig = {
      POSTGRES_USER: pgUser,
      POSTGRES_PASSWORD: pgPassword,
      POSTGRES_DB: pgDb,
      DATABASE_URL: databaseUrl,
      PLAID_CLIENT_ID: plaidClientId,
      PLAID_SECRET: plaidSecret,
      PLAID_ENV: plaidEnv,
      PLAID_WEBHOOK_URL: plaidWebhookUrl,
      ENCRYPTION_KEY: secrets.ENCRYPTION_KEY,
      JWT_SECRET: secrets.JWT_SECRET,
      GOOGLE_CLIENT_ID: googleClientId,
      GOOGLE_CLIENT_SECRET: googleClientSecret,
      AUTH_WHITELIST_ENABLED: whitelistEnabled,
      AUTH_WHITELIST_EMAILS: ownerEmail,
      ALLOW_DEV_AUTH_BYPASS: allowDevBypass,
      GEMINI_API_KEY: geminiApiKey,
      POLYGON_API_KEY: polygonApiKey,
      RESEND_API_KEY: resendApiKey,
      VAPID_PUBLIC_KEY: existingEnv.VAPID_PUBLIC_KEY || '',
      VAPID_PRIVATE_KEY: existingEnv.VAPID_PRIVATE_KEY || '',
      NEXT_PUBLIC_VAPID_PUBLIC_KEY: existingEnv.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '',
      LUNARIA_AGENT_API_KEY: secrets.LUNARIA_AGENT_API_KEY,
      LUNARIA_AGENT_USER_EMAIL: ownerEmail.split(',')[0]?.trim() || 'demo@lunaria.finance',
    };

    const renderedEnv = renderEnvFile(envConfig);

    if (DRY_RUN) {
      console.log('\n[dry-run] Would write .env and execute installation steps. No files modified.');
      process.exit(0);
    }

    // 6. Write .env (with backup if pre-existing)
    const { backupPath } = writeEnvSafely(ENV_PATH, renderedEnv);
    console.log(`\n✓ Wrote ${ENV_PATH}`);
    if (backupPath) {
      console.log(`  (Backed up previous .env to ${backupPath})`);
    }

    // 7. Install dependencies & build shared workspace packages
    if (!SKIP_INSTALL) {
      console.log('\n📦 Installing workspace libraries (pnpm install)...');
      runInherited('pnpm', ['install']);
    }

    console.log('\n🔨 Building shared packages (@lunaria/types, @lunaria/db)...');
    runInherited('pnpm', ['--filter', '@lunaria/types', 'build']);
    runInherited('pnpm', ['--filter', '@lunaria/db', 'build']);

    // 8. Initialize local SQL server if chosen & verify connectivity
    if (initLocalSql) {
      console.log('\n🐘 Initializing local PostgreSQL server...');
      startLocalDockerPostgres({
        user: pgUser,
        password: pgPassword,
        database: pgDb,
        port: pgPort,
      });
    }

    console.log('\n🔌 Verifying PostgreSQL connectivity...');
    const dbCheck = await testPostgresConnection(databaseUrl, 45000);
    if (!dbCheck.ok) {
      throw new Error(`Could not connect to PostgreSQL: ${dbCheck.error}`);
    }
    console.log('✓ PostgreSQL is reachable and accepting queries.');

    // 9. Push Drizzle schema
    if (!SKIP_DB_PUSH) {
      console.log('\n📐 Pushing Drizzle database schema...');
      runInherited('pnpm', ['--filter', '@lunaria/db', 'exec', 'drizzle-kit', 'push', '--force'], {
        DATABASE_URL: databaseUrl,
      });
    }

    // 10. Optional Plaid-free demo seed
    if (shouldSeed) {
      console.log('\n🌱 Seeding Plaid-free demo financial dataset...');
      const parsed = validatePostgresUrl(databaseUrl);
      const isLoopback =
        parsed.valid &&
        ['localhost', '127.0.0.1', '::1'].includes(parsed.host.toLowerCase());
      const seedArgs = [path.join(REPO_ROOT, 'packages', 'db', 'scripts', 'seed.cjs')];
      if (!isLoopback) seedArgs.push('--allow-remote');
      runInherited(process.execPath, seedArgs, { DATABASE_URL: databaseUrl });
    }

    console.log('\n==============================================================');
    console.log(' 🎉 Lunaria Self-Hosted Installation Complete!');
    console.log('==============================================================');
    console.log(' Next steps:');
    console.log('   1. Start Lunaria locally:  pnpm dev');
    console.log('   2. Open the web app/PWA:   http://localhost:3000');
    console.log('   3. Check API health:       http://localhost:3001/api/health');
    if (!googleClientId) {
      console.log('   4. Note: Google OAuth was skipped, so ALLOW_DEV_AUTH_BYPASS=true');
      console.log('      is enabled for local development. Configure GOOGLE_CLIENT_ID');
      console.log('      and GOOGLE_CLIENT_SECRET in .env before exposing externally.');
    }
    console.log('   Tip: For mobile PWA install & Web Push over LAN, serve behind HTTPS');
    console.log('        (e.g., Tailscale Serve, Caddy, or Nginx Proxy Manager).');
    console.log('==============================================================\n');
  } catch (err) {
    rl.close();
    throw err;
  }
}

main().catch((err) => {
  console.error(`\n❌ Setup failed: ${err?.message || err}`);
  process.exit(1);
});
