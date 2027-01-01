/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/require-await -- hand-built Prisma fakes are the point */
/**
 * Regression for the OWASP pass 2026-12-27, findings C18 and C19.
 *
 *   C18  payroll shared the single `staff.manage` key with rostering, so any
 *        restaurant manager could download every colleague's salary slip, and a
 *        plain staff member had no way to see their own
 *   C19  a table could be forced to AVAILABLE with only `tables.view` +
 *        `orders.edit`, which closed the live guest session and killed the
 *        ordering QR mid-meal, with nothing in the audit log
 */

import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import {
  DEFAULT_ROLE_PERMISSIONS,
  permissionSatisfied,
  type StaffRole,
} from '@tellerklar-restaurant/types';
import { HrController } from './hr/hr.controller';
import { TablesService } from './tables/tables.service';
import { TablesController } from './tables/tables.controller';
import { PERMISSIONS_KEY } from '../common/decorators/permissions.decorator';

const PAYROLL = 'payroll.manage';

const permsOf = (method: string, controller: unknown): string[] =>
  Reflect.getMetadata(
    PERMISSIONS_KEY,
    (controller as Record<string, () => unknown>)[method],
  ) as string[];

// ─── C18 ────────────────────────────────────────────────────────────────────

describe('C18 payroll is not rostering', () => {
  const payrollRoutes = [
    'pay',
    'setPay',
    'runs',
    'run',
    'createRun',
    'finalize',
    'adjustLine',
    'payRun',
    'reopen',
    'exportCsv',
    'slip',
    'deleteRun',
  ];

  it('every payroll route reads salary data behind payroll.manage, not staff.manage', () => {
    for (const method of payrollRoutes) {
      const needed = permsOf(method, HrController.prototype);
      expect({ method, needed }).toEqual({
        method,
        needed: [PAYROLL],
      });
    }
  });

  it('rostering stays on staff.manage, so the split took nothing else away', () => {
    for (const method of ['shifts', 'createShift', 'deleteShift', 'leave']) {
      expect(permsOf(method, HrController.prototype)).toEqual(['staff.manage']);
    }
  });

  it('a shift planner no longer satisfies payroll.manage', () => {
    // RESTAURANT_MANAGER holds both today; a custom role with only the
    // rostering key is the case the split exists for.
    const rosteringOnly = ['staff.manage', 'attendance.manage'];
    expect(permissionSatisfied(rosteringOnly, 'staff.manage')).toBe(true);
    expect(permissionSatisfied(rosteringOnly, PAYROLL)).toBe(false);
  });

  it('the self-service route needs a login and no payroll permission', () => {
    expect(permsOf('mySlips', HrController.prototype)).toEqual([]);
  });

  it('the default bundles give payroll to the roles that already had staff.manage', () => {
    for (const role of [
      'OWNER',
      'ADMINISTRATOR',
      'RESTAURANT_MANAGER',
    ] as StaffRole[]) {
      expect({
        role,
        can: DEFAULT_ROLE_PERMISSIONS[role].includes(PAYROLL as never),
      }).toEqual({ role, can: true });
    }
    // Waiters and cashiers never had payroll and must not gain it.
    for (const role of [
      'WAITER',
      'CASHIER',
      'CHEF',
      'BARTENDER',
    ] as StaffRole[]) {
      expect({
        role,
        can: DEFAULT_ROLE_PERMISSIONS[role].includes(PAYROLL as never),
      }).toEqual({ role, can: false });
    }
  });
});

// ─── C19 ────────────────────────────────────────────────────────────────────

function tables(liveSession: boolean) {
  const auditCalls: any[] = [];
  const sessionUpdates: any[] = [];
  const tableUpdates: any[] = [];
  const prisma: any = {
    table: {
      findFirst: jest.fn(async () => ({ id: 't1', branchId: 'b1' })),
      update: jest.fn(async (a: any) => {
        tableUpdates.push(a);
        return { id: 't1', status: a.data.status };
      }),
    },
    order: { findFirst: jest.fn(async () => null) },
    tableSession: {
      findFirst: jest.fn(async () =>
        liveSession ? { id: 's1', status: 'ACTIVE' } : null,
      ),
      updateMany: jest.fn(async (a: any) => {
        sessionUpdates.push(a);
        return { count: 1 };
      }),
    },
  };
  const realtime = { emitToBranch: jest.fn() };
  const audit = {
    record: jest.fn(async (a: any) => {
      auditCalls.push(a);
    }),
  };
  return {
    svc: new TablesService(prisma, realtime as never, audit as never),
    auditCalls,
    sessionUpdates,
    tableUpdates,
  };
}

const waiter = { id: 'u1', permissions: ['tables.view', 'orders.edit'] };
const cashier = {
  id: 'u2',
  permissions: ['tables.view', 'orders.edit', 'table.session'],
};

describe('C19 setting a table free closes a live guest session', () => {
  it('refuses to kill a live session for a caller without table.session', async () => {
    const { svc, sessionUpdates } = tables(true);
    await expect(
      svc.updateTableStatus('b1', 't1', 'AVAILABLE', undefined, waiter),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(sessionUpdates).toHaveLength(0);
  });

  it('allows it for a caller who holds table.session, and writes the audit row', async () => {
    const { svc, auditCalls, sessionUpdates } = tables(true);
    await svc.updateTableStatus('b1', 't1', 'AVAILABLE', undefined, cashier);
    expect(sessionUpdates).toHaveLength(1);
    expect(auditCalls).toEqual([
      expect.objectContaining({
        userId: 'u2',
        action: 'table_session.closed',
        entityId: 't1',
      }),
    ]);
  });

  it('needs no permission and writes no audit row when there is no live session', async () => {
    const { svc, auditCalls } = tables(false);
    await svc.updateTableStatus('b1', 't1', 'AVAILABLE', undefined, waiter);
    expect(auditCalls).toHaveLength(0);
  });

  it('the status route itself still accepts the floor staff who work the tables', () => {
    // The permission on the route is unchanged on purpose: a waiter legitimately
    // sets tables free. What changed is that the *forced session close* is
    // checked against table.session and audited, inside the service.
    expect(permsOf('updateStatus', TablesController.prototype)).toEqual([
      'tables.view',
      'orders.edit',
    ]);
  });
});
