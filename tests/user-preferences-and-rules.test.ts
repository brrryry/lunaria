import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BudgetService } from '../backend/src/budget/budget.service';
import { matchTransactionRule } from '../backend/src/categories/categories.service';
import { UpdateUserPreferencesDto } from '../backend/src/auth/preferences.dto';
import { CreateTransactionRuleClassDto } from '../backend/src/categories/categories.dto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const backendRequire = createRequire(path.join(REPO_ROOT, 'backend', 'package.json'));
backendRequire('reflect-metadata');
const { ValidationPipe } = backendRequire('@nestjs/common');

describe('Wave A & B — Tailwind v3 validity, minimalist defaults & preset count', () => {
  it('has zero invalid Tailwind v3 utility classes across website/src', () => {
    const srcDir = path.join(REPO_ROOT, 'website', 'src');
    const offenders: string[] = [];
    const badPatterns = [/\bpy-0\.2\b/, /\bpl-13\b/, /\bring-dashed\b/, /\bbackdrop-blur-xs\b/];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts')) {
          const text = fs.readFileSync(full, 'utf8');
          for (const pat of badPatterns) {
            if (pat.test(text)) {
              offenders.push(`${path.relative(REPO_ROOT, full)} (${pat})`);
            }
          }
        }
      }
    };

    walk(srcDir);
    expect(offenders).toEqual([]);
  });

  it('trims GRADIENT_THEMES to 4 minimalist presets', () => {
    const themeCtx = fs.readFileSync(
      path.join(REPO_ROOT, 'website', 'src', 'context', 'ThemeContext.tsx'),
      'utf8',
    );
    const idMatches = [...themeCtx.matchAll(/id:\s*'(lunaria|aurora|sapphire|monochrome|sunset|neon)'/g)].map(
      (m) => m[1],
    );
    expect(idMatches).toEqual(['lunaria', 'aurora', 'sapphire', 'monochrome']);
  });

  it('defaults Dashboard widgets to the minimal 5-card core (including Goals & Trips)', () => {
    const pageSrc = fs.readFileSync(
      path.join(REPO_ROOT, 'website', 'src', 'app', 'page.tsx'),
      'utf8',
    );
    const blockMatch = pageSrc.match(/const DEFAULT_WIDGETS:\s*WidgetConfig\[\]\s*=\s*\[([\s\S]*?)\];/);
    expect(blockMatch).not.toBeNull();
    const visibleTrue = [...blockMatch![1].matchAll(/visible:\s*true/g)];
    const visibleFalse = [...blockMatch![1].matchAll(/visible:\s*false/g)];
    expect(visibleTrue).toHaveLength(5);
    expect(visibleFalse).toHaveLength(3);
  });
});

describe('Wave C & D — UserPreferences, Budget cycle/pending & Transaction Rules', () => {
  it('validates UpdateUserPreferencesDto and CreateTransactionRuleClassDto via Nest ValidationPipe', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    });

    const validPrefs = await pipe.transform(
      {
        currency: 'CAD',
        hideCents: true,
        density: 'compact',
        defaultTab: 'budget',
        budgetStartDay: 15,
        includePendingInBudget: false,
        budgetWarningThreshold: 85,
        recurringPriceHikeThreshold: 10,
        plaidSyncIntervalHours: 6,
      },
      { type: 'body', metatype: UpdateUserPreferencesDto },
    );
    expect(validPrefs.budgetStartDay).toBe(15);

    await expect(
      pipe.transform({ budgetStartDay: 31 }, { type: 'body', metatype: UpdateUserPreferencesDto }),
    ).rejects.toThrow();

    await expect(
      pipe.transform({ budgetWarningThreshold: 10 }, { type: 'body', metatype: UpdateUserPreferencesDto }),
    ).rejects.toThrow();

    const validRule = await pipe.transform(
      {
        matchField: 'any',
        matchValue: 'COSTCO',
        assignCategory: 'Groceries',
        excludeFromBudget: false,
      },
      { type: 'body', metatype: CreateTransactionRuleClassDto },
    );
    expect(validRule.matchValue).toBe('COSTCO');

    await expect(
      pipe.transform({ matchField: 'invalid', matchValue: 'X' }, { type: 'body', metatype: CreateTransactionRuleClassDto }),
    ).rejects.toThrow();
  });

  it('excludes pending transactions from budget actuals when includePendingInBudget=false and shifts cycle range when budgetStartDay > 1', async () => {
    let selectCall = 0;
    let capturedDateGte: string | undefined;
    const responses = [
      [{ currency: 'USD', preferences: { budgetStartDay: 15, includePendingInBudget: false } }],
      [{ userId: 'u1', month: '2026-06', category: 'Groceries', type: 'expense', budgetedAmount: 400 }],
      [],
      [
        { amount: 75, category: 'Groceries', subCategory: null, name: 'Trader Joes', merchantName: 'Trader Joes', pending: false, excludeFromBudget: false },
        { amount: 120, category: 'Groceries', subCategory: null, name: 'Whole Foods Pending', merchantName: 'Whole Foods', pending: true, excludeFromBudget: false },
      ],
      [],
      [],
      [],
    ];

    const makeChain = (rows: any[]) => {
      const chain: any = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => chain,
        limit: () => Promise.resolve(rows),
        orderBy: () => Promise.resolve(rows),
        then: (resolve: any, reject: any) => Promise.resolve(rows).then(resolve, reject),
      };
      return chain;
    };

    const db: any = {
      select: () => makeChain(responses[selectCall++] ?? []),
    };

    const service = new BudgetService({} as any, db);
    const range = (service as any).getMonthDateRange('2026-06', 15);
    capturedDateGte = range.startDate;
    expect(capturedDateGte).toBe('2026-06-15');
    expect(range.endDate).toBe('2026-07-14');

    const summary = await service.getMonthlyBudget('u1', '2026-06');
    const groceries = summary.expenseCategories.find((c) => c.category === 'Groceries');
    expect(groceries?.actual).toBe(75);
  });

  it('matches transaction rules across merchant, name, and any fields case-insensitively', () => {
    expect(
      matchTransactionRule(
        { matchField: 'merchant', matchValue: 'costco', enabled: true },
        { merchantName: 'COSTCO WHSE #102', name: 'POS Purchase' },
      ),
    ).toBe(true);

    expect(
      matchTransactionRule(
        { matchField: 'merchant', matchValue: 'venmo', enabled: true },
        { merchantName: null, name: 'VENMO CASHOUT' },
      ),
    ).toBe(false);

    expect(
      matchTransactionRule(
        { matchField: 'any', matchValue: 'venmo', enabled: true },
        { merchantName: null, name: 'VENMO CASHOUT' },
      ),
    ).toBe(true);
  });
});
