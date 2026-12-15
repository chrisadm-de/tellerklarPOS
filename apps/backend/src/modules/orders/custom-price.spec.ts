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
    {} as never, // audit
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never, // fiskaltrust-de
    {} as never, // referrals
  );

const svcWithAudit = (audit: { record: jest.Mock }) =>
  new OrdersService(
    {} as never, // prisma
    {} as never, // realtime
    {} as never, // giftCards
    {} as never, // inventory
    audit as never, // audit
    {} as never, // notifications
    {} as never, // marketing
    {} as never, // webhooks
    {} as never, // verifactu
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

  it('reports the menu price of the same portion alongside the typed one', () => {
    const line = buildLine(
      {
        menuItemId: 'm1',
        quantity: 2,
        modifierIds: [],
        portion: 'HALF',
        customPrice: 5,
      },
      true,
    ) as unknown as { priced: { lineTotal: number }; listUnitPrice: number };
    expect(Number(line.priced.lineTotal)).toBe(10);
    // Half of 100 is 60 in the fixture: the typed 5 must be recorded against 60.
    expect(Number(line.listUnitPrice)).toBe(60);
  });
});

// A typed price is a manual discount in substance. The sale itself books fine
// either way, so only an audit row can answer "who chose this figure?".
describe('auditTypedPrices', () => {
  const line = (unitPaid: number, listUnit: number, quantity = 1) => ({
    cartItem: { menuItemId: 'm1', quantity, modifierIds: [] },
    menuItem: { id: 'm1', name: 'Pizza (Half)' },
    priced: { lineTotal: unitPaid * quantity },
    listUnitPrice: listUnit,
  });

  it('writes nothing when every line is priced at the menu price', async () => {
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    await (svcWithAudit(audit) as any).auditTypedPrices(
      'b1',
      'o1',
      'u1',
      [line(60, 60), line(100, 100, 2)],
      'order.price_typed',
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records the deviation with both figures when staff typed a lower price', async () => {
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    await (svcWithAudit(audit) as any).auditTypedPrices(
      'b1',
      'o1',
      'u1',
      [line(5, 60, 2)],
      'order.price_typed',
    );
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        action: 'order.price_typed',
        entity: 'Order',
        entityId: 'o1',
        metadata: expect.objectContaining({
          branchId: 'b1',
          menuItemId: 'm1',
          quantity: 2,
          unitPriceCharged: 5,
          unitPriceList: 60,
          unitDifference: -55,
          lineDifference: -110,
        }) as unknown,
      }),
    );
  });

  it('does not fail the sale when the audit write fails', async () => {
    const audit = {
      record: jest.fn().mockRejectedValue(new Error('audit unavailable')),
    };
    await expect(
      (svcWithAudit(audit) as any).auditTypedPrices(
        'b1',
        'o1',
        'u1',
        [line(5, 60)],
        'order.price_typed',
      ),
    ).resolves.toBeUndefined();
  });
});
