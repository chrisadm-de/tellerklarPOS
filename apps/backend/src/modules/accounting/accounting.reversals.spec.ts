/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-return -- hand-built Prisma/jest mocks */
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call */
import { Prisma } from '@prisma/client';
import type { FiskaltrustDeService } from '../fiskaltrust-de/fiskaltrust-de.service';
import { AccountingService } from './accounting.service';

// Cancelling a voucher is a counter-entry, never a delete (BSI CON.6/ORP.2).
// The row keeps amount, category and reason; it drops out of every APPROVED sum
// and, for a cash movement, a mirror row nets the drawer to zero. The pure
// arithmetic and the schema-level behaviour are proven elsewhere (real Postgres:
// REVERSED falls out of the sum, a counter-row nets to 0.00, the unique index
// refuses a second counter-row). These pin the service's decisions.
const fiscalStub = {
  recordDailyClosing: jest.fn().mockResolvedValue(undefined),
} as unknown as FiskaltrustDeService;

const P2002 = () =>
  new Prisma.PrismaClientKnownRequestError('duplicate', {
    code: 'P2002',
    clientVersion: '6.0.0',
    meta: { target: ['reversesId'] },
  });

function setup() {
  const tx = {
    expense: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUniqueOrThrow: jest.fn(async (a: any) => ({ id: a.where.id })),
    },
    pettyCashEntry: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(async (a: any) => a.data),
    },
    bankTransaction: { updateMany: jest.fn().mockResolvedValue({ count: 0 }) },
  };
  const prisma = {
    expense: { findFirst: jest.fn() },
    cashMovement: {
      findFirst: jest.fn(),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn(async (a: any) => a.data),
    },
    cashClosing: { findUnique: jest.fn().mockResolvedValue(null) },
    periodClosing: { findFirst: jest.fn().mockResolvedValue(null) },
    $transaction: jest.fn(async (cb: any) => cb(tx)),
  };
  const time = { tzForBranch: jest.fn().mockResolvedValue('Europe/Berlin') };
  return {
    svc: new AccountingService(prisma as never, time as never, fiscalStub),
    prisma,
    tx,
  };
}

const approvedExpense = {
  id: 'e1',
  branchId: 'b1',
  status: 'APPROVED',
  paidFromCash: true,
  spentOn: new Date('2026-12-15T00:00:00.000Z'),
  amount: new Prisma.Decimal(40),
};

describe('reverseExpense', () => {
  it('refuses without a reason', async () => {
    const { svc } = setup();
    await expect(svc.reverseExpense('b1', 'e1', 'u1', '   ')).rejects.toThrow(
      /why/i,
    );
  });

  it('404s for an unknown voucher', async () => {
    const { svc, prisma } = setup();
    prisma.expense.findFirst.mockResolvedValue(null);
    await expect(svc.reverseExpense('b1', 'e1', 'u1', 'wrong')).rejects.toThrow(
      /not found/i,
    );
  });

  it('refuses an already cancelled voucher', async () => {
    const { svc, prisma } = setup();
    prisma.expense.findFirst.mockResolvedValue({
      ...approvedExpense,
      status: 'REVERSED',
    });
    await expect(svc.reverseExpense('b1', 'e1', 'u1', 'x')).rejects.toThrow(
      /already cancelled/i,
    );
  });

  // A REJECTED voucher already had its petty-cash money paid back by
  // decideExpense(); letting it reach REVERSED would also lose the distinction
  // between "was refused" and "was booked and taken back".
  it('refuses an already rejected voucher instead of paying the box back twice', async () => {
    const { svc, prisma, tx } = setup();
    prisma.expense.findFirst.mockResolvedValue({
      ...approvedExpense,
      status: 'REJECTED',
    });
    await expect(svc.reverseExpense('b1', 'e1', 'u1', 'x')).rejects.toThrow(
      /already rejected/i,
    );
    expect(tx.pettyCashEntry.create).not.toHaveBeenCalled();
  });

  // An undecided voucher never moved money, so the right verb is reject.
  it('sends an undecided voucher to reject, not to cancel', async () => {
    const { svc, prisma } = setup();
    prisma.expense.findFirst.mockResolvedValue({
      ...approvedExpense,
      status: 'PENDING',
    });
    await expect(svc.reverseExpense('b1', 'e1', 'u1', 'x')).rejects.toThrow(
      /rejected, not cancelled/i,
    );
  });

  it('marks it REVERSED and keeps who cancelled it and why', async () => {
    const { svc, prisma, tx } = setup();
    prisma.expense.findFirst.mockResolvedValue(approvedExpense);
    await svc.reverseExpense('b1', 'e1', 'u1', '  wrong amount  ');
    expect(tx.expense.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'e1', branchId: 'b1', status: 'APPROVED' },
        data: expect.objectContaining({
          status: 'REVERSED',
          reversalReason: 'wrong amount',
          reversedById: 'u1',
        }) as unknown,
      }),
    );
  });

  it('returns the money to the petty cash box when the voucher came from it', async () => {
    const { svc, prisma, tx } = setup();
    prisma.expense.findFirst.mockResolvedValue({
      ...approvedExpense,
      paidFromCash: false,
    });
    tx.pettyCashEntry.findUnique.mockResolvedValue({
      delta: new Prisma.Decimal(-40),
    });
    await svc.reverseExpense('b1', 'e1', 'u1', 'wrong amount');
    expect(tx.pettyCashEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'ADJUSTMENT',
          delta: new Prisma.Decimal(40),
        }) as unknown,
      }),
    );
    // A petty-cash voucher never touched the drawer, so no day-close check.
    expect(prisma.cashClosing.findUnique).not.toHaveBeenCalled();
  });

  it('writes no petty-cash row for a till expense, which simply leaves the sum', async () => {
    const { svc, prisma, tx } = setup();
    prisma.expense.findFirst.mockResolvedValue(approvedExpense);
    await svc.reverseExpense('b1', 'e1', 'u1', 'wrong amount');
    expect(tx.pettyCashEntry.create).not.toHaveBeenCalled();
  });

  it('unlinks a bank match so reconciliation stops pointing at a cancelled voucher', async () => {
    const { svc, prisma, tx } = setup();
    prisma.expense.findFirst.mockResolvedValue(approvedExpense);
    await svc.reverseExpense('b1', 'e1', 'u1', 'wrong amount');
    expect(tx.bankTransaction.updateMany).toHaveBeenCalledWith({
      where: { branchId: 'b1', expenseId: 'e1' },
      data: { expenseId: null, status: 'UNMATCHED' },
    });
  });

  it('refuses a till voucher on a closed day', async () => {
    const { svc, prisma } = setup();
    prisma.expense.findFirst.mockResolvedValue(approvedExpense);
    prisma.cashClosing.findUnique.mockResolvedValue({ id: 'c1' });
    await expect(svc.reverseExpense('b1', 'e1', 'u1', 'x')).rejects.toThrow(
      /already closed/i,
    );
  });

  it('loses the race cleanly when two managers cancel at once', async () => {
    const { svc, prisma, tx } = setup();
    prisma.expense.findFirst.mockResolvedValue(approvedExpense);
    tx.expense.updateMany.mockResolvedValue({ count: 0 });
    await expect(svc.reverseExpense('b1', 'e1', 'u1', 'x')).rejects.toThrow(
      /already cancelled/i,
    );
  });
});

describe('reverseMovement', () => {
  const movement = {
    id: 'm1',
    branchId: 'b1',
    businessDate: new Date('2026-12-15T00:00:00.000Z'),
    kind: 'PAYOUT',
    amount: new Prisma.Decimal(30),
    reason: 'Supplier',
  };

  it('refuses without a reason', async () => {
    const { svc } = setup();
    await expect(svc.reverseMovement('b1', 'm1', 'u1', '')).rejects.toThrow(
      /why/i,
    );
  });

  it('404s for an unknown movement', async () => {
    const { svc, prisma } = setup();
    prisma.cashMovement.findFirst.mockResolvedValue(null);
    await expect(svc.reverseMovement('b1', 'm1', 'u1', 'x')).rejects.toThrow(
      /not found/i,
    );
  });

  // The mirror row carries the opposite kind and the same amount, which is what
  // makes expected cash net to zero without deleting anything.
  it('posts the mirror image on the same day', async () => {
    const { svc, prisma } = setup();
    prisma.cashMovement.findFirst.mockResolvedValue(movement);
    await svc.reverseMovement('b1', 'm1', 'u1', 'entered twice');
    expect(prisma.cashMovement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          kind: 'PAY_IN',
          amount: new Prisma.Decimal(30),
          businessDate: movement.businessDate,
          reversesId: 'm1',
          reversedById: 'u1',
        }) as unknown,
      }),
    );
  });

  it('mirrors a PAY_IN as a PAYOUT', async () => {
    const { svc, prisma } = setup();
    prisma.cashMovement.findFirst.mockResolvedValue({
      ...movement,
      kind: 'PAY_IN',
    });
    await svc.reverseMovement('b1', 'm1', 'u1', 'x');
    expect(prisma.cashMovement.create.mock.calls[0][0].data.kind).toBe(
      'PAYOUT',
    );
  });

  it('refuses a movement on a closed day', async () => {
    const { svc, prisma } = setup();
    prisma.cashMovement.findFirst.mockResolvedValue(movement);
    prisma.cashClosing.findUnique.mockResolvedValue({ id: 'c1' });
    await expect(svc.reverseMovement('b1', 'm1', 'u1', 'x')).rejects.toThrow(
      /already closed/i,
    );
  });

  it('refuses a second counter-row before it even tries to write', async () => {
    const { svc, prisma } = setup();
    prisma.cashMovement.findFirst.mockResolvedValue(movement);
    prisma.cashMovement.findUnique.mockResolvedValue({ id: 'm2' });
    await expect(svc.reverseMovement('b1', 'm1', 'u1', 'x')).rejects.toThrow(
      /already cancelled/i,
    );
    expect(prisma.cashMovement.create).not.toHaveBeenCalled();
  });

  // The pre-check can lose a race; the unique index is the real guard.
  it('turns the unique-index clash into a conflict, not a 500', async () => {
    const { svc, prisma } = setup();
    prisma.cashMovement.findFirst.mockResolvedValue(movement);
    prisma.cashMovement.create.mockRejectedValue(P2002());
    await expect(svc.reverseMovement('b1', 'm1', 'u1', 'x')).rejects.toThrow(
      /already cancelled/i,
    );
  });
});
