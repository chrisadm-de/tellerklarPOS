/* eslint-disable @typescript-eslint/no-unsafe-member-access -- supertest bodies are untyped by design */
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { PrismaService } from './../src/prisma/prisma.service';

/**
 * Regression for the OWASP pass 2026-12-27 finding V4: the three menu PATCH
 * routes took `@Body() body: unknown` with no validation and the service spread
 * it straight into prisma.*.update({ data }), so `menu.manage` could write
 * branchId and move a row into another restaurant.
 *
 * Opt-in:
 *   MENU_PATCH_E2E=1 DATABASE_URL=... JWT_SECRET=x \
 *     npx jest --config ./test/jest-e2e.json --runInBand menu-patch-authority
 */
const run = process.env.MENU_PATCH_E2E ? describe : describe.skip;
const tag = randomUUID().slice(0, 6);

run('menu PATCH cannot rewrite tenancy (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let owner: ReturnType<typeof request.agent>;
  const branchA = 'demo-branch';
  let foreignRestaurantId: string;
  let foreignBranchId: string;
  let categoryA: string;
  let itemA: string;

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

    owner = request.agent(app.getHttpServer());
    await owner
      .post('/api/v1/auth/login')
      .send({ email: 'owner@demo.local', password: 'Password123!' })
      .expect(201);

    // A second restaurant to move a row into.
    const r = await prisma.restaurant.create({
      data: { name: `Menu foreign ${tag}`, currency: 'EUR' },
    });
    foreignRestaurantId = r.id;
    const b = await prisma.branch.create({
      data: {
        restaurantId: r.id,
        name: `Menu foreign branch ${tag}`,
        address: 'x',
      },
    });
    foreignBranchId = b.id;

    const cat = await prisma.menuCategory.create({
      data: { branchId: branchA, name: `Own cat ${tag}` },
    });
    categoryA = cat.id;
    const item = await prisma.menuItem.create({
      data: {
        branchId: branchA,
        categoryId: cat.id,
        name: `Own item ${tag}`,
        price: 7,
      },
    });
    itemA = item.id;
  });

  afterAll(async () => {
    await prisma.restaurant
      .delete({ where: { id: foreignRestaurantId } })
      .catch(() => undefined);
    await app.close();
  });

  const bad = (s: number) => s >= 400 && s < 500;

  it('rejects a PATCH that carries branchId on a category', async () => {
    const res = await owner
      .patch(`/api/v1/menu/categories/${categoryA}?branchId=${branchA}`)
      .send({ name: 'Renamed', branchId: foreignBranchId });
    expect(bad(res.status)).toBe(true);

    const after = await prisma.menuCategory.findUniqueOrThrow({
      where: { id: categoryA },
    });
    expect(after.branchId).toBe(branchA);
    expect(after.name).not.toBe('Renamed');
  });

  it('rejects a PATCH that carries branchId on an item', async () => {
    const res = await owner
      .patch(`/api/v1/menu/items/${itemA}?branchId=${branchA}`)
      .send({ name: 'Renamed', branchId: foreignBranchId });
    expect(bad(res.status)).toBe(true);

    const after = await prisma.menuItem.findUniqueOrThrow({
      where: { id: itemA },
    });
    expect(after.branchId).toBe(branchA);
    expect(after.name).not.toBe('Renamed');
  });

  // The positive control: a legitimate edit still works, so the fix did not
  // simply break the endpoint.
  it('still applies a legitimate rename', async () => {
    const res = await owner
      .patch(`/api/v1/menu/categories/${categoryA}?branchId=${branchA}`)
      .send({ name: `Renamed ${tag}` })
      .expect(200);
    expect(res.body.branchId).toBe(branchA);
    const after = await prisma.menuCategory.findUniqueOrThrow({
      where: { id: categoryA },
    });
    expect(after.name).toBe(`Renamed ${tag}`);
    expect(after.branchId).toBe(branchA);
  });
});
