/* eslint-disable @typescript-eslint/no-unsafe-return -- hand-built Prisma/jest mocks */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call -- hand-built Prisma rows */
import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';

const svc = () =>
  new OrdersService(
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never, // fiskaltrust-de
    {} as never, // referrals
  );

const menuItem = {
  id: 'm1',
  name: 'Pizza',
  price: 100,
  halfPrice: 60,
  taxRatePercent: 10,
} as never;

const buildLine = (cartItem: Record<string, unknown>, allow: boolean) =>
  (svc() as any).buildLine(
    cartItem,
    new Map([['m1', menuItem]]),
    new Map(),
    'INCLUSIVE',
    allow,
  );

// A guest-facing or permission-less caller must never be able to type a line
// price (BSI APP.3.1.A3 / CON.8.A9): the price is the server's, not the
// client's. Staff-priced portions are gated behind the explicit flag the
// orders controller sets from the discounts.apply permission.
describe('buildLine custom price gating', () => {
  it('rejects a client-typed CUSTOM price when the gate is closed', () => {
    expect(() =>
      buildLine(
        {
          menuItemId: 'm1',
          quantity: 1,
          modifierIds: [],
          portion: 'CUSTOM',
          customPrice: 1,
        },
        false,
      ),
    ).toThrow(BadRequestException);
  });

  it('rejects a client-typed price on HALF/FULL when the gate is closed (no silent fallback to menu price)', () => {
    expect(() =>
      buildLine(
        {
          menuItemId: 'm1',
          quantity: 1,
          modifierIds: [],
          portion: 'HALF',
          customPrice: 1,
        },
        false,
      ),
    ).toThrow(BadRequestException);
  });

  it('rejects a client-typed price on the base portion when the gate is closed', () => {
    expect(() =>
      buildLine(
        { menuItemId: 'm1', quantity: 1, modifierIds: [], customPrice: 1 },
        false,
      ),
    ).toThrow(BadRequestException);
  });

  it('accepts a staff-typed CUSTOM price when the gate is open', () => {
    const line = buildLine(
      {
        menuItemId: 'm1',
        quantity: 1,
        modifierIds: [],
        portion: 'CUSTOM',
        customPrice: 7,
      },
      true,
    );
    expect(
      Number((line as { priced: { lineTotal: number } }).priced.lineTotal),
    ).toBe(7);
  });
});
