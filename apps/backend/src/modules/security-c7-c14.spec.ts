/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/require-await -- hand-built Prisma fakes are the point */
/**
 * Regression for the OWASP pass 2026-12-27, findings C7, C9, C10, C14.
 *
 *   C7   the base unit could be renamed while stock was held, silently
 *        reinterpreting every stored quantity
 *   C9   a pay profile is per person but was writable from one branch
 *   C10  an attendance correction was scoped to the tenant, not the branch
 *   C14  the operator-supplied S3 endpoint was used without an internal-address
 *        check
 */

import { BadRequestException } from '@nestjs/common';
import { InventoryService } from './inventory/inventory.service';
import { HrService } from './hr/hr.service';
import { AttendanceService } from './attendance/attendance.service';
import { BackupService } from '../backup/backup.service';

// ─── C7 ─────────────────────────────────────────────────────────────────────
function inventory(existing: Record<string, unknown>, holds: boolean) {
  const updates: any[] = [];
  const prisma: any = {
    ingredient: {
      findFirst: jest.fn(async (args: any) => {
        // The unit-change guard asks for a non-zero balance; the plain lookup
        // (getIngredient) asks by id only.
        if (args.where.currentStock) return holds ? { id: 'ing1' } : null;
        return existing;
      }),
      update: jest.fn(async (a: any) => {
        updates.push(a);
        return { id: 'ing1' };
      }),
    },
    stockBatch: {
      findFirst: jest.fn(async () => (holds ? { id: 'batch1' } : null)),
    },
    stockMovement: {
      findFirst: jest.fn(async () => (holds ? { id: 'mv1' } : null)),
    },
  };
  return { svc: new InventoryService(prisma, {} as never), updates };
}

describe('C7 changing the base unit while stock is held', () => {
  it('refuses a unit change on an item that still holds stock', async () => {
    const { svc, updates } = inventory(
      { id: 'ing1', branchId: 'b1', unit: 'KG', currentStock: 5 },
      true,
    );
    await expect(
      svc.updateIngredient('b1', 'ing1', { unit: 'G' } as never),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(updates).toHaveLength(0);
  });

  it('allows the same unit to be sent again (no-op, not a change)', async () => {
    const { svc, updates } = inventory(
      { id: 'ing1', branchId: 'b1', unit: 'KG', currentStock: 5 },
      true,
    );
    await svc.updateIngredient('b1', 'ing1', {
      unit: 'KG',
      name: 'Flour',
    } as never);
    expect(updates).toHaveLength(1);
  });

  it('allows a unit change on an item with nothing stored', async () => {
    const { svc, updates } = inventory(
      { id: 'ing1', branchId: 'b1', unit: 'KG', currentStock: 0 },
      false,
    );
    await svc.updateIngredient('b1', 'ing1', { unit: 'G' } as never);
    expect(updates).toHaveLength(1);
    expect(updates[0].data.unit).toBe('G');
  });

  it('leaves an unrelated edit alone even when stock is held', async () => {
    const { svc, updates } = inventory(
      { id: 'ing1', branchId: 'b1', unit: 'KG', currentStock: 5 },
      true,
    );
    await svc.updateIngredient('b1', 'ing1', { reorderLevel: 9 });
    expect(updates).toHaveLength(1);
  });
});

// ─── C9 ─────────────────────────────────────────────────────────────────────
function hr(targetBranches: string[], actorBranches: string[]) {
  const written: any[] = [];
  const prisma: any = {
    userBranch: {
      findFirst: jest.fn(async () => ({ userId: 'u1' })),
      findMany: jest.fn(async (args: any) => {
        // The service asks twice: for the target, then for the actor.
        const ids = args.where.userId === 'u1' ? targetBranches : actorBranches;
        return ids.map((branchId) => ({ branchId }));
      }),
    },
    staffPay: {
      upsert: jest.fn(async (a: any) => {
        written.push(a);
        return { userId: 'u1' };
      }),
    },
  };
  return { svc: new HrService(prisma, {} as never), written };
}

const pay = { payType: 'HOURLY' as const, rate: 14 };

describe('C9 setting pay for someone who works in another branch', () => {
  it('refuses when the actor is not responsible for every branch the person works in', async () => {
    const { svc, written } = hr(['b1', 'b2'], ['b1']);
    await expect(svc.setPay('b1', 'mgr1', 'u1', pay)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(written).toHaveLength(0);
  });

  it('allows it when the actor is in every branch the person works in', async () => {
    const { svc, written } = hr(['b1', 'b2'], ['b1', 'b2']);
    await svc.setPay('b1', 'mgr1', 'u1', pay);
    expect(written).toHaveLength(1);
    expect(written[0].where).toEqual({ userId: 'u1' });
  });

  it('allows the ordinary single-branch case', async () => {
    const { svc, written } = hr(['b1'], ['b1']);
    await svc.setPay('b1', 'mgr1', 'u1', pay);
    expect(written).toHaveLength(1);
  });
});

// ─── C10 ────────────────────────────────────────────────────────────────────
function attendance(found: boolean): Record<string, any> {
  const prisma: Record<string, any> = {
    attendance: {
      // Two different findFirst calls: the by-id lookup (the one under test)
      // and the overlap check afterwards. Returning the record for both made the
      // overlap check see a phantom conflicting shift, so it is keyed by the
      // where clause instead.
      // The by-id lookup is the only one carrying branchId AND branch; the overlap
      // check carries userId plus `id: { not: … }`. Keying on `where.branchId` is
      // therefore what tells them apart.
      findFirst: jest.fn(async (args: any) =>
        args.where.branchId !== undefined
          ? found
            ? {
                id: 'a1',
                branchId: 'b1',
                userId: 'u1',
                clockInAt: new Date('2026-06-01T08:00:00Z'),
                clockOutAt: null,
                note: null,
              }
            : null
          : null,
      ),
      // The audit row names the staff member, so the update is called with
      // include: WITH_USER and must answer with that relation.
      update: jest.fn(async () => ({
        id: 'a1',
        clockInAt: new Date('2026-06-01T09:00:00Z'),
        clockOutAt: null,
        note: null,
        user: { name: 'Anna' },
      })),
    },
    payrollRun: { findFirst: jest.fn(async () => null) },
    audit: { record: jest.fn(async () => undefined) },
  };
  return prisma;
}

describe('C10 an attendance correction is bound to its branch', () => {
  it('queries by branchId, not only by restaurantId', async () => {
    const prisma = attendance(true);
    const svc = new AttendanceService(
      prisma as never,
      {} as never,
      { record: jest.fn(async () => undefined) } as never,
    );
    await svc.correct('r1', 'b1', 'mgr1', 'a1', {
      clockInAt: new Date('2026-06-01T09:00:00Z'),
      reason: 'forgot to clock in',
    });
    expect(prisma.attendance.findFirst.mock.calls[0][0].where).toMatchObject({
      id: 'a1',
      branchId: 'b1',
      branch: { restaurantId: 'r1' },
    });
  });

  it('a record outside the branch is not found, so nothing is written', async () => {
    const prisma = attendance(false);
    const svc = new AttendanceService(
      prisma as never,
      {} as never,
      { record: jest.fn(async () => undefined) } as never,
    );
    await expect(
      svc.correct('r1', 'b1', 'mgr1', 'a1', {
        clockInAt: new Date('2026-06-01T09:00:00Z'),
        reason: 'nope',
      }),
    ).rejects.toThrow(/not found/i);
    expect(prisma.attendance.update).not.toHaveBeenCalled();
  });
});

// ─── C14 ────────────────────────────────────────────────────────────────────
type EndpointCheck = (endpoint: string) => Promise<void>;

/** The guard is private; the tests exercise it directly, so the cast lives here once. */
function endpointCheck(): EndpointCheck {
  const svc = new BackupService(
    {} as never,
    { record: jest.fn() } as never,
    { notify: jest.fn() } as never,
  );
  const check = (svc as unknown as { assertEndpointAllowed: EndpointCheck })
    .assertEndpointAllowed;
  // `Function.prototype.call` is untyped, so await it here rather than
  // returning its `any` straight out of the helper.
  return async (endpoint: string): Promise<void> => {
    await check.call(svc, endpoint);
  };
}

describe('C14 the S3 endpoint is checked before it is used', () => {
  it('refuses a loopback / metadata endpoint', async () => {
    await expect(
      endpointCheck()('http://169.254.169.254/latest/meta-data'),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a private IPv4 and a private IPv6 literal', async () => {
    const check = endpointCheck();
    await expect(check('https://10.0.0.5')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(check('https://[fd00::1]')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('accepts a public endpoint', async () => {
    await expect(
      endpointCheck()('https://s3.eu-central-1.amazonaws.com'),
    ).resolves.toBeUndefined();
  });

  it('refuses a non-http(s) scheme', async () => {
    await expect(endpointCheck()('file:///etc/passwd')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
