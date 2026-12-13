/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access -- supertest bodies are untyped by design */
// The K1/K2 regressions proven over HTTP, not just at the pure-function level:
// a client may not hand the checkout a GIFT_CARD tender line (it would settle
// a bill with no money and no card debit), and gift-card issuance is capped and
// always attributable. Opt-in:
//   GIFT_TENDER_E2E=1 DATABASE_URL=... JWT_SECRET=x npx jest --config ./test/jest-e2e.json --runInBand gift-card-tender
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { GIFT_CARD_MAX_VALUE } from '@tellerklar-restaurant/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

const run = process.env.GIFT_TENDER_E2E ? describe : describe.skip;
const BRANCH = 'demo-branch';
const q = `?branchId=${BRANCH}`;
const tag = randomUUID().slice(0, 6);

run('Gift card tender and issuance (e2e, real Postgres)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let agent: ReturnType<typeof request.agent>;
  let floorId: string;
  let itemId: string; // 100.00, no tax
  let seq = 0;

  const post = (p: string, b?: object) => agent.post(`/api/v1${p}`).send(b);
  const get = (p: string) => agent.get(`/api/v1${p}`);

  /** A fresh OPEN dine-in bill for exactly 100.00. */
  const openBill = async () => {
    const t = await post(`/tables${q}`, {
      floorId,
      number: `T${++seq}-${tag}`,
      capacity: 2,
    }).expect(201);
    const o = await post(`/orders${q}`, {
      type: 'DINE_IN',
      tableId: t.body.id,
      items: [{ menuItemId: itemId, quantity: 1, modifierIds: [] }],
    }).expect(201);
    return o.body.id as string;
  };

  const order = async (id: string) =>
    prisma.order.findUniqueOrThrow({
      where: { id },
      include: { payments: true },
    });

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 60,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = mod.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api', { exclude: [] });
    await app.init();
    prisma = app.get(PrismaService);
    agent = request.agent(app.getHttpServer());
    await agent
      .post('/api/v1/auth/login')
      .send({ email: 'owner@demo.local', password: 'Password123!' })
      .expect(201);
    floorId = (await get(`/tables/floors${q}`).expect(200)).body[0].id;
    const cats = (await get(`/menu/categories${q}`).expect(200)).body;
    itemId = (
      await post(`/menu/items${q}`, {
        categoryId: cats[0].id,
        name: `Tender dish ${tag}`,
        price: 100,
        taxRatePercent: 0,
      }).expect(201)
    ).body.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses a GIFT_CARD tender line that would settle the bill for free', async () => {
    const id = await openBill();
    const res = await post(`/orders/${id}/checkout${q}`, {
      requestId: randomUUID(),
      payments: [{ method: 'GIFT_CARD', amount: 100 }],
    });
    expect(res.status).toBe(400);

    // The bill is untouched: still open, no payment row, nothing paid.
    const after = await order(id);
    expect(after.status).toBe('OPEN');
    expect(after.payments).toHaveLength(0);
  });

  it('refuses a GIFT_CARD line mixed with real tender', async () => {
    const id = await openBill();
    const res = await post(`/orders/${id}/checkout${q}`, {
      requestId: randomUUID(),
      payments: [
        { method: 'CASH', amount: 10 },
        { method: 'GIFT_CARD', amount: 90 },
      ],
    });
    expect(res.status).toBe(400);
    expect((await order(id)).status).toBe('OPEN');
  });

  it('still settles through a real gift card code and debits exactly that card', async () => {
    const card = (
      await post(`/gift-cards${q}`, { initialValue: 60 }).expect(201)
    ).body as { id: string; code: string };
    const id = await openBill();
    await post(`/orders/${id}/checkout${q}`, {
      requestId: randomUUID(),
      giftCardCode: card.code,
      payments: [{ method: 'CASH', amount: 40 }],
    }).expect(201);

    expect((await order(id)).status).toBe('PAID');
    const row = await prisma.giftCard.findUniqueOrThrow({
      where: { id: card.id },
    });
    expect(Number(row.balance)).toBe(0);
    const redemption = await prisma.giftCardRedemption.findFirstOrThrow({
      where: { orderId: id },
    });
    expect(Number(redemption.amount)).toBe(60);
  });

  it('refuses to issue a card above the ceiling', async () => {
    const res = await post(`/gift-cards${q}`, {
      initialValue: GIFT_CARD_MAX_VALUE + 1,
    });
    expect(res.status).toBe(400);
  });

  it('issues at the ceiling and writes an attributable audit row', async () => {
    const card = (
      await post(`/gift-cards${q}`, {
        initialValue: GIFT_CARD_MAX_VALUE,
      }).expect(201)
    ).body as { id: string; code: string; initialValue: string };
    expect(Number(card.initialValue)).toBe(GIFT_CARD_MAX_VALUE);

    const audit = await prisma.auditLog.findFirst({
      where: { action: 'gift_card.issued', entityId: card.id },
    });
    expect(audit).not.toBeNull();
    expect(audit?.userId).toBeTruthy();
    expect(audit?.metadata).toMatchObject({
      branchId: BRANCH,
      initialValue: GIFT_CARD_MAX_VALUE,
    });
  });
});
