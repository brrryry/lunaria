import { describe, it, expect } from 'vitest';
import {
  isTransferOrCreditCardPayment,
  resolveIncomeDisplayCategory,
  resolveExpenseDisplayCategory,
  getTransactionDisplayCategory,
} from '../website/src/lib/transactions';

describe('Consistent Category Resolution Across Website', () => {
  describe('User-Assigned Categories (User Priority)', () => {
    it('preserves user custom expense categories without heuristic overrides', () => {
      const tx = {
        amount: 45.0,
        category: 'Coffee & Cafes',
        name: 'STARBUCKS STORE #123',
        merchantName: 'Starbucks',
      };
      const resolved = resolveExpenseDisplayCategory(tx);
      expect(resolved.category).toBe('Coffee & Cafes');
      expect(getTransactionDisplayCategory(tx)).toBe('Coffee & Cafes');
    });

    it('preserves user-set categories even if merchant looks like a subscription', () => {
      const tx = {
        amount: 15.99,
        category: 'Personal Development',
        name: 'NETFLIX.COM',
        merchantName: 'Netflix',
      };
      const resolved = resolveExpenseDisplayCategory(tx);
      expect(resolved.category).toBe('Personal Development');
      expect(getTransactionDisplayCategory(tx)).toBe('Personal Development');
    });

    it('preserves user custom income categories without forcing Salary & Wages', () => {
      const tx = {
        amount: -2500.0,
        category: 'Freelance Consulting',
        name: 'DIRECT DEP ADP PAYROLL',
        merchantName: 'Employer ADP',
      };
      const resolved = resolveIncomeDisplayCategory(tx);
      expect(resolved.category).toBe('Freelance Consulting');
      expect(getTransactionDisplayCategory(tx)).toBe('Freelance Consulting');
    });

    it('preserves custom dividend/bonus income categories', () => {
      const tx = {
        amount: -500.0,
        category: 'Year End Bonus',
        name: 'FIDELITY BROKERAGE DIVIDEND',
        merchantName: 'Fidelity',
      };
      const resolved = resolveIncomeDisplayCategory(tx);
      expect(resolved.category).toBe('Year End Bonus');
      expect(getTransactionDisplayCategory(tx)).toBe('Year End Bonus');
    });
  });

  describe('Unassigned / Raw Plaid Normalization Fallbacks', () => {
    it('normalizes raw Plaid food_and_drink to Food & Dining', () => {
      const tx = {
        amount: 32.5,
        category: 'food_and_drink',
        name: 'CHIPOTLE ONLINE',
      };
      expect(resolveExpenseDisplayCategory(tx).category).toBe('Food & Dining');
      expect(getTransactionDisplayCategory(tx)).toBe('Food & Dining');
    });

    it('normalizes raw Plaid general_merchandise to Shopping & Tech', () => {
      const tx = {
        amount: 89.99,
        category: 'general_merchandise',
        name: 'BEST BUY #456',
      };
      expect(resolveExpenseDisplayCategory(tx).category).toBe('Shopping & Tech');
      expect(getTransactionDisplayCategory(tx)).toBe('Shopping & Tech');
    });

    it('normalizes raw Plaid rent_and_utilities to Housing & Rent', () => {
      const tx = {
        amount: 1850.0,
        category: 'rent_and_utilities',
        name: 'AVALON APARTMENTS',
      };
      expect(resolveExpenseDisplayCategory(tx).category).toBe('Housing & Rent');
      expect(getTransactionDisplayCategory(tx)).toBe('Housing & Rent');
    });

    it('normalizes raw Plaid generic services based on merchant clues', () => {
      const txNetflix = {
        amount: 19.99,
        category: 'services',
        name: 'NETFLIX DIGITAL',
      };
      expect(resolveExpenseDisplayCategory(txNetflix).category).toBe('Subscriptions & Streaming');

      const txOpenAI = {
        amount: 20.0,
        category: 'services',
        name: 'OPENAI *CHATGPT SUBSCRIPTION',
      };
      expect(resolveExpenseDisplayCategory(txOpenAI).category).toBe('Shopping & Tech');

      const txVerizon = {
        amount: 85.0,
        category: 'services',
        name: 'VERIZON WIRELESS BILL',
      };
      expect(resolveExpenseDisplayCategory(txVerizon).category).toBe('Utilities & Bills');
    });

    it('normalizes unassigned income based on keywords', () => {
      const txSalary = {
        amount: -3200.0,
        category: 'income_wages',
        name: 'PAYROLL DIRECT DEP',
      };
      expect(resolveIncomeDisplayCategory(txSalary).category).toBe('Salary & Wages');

      const txInterest = {
        amount: -12.45,
        category: 'income',
        name: 'HIGH YIELD SAVINGS INTEREST PAID',
      };
      expect(resolveIncomeDisplayCategory(txInterest).category).toBe('Interest & Yield');

      const txRefund = {
        amount: -45.0,
        category: null,
        name: 'AMAZON REFUND RETURN',
      };
      expect(resolveIncomeDisplayCategory(txRefund).category).toBe('Refunds & Returns');
    });

    it('categorizes credit card payments and account transfers as Transfer', () => {
      const tx = {
        amount: 450.0,
        category: 'Payment',
        name: 'CHASE CREDIT CRD AUTOPAY',
      };
      expect(isTransferOrCreditCardPayment(tx)).toBe(true);
      expect(getTransactionDisplayCategory(tx)).toBe('Transfer');
    });
  });

  describe('Transactions View Filter Match Logic', () => {
    it('matches transactions by both raw category and resolved display category', () => {
      const txUser = { amount: 25.0, category: 'Pet Care', name: 'Chewy.com' };
      const txRawPlaid = { amount: 15.0, category: 'food_and_drink', name: 'Shake Shack' };

      const checkMatch = (tx: any, selectedCategory: string) => {
        const displayCat = getTransactionDisplayCategory(tx);
        return (
          selectedCategory === 'all' ||
          tx.category === selectedCategory ||
          displayCat.toLowerCase() === selectedCategory.toLowerCase()
        );
      };

      expect(checkMatch(txUser, 'Pet Care')).toBe(true);
      expect(checkMatch(txUser, 'all')).toBe(true);
      expect(checkMatch(txUser, 'Food & Dining')).toBe(false);

      expect(checkMatch(txRawPlaid, 'Food & Dining')).toBe(true);
      expect(checkMatch(txRawPlaid, 'food_and_drink')).toBe(true);
      expect(checkMatch(txRawPlaid, 'Pet Care')).toBe(false);
    });
  });
});
