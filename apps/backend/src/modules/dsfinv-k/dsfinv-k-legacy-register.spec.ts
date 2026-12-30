/* eslint-disable @typescript-eslint/require-await -- hand-built prisma fake is the point */
// Regression for the OWASP pass 2026-12-27 finding V11:
// the per-register receipt query was
//   OR: [{ cashRegisterId: register.id }, { cashRegisterId: null }]
// so legacy NULL rows were exported under EVERY register of the branch — the
// same receipts and turnover reported twice under two Z_KASSE_IDs.
//
// A legacy row carries no register, so it has exactly one rightful home: the
// branch's default register. Exporting any other register must not claim it.

import { DsfinvKService } from './dsfinv-k.service';

const BRANCH = {
  id: 'b1',
  name: 'Hauptfiliale',
  address: 'Weg 1',
  invoiceStreet: null,
  invoiceCity: 'Berlin',
  invoiceZip: '10115',
  invoiceVatId: null,
  taxId: null,
  taxNumber: null,
  country: 'DE',
  restaurant: { name: 'R', legalName: null },
  cashRegisters: [
    {
      id: 'reg-default',
      serial: 'SER-DEFAULT',
      name: 'Kasse 1',
      brand: null,
      model: null,
      swBrand: null,
      swVersion: null,
      baseCurrency: 'EUR',
      isDefault: true,
    },
    {
      id: 'reg-two',
      serial: 'SER-TWO',
      name: 'Kasse 2',
      brand: null,
      model: null,
      swBrand: null,
      swVersion: null,
      baseCurrency: 'EUR',
      isDefault: false,
    },
  ],
};

function harness() {
  const receiptQueries: { where: Record<string, unknown> }[] = [];
  const prisma = {
    branch: { findFirst: async () => BRANCH },
    cashClosing: {
      findMany: async () => [
        {
          id: 'c1',
          businessDate: new Date('2026-12-01'),
          createdAt: new Date('2026-12-01'),
        },
      ],
      count: async () => 0,
    },
    fiskaltrustDeSettings: { findUnique: async () => null },
    ftReceipt: {
      findMany: async (args: { where: Record<string, unknown> }) => {
        receiptQueries.push(args);
        return [];
      },
    },
    order: { findMany: async () => [] },
    orderItem: { findMany: async () => [] },
  };
  const time = { tzForBranch: async () => 'Europe/Berlin' };
  return {
    svc: new DsfinvKService(prisma as never, time as never),
    receiptQueries,
  };
}

describe('DSFinV-K legacy receipts belong to one register only', () => {
  it('exports legacy NULL rows with the default register', async () => {
    const { svc, receiptQueries } = harness();
    await svc.planPeriod('rest-1', 'b1', '2026-12-01', '2026-12-01');

    const where = receiptQueries[0].where as { OR?: unknown[] };
    expect(where.OR).toEqual([
      { cashRegisterId: 'reg-default' },
      { cashRegisterId: null },
    ]);
  });

  it('does not export legacy NULL rows under a non-default register', async () => {
    const { svc, receiptQueries } = harness();
    await svc.planPeriod('rest-1', 'b1', '2026-12-01', '2026-12-01', 'reg-two');

    const where = receiptQueries[0].where;
    // The bug shape: an OR that also matches `cashRegisterId: null`.
    expect(where.OR).toBeUndefined();
    expect(where.cashRegisterId).toBe('reg-two');
  });

  it('never puts the same legacy row under two registers', async () => {
    const { svc, receiptQueries } = harness();
    await svc.planPeriod(
      'rest-1',
      'b1',
      '2026-12-01',
      '2026-12-01',
      'reg-default',
    );
    await svc.planPeriod('rest-1', 'b1', '2026-12-01', '2026-12-01', 'reg-two');

    const claimsNull = (w: Record<string, unknown>) =>
      JSON.stringify(w).includes('"cashRegisterId":null');
    expect(receiptQueries).toHaveLength(2);
    expect(claimsNull(receiptQueries[0].where)).toBe(true);
    expect(claimsNull(receiptQueries[1].where)).toBe(false);
  });

  it('keeps asking the same register by id, so a re-export does not shift', async () => {
    const { svc, receiptQueries } = harness();
    // Explicitly naming the default register keeps the attribution: the caller
    // asked for the register the legacy rows were migrated into.
    await svc.planPeriod(
      'rest-1',
      'b1',
      '2026-12-01',
      '2026-12-01',
      'reg-default',
    );
    const where = receiptQueries[0].where as { OR?: unknown[] };
    expect(where.OR).toContainEqual({ cashRegisterId: null });
  });
});
