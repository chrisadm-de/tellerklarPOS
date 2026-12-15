/* eslint-disable @typescript-eslint/no-unsafe-return -- hand-built Prisma/jest mocks */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- hand-built Prisma rows */
import { SyncService } from './sync.service';

// Sync is one shared log for the whole database. On a server hosting several
// restaurants, a push must not be able to write another restaurant's rows
// (BSI CON.9.A5 / APP.3.1.A4). The resolver itself is SQL and is proven against
// a real Postgres with two tenants; these tests pin the decision that wraps it:
// accept when the row resolves to the anchor, reject otherwise, fail closed on
// NULL, and leave the by-design-global tables alone.
const svc = (rows: { tenant: string | null }[] | 'throw') => {
  const query = jest.fn();
  if (rows === 'throw') query.mockRejectedValue(new Error('boom'));
  else query.mockResolvedValue(rows);
  const service = new SyncService({ $queryRawUnsafe: query } as never);
  return { service, query };
};

const meta = { pk: ['id'], cols: ['id', 'branchId'] };

const call = (
  service: SyncService,
  c: { tbl: string; op: 'U' | 'D'; row?: Record<string, unknown> | null },
  anchor = 'rA',
) =>
  (service as any).assertTenant(
    { $queryRawUnsafe: (service as any).prisma.$queryRawUnsafe },
    {
      tbl: c.tbl,
      pk: { id: 'x' },
      pkKey: 'x',
      op: c.op,
      row: c.row ?? null,
      ts: '2026-12-15T10:00:00Z',
    },
    meta,
    anchor,
  );

describe('sync tenant guard', () => {
  it('accepts a row that resolves to the anchor restaurant', async () => {
    const { service } = svc([{ tenant: 'rA' }]);
    await expect(
      call(service, { tbl: 'orders', op: 'U', row: { id: 'x' } }),
    ).resolves.toBeUndefined();
  });

  it('rejects a row that belongs to another restaurant', async () => {
    const { service } = svc([{ tenant: 'rB' }]);
    await expect(
      call(service, { tbl: 'orders', op: 'U', row: { id: 'x' } }),
    ).rejects.toThrow(/another restaurant/);
  });

  it('fails closed when the row has no tenant path at all', async () => {
    const { service } = svc([{ tenant: null }]);
    await expect(
      call(service, { tbl: 'orders', op: 'U', row: { id: 'x' } }),
    ).rejects.toThrow(/another restaurant/);
  });

  it("rejects a delete aimed at another restaurant's row", async () => {
    const { service } = svc([{ tenant: 'rB' }]);
    await expect(call(service, { tbl: 'orders', op: 'D' })).rejects.toThrow(
      /another restaurant/,
    );
  });

  it('treats a delete of a row this install does not hold as a harmless no-op', async () => {
    const { service } = svc([]);
    await expect(
      call(service, { tbl: 'orders', op: 'D' }),
    ).resolves.toBeUndefined();
  });

  it('never consults the resolver for tables that are global by design', async () => {
    const { service, query } = svc([{ tenant: 'rB' }]);
    await expect(
      call(service, { tbl: 'permissions', op: 'U', row: { id: 'x' } }),
    ).resolves.toBeUndefined();
    expect(query).not.toHaveBeenCalled();
  });

  it('does not restrict anything when no anchor is set (single-restaurant install)', async () => {
    const { service } = svc([{ tenant: 'rB' }]);
    // push() only passes an anchor when the server hosts more than one
    // restaurant. Without one, applyOne must never consult the tenant guard —
    // that is what keeps today's single-restaurant installs byte-identical.
    const spy = jest.spyOn(service as any, 'assertTenant');
    jest
      .spyOn(service as any, 'tableMeta')
      .mockResolvedValue(
        new Map([['orders', { pk: ['id'], cols: ['id', 'branchId'] }]]),
      );
    jest
      .spyOn(service as any, 'clampSkewed')
      .mockResolvedValue({ changes: [], clamped: [] });
    await (service as any).applyChanges([], { origin: 'dev', tieWins: false });
    expect(spy).not.toHaveBeenCalled();
  });
});
