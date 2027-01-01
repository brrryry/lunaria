import { describe, expect, it } from 'vitest';
import {
  isTransferOrCreditCardPayment,
  isExpenseCategoryRefund,
  summarizeAccounts,
} from '../packages/types/src/finance';

describe('isTransferOrCreditCardPayment', () => {
  it('flags transfers and credit card payments by category or subcategory', () => {
    expect(isTransferOrCreditCardPayment({ category: 'Transfer' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ category: 'Payment' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ category: 'Credit Card Payment' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ category: 'Loan Payment' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ subCategory: 'Internal Transfer' })).toBe(true);
  });

  it('flags transfers and card payments by name or merchant keywords', () => {
    expect(isTransferOrCreditCardPayment({ name: 'CHASE CREDIT CRD EPAY' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ name: 'PAYMENT THANK YOU' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ name: 'AMEX EPAYMENT ACH' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ merchantName: 'Capital One Payment' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ name: 'ACH Transfer to Savings' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ name: 'Monthly AutoPay' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ name: 'Chase Sapphire Autopay' })).toBe(true);
    expect(isTransferOrCreditCardPayment({ name: 'Online Bill Pay' })).toBe(true);
  });

  it('does not flag ordinary spending, autopay gym/utility bills, or payroll income', () => {
    expect(isTransferOrCreditCardPayment({ category: 'Groceries', name: 'Trader Joes' })).toBe(false);
    expect(isTransferOrCreditCardPayment({ category: 'Food & Dining', name: 'Chipotle' })).toBe(false);
    expect(isTransferOrCreditCardPayment({ category: 'Health', name: 'Autopay Gym Membership' })).toBe(false);
    expect(isTransferOrCreditCardPayment({ category: 'Income', name: 'Acme Corp Payroll' })).toBe(false);
    expect(isTransferOrCreditCardPayment({})).toBe(false);
  });
});

describe('isExpenseCategoryRefund', () => {
  it('flags negative amounts on expense categories as refunds', () => {
    expect(isExpenseCategoryRefund({ amount: -75, category: 'Shopping & Tech' })).toBe(true);
    expect(isExpenseCategoryRefund({ amount: -120, category: 'Groceries' })).toBe(true);
  });

  it('does not flag positive expenses, uncategorized inflows, or income categories', () => {
    expect(isExpenseCategoryRefund({ amount: 75, category: 'Shopping & Tech' })).toBe(false);
    expect(isExpenseCategoryRefund({ amount: -2500, category: 'Direct Deposit / Income' })).toBe(false);
    expect(isExpenseCategoryRefund({ amount: -100, category: 'Uncategorized' })).toBe(false);
    expect(
      isExpenseCategoryRefund({ amount: -500, category: 'Side Hustle' }, new Set(['side hustle'])),
    ).toBe(false);
  });
});

describe('summarizeAccounts', () => {
  it('aggregates assets, liabilities, and net worth while skipping hidden accounts and rounding cents', () => {
    const summary = summarizeAccounts([
      { type: 'depository', currentBalance: '1234.565', isHidden: false },
      { type: 'investment', currentBalance: 5000.1, isHidden: false },
      { type: 'credit', currentBalance: 350.25, isHidden: false },
      { type: 'loan', currentBalance: -1200.5, isHidden: false },
      { type: 'depository', currentBalance: 99999, isHidden: true },
    ]);

    expect(summary).toEqual({
      totalCash: 1234.57,
      totalInvestments: 5000.1,
      totalCreditDebt: 350.25,
      totalLoans: 1200.5,
      totalAssets: 6234.67,
      totalLiabilities: 1550.75,
      netWorth: 4683.92,
    });
  });

  it('handles empty input and invalid balance values safely', () => {
    expect(summarizeAccounts([])).toEqual({
      totalCash: 0,
      totalInvestments: 0,
      totalCreditDebt: 0,
      totalLoans: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      netWorth: 0,
    });

    expect(
      summarizeAccounts([
        { type: 'Depository', currentBalance: 'not-a-number' },
        { type: 'CREDIT', currentBalance: null },
        { type: 'other', currentBalance: 250 },
      ]),
    ).toEqual({
      totalCash: 0,
      totalInvestments: 0,
      totalCreditDebt: 0,
      totalLoans: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      netWorth: 0,
    });
  });
});
