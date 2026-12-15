/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { ConflictException } from '@nestjs/common';
import type { AllergensService } from '../allergens/allergens.service';
import type { NotificationsService } from '../../notifications/notifications.service';
import type { OrdersService } from '../orders/orders.service';
import type { GatewayPaymentsService } from '../../payment-gateways/gateway-payments.service';
import type { PaymentGatewaysService } from '../../payment-gateways/payment-gateways.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { RatingsService } from '../ratings/ratings.service';
import type { RealtimeGateway } from '../../realtime/realtime.gateway';
import type { TableSessionsService } from '../tables/table-sessions.service';
import { PublicMenuService } from './public-menu.service';

// A retry of a guest order is answered from the idempotency row, and that row is
// scoped to the BRANCH, not the table — while the key itself is client-supplied.
// Returning "whatever order this key points at" would therefore hand any caller
// at any table in the branch another table's order: items, totals, the customer
// row and its payments, in a public unauthenticated response. These tests pin
// that a duplicate can only ever resolve to the caller's own table, which is the
// same restriction the kiosk path already applies with its `type: 'KIOSK'`
// filter.

const OWN_TABLE = 'table-1';
const OTHER_TABLE = 'table-9';

function setup(opts: {
  seen?: { orderId: string } | null;
  orderTableId?: string;
  requireTableSession?: boolean;
}) {
  const table = {
    id: OWN_TABLE,
    qrToken: 'qr-1',
    floor: {
      branchId: 'b1',
      branch: {
        id: 'b1',
        restaurantId: 'r1',
        name: 'Demo',
        currency: 'EUR',
        taxMode: 'INCLUSIVE',
        restaurant: {
          id: 'r1',
          requireTableSession: opts.requireTableSession ?? false,
          nfcTablesEnabled: false,
          autoTableSessions: false,
        },
      },
    },
  };
  const prisma = {
    table: { findUnique: jest.fn().mockResolvedValue(table) },
    publicOrderKey: {
      // A live key that belongs to a finished order -> claimKey returns null.
      create: jest.fn().mockRejectedValue(
        Object.assign(new Error('unique'), {
          code: 'P2002',
          constructor: { name: 'PrismaClientKnownRequestError' },
        }),
      ),
      findUnique: jest.fn().mockResolvedValue(opts.seen ?? null),
      delete: jest.fn().mockResolvedValue(undefined),
      update: jest.fn().mockResolvedValue(undefined),
    },
  };
  const ordersService = {
    getOrder: jest.fn().mockResolvedValue({
      id: 'o1',
      tableId: opts.orderTableId ?? OWN_TABLE,
      orderNumber: 'A-1',
    }),
  };
  const svc = new PublicMenuService(
    prisma as unknown as PrismaService,
    ordersService as unknown as OrdersService,
    {} as NotificationsService,
    {} as RealtimeGateway,
    {} as PaymentGatewaysService,
    {} as GatewayPaymentsService,
    {} as TableSessionsService,
    {
      issue: jest.fn().mockReturnValue('rating-token'),
    } as unknown as RatingsService,
    {} as AllergensService,
  );
  // claimKey is what decides "this key is already taken"; stub it directly so the
  // test is about the duplicate branch, not about the P2002 dance inside it.
  (svc as any).claimKey = jest.fn().mockResolvedValue(null);
  return { svc, prisma, ordersService };
}

const body = { idempotencyKey: 'abc12345' } as never;
const items = [] as never;

describe('public order retry never returns another table’s order', () => {
  it('answers a retry with the caller’s own order', async () => {
    const { svc } = setup({
      seen: { orderId: 'o1' },
      orderTableId: OWN_TABLE,
    });
    const res = await svc.createOrder('qr-1', items, 'Anna', body);
    expect(res).toMatchObject({ id: 'o1', duplicate: true });
  });

  // The finding: a key collision inside the branch used to hand back the other
  // table's order to an unauthenticated guest.
  it('refuses a key that points at another table’s order', async () => {
    const { svc, ordersService } = setup({
      seen: { orderId: 'o-foreign' },
      orderTableId: OTHER_TABLE,
    });
    await expect(svc.createOrder('qr-1', items, 'Anna', body)).rejects.toThrow(
      /another table/i,
    );
    // It must not have been returned in any shape.
    expect(ordersService.getOrder).toHaveBeenCalled();
  });

  it('refuses, not crashes, when the key row vanished mid-flight', async () => {
    const { svc } = setup({ seen: null });
    await expect(
      svc.createOrder('qr-1', items, 'Anna', body),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  // A placeholder means the winner is still creating the order; its id is not an
  // order id and must never be looked up or returned.
  it('refuses while the winning request is still creating the order', async () => {
    const { svc, ordersService } = setup({
      seen: { orderId: 'pending:2f1c' },
    });
    await expect(
      svc.createOrder('qr-1', items, 'Anna', body),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(ordersService.getOrder).not.toHaveBeenCalled();
  });

  it('does not consult the key at all when no key is sent', async () => {
    const { svc, prisma } = setup({});
    // Without a key there is no duplicate branch; the call proceeds to create,
    // which these stubs do not set up, so it rejects — but not via the key.
    await svc.createOrder('qr-1', items, 'Anna', {}).catch(() => undefined);
    expect(prisma.publicOrderKey.findUnique).not.toHaveBeenCalled();
  });
});
