import { closedDayOf, closingDay } from './closed-day';

function fake(opts: {
  cash?: { id: string } | null;
  period?: { id: string; periodKind: string } | null;
}) {
  const calls: Array<{ table: string; where: unknown }> = [];
  const prisma = {
    cashClosing: {
      findUnique: (args: {
        where: unknown;
      }): Promise<{ id: string } | null> => {
        calls.push({ table: 'cashClosing', where: args.where });
        return Promise.resolve(opts.cash ?? null);
      },
    },
    periodClosing: {
      findFirst: (args: {
        where: unknown;
      }): Promise<{ id: string; periodKind: string } | null> => {
        calls.push({ table: 'periodClosing', where: args.where });
        return Promise.resolve(opts.period ?? null);
      },
    },
  };
  return { prisma: prisma as never, calls };
}

describe('closedDayOf', () => {
  it('reports a day with a written cash count as closed', async () => {
    const { prisma } = fake({ cash: { id: 'cc1' } });
    await expect(closedDayOf(prisma, 'b1', '2026-11-01')).resolves.toEqual({
      closed: true,
      kind: 'CASH',
    });
  });

  it('reports a day inside a locked period as closed, and names the period', async () => {
    const { prisma } = fake({ period: { id: 'pc1', periodKind: 'MONTHLY' } });
    await expect(closedDayOf(prisma, 'b1', '2026-11-01')).resolves.toEqual({
      closed: true,
      kind: 'PERIOD',
      periodKind: 'MONTHLY',
    });
  });

  it('reports an open day as open', async () => {
    const { prisma } = fake({});
    await expect(closedDayOf(prisma, 'b1', '2026-11-01')).resolves.toEqual({
      closed: false,
    });
  });

  it('asks about the right day and branch, the same way the close does', async () => {
    const { prisma, calls } = fake({});
    await closedDayOf(prisma, 'b1', '2026-11-01');
    expect(calls[0]).toEqual({
      table: 'cashClosing',
      where: {
        branchId_businessDate: {
          branchId: 'b1',
          businessDate: closingDay('2026-11-01'),
        },
      },
    });
    expect(calls[1]).toEqual({
      table: 'periodClosing',
      where: {
        branchId: 'b1',
        periodStart: { lte: closingDay('2026-11-01') },
        periodEnd: { gte: closingDay('2026-11-01') },
      },
    });
  });

  it('stores the day as midnight UTC, matching the closing tables', () => {
    expect(closingDay('2026-11-01').toISOString()).toBe(
      '2026-11-01T00:00:00.000Z',
    );
  });
});
