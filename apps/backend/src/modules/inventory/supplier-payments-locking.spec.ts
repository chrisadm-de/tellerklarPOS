import { SupplierInvoicesService } from './supplier-invoices.service';

/**
 * Regression for the OWASP pass 2026-12-27 finding V6: recordPayment did a
 * read-modify-write on amountPaid with no row lock, while the comment above it
 * claimed concurrent payments could not be lost. Two payments read the same
 * balance, both pass the remaining-balance check and the second write
 * overwrites the first — the invoice also ends up past its total.
 *
 * The lock must be taken BEFORE the balance is read; taking it afterwards would
 * still let the second transaction read a stale amountPaid.
 */
function fixture(invoice: Record<string, unknown>) {
  const events: string[] = [];
  const tx = {
    $queryRaw: jest.fn((sql: TemplateStringsArray) => {
      const statement = sql.join('?');
      if (statement.includes('FOR UPDATE')) events.push('lock');
      return Promise.resolve([]);
    }),
    supplierInvoice: {
      findFirst: jest.fn(() => {
        events.push('read-balance');
        return Promise.resolve(invoice);
      }),
      update: jest.fn(({ data }: { data: unknown }) => {
        events.push('write-balance');
        return Promise.resolve(data);
      }),
    },
    supplierPayment: {
      create: jest.fn(() => {
        events.push('create-payment');
        return Promise.resolve({ id: 'pay1' });
      }),
    },
  };
  const prisma = {
    $transaction: (fn: (value: typeof tx) => unknown) => fn(tx),
  };
  return { tx, prisma, events };
}

const openInvoice = {
  id: 'inv1',
  status: 'UNPAID',
  totalAmount: 100,
  amountPaid: 0,
  creditedAmount: 0,
};

describe('supplier invoice payment locking', () => {
  it('locks the invoice row before reading the balance', async () => {
    const { prisma, events } = fixture(openInvoice);
    await new SupplierInvoicesService(prisma as never).recordPayment(
      'branch',
      'inv1',
      'user',
      { amount: 30, paymentMethod: 'BANK_TRANSFER' } as never,
    );
    expect(events).toEqual([
      'lock',
      'read-balance',
      'create-payment',
      'write-balance',
    ]);
  });

  it('still refuses a payment beyond the remaining balance', async () => {
    const { prisma } = fixture({
      ...openInvoice,
      amountPaid: 80,
      creditedAmount: 10,
    });
    await expect(
      new SupplierInvoicesService(prisma as never).recordPayment(
        'branch',
        'inv1',
        'user',
        { amount: 20, paymentMethod: 'CASH' } as never,
      ),
    ).rejects.toThrow('exceeds the remaining balance');
  });

  it('settles the invoice when the payment clears the balance', async () => {
    const { prisma, tx } = fixture({ ...openInvoice, amountPaid: 60 });
    await new SupplierInvoicesService(prisma as never).recordPayment(
      'branch',
      'inv1',
      'user',
      { amount: 40, paymentMethod: 'CASH' } as never,
    );
    expect(tx.supplierInvoice.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { amountPaid: 100, status: 'PAID' },
      }),
    );
  });
});
