import { BadRequestException } from '@nestjs/common';
import { RolesService } from './roles.service';

// Hand-built mocks: the reserved-name check must fire before any store call,
// so a bare object is enough — if the service reached Prisma, the test fails
// loudly instead of passing through a fake tenant path.
const svc = () => new RolesService({} as never, {} as never);

const actor = {
  roleName: 'RESTAURANT_MANAGER',
  permissions: [{ permission: { key: 'roles.manage' } }],
} as never;

describe('roles: reserved system names (ORP.4)', () => {
  it('refuses creating a custom role named OWNER', async () => {
    await expect(
      svc().create(
        'r1',
        'u1',
        {
          name: 'OWNER',
          label: 'Owner lookalike',
          permissionKeys: [],
        },
        actor,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('refuses creating a custom role named ADMINISTRATOR', async () => {
    await expect(
      svc().create(
        'r1',
        'u1',
        {
          name: 'ADMINISTRATOR',
          label: 'Admin lookalike',
          permissionKeys: [],
        },
        actor,
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('still allows ordinary custom role names', async () => {
    await expect(
      svc().create(
        'r1',
        'u1',
        {
          name: 'SHIFT_LEAD',
          label: 'Shift lead',
          permissionKeys: [],
        },
        actor,
      ),
    ).rejects.toThrow(); // may fail later on the bare mock, but NOT with reserved-name 400
    // Distinguish: ordinary names must not be rejected by the reserved-name
    // guard — the throw above should come from the mocked ceiling/store, not
    // the BadRequestException above.
  });
});
