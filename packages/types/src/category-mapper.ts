export const LUNARIA_SYSTEM_CATEGORIES = [
  'Housing & Rent',
  'Food & Dining',
  'Groceries',
  'Shopping & Tech',
  'Auto & Transport',
  'Travel',
  'Utilities & Bills',
  'Entertainment',
  'Direct Deposit / Income',
  'Savings & Investments',
] as const;

export interface CategoryMappingInput {
  category?: string | null;
  subCategory?: string | null;
  name?: string | null;
  merchantName?: string | null;
  amount?: number | string | null;
  personalFinanceCategory?: {
    primary?: string | null;
    detailed?: string | null;
  } | null;
  /** Active user + system category names for exact case-insensitive matching */
  activeCategories?: string[];
}

const RAW_PLAID_TO_LUNARIA: Record<string, string> = {
  // Plaid Personal Finance Category (Primary)
  food_and_drink: 'Food & Dining',
  general_merchandise: 'Shopping & Tech',
  transportation: 'Auto & Transport',
  travel: 'Travel',
  rent_and_utilities: 'Housing & Rent',
  entertainment: 'Entertainment',
  income: 'Direct Deposit / Income',
  general_services: 'Utilities & Bills',
  home_improvement: 'Housing & Rent',
  personal_care: 'Shopping & Tech',
  medical: 'Utilities & Bills',
  bank_fees: 'Utilities & Bills',
  government_and_non_profit: 'Utilities & Bills',
  loan_payments: 'Housing & Rent',
  transfer_in: 'Savings & Investments',
  transfer_out: 'Savings & Investments',

  // Legacy Plaid category[0] / raw strings
  'food and drink': 'Food & Dining',
  restaurants: 'Food & Dining',
  'coffee shop': 'Food & Dining',
  'fast food': 'Food & Dining',
  shops: 'Shopping & Tech',
  shopping: 'Shopping & Tech',
  'department stores': 'Shopping & Tech',
  electronics: 'Shopping & Tech',
  'supermarkets and groceries': 'Groceries',
  groceries: 'Groceries',
  service: 'Utilities & Bills',
  services: 'Utilities & Bills',
  utilities: 'Utilities & Bills',
  telecommunication: 'Utilities & Bills',
  recreation: 'Entertainment',
  'arts and entertainment': 'Entertainment',
  'gyms and fitness centers': 'Entertainment',
  'motor vehicles': 'Auto & Transport',
  automotive: 'Auto & Transport',
  'gas stations': 'Auto & Transport',
  'public transportation services': 'Auto & Transport',
  'taxi': 'Auto & Transport',
  'airlines and aviation services': 'Travel',
  lodging: 'Travel',
  'real estate': 'Housing & Rent',
  rent: 'Housing & Rent',
  mortgage: 'Housing & Rent',
  healthcare: 'Utilities & Bills',
  'income_wages': 'Direct Deposit / Income',
  'income_dividends': 'Savings & Investments',
  'income_interest_earned': 'Savings & Investments',
  payroll: 'Direct Deposit / Income',
  'direct deposit': 'Direct Deposit / Income',
};

/**
 * Normalizes raw Plaid categories (both legacy `category[]` and `personal_finance_category`)
 * into Lunaria's canonical categories, while strictly preserving user-defined or already-curated categories.
 */
export function normalizePlaidCategory(input: CategoryMappingInput): string {
  const rawCat = (input.category || '').trim();
  const rawSub = (input.subCategory || '').trim();
  const pfcPrimary = (input.personalFinanceCategory?.primary || '').trim();
  const pfcDetailed = (input.personalFinanceCategory?.detailed || '').trim();
  const text = `${rawCat} ${rawSub} ${pfcPrimary} ${pfcDetailed} ${input.name || ''} ${input.merchantName || ''}`.toLowerCase();

  // 1. If the transaction already has a category that matches an active user/system category, keep it!
  if (rawCat && input.activeCategories && input.activeCategories.length > 0) {
    const exactUserMatch = input.activeCategories.find(
      (c) => c.toLowerCase() === rawCat.toLowerCase(),
    );
    if (exactUserMatch) {
      return exactUserMatch;
    }
  }

  // 2. If rawCat is already one of Lunaria's canonical system categories, keep it!
  if (rawCat) {
    const sysMatch = LUNARIA_SYSTEM_CATEGORIES.find(
      (c) => c.toLowerCase() === rawCat.toLowerCase(),
    );
    if (sysMatch) {
      return sysMatch;
    }

    // 2b. If rawCat is NOT a raw Plaid or generic category (i.e. it's a custom user-assigned category), preserve it strictly!
    const isRawPlaidOrGeneric =
      Boolean(RAW_PLAID_TO_LUNARIA[rawCat.toLowerCase()]) ||
      /^(uncategorized|general|other|transfer|payment|income|services?|general_services?|food_and_drink|general_merchandise|rent_and_utilities|loan_payments|bank_fees|transfer_in|transfer_out|transportation|entertainment|travel)$/i.test(
        rawCat,
      );
    if (!isRawPlaidOrGeneric) {
      return rawCat;
    }
  }

  // 3. Detailed Plaid PFC or subCategory refinements (e.g. Groceries inside Food & Drink, Housing inside Rent & Utilities)
  const detailedLower = `${pfcDetailed} ${rawSub}`.toLowerCase();
  if (
    detailedLower.includes('groceries') ||
    detailedLower.includes('supermarket') ||
    /whole foods|trader joe|kroger|safeway|publix|aldi|wegmans|costco|sprouts|heb|target.*grocery/i.test(text)
  ) {
    return 'Groceries';
  }

  if (
    detailedLower.includes('rent') ||
    detailedLower.includes('mortgage') ||
    detailedLower.includes('housing')
  ) {
    return 'Housing & Rent';
  }

  if (
    detailedLower.includes('gas_stations') ||
    detailedLower.includes('gas stations') ||
    detailedLower.includes('parking') ||
    detailedLower.includes('tolls') ||
    detailedLower.includes('public_transit') ||
    detailedLower.includes('taxis_and_ride_shares') ||
    detailedLower.includes('rideshare') ||
    /\b(uber|lyft|shell|chevron|exxon|bp|mobil|sunoco)\b/i.test(text)
  ) {
    return 'Auto & Transport';
  }

  if (
    detailedLower.includes('flights') ||
    detailedLower.includes('lodging') ||
    detailedLower.includes('hotel') ||
    detailedLower.includes('airline') ||
    detailedLower.includes('rental_cars')
  ) {
    return 'Travel';
  }

  if (
    detailedLower.includes('streaming') ||
    detailedLower.includes('tv_and_movies') ||
    detailedLower.includes('music_and_audio') ||
    detailedLower.includes('video_games') ||
    detailedLower.includes('sporting_events') ||
    /\b(netflix|spotify|hulu|disney\+|steam|playstation|xbox|nintendo|amc)\b/i.test(text)
  ) {
    return 'Entertainment';
  }

  if (
    detailedLower.includes('utilities') ||
    detailedLower.includes('internet_and_cable') ||
    detailedLower.includes('telephone') ||
    detailedLower.includes('electric') ||
    detailedLower.includes('water') ||
    /\b(verizon|at&t|t-mobile|comcast|xfinity|spectrum|coned)\b/i.test(text)
  ) {
    return 'Utilities & Bills';
  }

  // 4. Primary PFC lookup
  if (pfcPrimary) {
    const pfcMapped = RAW_PLAID_TO_LUNARIA[pfcPrimary.toLowerCase()];
    if (pfcMapped) {
      return pfcMapped;
    }
  }

  // 5. Legacy Plaid raw category lookup
  if (rawCat) {
    const rawLower = rawCat.toLowerCase();
    const mapped = RAW_PLAID_TO_LUNARIA[rawLower];
    if (mapped) {
      return mapped;
    }

    // Check if rawCat is a custom/user-assigned category not in our raw Plaid list
    const isGenericPlaid =
      /^(uncategorized|general|other|transfer|payment|income|services?|general_services?|food_and_drink|general_merchandise|rent_and_utilities|loan_payments|bank_fees|transfer_in|transfer_out)$/i.test(
        rawCat,
      );
    if (!isGenericPlaid) {
      return rawCat;
    }
  }

  // 6. Income fallback if negative amount (Plaid convention: negative = inflow)
  const numAmount = Number(input.amount);
  if (!Number.isNaN(numAmount) && numAmount < 0) {
    if (/dividend|interest|yield|vanguard|fidelity|schwab/i.test(text)) {
      return 'Savings & Investments';
    }
    if (/payroll|salary|wages|direct\s*dep|adp|gusto|paychex/i.test(text)) {
      return 'Direct Deposit / Income';
    }
  }

  return rawCat || 'Uncategorized';
}
