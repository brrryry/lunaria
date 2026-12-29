#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const postgres = require('postgres');
const { drizzle } = require('drizzle-orm/postgres-js');
const { migrate } = require('drizzle-orm/postgres-js/migrator');

const migrationsFolder = path.resolve(__dirname, '../drizzle');
const journalPath = path.join(migrationsFolder, 'meta', '_journal.json');

async function runBaseline(sql) {
  if (!fs.existsSync(journalPath)) {
    throw new Error(`Drizzle journal not found at ${journalPath}`);
  }
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const entries = Array.isArray(journal.entries) ? journal.entries : [];
  if (entries.length === 0) {
    throw new Error('No migration entries found in Drizzle journal');
  }

  const baselineEntry = entries[0];
  const migrationFile = path.join(migrationsFolder, `${baselineEntry.tag}.sql`);
  if (!fs.existsSync(migrationFile)) {
    throw new Error(`Baseline SQL file not found at ${migrationFile}`);
  }

  const content = fs.readFileSync(migrationFile, 'utf8');
  const hash = crypto.createHash('sha256').update(content).digest('hex');

  await sql`CREATE SCHEMA IF NOT EXISTS drizzle`;
  await sql`
    CREATE TABLE IF NOT EXISTS drizzle.__drizzle_migrations (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `;

  const existing = await sql`
    SELECT id FROM drizzle.__drizzle_migrations WHERE hash = ${hash} LIMIT 1
  `;

  if (existing.length > 0) {
    console.log(`Baseline migration ${baselineEntry.tag} is already recorded.`);
    return;
  }

  await sql`
    INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
    VALUES (${hash}, ${baselineEntry.when})
  `;
  console.log(`Recorded baseline migration ${baselineEntry.tag} (${hash.slice(0, 12)}).`);
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL environment variable is required');
  }

  const isBaseline = process.argv.includes('--baseline');
  const sql = postgres(databaseUrl, { max: 1 });

  try {
    if (isBaseline) {
      await runBaseline(sql);
    } else {
      const db = drizzle(sql);
      await migrate(db, { migrationsFolder });
      console.log('Drizzle migrations applied successfully.');
    }
  } finally {
    await sql.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
