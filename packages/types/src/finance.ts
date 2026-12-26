const TRANSFER_KEYWORDS = [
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

  return false;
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
