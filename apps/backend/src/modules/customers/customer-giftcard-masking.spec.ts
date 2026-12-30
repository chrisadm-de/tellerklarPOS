import { CustomersService, maskGiftCardCode } from './customers.service';

/**
 * Regression for the OWASP pass 2026-12-27 finding V8: `getById` included
 * `giftCards: true` with no projection, so GET /v1/customers/:id returned each
 * card's `code` and `balance` to every `customers.manage` holder. The code is
 * what a card is spent with, so a customer record became a list of redeemable
 * values — far beyond the customer PII the endpoint is for.
 *
 * Two things must hold: the query projects the card (no bare `true`), and the
 * code is masked on the way out even if the projection ever widens again.
 */

/** What Prisma returns for the projection the service asks for. */
const selectedCard = {
  id: 'g1',
  code: 'A1B2C3D4E5F6',
  initialValue: 50,
  balance: 15,
  isActive: true,
  createdAt: new Date('2026-12-01'),
};

type FindFirstArg = { include: { giftCards: unknown } };

function fixture(cards: Record<string, unknown>[] = [selectedCard]) {
  // Typed argument so the recorded call is the real query, not `undefined`.
  const findFirst = jest.fn((args: FindFirstArg) => {
    void args.include;
    return Promise.resolve({
      id: 'c1',
      branchId: 'b1',
      name: 'Ada',
      orders: [],
      addresses: [],
      giftCards: cards,
    });
  });
  return { prisma: { customer: { findFirst } }, findFirst };
}

describe('customer gift card projection', () => {
  it('projects the card instead of including the whole row', async () => {
    const { prisma, findFirst } = fixture();
    await new CustomersService(prisma as never).getById('b1', 'c1');

    const arg = findFirst.mock.calls[0][0];
    // `true` is the shape of the bug: it hands out every column.
    expect(arg.include.giftCards).not.toBe(true);
    const projection = arg.include.giftCards as {
      select?: Record<string, unknown>;
    };
    expect(projection.select).toMatchObject({
      id: true,
      balance: true,
      initialValue: true,
    });
  });

  it('masks the code even when the projection returns it', async () => {
    const { prisma } = fixture();
    const out = await new CustomersService(prisma as never).getById('b1', 'c1');
    expect(out.giftCards[0].code).not.toBe('A1B2C3D4E5F6');
    expect(out.giftCards[0].code).toBe('••••E5F6');
  });

  it('keeps the balance the customer page renders', async () => {
    const { prisma } = fixture();
    const out = await new CustomersService(prisma as never).getById('b1', 'c1');
    expect(out.giftCards[0]).toMatchObject({
      id: 'g1',
      initialValue: 50,
      balance: 15,
      isActive: true,
    });
  });

  it('leaves the rest of the customer payload alone', async () => {
    const { prisma } = fixture([] as never);
    const out = await new CustomersService(prisma as never).getById('b1', 'c1');
    expect(out).toMatchObject({ id: 'c1', name: 'Ada' });
    expect(out.giftCards).toEqual([]);
  });

  it('masks short and empty codes without leaking them', () => {
    expect(maskGiftCardCode('AB')).toBe('••••');
    expect(maskGiftCardCode('')).toBe('••••');
    expect(maskGiftCardCode('ABCDE')).toBe('••••BCDE');
  });
});
