import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '../backend/node_modules/@nestjs/common';
import { TransactionsService } from '../backend/src/transactions/transactions.service';

function createMockDb(options?: {
  selectRows?: any[][];
  insertRows?: any[][];
  updateRows?: any[][];
}) {
  const selectQueue = [...(options?.selectRows || [])];
  const insertQueue = [...(options?.insertRows || [])];
  const updateQueue = [...(options?.updateRows || [])];

  const select = vi.fn(() => {
    const rows = selectQueue.shift() || [];
    const chain: any = {
      from: vi.fn(() => chain),
      innerJoin: vi.fn(() => chain),
      where: vi.fn(() => chain),
      orderBy: vi.fn(() => chain),
      limit: vi.fn(async () => rows),
    };
    return chain;
  });

  const insert = vi.fn(() => {
    const rows = insertQueue.shift() || [];
    return {
      values: vi.fn(() => ({
        returning: vi.fn(async () => rows),
      })),
    };
  });

  const updateCalls: any[] = [];
  const update = vi.fn(() => {
    const rows = updateQueue.shift() || [];
    return {
      set: vi.fn((patch: any) => {
        updateCalls.push(patch);
        return {
          where: vi.fn(() => ({
            returning: vi.fn(async () => rows),
          })),
        };
      }),
    };
  });

  const del = vi.fn(() => ({
    where: vi.fn(async () => []),
  }));

  return { db: { select, insert, update, delete: del } as any, updateCalls };
}

describe('TransactionsService manual accounts, transactions, notes, and splits', () => {
  it('creates a manual account with null plaidItemId and isManual=true', async () => {
    const createdAcc = {
      id: 'acc-1',
      name: 'Fidelity 401(k)',
      institutionName: 'Fidelity',
      type: 'investment',
      isManual: true,
      plaidItemId: null,
      currentBalance: 45000,
    };
    const { db } = createMockDb({ insertRows: [[createdAcc]] });
    const service = new TransactionsService(db);

    const res = await service.createManualAccount('user-1', {
      name: 'Fidelity 401(k)',
      institutionName: 'Fidelity',
      type: 'investment',
      currentBalance: 45000,
    });

    expect(res).toEqual(createdAcc);
    expect(db.insert).toHaveBeenCalledTimes(1);
  });

  it('allows updating currentBalance on manual accounts but ignores balance updates on Plaid accounts', async () => {
    const { db: manualDb, updateCalls: manualUpdates } = createMockDb({
      selectRows: [[{ id: 'acc-1', isManual: true }]],
      updateRows: [[{ id: 'acc-1', currentBalance: 50000 }]],
    });
    const manualService = new TransactionsService(manualDb);
    await manualService.updateAccount('acc-1', 'user-1', {
      currentBalance: 50000,
      isHidden: true,
    });
    expect(manualUpdates[0].currentBalance).toBe(50000);
    expect(manualUpdates[0].isHidden).toBe(true);

    const { db: plaidDb, updateCalls: plaidUpdates } = createMockDb({
      selectRows: [[{ id: 'acc-2', isManual: false }]],
      updateRows: [[{ id: 'acc-2', isHidden: true }]],
    });
    const plaidService = new TransactionsService(plaidDb);
    await plaidService.updateAccount('acc-2', 'user-1', {
      currentBalance: 99999,
      isHidden: true,
    });
    expect(plaidUpdates[0].currentBalance).toBeUndefined();
    expect(plaidUpdates[0].isHidden).toBe(true);
  });

  it('creates a manual transaction and rejects zero amounts', async () => {
    const { db } = createMockDb({
      selectRows: [[{ id: 'acc-1', type: 'depository', isManual: true, currentBalance: 1000, isoCurrencyCode: 'USD' }]],
      insertRows: [[{ id: 'tx-1', amount: 42.5, isManual: true }]],
      updateRows: [[{ id: 'acc-1', currentBalance: 957.5 }]],
    });
    const service = new TransactionsService(db);

    await expect(
      service.createManualTransaction('user-1', {
        accountId: 'acc-1',
        name: 'Zero',
        amount: 0,
        date: '2026-12-29',
      }),
    ).rejects.toThrow(BadRequestException);

    const created = await service.createManualTransaction('user-1', {
      accountId: 'acc-1',
      name: 'Coffee',
      amount: 42.5,
      date: '2026-12-29',
      adjustAccountBalance: true,
    });
    expect(created.id).toBe('tx-1');
  });

  it('only deletes standalone manual transactions', async () => {
    const { db: nonManualDb } = createMockDb({
      selectRows: [[{ id: 'tx-plaid', isManual: false, isSplitParent: false, parentTransactionId: null }]],
    });
    await expect(
      new TransactionsService(nonManualDb).deleteManualTransaction('user-1', 'tx-plaid'),
    ).rejects.toThrow(BadRequestException);

    const { db: manualDb } = createMockDb({
      selectRows: [[{ id: 'tx-man', isManual: true, isSplitParent: false, parentTransactionId: null }]],
    });
    const res = await new TransactionsService(manualDb).deleteManualTransaction('user-1', 'tx-man');
    expect(res).toEqual({ success: true, id: 'tx-man' });
    expect(manualDb.delete).toHaveBeenCalledTimes(1);
  });

  it('updates transaction notes and throws NotFoundException for missing transactions', async () => {
    const { db: missingDb } = createMockDb({ updateRows: [[]] });
    await expect(
      new TransactionsService(missingDb).updateNotes('user-1', 'missing', 'memo'),
    ).rejects.toThrow(NotFoundException);

    const { db: okDb } = createMockDb({
      updateRows: [[{ id: 'tx-1', notes: 'Costco groceries + paper towels' }]],
    });
    const updated = await new TransactionsService(okDb).updateNotes('user-1', 'tx-1', 'Costco groceries + paper towels');
    expect(updated.notes).toBe('Costco groceries + paper towels');
  });

  it('splits a transaction when amounts sum to original and rejects mismatches', async () => {
    const parentTx = {
      id: 'tx-1',
      accountId: 'acc-1',
      isManual: false,
      isSplitParent: false,
      parentTransactionId: null,
      amount: 100,
      isoCurrencyCode: 'USD',
      date: '2026-12-29',
      datetime: null,
      name: 'Target',
      merchantName: 'Target',
      pending: false,
      notes: null,
      logoUrl: null,
    };

    const { db: badDb } = createMockDb({ selectRows: [[parentTx]] });
    await expect(
      new TransactionsService(badDb).splitTransaction('user-1', 'tx-1', [
        { amount: 60, category: 'Groceries' },
        { amount: 30, category: 'Shopping & Tech' },
      ]),
    ).rejects.toThrow(BadRequestException);

    const { db: centMismatchDb } = createMockDb({ selectRows: [[parentTx]] });
    await expect(
      new TransactionsService(centMismatchDb).splitTransaction('user-1', 'tx-1', [
        { amount: 50.01, category: 'Groceries' },
        { amount: 50.0, category: 'Shopping & Tech' },
      ]),
    ).rejects.toThrow(BadRequestException);

    const childRows = [
      { id: 'c1', amount: 60, category: 'Groceries', parentTransactionId: 'tx-1' },
      { id: 'c2', amount: 40, category: 'Shopping & Tech', parentTransactionId: 'tx-1' },
    ];
    const { db: okDb, updateCalls } = createMockDb({
      selectRows: [[parentTx]],
      updateRows: [[{ ...parentTx, isSplitParent: true }]],
      insertRows: [childRows],
    });
    const result = await new TransactionsService(okDb).splitTransaction('user-1', 'tx-1', [
      { amount: 60, category: 'Groceries' },
      { amount: 40, category: 'Shopping & Tech' },
    ]);
    expect(result.parentId).toBe('tx-1');
    expect(result.splits).toHaveLength(2);
    expect(updateCalls[0]).toMatchObject({ isSplitParent: true, excludeFromBudget: true });
  });

  it('unsplits a split child back into its parent transaction', async () => {
    const { db, updateCalls } = createMockDb({
      selectRows: [[{ id: 'c1', parentTransactionId: 'tx-1', isSplitParent: false }]],
      updateRows: [[{ id: 'tx-1', isSplitParent: false }]],
    });
    const res = await new TransactionsService(db).unsplitTransaction('user-1', 'c1');
    expect(res).toEqual({ success: true, parentId: 'tx-1' });
    expect(db.delete).toHaveBeenCalledTimes(1);
    expect(updateCalls[0]).toMatchObject({ isSplitParent: false, excludeFromBudget: false });
  });
});
