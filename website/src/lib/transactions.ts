/**
 * Utility functions for identifying transfers and credit card payments.
 * In double-entry and personal accounting, credit card payments are transfers between accounts
 * (outflow from checking, inflow to credit card) rather than genuine external income or expenses.
 */

export function isTransferOrCreditCardPayment(tx: {
  category?: string | null;
  subCategory?: string | null;
  name?: string | null;
  merchantName?: string | null;
}): boolean {
  if (!tx) return false;

  const cat = (tx.category || '').toLowerCase();
  const sub = (tx.subCategory || '').toLowerCase();
  const name = (tx.name || '').toLowerCase();
  const merchant = (tx.merchantName || '').toLowerCase();

  // 1. Category heuristics
  if (
    cat === 'transfer' ||
    cat === 'payment' ||
    cat.includes('transfer') ||
    cat.includes('credit card') ||
    cat.includes('loan payment') ||
    sub.includes('transfer') ||
    sub.includes('credit card')
  ) {
    return true;
  }

  // 2. Transaction name & merchant name heuristics
  const transferKeywords = [
    'credit card payment',
    'payment thank you',
    'autopay',
    'online payment',
    'epayment',
    'card payment',
    'citi card online payment',
    'chase credit crd',
    'amex epayment',
    'discover e-payment',
    'capital one payment',
    'bank transfer',
    'account transfer',
    'funds transfer',
    'internal transfer',
    'wire transfer',
    'ach transfer',
    'bill pay',
  ];

  for (const kw of transferKeywords) {
    if (name.includes(kw) || merchant.includes(kw)) {
      return true;
    }
  }

  return false;
}

/**
 * Normalizes income / inflow transactions into clean, human-friendly categories.
 * Prioritizes user-assigned or established custom categories first.
 * If raw, uncurated, or generic, falls back to Plaid taxonomy & merchant clues.
 */
export function resolveIncomeDisplayCategory(tx: {
  category?: string | null;
  subCategory?: string | null;
  name?: string | null;
  merchantName?: string | null;
}): { category: string; explanation?: string } {
  const rawCat = (tx.category || '').trim();

  // 1. If the transaction already has a specific user-assigned or system category
  // (i.e. not empty and not an uncurated raw Plaid code like 'income_wages' or 'uncategorized'),
  // strictly respect the user's category!
  const isRawPlaidOrUnassigned =
    !rawCat ||
    /^(uncategorized|general|income|income_[a-z0-9_]+|inflow|deposit|transfer|transfer_[a-z0-9_]+)$/i.test(
      rawCat,
    );

  if (!isRawPlaidOrUnassigned) {
    return {
      category: rawCat,
      explanation: `Category: ${rawCat}`,
    };
  }

  // 2. Fallback heuristics for unassigned / raw Plaid transactions
  const cat = rawCat.toLowerCase();
  const sub = (tx.subCategory || '').toLowerCase();
  const name = (tx.name || '').toLowerCase();
  const merchant = (tx.merchantName || '').toLowerCase();
  const text = `${cat} ${sub} ${name} ${merchant}`;

  // 1. Payroll / Salary
  if (
    /salary|payroll|direct\s*dep|wages|compensation|stipend|adp|gusto|paychex|workday|rippling|quickbooks\s*pay/i.test(
      text,
    ) ||
    cat === 'income_wages'
  ) {
    return {
      category: 'Salary & Wages',
      explanation: 'Paychecks, employer direct deposits, and wage earnings',
    };
  }

  // 2. Bank Interest & Yield
  if (
    /interest\s*(earned|paid|credit)?|apy|savings\s*interest|yield/i.test(text) ||
    cat === 'income_interest_earned'
  ) {
    return {
      category: 'Interest & Yield',
      explanation: 'High-yield savings interest and bank earnings',
    };
  }

  // 3. Investments & Dividends
  if (
    /dividend|distribution|capital\s*gain|brokerage|fidelity|schwab|vanguard|robinhood|etrade|merrill/i.test(
      text,
    ) ||
    cat === 'income_dividends'
  ) {
    return {
      category: 'Investments & Dividends',
      explanation: 'Stock dividends, fund distributions, and investment returns',
    };
  }

  // 4. Tax Refunds / Government
  if (
    /tax\s*ref|irs\s*treas|state\s*tax|social\s*security|unemployment|treasury|stimulus/i.test(
      text,
    ) ||
    cat === 'income_tax_refund' ||
    cat === 'income_unemployment' ||
    cat === 'income_retirement_pension'
  ) {
    return {
      category: 'Tax & Benefits',
      explanation: 'Federal/state tax refunds, benefits, and retirement pensions',
    };
  }

  // 5. Refunds & Reimbursements
  if (
    /refund|return|reimbursement|cashback|cash\s*back|rebate|expensify/i.test(
      text,
    )
  ) {
    return {
      category: 'Refunds & Returns',
      explanation: 'Merchant purchase refunds, cash back, and expense reimbursements',
    };
  }

  // 6. Peer Payments & Gifts
  if (/venmo|zelle|cash\s*app|paypal|gift|reimburse/i.test(text)) {
    return {
      category: 'P2P & Transfers',
      explanation: 'Incoming payments from friends, family, or P2P apps',
    };
  }

  // 7. General Deposits
  if (/deposit|mobile\s*dep|check\s*dep|counter\s*dep/i.test(text)) {
    return {
      category: 'Deposits & Checks',
      explanation: 'Check deposits and incoming teller deposits',
    };
  }

  // Fallback
  if (rawCat && rawCat.toLowerCase() !== 'income') {
    const formatted = rawCat
      .split(/[_\s]+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ');
    return {
      category: formatted,
      explanation: 'Categorized incoming transaction',
    };
  }

  return {
    category: 'Other Income',
    explanation: 'Miscellaneous deposits and inflow credits',
  };
}

/**
 * Normalizes expense transactions for display across views.
 * Prioritizes user-assigned or established custom categories first.
 * If raw, uncurated, or generic, normalizes vague aggregator categories
 * (like Plaid's generic "Services") into clear, actionable categories based on subCategory and merchant clues.
 */
export function resolveExpenseDisplayCategory(tx: {
  category?: string | null;
  subCategory?: string | null;
  name?: string | null;
  merchantName?: string | null;
}): { category: string; explanation?: string } {
  const rawCat = (tx.category || '').trim();
  const rawSub = (tx.subCategory || '').trim();
  const merchant = (tx.merchantName || tx.name || '').trim().toLowerCase();

  // 1. If the transaction already has a specific user-assigned or system category
  // (not empty and not an uncurated raw Plaid code), strictly respect the user's category!
  const isRawPlaidOrGeneric =
    !rawCat ||
    /^(services?|general_services?|general_merchandise|rent_and_utilities|food_and_drink|loan_payments|uncategorized|other)$/i.test(
      rawCat,
    );

  if (!isRawPlaidOrGeneric) {
    return { category: rawCat };
  }

  // 2. Normalizations for raw Plaid taxonomy codes matching Lunaria's system category names
  if (/^general_merchandise$/i.test(rawCat)) return { category: 'Shopping & Tech' };
  if (/^food_and_drink$/i.test(rawCat)) return { category: 'Food & Dining' };
  if (/^transportation$/i.test(rawCat)) return { category: 'Auto & Transport' };
  if (/^rent_and_utilities$/i.test(rawCat)) return { category: 'Housing & Rent' };
  if (/^loan_payments$/i.test(rawCat)) return { category: 'Loan Payments' };

  // 3. If category is generic "Services" or "GENERAL_SERVICES" or unassigned
  if (/^(services?|general_services?)$/i.test(rawCat) || !rawCat) {
    if (rawSub && !/^(services?|general_services?|other)$/i.test(rawSub)) {
      if (/streaming|subscription/i.test(rawSub)) {
        return { category: 'Subscriptions & Streaming', explanation: 'Recurring media and streaming entertainment' };
      }
      if (/telecommunication|cable|internet|phone|cellular/i.test(rawSub)) {
        return { category: 'Utilities & Bills', explanation: 'Mobile, internet, and communication bills' };
      }
      if (/automotive|car|repair/i.test(rawSub)) {
        return { category: 'Auto & Transport', explanation: 'Vehicle service, parking, and transit' };
      }
      if (/personal care|beauty|fitness|gym|hair/i.test(rawSub)) {
        return { category: 'Personal Care & Fitness', explanation: 'Gyms, grooming, salons, and wellness' };
      }
      if (/software|cloud|hosting|tech|developer/i.test(rawSub)) {
        return { category: 'Shopping & Tech', explanation: 'Developer tools, cloud hosting, and productivity apps' };
      }
      if (/financial|accounting|legal|tax/i.test(rawSub)) {
        return { category: 'Financial & Professional', explanation: 'Advisors, legal, and financial services' };
      }
      if (/home|cleaning|maintenance|laundry/i.test(rawSub)) {
        return { category: 'Home & Maintenance', explanation: 'House cleaning, yard care, and maintenance' };
      }
      const titleCaseSub = rawSub.charAt(0).toUpperCase() + rawSub.slice(1);
      return { category: `${titleCaseSub} Services`, explanation: `Services categorized under ${rawSub}` };
    }

    // Infer from merchant if subCategory is empty
    if (/netflix|spotify|hulu|disney|apple\.com\/bill|google \*|prime|hbo|youtube|patreon|crunchyroll/i.test(merchant)) {
      return { category: 'Subscriptions & Streaming', explanation: 'Recurring media, streaming, and app subscriptions' };
    }
    if (/openai|chatgpt|anthropic|github|aws|digitalocean|heroku|adobe|dropbox|slack|notion|vercel/i.test(merchant)) {
      return { category: 'Shopping & Tech', explanation: 'Developer tools, cloud hosting, and digital services' };
    }
    if (/verizon|at&t|t-mobile|comcast|xfinity|spectrum|coned|electric|water|gas|utility/i.test(merchant)) {
      return { category: 'Utilities & Bills', explanation: 'Internet, mobile, and utility providers' };
    }

    return {
      category: 'Subscriptions & Services',
      explanation: 'SaaS, digital subscriptions, utility bills, and personal services',
    };
  }

  return { category: rawCat || 'General' };
}

// Backwards-compatible alias for existing imports
export const resolveDisplayCategory = resolveExpenseDisplayCategory;

/**
 * Returns the final user-facing display category string for any transaction.
 * Consistently applied across Transactions View, Cash Flow View, Widgets, and Filters.
 */
export function getTransactionDisplayCategory(tx: {
  amount?: number | string | null;
  category?: string | null;
  subCategory?: string | null;
  name?: string | null;
  merchantName?: string | null;
}): string {
  if (!tx) return 'Uncategorized';

  if (isTransferOrCreditCardPayment(tx)) {
    return 'Transfer';
  }

  const rawAmount = Number(tx.amount) || 0;
  if (rawAmount < 0) {
    const { category } = resolveIncomeDisplayCategory(tx);
    return category;
  }

  const { category } = resolveExpenseDisplayCategory(tx);
  return category;
}

/**
 * Normalizes and deduplicates a list of transactions for display.
 * 1. Enforces strict uniqueness of transaction IDs (both internal id and plaidTransactionId).
 * 2. Filters out pending transactions that have an equivalent posted transaction
 *    (matching account, exact/tip-adjusted amount, date within 7 days, matching merchant/name).
 */
export function deduplicateTransactionsList<T extends {
  id?: string;
  plaidTransactionId?: string | null;
  accountId?: string;
  account?: string;
  amount: number | string;
  date: string;
  name?: string | null;
  merchantName?: string | null;
  pending?: boolean;
}>(transactions: T[]): T[] {
  if (!transactions || transactions.length === 0) return [];

  // 1. Enforce unique IDs
  const seenIds = new Set<string>();
  const seenPlaidIds = new Set<string>();
  const uniqueItems: T[] = [];

  for (const tx of transactions) {
    if (tx.id && seenIds.has(tx.id)) continue;
    if (tx.plaidTransactionId && seenPlaidIds.has(tx.plaidTransactionId)) continue;
    if (tx.id) seenIds.add(tx.id);
    if (tx.plaidTransactionId) seenPlaidIds.add(tx.plaidTransactionId);
    uniqueItems.push(tx);
  }

  // 2. Identify superseded pending transactions
  const pendingItems = uniqueItems.filter((t) => t.pending);
  const postedItems = uniqueItems.filter((t) => !t.pending);

  if (pendingItems.length === 0 || postedItems.length === 0) {
    return uniqueItems;
  }

  const supersededPendingIds = new Set<string>();

  for (const pending of pendingItems) {
    const pAcc = pending.accountId || pending.account;
    const pAmt = Number(pending.amount);
    const pDate = new Date(pending.date).getTime();

    const match = postedItems.find((posted) => {
      const tAcc = posted.accountId || posted.account;
      if (pAcc && tAcc && pAcc !== tAcc) return false;

      const tAmt = Number(posted.amount);
      const exactAmount = Math.abs(tAmt - pAmt) < 0.001;
      const isTip = tAmt >= pAmt && pAmt > 0 && (tAmt - pAmt) <= 0.5 * pAmt;
      if (!exactAmount && !isTip) return false;

      const tDate = new Date(posted.date).getTime();
      const diffDays = Math.abs(tDate - pDate) / (1000 * 60 * 60 * 24);
      if (diffDays > 7) return false;

      // Exact amount on same date and same account is an instant match
      if (exactAmount && diffDays === 0) return true;

      const pName = (pending.merchantName || pending.name || '').toLowerCase().trim();
      const tName = (posted.merchantName || posted.name || '').toLowerCase().trim();
      if (!pName || !tName) return exactAmount && diffDays <= 3;

      return (
        pName === tName ||
        pName.includes(tName) ||
        tName.includes(pName)
      );
    });

    if (match && pending.id) {
      supersededPendingIds.add(pending.id);
    }
  }

  if (supersededPendingIds.size === 0) {
    return uniqueItems;
  }

  return uniqueItems.filter((tx) => !tx.id || !supersededPendingIds.has(tx.id));
}

export interface TransactionsPageResponse<T = any> {
  items?: T[];
  count?: number;
  limit?: number;
  offset?: number;
  hasMore?: boolean;
}

export interface FetchAllTransactionsOptions {
  pageSize?: number;
  maxPages?: number;
  fetchImpl?: typeof fetch;
}

export async function fetchAllTransactions<
  T extends {
    id?: string;
    plaidTransactionId?: string | null;
    accountId?: string;
    account?: string;
    amount: number | string;
    date: string;
    name?: string | null;
    merchantName?: string | null;
    pending?: boolean;
  } = any,
>(
  apiBase: string,
  options: FetchAllTransactionsOptions = {},
): Promise<T[] | null> {
  const pageSize = options.pageSize ?? 1000;
  const maxPages = options.maxPages ?? 50;
  const fetchFn = options.fetchImpl ?? fetch;

  const allItems: T[] = [];
  let offset = 0;

  for (let page = 0; page < maxPages; page++) {
    const res = await fetchFn(
      `${apiBase}/transactions?limit=${pageSize}&offset=${offset}`,
      { credentials: 'include' },
    );

    if (!res.ok) {
      if (page === 0) return null;
      break;
    }

    const data: TransactionsPageResponse<T> = await res.json();
    const pageItems = data.items || [];
    allItems.push(...pageItems);

    if (!data.hasMore) {
      break;
    }

    offset += pageSize;
  }

  return deduplicateTransactionsList(allItems);
}


