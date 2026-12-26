import { eq, sql } from 'drizzle-orm';
import { LunariaDb, users } from '@lunaria/db';
import { DEFAULT_USER_PREFERENCES, UserPreferences } from '@lunaria/types';

export function normalizeUserPreferences(
  raw: Record<string, any> | null | undefined,
  fallbackCurrency?: string | null,
): UserPreferences {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    ...DEFAULT_USER_PREFERENCES,
    ...(fallbackCurrency ? { currency: fallbackCurrency } : {}),
    ...src,
  };
}

let preferencesColumnEnsured = false;

export async function ensureUserPreferencesColumn(db: LunariaDb): Promise<void> {
  if (preferencesColumnEnsured) return;
  if (typeof (db as any)?.execute !== 'function') {
    preferencesColumnEnsured = true;
    return;
  }
  try {
    await db.execute(sql`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;
    `);
    preferencesColumnEnsured = true;
  } catch {
    // Non-fatal in mocked or constrained test environments
  }
}

export async function loadUserPreferences(
  db: LunariaDb,
  userId: string,
): Promise<UserPreferences> {
  try {
    await ensureUserPreferencesColumn(db);
    const rows = await db
      .select({
        currency: users.currency,
        preferences: users.preferences,
      })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    const row = Array.isArray(rows) ? rows[0] : undefined;
    if (!row) {
      return { ...DEFAULT_USER_PREFERENCES };
    }
    return normalizeUserPreferences(row.preferences, row.currency);
  } catch {
    return { ...DEFAULT_USER_PREFERENCES };
  }
}
