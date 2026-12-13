/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/require-await -- hand-built Prisma fakes */
import { BadRequestException } from '@nestjs/common';
import { GIFT_CARD_MAX_VALUE } from '@tellerklar-restaurant/types';
import { GiftCardsService } from './gift-cards.service';

function setup() {
  const created: any[] = [];
  const audits: any[] = [];
  const prisma: any = {
    customer: {
      findFirst: jest.fn(async ({ where }: any) =>
        where.id === 'cust-in-branch' ? { id: where.id } : null,
      ),
    },
    giftCard: {
      create: jest.fn(async ({ data }: any) => {
        const row = { id: 'gc1', ...data };
        created.push(row);
        return row;
      }),
    },
  };
  const audit: any = {
    record: jest.fn(async (input: any) => {
      audits.push(input);
    }),
  };
  const svc = new GiftCardsService(prisma, audit);
  return { svc, created, audits, prisma };
}

describe('gift card issuance', () => {
  it('refuses a value above the ceiling even when the route-level schema is bypassed', async () => {
    const { svc, created } = setup();
    await expect(
      svc.issue('b1', 'u1', { initialValue: GIFT_CARD_MAX_VALUE + 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(created).toHaveLength(0);
  });

  it('refuses a non-positive value', async () => {
    const { svc, created } = setup();
    await expect(
      svc.issue('b1', 'u1', { initialValue: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(created).toHaveLength(0);
  });

  it('issues a card at the ceiling and records an attributable audit row', async () => {
    const { svc, audits, created } = setup();
    const card = await svc.issue('b1', 'u1', {
      initialValue: GIFT_CARD_MAX_VALUE,
    });
    expect(created).toHaveLength(1);
    expect(Number(card.balance)).toBe(GIFT_CARD_MAX_VALUE);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      userId: 'u1',
      action: 'gift_card.issued',
      entity: 'GiftCard',
      entityId: 'gc1',
      metadata: { branchId: 'b1', initialValue: GIFT_CARD_MAX_VALUE },
    });
  });

  it('refuses a customer from another branch before any card is created', async () => {
    const { svc, created } = setup();
    await expect(
      svc.issue('b1', 'u1', { initialValue: 50, customerId: 'cust-elsewhere' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(created).toHaveLength(0);
  });
});
