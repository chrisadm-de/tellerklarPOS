import type { PrismaService } from '../../prisma/prisma.service';
import type { BillShareService } from '../bill-share/bill-share.service';
import { PublicTrackService } from './public-track.service';

// The tracking link is unauthenticated by design and gets forwarded. The
// customer's home address must therefore leave the server only while a rider is
// actually on the way — never for a delivered, failed or cancelled order, and
// not while the food is still being prepared. Distance and ETA are computed
// server-side from the destination, so the page still works without the raw
// coordinates (it renders neither).
const MINUTE = 60_000;

function setup(status: string, deliveryStatus: string | null, riderAt?: Date) {
  const order = {
    orderNumber: 'A-1042',
    status,
    deliveryStatus,
    deliveryEtaAt: new Date(),
    deliveryLat: 52.52,
    deliveryLng: 13.405,
    branch: { name: 'Demo', phone: '+49 30 1' },
    driver: riderAt
      ? {
          name: 'Ravi Kumar',
          riderOnline: true,
          riderLat: 52.53,
          riderLng: 13.405,
          riderLocationAt: riderAt,
        }
      : null,
  };
  const prisma = {
    order: { findFirst: jest.fn().mockResolvedValue(order) },
  };
  const links = {
    verifyTrackToken: jest.fn().mockReturnValue({
      orderId: 'o1',
      branchId: 'b1',
    }),
  };
  const svc = new PublicTrackService(
    prisma as unknown as PrismaService,
    links as unknown as BillShareService,
  );
  return { svc };
}

describe('public track link never leaks more than the live delivery needs', () => {
  it('omits the destination once the order is delivered', async () => {
    const { svc } = setup('PAID', 'DELIVERED');
    const res = await svc.byToken('t');
    expect(res.destination).toBeNull();
  });

  it('omits the destination for a cancelled order', async () => {
    const { svc } = setup('CANCELLED', 'PICKED_UP');
    const res = await svc.byToken('t');
    expect(res.destination).toBeNull();
    // Even though the stale deliveryStatus says PICKED_UP, the order is
    // cancelled: status 'CANCELLED' wins in trackView.
    expect(res.status).toBe('CANCELLED');
  });

  it('omits the destination for a failed delivery', async () => {
    const { svc } = setup('PAID', 'FAILED');
    const res = await svc.byToken('t');
    expect(res.destination).toBeNull();
  });

  it('omits the destination while the food is still being prepared', async () => {
    const { svc } = setup('OPEN', 'ASSIGNED');
    const res = await svc.byToken('t');
    expect(res.destination).toBeNull();
  });

  // While the rider is on the way the coordinates are needed: they are what the
  // ETA and distance are computed from, and the rider position is meant to be
  // shown on a map.
  it('includes the destination only while the rider is on the way', async () => {
    const { svc } = setup('OPEN', 'PICKED_UP', new Date(Date.now() - MINUTE));
    const res = await svc.byToken('t');
    expect(res.destination).toEqual({ lat: 52.52, lng: 13.405 });
    expect(res.status).toBe('PICKED_UP');
    expect(res.distanceKm).toBeGreaterThan(0);
  });

  it('still reports the status and note without coordinates when closed', async () => {
    const { svc } = setup('PAID', 'DELIVERED');
    const res = await svc.byToken('t');
    expect(res.status).toBe('DELIVERED');
    expect(res.orderNumber).toBe('A-1042');
  });
});
