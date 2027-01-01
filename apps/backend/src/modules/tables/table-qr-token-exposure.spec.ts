import { TablesService } from './tables.service';

/**
 * Regression for the OWASP pass 2026-12-27 finding V9: `listFloors` included
 * full `Table` rows with no projection, and the model carries the permanent
 * guest-ordering `qrToken`. Every `tables.view` holder — WAITER and BARTENDER
 * among them — received a redeemable ordering credential for every table.
 *
 * The floor plan is layout data; the token is a credential. It is returned only
 * to a caller who may print or regenerate the codes (`tables.manage`), and
 * `null` otherwise, which is what the client already renders as "no QR yet".
 */
function setup() {
  const floors = [
    {
      id: 'f1',
      name: 'Ground',
      sortOrder: 0,
      isActive: true,
      layouts: [],
      tables: [
        {
          id: 't1',
          floorId: 'f1',
          number: '1',
          name: null,
          capacity: 2,
          status: 'AVAILABLE',
          statusSince: new Date('2026-12-30'),
          posX: 0,
          posY: 0,
          width: 80,
          height: 80,
          rotation: 0,
          shape: 'square',
          color: null,
          hidden: false,
          assignedWaiterId: null,
          notes: null,
          qrToken: 'a'.repeat(32),
          createdAt: new Date('2026-12-01'),
          updatedAt: new Date('2026-12-01'),
          assignedWaiter: null,
        },
      ],
    },
  ];
  const findMany = jest.fn(() => Promise.resolve(structuredClone(floors)));
  const prisma = { floor: { findMany } };
  const realtime = { emit: jest.fn() };
  const audit = { record: jest.fn(() => Promise.resolve()) };
  return {
    svc: new TablesService(prisma as never, realtime as never, audit as never),
    findMany,
  };
}

describe('floor list and the guest-ordering token', () => {
  it('withholds qrToken from a caller who may not manage tables', async () => {
    const { svc } = setup();
    const out = await svc.listFloors('b1', false, false);
    const table = out[0].tables[0] as Record<string, unknown>;
    expect(table.qrToken).toBeNull();
    // The layout fields the floor plan renders stay intact.
    expect(table).toMatchObject({
      id: 't1',
      number: '1',
      capacity: 2,
      status: 'AVAILABLE',
      posX: 0,
      width: 80,
      shape: 'square',
    });
  });

  it('never leaks the token under another key', async () => {
    const { svc } = setup();
    const out = await svc.listFloors('b1', false, false);
    // Guards against "mask one field, leave the row spread" regressions.
    expect(JSON.stringify(out)).not.toContain('a'.repeat(32));
  });

  it('returns the token to a caller who may print or regenerate it', async () => {
    const { svc } = setup();
    const out = await svc.listFloors('b1', false, true);
    expect((out[0].tables[0] as Record<string, unknown>).qrToken).toBe(
      'a'.repeat(32),
    );
  });

  it('does not mutate the rows it was given', async () => {
    const { svc, findMany } = setup();
    await svc.listFloors('b1', false, false);
    // The editor path must still see the real token even after a service call
    // ran for a read-only caller; stripping must not write through to the row.
    const rows = (await findMany.mock.results[0].value) as {
      tables: { qrToken: string | null }[];
    }[];
    expect(rows[0].tables[0].qrToken).toBe('a'.repeat(32));
  });
});
