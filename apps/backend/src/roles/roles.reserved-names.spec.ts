/* eslint-disable @typescript-eslint/require-await -- hand-built stubs */
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
import { BadRequestException } from '@nestjs/common';
import { STAFF_ROLES } from '@tellerklar-restaurant/types';
import type { SessionUser } from '@tellerklar-restaurant/types';
import type { AuditService } from '../audit/audit.service';
import type { PrismaService } from '../prisma/prisma.service';
import { RolesService } from './roles.service';

// Role names are a security signal in this codebase: the privilege ceiling, the
// last-active-owner guard and backup requireOwner all compare the literal string
// 'OWNER', and a name is immutable after creation. A custom role minted under a
// seeded name would therefore be treated as the real one everywhere. This pins
// the refusal so a later refactor cannot quietly drop it.
const owner: SessionUser = {
  id: 'u-owner',
  restaurantId: 'r1',
  roleId: 'role-owner',
  roleName: 'OWNER',
  permissions: ['*'],
} as unknown as SessionUser;

function setup() {
  const prisma = {
    role: {
      create: jest.fn(async (a: any) => ({ id: 'new', ...a.data })),
    },
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  return {
    svc: new RolesService(
      prisma as unknown as PrismaService,
      audit as unknown as AuditService,
    ),
    prisma,
  };
}

describe('custom roles cannot be minted under a system name', () => {
  it.each([...STAFF_ROLES])('refuses the seeded name %s', async (name) => {
    const { svc, prisma } = setup();
    await expect(
      svc.create(
        'r1',
        'u-owner',
        { name, label: 'X', permissionKeys: [] },
        owner,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.role.create).not.toHaveBeenCalled();
  });

  // OWNER is the one that matters most: it carries the instance-wide backup,
  // update and sync permissions.
  it('refuses OWNER specifically', async () => {
    const { svc } = setup();
    await expect(
      svc.create(
        'r1',
        'u-owner',
        { name: 'OWNER', label: 'Owner', permissionKeys: [] },
        owner,
      ),
    ).rejects.toThrow(/reserved/i);
  });

  it('allows a name that is not seeded', async () => {
    const { svc, prisma } = setup();
    await expect(
      svc.create(
        'r1',
        'u-owner',
        { name: 'SHIFT_LEAD', label: 'Shift lead', permissionKeys: [] },
        owner,
      ),
    ).resolves.toBeTruthy();
    expect(prisma.role.create).toHaveBeenCalled();
  });
});
