/* eslint-disable @typescript-eslint/require-await -- hand-built prisma fake is the point */
// Regression for the OWASP pass 2026-12-27 finding V10:
// `GET /v1/fiskaltrust-de/stats` without `branchId` built `where = {}` and
// counted `ftReceipt` across every tenant — one restaurant could read another's
// fiscal volume on a shared install. The counter must stay inside the caller's
// own restaurant either way.

import { FiskaltrustDeService } from './fiskaltrust-de.service';

function config() {
  return {
    get: (k: string) =>
      ({
        FISKALTRUST_DE_ENABLED: 'true',
        FISKALTRUST_DE_MODE: 'byodc',
        FISKALTRUST_DE_URL: 'http://fiskaltrust-middleware:80',
      })[k],
  } as never;
}

function prismaWith(branches: { id: string }[]) {
  const counts: { where: unknown }[] = [];
  const prisma = {
    fiskaltrustDeSettings: { findUnique: async () => null },
    branch: { findMany: async () => branches },
    ftReceipt: {
      count: async (args: { where: unknown }) => {
        counts.push(args);
        return 0;
      },
    },
  };
  return { prisma, counts };
}

describe('fiskaltrust stats tenancy', () => {
  it('never counts the whole install when no branch is given', async () => {
    const { prisma, counts } = prismaWith([{ id: 'b1' }, { id: 'b2' }]);
    const svc = new FiskaltrustDeService(prisma as never, config());

    await svc.stats('rest-1');

    // Every one of the four counters must be bounded to the restaurant's
    // branches. An empty `where` is the shape of the bug. Three of them also
    // carry a status filter, so only the total is compared exactly.
    expect(counts).toHaveLength(4);
    for (const call of counts) {
      expect(call.where).not.toEqual({});
      expect(call.where).toMatchObject({ branchId: { in: ['b1', 'b2'] } });
    }
    // The total (first count) has no status filter — that is what proves the
    // bound is the branch list and not something narrower.
    expect(counts[0].where).toEqual({ branchId: { in: ['b1', 'b2'] } });
  });

  it('scopes a single branch to that branch', async () => {
    const { prisma, counts } = prismaWith([{ id: 'b1' }]);
    const svc = new FiskaltrustDeService(prisma as never, config());

    await svc.stats('rest-1', 'b1');

    for (const call of counts) {
      expect(call.where).toMatchObject({ branchId: { in: ['b1'] } });
    }
  });

  it('asks only for the branches of the calling restaurant', async () => {
    const asked: unknown[] = [];
    const prisma = {
      fiskaltrustDeSettings: { findUnique: async () => null },
      branch: {
        findMany: async (args: unknown) => {
          asked.push(args);
          return [{ id: 'b1' }];
        },
      },
      ftReceipt: { count: async () => 0 },
    };
    const svc = new FiskaltrustDeService(prisma as never, config());

    await svc.stats('rest-1');

    expect(asked).toEqual([
      { where: { restaurantId: 'rest-1' }, select: { id: true } },
    ]);
  });
});
