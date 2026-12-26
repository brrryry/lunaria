const postgres = require('postgres');
const fs = require('fs');
const path = require('path');
const net = require('net');

const envPath = path.resolve(__dirname, '../../../.env');

function loadEnvFile(filePath) {
  const envVars = {};
  if (!fs.existsSync(filePath)) return envVars;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/(^['"]|['"]$)/g, '');
    envVars[key] = val;
  }
  return envVars;
}

const seedDataModulePath = path.resolve(__dirname, '../dist/seed-data.js');
if (!fs.existsSync(seedDataModulePath)) {
  console.error(
    '❌ @lunaria/db is not built yet. Run "pnpm --filter @lunaria/types build && pnpm --filter @lunaria/db build" first.',
  );
  process.exit(1);
}

const { assertSafeSeedTarget } = require(seedDataModulePath);
const { SYSTEM_DEFAULT_CATEGORIES } = require('@lunaria/types');

const envVars = loadEnvFile(envPath);
const allowRemote =
  process.argv.includes('--allow-remote') || process.env.ALLOW_REMOTE_SEED === 'true';

const dbUrl =
  process.env.DATABASE_URL ||
  envVars.DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/lunaria';

assertSafeSeedTarget(dbUrl, {
  nodeEnv: process.env.NODE_ENV,
  allowRemote,
});

const redisHost =
  process.env.REDIS_HOST || envVars.REDIS_HOST || 'localhost';
const redisPort = parseInt(
  process.env.REDIS_PORT || envVars.REDIS_PORT || '6379',
  10,
);

const sql = postgres(dbUrl);

function flushRedis(host, port) {
  return new Promise((resolve) => {
    const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (!isLoopback && !allowRemote) {
      console.log(`   ℹ️ Skipped remote Redis at ${host}:${port} (non-loopback)`);
      resolve(false);
      return;
    }

    const client = net.createConnection({ host, port }, () => {
      client.write('*1\r\n$8\r\nFLUSHALL\r\nQUIT\r\n');
    });

    client.on('data', () => {
      client.end();
      resolve(true);
    });

    client.on('error', (err) => {
      console.warn(`   ⚠️ Redis at ${host}:${port} skipped (${err.message})`);
      resolve(false);
    });

    setTimeout(() => {
      client.destroy();
      resolve(false);
    }, 2000);
  });
}

async function clear() {
  console.log('\n========================================================');
  console.log('🧹 LUNARIA: Resetting Local Database from Scratch');
  console.log('========================================================\n');

  console.log('📦 1. Purging PostgreSQL Database:');
  const txCount = await sql`DELETE FROM transactions RETURNING id;`;
  const invTxCount = await sql`DELETE FROM investment_transactions RETURNING id;`;
  const portSnapCount = await sql`DELETE FROM portfolio_snapshots RETURNING id;`;
  const holdCount = await sql`DELETE FROM security_holdings RETURNING id;`;
  const snapCount = await sql`DELETE FROM price_snapshots RETURNING id;`;
  const accCount = await sql`DELETE FROM accounts RETURNING id;`;
  const itemCount = await sql`DELETE FROM plaid_items RETURNING id;`;
  const budgetCount = await sql`DELETE FROM category_budgets RETURNING id;`;
  const manualRecCount = await sql`DELETE FROM manual_recurring_streams RETURNING id;`;
  await sql`DELETE FROM user_recurring_exclusions;`;
  const notifCount = await sql`DELETE FROM notifications RETURNING id;`;
  await sql`DELETE FROM notification_preferences;`;
  await sql`DELETE FROM user_widgets;`;
  const auditCount = await sql`DELETE FROM audit_logs RETURNING id;`;
  const customCatCount = await sql`DELETE FROM categories WHERE is_system = false RETURNING id;`;
  await sql`DELETE FROM user_category_exclusions;`;
  await sql`DELETE FROM category_rules;`;

  console.log(`   ✓ Deleted ${txCount.length} transaction(s), ${invTxCount.length} investment tx(s)`);
  console.log(`   ✓ Deleted ${holdCount.length} holding(s), ${portSnapCount.length} portfolio snapshot(s), ${snapCount.length} price snapshot(s)`);
  console.log(`   ✓ Deleted ${accCount.length} bank account(s), ${itemCount.length} institution item(s)`);
  console.log(`   ✓ Deleted ${budgetCount.length} budget target(s), ${manualRecCount.length} manual recurring stream(s)`);
  console.log(`   ✓ Deleted ${notifCount.length} notification(s), ${auditCount.length} audit log(s), ${customCatCount.length} custom category/categories`);

  for (const cat of SYSTEM_DEFAULT_CATEGORIES) {
    const existing = await sql`SELECT id FROM categories WHERE name = ${cat.name} AND is_system = true LIMIT 1;`;
    if (existing.length === 0) {
      await sql`
        INSERT INTO categories (name, "group", color, icon, is_system)
        VALUES (${cat.name}, ${cat.group}, ${cat.color}, ${cat.icon}, true)
      `;
    }
  }
  console.log(`   ✓ Verified ${SYSTEM_DEFAULT_CATEGORIES.length} canonical system default categories`);

  console.log('\n⚡ 2. Purging Local Redis Cache (if present):');
  const redisSuccess = await flushRedis(redisHost, redisPort);
  if (redisSuccess) {
    console.log(`   ✓ Flushed Redis on ${redisHost}:${redisPort}`);
  } else {
    console.log(`   ℹ️ Redis on ${redisHost}:${redisPort} not flushed`);
  }

  console.log('\n========================================================');
  console.log('✅ COMPLETE: Local database is clean & fresh.');
  console.log('========================================================\n');

  await sql.end();
  process.exit(0);
}

clear().catch(async (err) => {
  console.error('\n❌ Failed to clear database:', err);
  await sql.end();
  process.exit(1);
});
