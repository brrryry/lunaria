const TRANSFER_KEYWORDS = [
  'credit card payment',
  'payment thank you',
  'credit card autopay',
  'card autopay',
  'autopay payment',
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

const AUTOPAY_CARD_OR_BANK_RE =
  /\b(chase|amex|american express|citi|discover|capital one|wells fargo|bank of america|barclays|credit|card)\b/i;

export interface TransferCheckInput {
  category?: string | null;
  subCategory?: string | null;
  name?: string | null;
  merchantName?: string | null;
}

export function isTransferOrCreditCardPayment(tx: TransferCheckInput): boolean {
  if (!tx) return false;

  const cat = (tx.category || '').toLowerCase();
  const sub = (tx.subCategory || '').toLowerCase();
  const name = (tx.name || '').toLowerCase();
  const merchant = (tx.merchantName || '').toLowerCase();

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

  for (const kw of TRANSFER_KEYWORDS) {
    if (name.includes(kw) || merchant.includes(kw)) {
      return true;
    }
  }

  if (name.includes('autopay') || merchant.includes('autopay')) {
    const isGenericOrFinancialCat =
      !cat ||
      cat === 'uncategorized' ||
      cat === 'general' ||
      cat.includes('payment') ||
      cat.includes('transfer') ||
      cat.includes('credit') ||
      cat.includes('loan') ||
      cat.includes('bank');
    if (
      isGenericOrFinancialCat ||
      AUTOPAY_CARD_OR_BANK_RE.test(name) ||
      AUTOPAY_CARD_OR_BANK_RE.test(merchant)
    ) {
      return true;
    }
  }

  return false;
}

const NON_REFUND_INFLOW_CATEGORY_RE =
  /^(uncategorized|general|income|income_[a-z0-9_]+|inflow|deposit|deposits & checks|transfer|transfer_[a-z0-9_]+|other income|direct deposit.*|salary.*|wages.*|interest.*|dividend.*|tax & benefits|p2p & transfers|refunds & returns)$/i;

/**
 * Returns true when a negative-amount transaction (inflow) is categorized under an
 * expense category (e.g. a merchant refund in "Shopping & Tech" or "Groceries"),
 * so it should net against that expense category rather than inflate income.
 */
export function isExpenseCategoryRefund(
  tx: { amount?: number | string | null; category?: string | null },
  incomeCategoryNames?: ReadonlySet<string>,
): boolean {
  if (!tx) return false;
  const amt = Number(tx.amount) || 0;
  if (amt >= 0) return false;

  const cat = (tx.category || '').trim().toLowerCase();
  if (!cat) return false;
  if (incomeCategoryNames?.has(cat)) return false;

  if (NON_REFUND_INFLOW_CATEGORY_RE.test(cat)) {
    return false;
  }

  if (
    cat.includes('income') ||
    cat.includes('salary') ||
    cat.includes('payroll') ||
    cat.includes('dividend') ||
    cat.includes('interest') ||
    cat.includes('wages')
  ) {
    return false;
  }

  return true;
}

export interface AccountBalanceRow {
  type?: string | null;
  currentBalance?: number | string | null;
  isHidden?: boolean | null;
}

export interface AccountsSummary {
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  totalCash: number;
  totalInvestments: number;
  totalCreditDebt: number;
  totalLoans: number;
}

function roundCents(value: number): number {
  return Math.round(value * 100) / 100;
}

export function summarizeAccounts(rows: AccountBalanceRow[]): AccountsSummary {
  let totalCash = 0;
  let totalInvestments = 0;
  let totalCreditDebt = 0;
  let totalLoans = 0;

  for (const acc of rows) {
    if (acc.isHidden) continue;
    const bal = Number(acc.currentBalance) || 0;
    const type = (acc.type || '').toLowerCase();

    if (type === 'depository') totalCash += bal;
    else if (type === 'investment') totalInvestments += bal;
    else if (type === 'credit') totalCreditDebt += Math.abs(bal);
    else if (type === 'loan') totalLoans += Math.abs(bal);
  }

  const totalAssets = totalCash + totalInvestments;
  const totalLiabilities = totalCreditDebt + totalLoans;
  const netWorth = totalAssets - totalLiabilities;

  return {
    netWorth: roundCents(netWorth),
    totalAssets: roundCents(totalAssets),
    totalLiabilities: roundCents(totalLiabilities),
    totalCash: roundCents(totalCash),
    totalInvestments: roundCents(totalInvestments),
    totalCreditDebt: roundCents(totalCreditDebt),
    totalLoans: roundCents(totalLoans),
  };
}
