/* eslint-disable @typescript-eslint/require-await -- hand-built Prisma fakes are the point */
/**
 * Regression for the OWASP pass 2026-12-27, findings C20 and C21.
 *
 *   C20  `GET /v1/public/menu/:qrToken` was the unauthenticated public route
 *        without `@Throttle`, so it inherited the app-wide 300/min bucket that
 *        is meant for a signed-in staff client
 *   C21  stale-placeholder recovery deleted by id after a check, so a key the
 *        winner confirmed in between was deleted and the following retry
 *        created a second order
 */

import 'reflect-metadata';
import { Prisma } from '@prisma/client';
import type { AllergensService } from '../allergens/allergens.service';
import type { NotificationsService } from '../../notifications/notifications.service';
import type { OrdersService } from '../orders/orders.service';
import type { GatewayPaymentsService } from '../../payment-gateways/gateway-payments.service';
import type { PaymentGatewaysService } from '../../payment-gateways/payment-gateways.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RatingsService } from '../ratings/ratings.service';
import type { RealtimeGateway } from '../../realtime/realtime.gateway';
import type { TableSessionsService } from '../tables/table-sessions.service';
import { PublicMenuController } from './public-menu.controller';
import { PublicMenuService } from './public-menu.service';

const LIMIT = 'THROTTLER:LIMITdefault';
const TTL = 'THROTTLER:TTLdefault';

const throttleOf = (method: string) => {
  const handler = (
    PublicMenuController.prototype as unknown as Record<string, object>
  )[method];
  return {
    limit: Reflect.getMetadata(LIMIT, handler) as number | undefined,
    ttl: Reflect.getMetadata(TTL, handler) as number | undefined,
  };
};

describe('C20 every unauthenticated public menu route is throttled', () => {
  // The whole controller is reachable with no account, so nothing here may
  // fall back to the 300/min staff bucket.
  const routes = [
    'getMenu',
    'createOrder',
    'payOnline',
    'payCash',
    'joinSession',
    'sessionState',
    'getStatus',
    'createRequest',
  ];

  it('none of them inherits the app-wide default', () => {
    for (const route of routes) {
      expect({ route, limit: throttleOf(route).limit }).not.toEqual({
        route,
        limit: undefined,
      });
    }
  });

  it('the menu route the finding names carries an explicit limit', () => {
    expect(throttleOf('getMenu')).toEqual({ limit: 60, ttl: 60_000 });
  });

  it('the 8 s status poll is the loosest, since it is the most frequent guest call', () => {
    const status = throttleOf('getStatus').limit as number;
    const menu = throttleOf('getMenu').limit as number;
    expect(status).toBeGreaterThan(menu);
    // 7.5 requests/min per polling device; the ceiling has to stay above that.
    expect(status).toBeGreaterThanOrEqual(60);
  });

  it('every limit is below the staff default, so none of them is a no-op', () => {
    for (const route of routes) {
      expect({
        route,
        below: (throttleOf(route).limit as number) < 300,
      }).toEqual({ route, below: true });
    }
  });

  it('a window is always declared alongside the limit', () => {
    for (const route of routes) {
      expect({ route, ttl: throttleOf(route).ttl }).toEqual({
        route,
        ttl: 60_000,
      });
    }
  });
});

// ─── C21 ────────────────────────────────────────────────────────────────────

/**
 * Drives the private claimKey through the public createOrder path, because the
 * race is about what claimKey does to a row another request already confirmed.
 *
 * The fake models the interleaving directly: the row looks stale at inspection
 * time, and by the time the recycle is attempted the winner has written the
 * real order id.
 */
function harness(opts: {
  confirmedDuringRecycle: boolean;
  stalePlaceholder?: string;
}) {
  const placeholder = opts.stalePlaceholder ?? 'pending:stale-1';
  const calls = {
    deleteMany: [] as unknown[],
    delete: [] as unknown[],
    findUnique: 0,
  };

  // First findUnique is the inspection (stale placeholder), later ones reflect
  // the world after the winner confirmed.
  const confirmedRow = {
    id: 'k1',
    orderId: 'order-42',
    createdAt: new Date(0),
  };
  const staleRow = {
    id: 'k1',
    orderId: placeholder,
    // Older than the 60 s staleness window.
    createdAt: new Date(Date.now() - 120_000),
  };

  const prisma: any = {
    publicOrderKey: {
      // A real Prisma error: claimKey narrows with `instanceof`, so a lookalike
      // object would bypass the duplicate path and fail the test for the wrong
      // reason.
      create: jest.fn().mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('unique constraint', {
          code: 'P2002',
          clientVersion: 'test',
        }),
      ),
      findUnique: jest.fn(async () => {
        calls.findUnique += 1;
        return calls.findUnique === 1 ? staleRow : confirmedRow;
      }),
      // Conditional recycle: 0 rows when the winner confirmed first, which is
      // exactly the interleaving the finding describes.
      deleteMany: jest.fn(async (a: unknown) => {
        calls.deleteMany.push(a);
        return { count: opts.confirmedDuringRecycle ? 0 : 1 };
      }),
      delete: jest.fn(async (a: unknown) => {
        calls.delete.push(a);
        return undefined;
      }),
      updateMany: jest.fn(async () => ({ count: 1 })),
      update: jest.fn(async () => undefined),
    },
  };

  // A real instance, so claimKey runs as it does in production with only the
  // Prisma client faked — the same shape the existing idempotency spec uses.
  const svc = new PublicMenuService(
    prisma as PrismaService,
    {} as OrdersService,
    {} as NotificationsService,
    {} as RealtimeGateway,
    {} as PaymentGatewaysService,
    {} as GatewayPaymentsService,
    {} as TableSessionsService,
    {} as RatingsService,
    {} as AllergensService,
  );
  // claimKey is private; narrow just that one method. Bound to the instance on
  // purpose — destructuring it off `svc` would drop `this` and every call would
  // read `this.prisma` as undefined.
  const claimKey = (
    svc as unknown as {
      claimKey: (branchId: string, key: string) => Promise<string | null>;
    }
  ).claimKey.bind(svc) as (
    branchId: string,
    key: string,
  ) => Promise<string | null>;

  return { claimKey, calls };
}

describe('C21 recycling a stale placeholder must not delete a confirmed key', () => {
  it('recycles conditionally on the placeholder it inspected, never by bare id', async () => {
    const { claimKey, calls } = harness({ confirmedDuringRecycle: false });
    const res = await claimKey('b1', 'k');

    // Recycle happened, and it matched the placeholder value as well as the id.
    expect(calls.deleteMany).toHaveLength(1);
    expect(res).toBeNull(); // second attempt lost the create race too
  });

  it('when the winner confirmed in between, the delete is a no-op and the caller is told "duplicate"', async () => {
    const { claimKey, calls } = harness({ confirmedDuringRecycle: true });
    const res = await claimKey('b1', 'k');

    expect(calls.deleteMany).toHaveLength(1);
    // null means "the key is taken by a finished order" — createOrder then
    // answers the retry from that order instead of creating a second one.
    expect(res).toBeNull();
    // The confirmed row must not have been removed by a bare-id delete.
    expect(calls.delete).toHaveLength(0);
  });

  it('the conditional filter carries both the id and the placeholder value', async () => {
    const { claimKey, calls } = harness({ confirmedDuringRecycle: true });
    await claimKey('b1', 'k');
    const where = (
      calls.deleteMany[0] as { where: { id?: string; orderId?: string } }
    ).where;
    expect(where).toHaveProperty('id');
    expect(where.orderId).toMatch(/^pending:/);
  });
});
