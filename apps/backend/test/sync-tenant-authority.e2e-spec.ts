import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from './../src/prisma/prisma.service';
import { SyncService } from './../src/sync/sync.service';

/**
 * Regression for the OWASP pass 2026-12-27 findings V1/V2/V3, run against one
 * real Postgres database (no HTTP shim needed — the peer protocol is exercised
 * at the service boundary, which is where the guards live):
 *
 *  V2  pull() returned every row of sync_changes, so a peer holding the shared
 *      key received other restaurants' orders/payments/customers.
 *  V3  assertTenant() resolved the tenant of the INCOMING row only, so a peer
 *      could take over a foreign row by re-sending its id with its own branchId.
 *  V1  users/roles are synced tables and the push is a whole-row upsert, so a
 *      peer could set its own roleId to OWNER, deactivate the owner, or re-grant
 *      itself permissions.
 *
 * Opt-in:
 *   SYNC_TENANT_E2E=1 DATABASE_URL=... JWT_SECRET=x \
 *     npx jest --config ./test/jest-e2e.json --runInBand sync-tenant-authority
 *
 * The database must be migrated and seeded (it needs the demo restaurant plus a
 * second restaurant created below) and MUST NOT be a production database.
 */
const run = process.env.SYNC_TENANT_E2E ? describe : describe.skip;
jest.setTimeout(120_000);

run('sync peer: tenant isolation and account authority', () => {
  const KEY = 'k'.repeat(24) + randomBytes(4).toString('hex');
  const tag = randomUUID().slice(0, 6);
  let prisma: PrismaService;
  let sync: SyncService;
  let demoBranchId: string;
  let demoOwnerId: string;
  let ownerRoleId: string;
  let waiterRoleId: string;
  let foreignRestaurantId: string;
  let foreignBranchId: string;
  let foreignOrderId: string;

  beforeAll(async () => {
    process.env.JWT_SECRET ||= randomBytes(32).toString('hex');
    prisma = new PrismaService();
    await prisma.$connect();
    sync = new SyncService(prisma);

    // This process is the sync server: sets role=server, enabled=true, apiKey.
    process.env.SYNC_API_KEY = KEY;
    await sync.onModuleInit();
    delete process.env.SYNC_API_KEY;

    const demo = await prisma.restaurant.findFirstOrThrow({
      where: { id: 'demo-restaurant' },
    });
    demoBranchId = (
      await prisma.branch.findFirstOrThrow({
        where: { restaurantId: demo.id },
      })
    ).id;
    const demoOwner = await prisma.user.findFirstOrThrow({
      where: { restaurantId: demo.id, email: 'owner@demo.local' },
    });
    demoOwnerId = demoOwner.id;
    ownerRoleId = (
      await prisma.role.findFirstOrThrow({
        where: { restaurantId: demo.id, name: 'OWNER' },
      })
    ).id;
    waiterRoleId = (
      await prisma.role.findFirstOrThrow({
        where: { restaurantId: demo.id, name: 'WAITER' },
      })
    ).id;

    // A second restaurant is what makes tenantAnchor() non-null; on the shipped
    // single-restaurant install the filter is a no-op by design.
    const r = await prisma.restaurant.create({
      data: { name: `Foreign ${tag}`, currency: 'EUR' },
    });
    foreignRestaurantId = r.id;
    const b = await prisma.branch.create({
      data: { restaurantId: r.id, name: `Foreign branch ${tag}`, address: 'x' },
    });
    foreignBranchId = b.id;
    const role = await prisma.role.create({
      data: {
        restaurantId: r.id,
        name: 'OWNER',
        label: 'Owner',
        isSystem: true,
      },
    });
    const owner = await prisma.user.create({
      data: {
        restaurantId: r.id,
        roleId: role.id,
        name: 'Foreign owner',
        email: `foreign-${tag}@example.test`,
        passwordHash: '!',
        isActive: true,
      },
    });
    const o = await prisma.order.create({
      data: {
        branchId: b.id,
        orderNumber: `FOR-${tag}`,
        createdById: owner.id,
        subtotal: 42,
        totalAmount: 42,
        notes: 'foreign secret',
      },
    });
    foreignOrderId = o.id;
  });

  afterAll(async () => {
    // Cascades take the foreign restaurant, its branch, role, user and order.
    await prisma.restaurant
      .delete({ where: { id: foreignRestaurantId } })
      .catch(() => undefined);
    await prisma.$disconnect();
  });

  // Postgres renders jsonb::text as `{"id": "x"}` (space after the colon) while
  // JSON.stringify gives `{"id":"x"}`. A real peer echoes the pkKey it was given
  // on pull, so the fixtures read the stored text instead of guessing it — and
  // the assertions compare parsed JSON, never the two spellings.
  const storedPkKey = async (tbl: string, id: string): Promise<string> => {
    const rows = await prisma.$queryRawUnsafe<{ pkKey: string }[]>(
      `SELECT "pkKey" FROM sync_changes WHERE tbl = $1 AND "pkKey"::jsonb = $2::jsonb
        ORDER BY seq DESC LIMIT 1`,
      tbl,
      JSON.stringify({ id }),
    );
    if (!rows.length) throw new Error(`no log row for ${tbl} ${id}`);
    return rows[0].pkKey;
  };
  const samePk = (a: string, id: string) => {
    const p = JSON.parse(a) as Record<string, unknown>;
    return p.id === id;
  };

  // Whole-row change as a peer would send it: read the real row so every
  // NOT NULL column is present, then apply the attacker's edit.
  const changeFor = async (
    tbl: string,
    id: string,
    mutate: (row: Record<string, unknown>) => Record<string, unknown>,
  ) => {
    const [found] = await prisma.$queryRawUnsafe<
      { row: Record<string, unknown> }[]
    >(`SELECT to_jsonb(x) AS row FROM "${tbl}" x WHERE (x.id) = ($1)`, id);
    if (!found) throw new Error(`${tbl} ${id} not found`);
    const row = mutate(found.row);
    return {
      tbl,
      pk: { id },
      pkKey: await storedPkKey(tbl, id),
      op: 'U' as const,
      row,
      // Ahead of any local write this test makes, but far inside the 5-minute
      // clock-skew clamp, so last-writer-wins accepts the change instead of
      // treating it as a tie (a tie is won by the server, which would let a
      // missing guard look correct).
      ts: new Date(Date.now() + 2_000).toISOString(),
    };
  };

  describe('V2 — pull only returns the peer own restaurant', () => {
    it('hides another restaurant rows from the change log', async () => {
      // Make sure the foreign order is in the log (triggers only run with sync on).
      await prisma.$executeRawUnsafe(
        `UPDATE orders SET notes = $1 WHERE id = $2`,
        'foreign secret v2',
        foreignOrderId,
      );
      const logged = await prisma.$queryRawUnsafe<{ n: bigint }[]>(
        `SELECT count(*) AS n FROM sync_changes WHERE tbl = 'orders' AND "pkKey"::jsonb = $1::jsonb`,
        JSON.stringify({ id: foreignOrderId }),
      );
      expect(Number(logged[0].n)).toBeGreaterThan(0);

      const page = await sync.pull(0n, `peer-${tag}-a`, 5000);
      const leaked = page.changes.filter(
        (c) => c.tbl === 'orders' && samePk(c.pkKey, foreignOrderId),
      );
      expect(leaked).toEqual([]);
    });

    it('still returns this restaurant rows', async () => {
      const own = await prisma.order.create({
        data: {
          branchId: demoBranchId,
          orderNumber: `OWN-${tag}`,
          createdById: demoOwnerId,
          subtotal: 5,
          totalAmount: 5,
          notes: 'own row',
        },
      });
      const page = await sync.pull(0n, `peer-${tag}-b`, 5000);
      const seen = page.changes.filter(
        (c) => c.tbl === 'orders' && samePk(c.pkKey, own.id),
      );
      expect(seen.length).toBeGreaterThan(0);
      await prisma.order
        .delete({ where: { id: own.id } })
        .catch(() => undefined);
    });
  });

  describe('V3 — a foreign row cannot be taken over by re-sending its id', () => {
    it('refuses an update that points a foreign order at this restaurant', async () => {
      const change = await changeFor('orders', foreignOrderId, (row) => ({
        ...row,
        branchId: demoBranchId,
        notes: 'hijacked',
      }));
      const result = await sync.push(`peer-${tag}-c`, [change]);

      expect(result.conflicts.length).toBe(1);
      expect(result.applied).toBe(0);
      const after = await prisma.order.findUniqueOrThrow({
        where: { id: foreignOrderId },
      });
      expect(after.branchId).toBe(foreignBranchId);
      expect(after.notes).not.toBe('hijacked');
    });
  });

  describe('V1 — a peer may add accounts but not decide what they may do', () => {
    it('keeps the existing roleId when a peer pushes the OWNER role', async () => {
      const change = await changeFor('users', demoOwnerId, (row) => ({
        ...row,
        roleId: ownerRoleId,
        isActive: true,
      }));
      // Make the target a waiter first, so "unchanged" is a visible assertion.
      await prisma.user.update({
        where: { id: demoOwnerId },
        data: { roleId: waiterRoleId },
      });
      await sync.push(`peer-${tag}-d`, [change]);
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: demoOwnerId },
      });
      expect(after.roleId).toBe(waiterRoleId);
      await prisma.user.update({
        where: { id: demoOwnerId },
        data: { roleId: ownerRoleId },
      });
    });

    it('ignores an isActive=false pushed against the owner', async () => {
      const change = await changeFor('users', demoOwnerId, (row) => ({
        ...row,
        isActive: false,
      }));
      await sync.push(`peer-${tag}-e`, [change]);
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: demoOwnerId },
      });
      expect(after.isActive).toBe(true);
    });

    it('refuses a pushed role_permissions row outright', async () => {
      const perm = await prisma.permission.findFirstOrThrow({
        where: { key: 'settings.manage' },
      });
      const result = await sync.push(`peer-${tag}-f`, [
        {
          tbl: 'role_permissions',
          pk: { roleId: waiterRoleId, permissionId: perm.id },
          pkKey: JSON.stringify({
            roleId: waiterRoleId,
            permissionId: perm.id,
          }),
          op: 'U',
          row: { roleId: waiterRoleId, permissionId: perm.id },
          ts: new Date(Date.now() + 2_000).toISOString(),
        },
      ]);
      expect(result.conflicts.length).toBe(1);
      const granted = await prisma.rolePermission.findFirst({
        where: { roleId: waiterRoleId, permissionId: perm.id },
      });
      expect(granted).toBeNull();
    });

    // Found by the fixture of this very spec on 2026-12-27: the scrubbed row
    // arrives without passwordHash, jsonb_populate_record fills NULL and the
    // ON CONFLICT set used to write it — so a peer push of its own user row
    // replaced the real hash with the '!' placeholder and locked the account
    // out. The same applied to kioskToken/qrToken/device tokens.
    it('never blanks the stored credential of an existing account', async () => {
      const before = await prisma.user.findUniqueOrThrow({
        where: { id: demoOwnerId },
      });
      expect(before.passwordHash).not.toBe('!');

      // A peer may push a legitimate change to its own user row...
      const change = await changeFor('users', demoOwnerId, (row) => {
        const next: Record<string, unknown> = {
          ...row,
          name: `Renamed ${tag}`,
        };
        delete next.passwordHash; // as sync_clean_row delivers it
        return next;
      });
      const result = await sync.push(`peer-${tag}-h`, [change]);
      expect(result.conflicts).toEqual([]);

      // ...the name applies, the credential does not get wiped.
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: demoOwnerId },
      });
      expect(after.name).toBe(`Renamed ${tag}`);
      expect(after.passwordHash).toBe(before.passwordHash);
    });

    it('refuses a role row pushed by a peer', async () => {
      const change = await changeFor('roles', waiterRoleId, (row) => ({
        ...row,
        name: 'WAITER',
        label: 'Renamed by peer',
      }));
      const result = await sync.push(`peer-${tag}-g`, [change]);
      expect(result.conflicts.length).toBe(1);
      const after = await prisma.role.findUniqueOrThrow({
        where: { id: waiterRoleId },
      });
      expect(after.label).not.toBe('Renamed by peer');
    });
  });
});
