/* eslint-disable @typescript-eslint/require-await -- hand-built prisma fake is the point */
// Regression: VERI*FACTU is off unless VERIFACTU_ENABLED is exactly "true".
//
// This deployment is German (fiskaltrust/KassenSichV is the applicable regime)
// and VERI*FACTU is implemented but not certified. The switch defaults to OFF
// so no fiscal record can be written or reported by accident: a submission to a
// tax authority is not something a rollback can undo.

import { ConfigService } from '@nestjs/config';
import { VerifactuService } from './verifactu.service';

function svc(env: Record<string, string> = {}) {
  const config = new ConfigService({ JWT_SECRET: 'test-secret', ...env });
  const written: unknown[] = [];
  const prisma = {
    order: {
      findUniqueOrThrow: async () => {
        throw new Error('order must not even be read when the switch is off');
      },
    },
    verifactuRecord: {
      create: async (a: unknown) => {
        written.push(a);
        return a;
      },
      findMany: async () => {
        throw new Error('the sweep must not query when the switch is off');
      },
      updateMany: async () => ({ count: 0 }),
    },
  };
  const audit = { record: async () => undefined };
  return {
    service: new VerifactuService(prisma as never, config, audit as never),
    written,
  };
}

describe('VERI*FACTU kill switch', () => {
  it('is off when the flag is missing', () => {
    expect(svc().service.isDisabled()).toBe(true);
  });

  it('is off for anything other than the literal "true"', () => {
    for (const v of ['', ' ', 'false', '1', 'TRUE', 'yes', ' truex']) {
      expect(svc({ VERIFACTU_ENABLED: v }).service.isDisabled()).toBe(true);
    }
  });

  it('is on only for the literal "true"', () => {
    expect(svc({ VERIFACTU_ENABLED: 'true' }).service.isDisabled()).toBe(false);
    // Surrounding whitespace is tolerated, since env files are hand-edited.
    expect(svc({ VERIFACTU_ENABLED: ' true ' }).service.isDisabled()).toBe(
      false,
    );
  });

  it('writes no sale record and touches no order', async () => {
    const { service, written } = svc();
    const out = await service.recordPaidOrder({} as never, 'order-1');
    expect(out).toBeNull();
    expect(written).toHaveLength(0);
  });

  it('writes no refund record and touches no order', async () => {
    const { service, written } = svc();
    const out = await service.recordRefund(
      {} as never,
      'order-1',
      'refund-1',
      5,
    );
    expect(out).toBeNull();
    expect(written).toHaveLength(0);
  });

  it('does not run the submission sweep', async () => {
    const { service } = svc();
    // The prisma fake throws if the sweep queries the table.
    await expect(service.submitAll()).resolves.toBe(0);
    await expect(service.tick()).resolves.toBeUndefined();
  });

  it('refuses a manual send instead of reporting success', async () => {
    const { service } = svc();
    await expect(service.sendNow('rest-1', 'branch-1')).rejects.toThrow(
      /VERIFACTU_ENABLED/,
    );
  });
});
