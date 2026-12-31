import { SYSTEM_DEFAULT_CATEGORIES, type WidgetConfig } from '@lunaria/types';

export interface SeedOptions {
  anchorDate?: Date | string;
  userEmail?: string;
  userFullName?: string;
}

export interface SeedInstitution {
  key: 'chase' | 'marcus' | 'fidelity' | 'ally';
  itemId: string;
  accessTokenEncrypted: string;
  institutionId: string;
  institutionName: string;
  status: 'local_seed';
}

export interface SeedAccount {
  key:
    | 'checking'
    | 'savings'
    | 'cardNoLimit'
    | 'cardWithLimit'
    | 'brokerage'
    | 'autoLoan'
    | 'legacyHidden';
  institutionKey: SeedInstitution['key'];
  plaidAccountId: string;
  name: string;
  officialName: string;
  mask: string;
  type: 'depository' | 'credit' | 'investment' | 'loan';
  subtype: string;
  currentBalance: number;
  availableBalance: number | null;
  creditLimit: number | null;
  isoCurrencyCode: string;
  institutionName: string;
  isHidden: boolean;
}

export interface SeedTransaction {
  accountKey: SeedAccount['key'];
  plaidTransactionId: string;
  name: string;
  merchantName: string;
  amount: number;
  isoCurrencyCode: string;
  date: string;
  category: string;
  subCategory: string | null;
  pending: boolean;
  notes: string | null;
  tags: string[];
}

export interface SeedHolding {
  accountKey: SeedAccount['key'];
  securityId: string;
  tickerSymbol: string;
  name: string;
  quantity: number;
  costBasis: number;
  institutionPrice: number;
  institutionValue: number;
  currency: string;
}

export interface SeedInvestmentTransaction {
  accountKey: SeedAccount['key'];
  plaidInvestmentTransactionId: string;
  securityId: string;
  date: string;
  name: string;
  quantity: number;
  price: number;
  amount: number;
  fees: number;
  type: string;
  subtype: string;
  currency: string;
}

export interface SeedPortfolioSnapshot {
  accountKey: SeedAccount['key'];
  date: string;
  balance: number;
  source: 'local_seed';
}

export interface SeedBudget {
  month: string;
  category: string;
  type: 'income' | 'expense';
  budgetedAmount: number;
}

export interface SeedCustomCategory {
  name: string;
  group: string;
  color: string;
  icon: string;
}

export interface SeedCategoryRule {
  merchantName: string;
  transactionName: string | null;
  category: string;
  subCategory: string | null;
}

export interface SeedManualRecurring {
  flowType: 'inflow' | 'outflow';
  merchantName: string;
  description: string;
  category: string;
  frequency: 'WEEKLY' | 'BIWEEKLY' | 'SEMI_MONTHLY' | 'MONTHLY' | 'ANNUALLY';
  amount: string;
  lastDate: string;
}

export interface SeedNotification {
  type: string;
  title: string;
  message: string;
  isRead: boolean;
  isDismissed: boolean;
  channel: string;
  metadata: Record<string, unknown>;
}

export interface SeedDataset {
  anchorDate: string;
  user: {
    email: string;
    fullName: string;
    currency: string;
    authProvider: 'local';
  };
  systemCategories: typeof SYSTEM_DEFAULT_CATEGORIES;
  customCategories: SeedCustomCategory[];
  categoryRules: SeedCategoryRule[];
  institutions: SeedInstitution[];
  accounts: SeedAccount[];
  holdings: SeedHolding[];
  investmentTransactions: SeedInvestmentTransaction[];
  portfolioSnapshots: SeedPortfolioSnapshot[];
  transactions: SeedTransaction[];
  budgets: SeedBudget[];
  manualRecurring: SeedManualRecurring[];
  notifications: SeedNotification[];
  widgets: WidgetConfig[];
}

function toYmd(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function toYm(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function parseAnchorDate(anchor?: Date | string): Date {
  if (!anchor) {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  }
  if (anchor instanceof Date) {
    return new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth(), anchor.getUTCDate()));
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(anchor.trim());
  if (!match) {
    throw new Error(`Invalid anchorDate "${anchor}". Expected YYYY-MM-DD.`);
  }
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

function shiftDays(base: Date, deltaDays: number): string {
  const d = new Date(base.getTime() + deltaDays * 24 * 60 * 60 * 1000);
  return toYmd(d);
}

function monthDate(anchor: Date, monthOffset: number, dayOfMonth: number): string {
  const year = anchor.getUTCFullYear();
  const monthIdx = anchor.getUTCMonth() + monthOffset;
  const maxDay = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, dayOfMonth), maxDay);
  const candidate = new Date(Date.UTC(year, monthIdx, clampedDay));
  // Never place seeded transactions in the future relative to anchorDate
  if (candidate.getTime() > anchor.getTime()) {
    return toYmd(anchor);
  }
  return toYmd(candidate);
}

function monthKey(anchor: Date, monthOffset: number): string {
  const d = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + monthOffset, 1));
  return toYm(d);
}

export function assertSafeSeedTarget(
  databaseUrl: string,
  options: { nodeEnv?: string; allowRemote?: boolean } = {},
): void {
  const nodeEnv = (options.nodeEnv ?? process.env.NODE_ENV ?? '').toLowerCase();
  if (nodeEnv === 'production') {
    throw new Error(
      'REFUSED: Seed/clear scripts cannot run when NODE_ENV=production.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error(`Invalid DATABASE_URL provided to seed script: "${databaseUrl}"`);
  }

  const host = parsed.hostname.toLowerCase();
  const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (!isLoopback && !options.allowRemote) {
    throw new Error(
      `REFUSED: DATABASE_URL host "${host}" is not loopback. Pass --allow-remote or ALLOW_REMOTE_SEED=true only if you intentionally want to seed a remote database.`,
    );
  }
}

/**
 * Pure, deterministic, Plaid-free seed dataset builder.
 * Shared by `packages/db/scripts/seed.cjs` and Vitest unit tests so the platform
 * can be exercised end-to-end or in-memory without any live Plaid integration.
 */
export function buildSeedDataset(options: SeedOptions = {}): SeedDataset {
  const anchor = parseAnchorDate(options.anchorDate);
  const anchorYmd = toYmd(anchor);

  const institutions: SeedInstitution[] = [
    {
      key: 'chase',
      itemId: 'item_seed_chase',
      accessTokenEncrypted: 'local_seed_token_chase',
      institutionId: 'ins_seed_chase',
      institutionName: 'Chase Bank',
      status: 'local_seed',
    },
    {
      key: 'marcus',
      itemId: 'item_seed_marcus',
      accessTokenEncrypted: 'local_seed_token_marcus',
      institutionId: 'ins_seed_marcus',
      institutionName: 'Marcus by Goldman Sachs',
      status: 'local_seed',
    },
    {
      key: 'fidelity',
      itemId: 'item_seed_fidelity',
      accessTokenEncrypted: 'local_seed_token_fidelity',
      institutionId: 'ins_seed_fidelity',
      institutionName: 'Fidelity Investments',
      status: 'local_seed',
    },
    {
      key: 'ally',
      itemId: 'item_seed_ally',
      accessTokenEncrypted: 'local_seed_token_ally',
      institutionId: 'ins_seed_ally',
      institutionName: 'Ally Financial',
      status: 'local_seed',
    },
  ];

  const accounts: SeedAccount[] = [
    {
      key: 'checking',
      institutionKey: 'chase',
      plaidAccountId: 'acc_seed_chase_chk',
      name: 'Sapphire Checking',
      officialName: 'Chase Sapphire Banking',
      mask: '4821',
      type: 'depository',
      subtype: 'checking',
      currentBalance: 8420.5,
      availableBalance: 8420.5,
      creditLimit: null,
      isoCurrencyCode: 'USD',
      institutionName: 'Chase Bank',
      isHidden: false,
    },
    {
      key: 'savings',
      institutionKey: 'marcus',
      plaidAccountId: 'acc_seed_marcus_sav',
      name: 'Online High Yield Savings',
      officialName: 'Marcus High-Yield Savings Account',
      mask: '9104',
      type: 'depository',
      subtype: 'savings',
      currentBalance: 45000.0,
      availableBalance: 45000.0,
      creditLimit: null,
      isoCurrencyCode: 'USD',
      institutionName: 'Marcus by Goldman Sachs',
      isHidden: false,
    },
    {
      key: 'cardNoLimit',
      institutionKey: 'chase',
      plaidAccountId: 'acc_seed_chase_freedom',
      name: 'Freedom Unlimited',
      officialName: 'Chase Freedom Unlimited Visa Signature',
      mask: '3319',
      type: 'credit',
      subtype: 'credit card',
      currentBalance: 1240.8,
      availableBalance: null,
      creditLimit: null,
      isoCurrencyCode: 'USD',
      institutionName: 'Chase Bank',
      isHidden: false,
    },
    {
      key: 'cardWithLimit',
      institutionKey: 'chase',
      plaidAccountId: 'acc_seed_chase_sapphire',
      name: 'Sapphire Preferred',
      officialName: 'Chase Sapphire Preferred Visa',
      mask: '7742',
      type: 'credit',
      subtype: 'credit card',
      currentBalance: 620.0,
      availableBalance: 11380.0,
      creditLimit: 12000.0,
      isoCurrencyCode: 'USD',
      institutionName: 'Chase Bank',
      isHidden: false,
    },
    {
      key: 'brokerage',
      institutionKey: 'fidelity',
      plaidAccountId: 'acc_seed_fidelity_brk',
      name: 'Individual Taxable Brokerage',
      officialName: 'Fidelity Individual Investment Account',
      mask: '6028',
      type: 'investment',
      subtype: 'brokerage',
      currentBalance: 128450.0,
      availableBalance: 128450.0,
      creditLimit: null,
      isoCurrencyCode: 'USD',
      institutionName: 'Fidelity Investments',
      isHidden: false,
    },
    {
      key: 'autoLoan',
      institutionKey: 'ally',
      plaidAccountId: 'acc_seed_ally_auto',
      name: 'Civic Auto Loan',
      officialName: 'Ally Auto Retail Installment Loan',
      mask: '1180',
      type: 'loan',
      subtype: 'auto',
      currentBalance: 11850.0,
      availableBalance: null,
      creditLimit: null,
      isoCurrencyCode: 'USD',
      institutionName: 'Ally Financial',
      isHidden: false,
    },
    {
      key: 'legacyHidden',
      institutionKey: 'chase',
      plaidAccountId: 'acc_seed_chase_legacy',
      name: 'Legacy Checking',
      officialName: 'Chase Total Checking (Archived)',
      mask: '0091',
      type: 'depository',
      subtype: 'checking',
      currentBalance: 125.0,
      availableBalance: 125.0,
      creditLimit: null,
      isoCurrencyCode: 'USD',
      institutionName: 'Chase Bank',
      isHidden: true,
    },
  ];

  const customCategories: SeedCustomCategory[] = [
    { name: 'Coffee & Cafes', group: 'Food & Lifestyle', color: '#f59e0b', icon: 'coffee' },
    { name: 'Fitness & Wellness', group: 'Living Expenses', color: '#06b6d4', icon: 'heart-pulse' },
  ];

  const categoryRules: SeedCategoryRule[] = [
    {
      merchantName: 'Blue Bottle Coffee',
      transactionName: null,
      category: 'Coffee & Cafes',
      subCategory: 'Coffee',
    },
    {
      merchantName: 'Whole Foods',
      transactionName: null,
      category: 'Groceries',
      subCategory: 'Supermarkets',
    },
  ];

  const holdings: SeedHolding[] = [
    {
      accountKey: 'brokerage',
      securityId: 'sec_seed_voo',
      tickerSymbol: 'VOO',
      name: 'Vanguard S&P 500 ETF',
      quantity: 115,
      costBasis: 55200.0,
      institutionPrice: 512.3,
      institutionValue: 58914.5,
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      securityId: 'sec_seed_aapl',
      tickerSymbol: 'AAPL',
      name: 'Apple Inc.',
      quantity: 140,
      costBasis: 27370.0,
      institutionPrice: 228.5,
      institutionValue: 31990.0,
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      securityId: 'sec_seed_msft',
      tickerSymbol: 'MSFT',
      name: 'Microsoft Corporation',
      quantity: 40,
      costBasis: 16408.0,
      institutionPrice: 442.1,
      institutionValue: 17684.0,
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      securityId: 'sec_seed_nvda',
      tickerSymbol: 'NVDA',
      name: 'NVIDIA Corporation',
      quantity: 105,
      costBasis: 9975.0,
      institutionPrice: 116.4,
      institutionValue: 12222.0,
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      securityId: 'sec_seed_bnd',
      tickerSymbol: 'BND',
      name: 'Vanguard Total Bond Market ETF',
      quantity: 105,
      costBasis: 7539.0,
      institutionPrice: 72.75,
      institutionValue: 7638.75,
      currency: 'USD',
    },
  ];

  // Generate 90 daily portfolio snapshots with deterministic growth + gentle wave
  const portfolioSnapshots: SeedPortfolioSnapshot[] = [];
  const startBalance = 119200.0;
  const endBalance = 128450.0;
  const totalDays = 89;
  for (let i = totalDays; i >= 0; i--) {
    const progress = (totalDays - i) / totalDays;
    const wave = Math.sin((totalDays - i) * 0.25) * 850 + Math.cos((totalDays - i) * 0.11) * 420;
    const raw = i === 0 ? endBalance : startBalance + (endBalance - startBalance) * progress + wave;
    portfolioSnapshots.push({
      accountKey: 'brokerage',
      date: shiftDays(anchor, -i),
      balance: Math.round(raw * 100) / 100,
      source: 'local_seed',
    });
  }

  const investmentTransactions: SeedInvestmentTransaction[] = [
    {
      accountKey: 'brokerage',
      plaidInvestmentTransactionId: 'inv_seed_01',
      securityId: 'sec_seed_voo',
      date: shiftDays(anchor, -75),
      name: 'BUY VOO Vanguard S&P 500 ETF',
      quantity: 2,
      price: 498.5,
      amount: 997.0,
      fees: 0,
      type: 'buy',
      subtype: 'buy',
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      plaidInvestmentTransactionId: 'inv_seed_02',
      securityId: 'sec_seed_aapl',
      date: shiftDays(anchor, -62),
      name: 'DIVIDEND AAPL Apple Inc.',
      quantity: 0,
      price: 0,
      amount: -35.0,
      fees: 0,
      type: 'cash',
      subtype: 'dividend',
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      plaidInvestmentTransactionId: 'inv_seed_03',
      securityId: 'sec_seed_voo',
      date: shiftDays(anchor, -45),
      name: 'BUY VOO Vanguard S&P 500 ETF',
      quantity: 2,
      price: 504.25,
      amount: 1008.5,
      fees: 0,
      type: 'buy',
      subtype: 'buy',
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      plaidInvestmentTransactionId: 'inv_seed_04',
      securityId: 'sec_seed_bnd',
      date: shiftDays(anchor, -34),
      name: 'DIVIDEND BND Vanguard Total Bond ETF',
      quantity: 0,
      price: 0,
      amount: -24.15,
      fees: 0,
      type: 'cash',
      subtype: 'dividend',
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      plaidInvestmentTransactionId: 'inv_seed_05',
      securityId: 'sec_seed_msft',
      date: shiftDays(anchor, -28),
      name: 'DIVIDEND MSFT Microsoft Corporation',
      quantity: 0,
      price: 0,
      amount: -30.0,
      fees: 0,
      type: 'cash',
      subtype: 'dividend',
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      plaidInvestmentTransactionId: 'inv_seed_06',
      securityId: 'sec_seed_voo',
      date: shiftDays(anchor, -15),
      name: 'BUY VOO Vanguard S&P 500 ETF',
      quantity: 2,
      price: 511.8,
      amount: 1023.6,
      fees: 0,
      type: 'buy',
      subtype: 'buy',
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      plaidInvestmentTransactionId: 'inv_seed_07',
      securityId: 'sec_seed_nvda',
      date: shiftDays(anchor, -9),
      name: 'BUY NVDA NVIDIA Corporation',
      quantity: 5,
      price: 115.2,
      amount: 576.0,
      fees: 0,
      type: 'buy',
      subtype: 'buy',
      currency: 'USD',
    },
    {
      accountKey: 'brokerage',
      plaidInvestmentTransactionId: 'inv_seed_08',
      securityId: 'sec_seed_bnd',
      date: shiftDays(anchor, -4),
      name: 'DIVIDEND BND Vanguard Total Bond ETF',
      quantity: 0,
      price: 0,
      amount: -24.4,
      fees: 0,
      type: 'cash',
      subtype: 'dividend',
      currency: 'USD',
    },
  ];

  // Build 3 months of realistic transactions (offsets -2, -1, 0) using canonical categories
  const transactions: SeedTransaction[] = [];
  let txSeq = 1;
  const pushTx = (tx: Omit<SeedTransaction, 'plaidTransactionId' | 'isoCurrencyCode'>) => {
    transactions.push({
      ...tx,
      plaidTransactionId: `seed_tx_${String(txSeq++).padStart(3, '0')}`,
      isoCurrencyCode: 'USD',
    });
  };

  for (const offset of [-2, -1, 0]) {
    const mIdx = offset + 2; // 0, 1, 2 for slight realistic variance

    // Recurring bi-weekly salary & monthly interest (inflows)
    pushTx({
      accountKey: 'checking',
      name: 'Apex Technologies Direct Dep',
      merchantName: 'Apex Technologies',
      amount: -4850.0,
      date: monthDate(anchor, offset, 1),
      category: 'Direct Deposit / Income',
      subCategory: 'Salary',
      pending: false,
      notes: null,
      tags: ['payroll'],
    });
    if (offset < 0 || anchor.getUTCDate() >= 15) {
      pushTx({
        accountKey: 'checking',
        name: 'Apex Technologies Direct Dep',
        merchantName: 'Apex Technologies',
        amount: -4850.0,
        date: monthDate(anchor, offset, 15),
        category: 'Direct Deposit / Income',
        subCategory: 'Salary',
        pending: false,
        notes: null,
        tags: ['payroll'],
      });
    }
    pushTx({
      accountKey: 'savings',
      name: 'Interest Payment - Marcus',
      merchantName: 'Marcus',
      amount: -(165.0 + mIdx * 2.5),
      date: monthDate(anchor, offset, 2),
      category: 'Direct Deposit / Income',
      subCategory: 'Interest',
      pending: false,
      notes: null,
      tags: [],
    });

    // Monthly recurring bills (3 consecutive months -> local recurring detection)
    pushTx({
      accountKey: 'checking',
      name: 'Skyline Properties Rent',
      merchantName: 'Skyline Properties',
      amount: 2400.0,
      date: monthDate(anchor, offset, 2),
      category: 'Housing & Rent',
      subCategory: 'Rent',
      pending: false,
      notes: null,
      tags: ['housing'],
    });
    pushTx({
      accountKey: 'checking',
      name: 'Con Edison Electric & Gas',
      merchantName: 'Con Edison',
      amount: 108.5 + mIdx * 4.2,
      date: monthDate(anchor, offset, 6),
      category: 'Utilities & Bills',
      subCategory: 'Utilities',
      pending: false,
      notes: null,
      tags: [],
    });
    pushTx({
      accountKey: 'cardNoLimit',
      name: 'Netflix Monthly Premium',
      merchantName: 'Netflix',
      amount: 22.99,
      date: monthDate(anchor, offset, 8),
      category: 'Entertainment',
      subCategory: 'Streaming',
      pending: false,
      notes: null,
      tags: ['subscription'],
    });
    pushTx({
      accountKey: 'cardNoLimit',
      name: 'Spotify Premium Subscription',
      merchantName: 'Spotify',
      amount: 11.99,
      date: monthDate(anchor, offset, 11),
      category: 'Entertainment',
      subCategory: 'Streaming',
      pending: false,
      notes: null,
      tags: ['subscription'],
    });
    pushTx({
      accountKey: 'cardNoLimit',
      name: 'Equinox Fitness Club',
      merchantName: 'Equinox',
      amount: 280.0,
      date: monthDate(anchor, offset, 12),
      category: 'Fitness & Wellness',
      subCategory: 'Gym',
      pending: false,
      notes: null,
      tags: ['subscription'],
    });
    pushTx({
      accountKey: 'checking',
      name: 'Ally Auto Loan Payment',
      merchantName: 'Ally Financial',
      amount: 385.0,
      date: monthDate(anchor, offset, 14),
      category: 'Auto & Transport',
      subCategory: 'Auto Loan',
      pending: false,
      notes: null,
      tags: [],
    });

    // Groceries & Dining across all 3 months
    pushTx({
      accountKey: 'cardNoLimit',
      name: 'Whole Foods Market',
      merchantName: 'Whole Foods',
      amount: 148.4 + mIdx * 7.9,
      date: monthDate(anchor, offset, 4),
      category: 'Groceries',
      subCategory: 'Supermarkets',
      pending: false,
      notes: null,
      tags: [],
    });
    pushTx({
      accountKey: 'cardNoLimit',
      name: "Trader Joe's Store #541",
      merchantName: "Trader Joe's",
      amount: 82.5 + mIdx * 3.0,
      date: monthDate(anchor, offset, 10),
      category: 'Groceries',
      subCategory: 'Supermarkets',
      pending: false,
      notes: null,
      tags: [],
    });
    pushTx({
      accountKey: 'cardWithLimit',
      name: 'Nobu Restaurant NYC',
      merchantName: 'Nobu',
      amount: 175.0 + mIdx * 10.0,
      date: monthDate(anchor, offset, 9),
      category: 'Food & Dining',
      subCategory: 'Dining',
      pending: false,
      notes: null,
      tags: [],
    });
    pushTx({
      accountKey: 'cardNoLimit',
      name: 'Sweetgreen Salad',
      merchantName: 'Sweetgreen',
      amount: 17.5 + mIdx * 1.25,
      date: monthDate(anchor, offset, 13),
      category: 'Food & Dining',
      subCategory: 'Lunch',
      pending: false,
      notes: null,
      tags: [],
    });
    pushTx({
      accountKey: 'cardNoLimit',
      name: 'Blue Bottle Coffee',
      merchantName: 'Blue Bottle Coffee',
      amount: 9.25,
      date: monthDate(anchor, offset, 5),
      category: 'Coffee & Cafes',
      subCategory: 'Coffee',
      pending: false,
      notes: null,
      tags: [],
    });

    // Transport, Tech, Savings Transfers
    pushTx({
      accountKey: 'cardWithLimit',
      name: 'Uber Technologies',
      merchantName: 'Uber',
      amount: 31.2 + mIdx * 2.4,
      date: monthDate(anchor, offset, 7),
      category: 'Auto & Transport',
      subCategory: 'Rideshare',
      pending: false,
      notes: null,
      tags: [],
    });
    pushTx({
      accountKey: 'cardWithLimit',
      name: 'Apple.com Store Online',
      merchantName: 'Apple',
      amount: 129.0 + mIdx * 40.0,
      date: monthDate(anchor, offset, 16),
      category: 'Shopping & Tech',
      subCategory: 'Electronics',
      pending: false,
      notes: null,
      tags: [],
    });
    pushTx({
      accountKey: 'checking',
      name: 'Vanguard Automatic Transfer',
      merchantName: 'Vanguard',
      amount: 1000.0,
      date: monthDate(anchor, offset, 16),
      category: 'Savings & Investments',
      subCategory: 'Investments',
      pending: false,
      notes: null,
      tags: ['investing'],
    });
  }

  // Recent current-window edge cases (always within last 7 days of anchorDate):
  // 1. Travel purchase (pushes Travel over budget to test "Over Budget" pill)
  pushTx({
    accountKey: 'cardWithLimit',
    name: 'Delta Air Lines Flight #412',
    merchantName: 'Delta Air Lines',
    amount: 410.0,
    date: shiftDays(anchor, -5),
    category: 'Travel',
    subCategory: 'Flights',
    pending: false,
    notes: 'Holiday flight booking',
    tags: ['travel'],
  });

  // 2. Credit card autopay transfer pair (exercises transfer exclusion)
  pushTx({
    accountKey: 'checking',
    name: 'Chase Credit Card Autopay',
    merchantName: 'Chase',
    amount: 850.0,
    date: shiftDays(anchor, -4),
    category: 'Savings & Investments',
    subCategory: 'Credit Card Payment',
    pending: false,
    notes: null,
    tags: ['transfer'],
  });
  pushTx({
    accountKey: 'cardNoLimit',
    name: 'Payment Thank You - Web',
    merchantName: 'Chase',
    amount: -850.0,
    date: shiftDays(anchor, -4),
    category: 'Savings & Investments',
    subCategory: 'Credit Card Payment',
    pending: false,
    notes: null,
    tags: ['transfer'],
  });

  // 3. Unreviewed / Uncategorized transactions (exercises TransactionsReviewWidget)
  pushTx({
    accountKey: 'cardNoLimit',
    name: 'SQ *ARTISAN ROASTERS',
    merchantName: 'Artisan Roasters',
    amount: 24.5,
    date: shiftDays(anchor, -3),
    category: 'Uncategorized',
    subCategory: null,
    pending: false,
    notes: null,
    tags: [],
  });
  pushTx({
    accountKey: 'cardWithLimit',
    name: 'TST* CORNER BISTRO',
    merchantName: 'Corner Bistro',
    amount: 68.25,
    date: shiftDays(anchor, -2),
    category: 'Uncategorized',
    subCategory: null,
    pending: false,
    notes: null,
    tags: [],
  });
  pushTx({
    accountKey: 'cardNoLimit',
    name: 'LOCAL HARDWARE CO',
    merchantName: 'Local Hardware',
    amount: 43.1,
    date: shiftDays(anchor, -1),
    category: 'Uncategorized',
    subCategory: null,
    pending: false,
    notes: null,
    tags: [],
  });

  // 4. Pending transactions (including notes & tags)
  pushTx({
    accountKey: 'cardNoLimit',
    name: 'Shell Gas Station #209',
    merchantName: 'Shell',
    amount: 48.75,
    date: shiftDays(anchor, -1),
    category: 'Auto & Transport',
    subCategory: 'Fuel',
    pending: true,
    notes: 'Commute fill-up',
    tags: ['auto', 'reimbursable'],
  });
  pushTx({
    accountKey: 'cardWithLimit',
    name: 'Blue Bottle Coffee',
    merchantName: 'Blue Bottle Coffee',
    amount: 8.5,
    date: anchorYmd,
    category: 'Coffee & Cafes',
    subCategory: 'Coffee',
    pending: true,
    notes: null,
    tags: [],
  });

  // Monthly budgets for previous month + current month covering all filter pills:
  // On Track, Near Limit (>=80%), Over Budget (>100%), and Unbudgeted (Entertainment left unbudgeted)
  const prevMonth = monthKey(anchor, -1);
  const currMonth = monthKey(anchor, 0);
  const budgets: SeedBudget[] = [];
  for (const month of [prevMonth, currMonth]) {
    budgets.push(
      { month, category: 'Direct Deposit / Income', type: 'income', budgetedAmount: 9850 },
      { month, category: 'Housing & Rent', type: 'expense', budgetedAmount: 2400 },
      { month, category: 'Groceries', type: 'expense', budgetedAmount: 450 },
      { month, category: 'Food & Dining', type: 'expense', budgetedAmount: 250 }, // Near Limit (~85%)
      { month, category: 'Utilities & Bills', type: 'expense', budgetedAmount: 180 },
      { month, category: 'Auto & Transport', type: 'expense', budgetedAmount: 550 },
      { month, category: 'Shopping & Tech', type: 'expense', budgetedAmount: 300 },
      { month, category: 'Travel', type: 'expense', budgetedAmount: 250 }, // Over Budget ($410 spent)
      { month, category: 'Fitness & Wellness', type: 'expense', budgetedAmount: 280 },
      { month, category: 'Coffee & Cafes', type: 'expense', budgetedAmount: 60 },
      { month, category: 'Savings & Investments', type: 'expense', budgetedAmount: 1000 },
    );
  }

  const manualRecurring: SeedManualRecurring[] = [
    {
      flowType: 'outflow',
      merchantName: 'iCloud+ 2TB Storage',
      description: 'Apple iCloud+ Family Plan',
      category: 'Utilities & Bills',
      frequency: 'MONTHLY',
      amount: '9.99',
      lastDate: shiftDays(anchor, -12),
    },
    {
      flowType: 'outflow',
      merchantName: 'Geico Auto Insurance',
      description: 'Annual Comprehensive Policy',
      category: 'Auto & Transport',
      frequency: 'ANNUALLY',
      amount: '1140.00',
      lastDate: shiftDays(anchor, -40),
    },
  ];

  const notifications: SeedNotification[] = [
    {
      type: 'budget',
      title: 'Travel Budget Exceeded',
      message: 'Travel spending ($410.00) has exceeded your $250.00 monthly target.',
      isRead: false,
      isDismissed: false,
      channel: 'in_app',
      metadata: { category: 'Travel', month: currMonth },
    },
    {
      type: 'expense',
      title: 'Large Expense Detected',
      message: '$410.00 charged at Delta Air Lines on Sapphire Preferred.',
      isRead: false,
      isDismissed: false,
      channel: 'in_app',
      metadata: { merchant: 'Delta Air Lines', amount: 410.0 },
    },
    {
      type: 'income',
      title: 'Direct Deposit Received',
      message: '+$4,850.00 deposited from Apex Technologies into Sapphire Checking.',
      isRead: true,
      isDismissed: false,
      channel: 'in_app',
      metadata: { merchant: 'Apex Technologies', amount: 4850.0 },
    },
  ];

  const widgets: WidgetConfig[] = [
    { id: 'net_worth', type: 'net_worth', title: 'Net Worth Overview', size: 'full', order: 0, visible: true },
    { id: 'cash_flow', type: 'cash_flow', title: 'Cash Flow', size: 'md', order: 1, visible: true },
    { id: 'spending_summary', type: 'spending_summary', title: 'Spending Breakdown', size: 'md', order: 2, visible: true },
    { id: 'investment_graph', type: 'investment_graph', title: 'Investments', size: 'md', order: 3, visible: true },
    { id: 'recent_transactions', type: 'recent_transactions', title: 'Recent Activity', size: 'md', order: 4, visible: true },
    { id: 'budget_progress', type: 'budget_progress', title: 'Budget Snapshot', size: 'md', order: 5, visible: true },
    { id: 'recurring_expenses', type: 'recurring_expenses', title: 'Recurring & Bills', size: 'md', order: 6, visible: true },
  ];

  return {
    anchorDate: anchorYmd,
    user: {
      email: options.userEmail || 'demo@lunaria.finance',
      fullName: options.userFullName || 'Alex Mercer',
      currency: 'USD',
      authProvider: 'local',
    },
    systemCategories: SYSTEM_DEFAULT_CATEGORIES,
    customCategories,
    categoryRules,
    institutions,
    accounts,
    holdings,
    investmentTransactions,
    portfolioSnapshots,
    transactions,
    budgets,
    manualRecurring,
    notifications,
    widgets,
  };
}
