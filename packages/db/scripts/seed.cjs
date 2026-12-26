const postgres = require('postgres');
const fs = require('fs');
const path = require('path');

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

function parseCliFlags(argv) {
  const flags = {
    allowRemote: process.env.ALLOW_REMOTE_SEED === 'true',
    anchorDate: process.env.SEED_ANCHOR_DATE || undefined,
    email: process.env.SEED_USER_EMAIL || undefined,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--allow-remote') flags.allowRemote = true;
    else if (arg === '--anchor-date' && argv[i + 1]) flags.anchorDate = argv[++i];
    else if (arg.startsWith('--anchor-date=')) flags.anchorDate = arg.slice('--anchor-date='.length);
    else if (arg === '--email' && argv[i + 1]) flags.email = argv[++i];
    else if (arg.startsWith('--email=')) flags.email = arg.slice('--email='.length);
  }
  return flags;
}

const seedDataModulePath = path.resolve(__dirname, '../dist/seed-data.js');
if (!fs.existsSync(seedDataModulePath)) {
  console.error(
    '❌ @lunaria/db is not built yet. Run "pnpm --filter @lunaria/types build && pnpm --filter @lunaria/db build" first.',
  );
  process.exit(1);
}

const { buildSeedDataset, assertSafeSeedTarget } = require(seedDataModulePath);

const envVars = loadEnvFile(envPath);
const flags = parseCliFlags(process.argv.slice(2));
const dbUrl =
  process.env.DATABASE_URL ||
  envVars.DATABASE_URL ||
  'postgresql://postgres:postgres@localhost:5432/lunaria';

assertSafeSeedTarget(dbUrl, {
  nodeEnv: process.env.NODE_ENV,
  allowRemote: flags.allowRemote,
});

const sql = postgres(dbUrl);

async function seed() {
  const dataset = buildSeedDataset({
    anchorDate: flags.anchorDate,
    userEmail: flags.email,
  });

  console.log('\n========================================================');
  console.log('🌱 LUNARIA: Seeding Plaid-Free Platform Dataset');
  console.log(`   Anchor Date : ${dataset.anchorDate}`);
  console.log(`   Demo User   : ${dataset.user.email}`);
  console.log('========================================================\n');

  await sql.begin(async (tx) => {
    // 1. Ensure canonical system categories exist
    for (const cat of dataset.systemCategories) {
      const existing = await tx`
        SELECT id FROM categories WHERE name = ${cat.name} AND is_system = true LIMIT 1;
      `;
      if (existing.length === 0) {
        await tx`
          INSERT INTO categories (name, "group", color, icon, is_system)
          VALUES (${cat.name}, ${cat.group}, ${cat.color}, ${cat.icon}, true);
        `;
      }
    }

    // 2. Get or create demo user
    let [demoUser] = await tx`
      SELECT id, email, full_name FROM users WHERE email = ${dataset.user.email} LIMIT 1;
    `;
    if (!demoUser) {
      [demoUser] = await tx`
        INSERT INTO users (email, full_name, currency, auth_provider)
        VALUES (${dataset.user.email}, ${dataset.user.fullName}, ${dataset.user.currency}, ${dataset.user.authProvider})
        RETURNING id, email, full_name;
      `;
    }
    const userId = demoUser.id;

    // 3. Clean previous demo user data for clean idempotent re-seeding
    await tx`DELETE FROM transactions WHERE user_id = ${userId};`;
    await tx`DELETE FROM investment_transactions WHERE user_id = ${userId};`;
    await tx`DELETE FROM portfolio_snapshots WHERE user_id = ${userId};`;
    await tx`DELETE FROM security_holdings WHERE user_id = ${userId};`;
    await tx`DELETE FROM accounts WHERE user_id = ${userId};`;
    await tx`DELETE FROM plaid_items WHERE user_id = ${userId};`;
    await tx`DELETE FROM category_budgets WHERE user_id = ${userId};`;
    await tx`DELETE FROM category_rules WHERE user_id = ${userId};`;
    await tx`DELETE FROM user_category_exclusions WHERE user_id = ${userId};`;
    await tx`DELETE FROM categories WHERE user_id = ${userId} AND is_system = false;`;
    await tx`DELETE FROM manual_recurring_streams WHERE user_id = ${userId};`;
    await tx`DELETE FROM user_recurring_exclusions WHERE user_id = ${userId};`;
    await tx`DELETE FROM notifications WHERE user_id = ${userId};`;
    await tx`DELETE FROM notification_preferences WHERE user_id = ${userId};`;
    await tx`DELETE FROM user_widgets WHERE user_id = ${userId};`;

    // 4. Seed custom categories & merchant rules
    for (const cat of dataset.customCategories) {
      await tx`
        INSERT INTO categories (user_id, name, "group", color, icon, is_system)
        VALUES (${userId}, ${cat.name}, ${cat.group}, ${cat.color}, ${cat.icon}, false);
      `;
    }
    for (const rule of dataset.categoryRules) {
      await tx`
        INSERT INTO category_rules (user_id, merchant_name, transaction_name, category, sub_category)
        VALUES (${userId}, ${rule.merchantName}, ${rule.transactionName}, ${rule.category}, ${rule.subCategory});
      `;
    }

    // 5. Seed local (non-Plaid) institution links
    const institutionIds = new Map();
    for (const inst of dataset.institutions) {
      const [row] = await tx`
        INSERT INTO plaid_items (user_id, item_id, access_token_encrypted, institution_id, institution_name, status)
        VALUES (${userId}, ${inst.itemId}, ${inst.accessTokenEncrypted}, ${inst.institutionId}, ${inst.institutionName}, ${inst.status})
        RETURNING id;
      `;
      institutionIds.set(inst.key, row.id);
    }

    // 6. Seed accounts across depository, credit, investment, loan (+ 1 hidden)
    const accountIds = new Map();
    for (const acc of dataset.accounts) {
      const [row] = await tx`
        INSERT INTO accounts (
          user_id, plaid_item_id, plaid_account_id, name, official_name, mask,
          type, subtype, current_balance, available_balance, credit_limit,
          iso_currency_code, institution_name, is_hidden
        ) VALUES (
          ${userId}, ${institutionIds.get(acc.institutionKey)}, ${acc.plaidAccountId},
          ${acc.name}, ${acc.officialName}, ${acc.mask},
          ${acc.type}, ${acc.subtype}, ${acc.currentBalance}, ${acc.availableBalance}, ${acc.creditLimit},
          ${acc.isoCurrencyCode}, ${acc.institutionName}, ${acc.isHidden}
        )
        RETURNING id;
      `;
      accountIds.set(acc.key, row.id);
    }

    // 7. Seed holdings, 90-day portfolio snapshots, and investment activity
    for (const h of dataset.holdings) {
      await tx`
        INSERT INTO security_holdings (
          user_id, account_id, security_id, ticker_symbol, name,
          quantity, cost_basis, institution_price, institution_value, currency
        ) VALUES (
          ${userId}, ${accountIds.get(h.accountKey)}, ${h.securityId}, ${h.tickerSymbol}, ${h.name},
          ${h.quantity}, ${h.costBasis}, ${h.institutionPrice}, ${h.institutionValue}, ${h.currency}
        );
      `;
    }

    for (const snap of dataset.portfolioSnapshots) {
      await tx`
        INSERT INTO portfolio_snapshots (user_id, account_id, date, balance, source)
        VALUES (${userId}, ${accountIds.get(snap.accountKey)}, ${snap.date}, ${snap.balance}, ${snap.source});
      `;
    }

    for (const inv of dataset.investmentTransactions) {
      await tx`
        INSERT INTO investment_transactions (
          user_id, account_id, plaid_investment_transaction_id, security_id,
          date, name, quantity, price, amount, fees, type, subtype, currency
        ) VALUES (
          ${userId}, ${accountIds.get(inv.accountKey)}, ${inv.plaidInvestmentTransactionId}, ${inv.securityId},
          ${inv.date}, ${inv.name}, ${inv.quantity}, ${inv.price}, ${inv.amount}, ${inv.fees},
          ${inv.type}, ${inv.subtype}, ${inv.currency}
        );
      `;
    }

    // 8. Seed 3 months of realistic transactions
    for (const t of dataset.transactions) {
      await tx`
        INSERT INTO transactions (
          user_id, account_id, plaid_transaction_id, name, merchant_name,
          amount, iso_currency_code, date, category, sub_category, pending, notes, tags
        ) VALUES (
          ${userId}, ${accountIds.get(t.accountKey)}, ${t.plaidTransactionId}, ${t.name}, ${t.merchantName},
          ${t.amount}, ${t.isoCurrencyCode}, ${t.date}, ${t.category}, ${t.subCategory},
          ${t.pending}, ${t.notes}, ${tx.json(t.tags)}
        );
      `;
    }

    // 9. Seed monthly budgets (previous & current month)
    for (const b of dataset.budgets) {
      await tx`
        INSERT INTO category_budgets (user_id, month, category, type, budgeted_amount)
        VALUES (${userId}, ${b.month}, ${b.category}, ${b.type}, ${b.budgetedAmount});
      `;
    }

    // 10. Seed manual recurring streams
    for (const r of dataset.manualRecurring) {
      await tx`
        INSERT INTO manual_recurring_streams (
          user_id, flow_type, merchant_name, description, category, frequency, amount, last_date
        ) VALUES (
          ${userId}, ${r.flowType}, ${r.merchantName}, ${r.description},
          ${r.category}, ${r.frequency}, ${r.amount}, ${r.lastDate}
        );
      `;
    }

    // 11. Seed notification preferences, in-app notifications, and dashboard widgets
    await tx`
      INSERT INTO notification_preferences (user_id, email_address)
      VALUES (${userId}, ${dataset.user.email});
    `;

    for (const n of dataset.notifications) {
      await tx`
        INSERT INTO notifications (user_id, type, title, message, metadata, is_read, is_dismissed, channel)
        VALUES (${userId}, ${n.type}, ${n.title}, ${n.message}, ${tx.json(n.metadata)}, ${n.isRead}, ${n.isDismissed}, ${n.channel});
      `;
    }

    await tx`
      INSERT INTO user_widgets (user_id, widgets)
      VALUES (${userId}, ${tx.json(dataset.widgets)});
    `;
  });

  console.log(`   ✓ Seeded ${dataset.systemCategories.length} system + ${dataset.customCategories.length} custom categories and ${dataset.categoryRules.length} rules`);
  console.log(`   ✓ Seeded ${dataset.institutions.length} local institutions and ${dataset.accounts.length} accounts`);
  console.log(`   ✓ Seeded ${dataset.transactions.length} transactions across 3 months (with recurring, unreviewed, pending & transfer fixtures)`);
  console.log(`   ✓ Seeded ${dataset.budgets.length} monthly budget targets and ${dataset.manualRecurring.length} manual recurring streams`);
  console.log(`   ✓ Seeded ${dataset.holdings.length} holdings, ${dataset.portfolioSnapshots.length} portfolio snapshots, ${dataset.investmentTransactions.length} investment activities`);
  console.log(`   ✓ Seeded ${dataset.notifications.length} notifications, preferences, and ${dataset.widgets.length} default dashboard widgets`);

  console.log('\n========================================================');
  console.log('✅ COMPLETE: Plaid-free demo environment is ready.');
  console.log('========================================================\n');

  await sql.end();
  process.exit(0);
}

seed().catch(async (err) => {
  console.error('\n❌ Failed to seed database:', err);
  await sql.end();
  process.exit(1);
});
