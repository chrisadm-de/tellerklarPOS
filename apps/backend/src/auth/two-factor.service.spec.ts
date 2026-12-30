/* eslint-disable @typescript-eslint/no-unsafe-member-access */
import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { base32Decode, generateSecret, hotp, sealSecret, stepAt } from './totp';
import { TwoFactorService } from './two-factor.service';

const KEY = 'unit-test-key';

function setup(lastStep: number | null = null, updateCount = 1) {
  const secret = generateSecret();
  const user = {
    id: 'u1',
    twoFactorEnabled: true,
    twoFactorSecret: sealSecret(secret, KEY),
    twoFactorRecoveryHashes: [] as string[],
    twoFactorLastStep: lastStep,
  };
  const prisma = {
    user: { updateMany: jest.fn().mockResolvedValue({ count: updateCount }) },
  };
  const config = {
    get: (k: string) => (k === 'TWO_FACTOR_KEY' ? KEY : undefined),
    getOrThrow: () => KEY,
  };
  const svc = new TwoFactorService(
    prisma as never,
    config as never,
    { record: jest.fn() } as never,
  );
  const codeAt = (offset = 0) =>
    hotp(base32Decode(secret), stepAt(Date.now()) + offset);
  return { svc, user, prisma, codeAt };
}

describe('TwoFactorService.verifyLogin', () => {
  it('accepts a valid code and records its step', async () => {
    const { svc, user, prisma, codeAt } = setup();
    await expect(svc.verifyLogin(user, codeAt())).resolves.toBeUndefined();
    expect(prisma.user.updateMany.mock.calls[0][0].data.twoFactorLastStep).toBe(
      stepAt(Date.now()),
    );
  });

  it('asks for a code when none is given', async () => {
    const { svc, user } = setup();
    await expect(svc.verifyLogin(user, undefined)).rejects.toThrow(
      'TWO_FACTOR_REQUIRED',
    );
  });

  it('rejects a code from a step already used (replay)', async () => {
    const { svc, user, codeAt } = setup(stepAt(Date.now()));
    await expect(svc.verifyLogin(user, codeAt())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects when a concurrent request already consumed the step', async () => {
    const { svc, user, codeAt } = setup(null, 0); // updateMany matched nothing
    await expect(svc.verifyLogin(user, codeAt())).rejects.toThrow(
      'Invalid verification code',
    );
  });

  it('locks the account after 5 wrong codes, even for a right one', async () => {
    const { svc, user, codeAt } = setup();
    for (let i = 0; i < 5; i++) {
      await expect(svc.verifyLogin(user, '000000')).rejects.toThrow(
        'Invalid verification code',
      );
    }
    await expect(svc.verifyLogin(user, codeAt())).rejects.toThrow(/Too many/);
  });
});

/**
 * Regression for the OWASP pass 2026-12-27 finding V7: 2fa/setup and 2fa/enable
 * needed only a session cookie, while 2fa/disable already required password AND
 * code. A stolen session could enrol the attacker's own authenticator — access
 * that survives cookie expiry, with the real owner then locked out. Enrolment
 * must re-authenticate.
 */
describe('TwoFactorService enrolment re-authenticates', () => {
  const PASSWORD = 'Password123!';

  async function fixture(overrides: { enabled?: boolean } = {}) {
    const secret = generateSecret();
    const passwordHash = await bcrypt.hash(PASSWORD, 10);
    const user: Record<string, unknown> = {
      id: 'u1',
      email: 'owner@example.test',
      name: 'Owner',
      passwordHash,
      twoFactorEnabled: overrides.enabled ?? false,
      twoFactorSecret: null,
      twoFactorRecoveryHashes: [],
      twoFactorLastStep: null,
      restaurant: { name: 'Demo' },
    };
    const updates: Record<string, unknown>[] = [];
    const prisma = {
      user: {
        findUniqueOrThrow: jest.fn(
          ({ select }: { select?: Record<string, boolean> }) => {
            // The password check selects only passwordHash; the rest of the
            // method selects its own columns.
            if (
              select &&
              Object.keys(select).length === 1 &&
              select.passwordHash !== undefined
            )
              return Promise.resolve({ passwordHash: user.passwordHash });
            return Promise.resolve(user);
          },
        ),
        update: jest.fn(({ data }: { data: Record<string, unknown> }) => {
          updates.push(data);
          Object.assign(user, data);
          return Promise.resolve(user);
        }),
        updateMany: jest.fn(() => Promise.resolve({ count: 1 })),
      },
    };
    const config = {
      get: (k: string) => (k === 'TWO_FACTOR_KEY' ? KEY : undefined),
      getOrThrow: () => KEY,
    };
    const audit = { record: jest.fn() };
    const svc = new TwoFactorService(
      prisma as never,
      config as never,
      audit as never,
    );
    void secret;
    return { svc, user, prisma, updates, audit };
  }

  it('refuses to start setup without a valid password', async () => {
    const { svc, prisma } = await fixture();
    await expect(svc.setup('u1', 'wrong-password')).rejects.toThrow(
      'Incorrect password',
    );
    // Nothing was written: no half-enrolled secret left behind.
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('starts setup with the correct password', async () => {
    const { svc, prisma } = await fixture();
    const out = await svc.setup('u1', PASSWORD);
    expect(out.secret).toBeTruthy();
    expect(out.otpauthUrl).toContain('otpauth://totp/');
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it('refuses to confirm enrolment without a valid password', async () => {
    const { svc, user, prisma } = await fixture();
    // A pending secret already stored by a legitimate setup.
    user.twoFactorSecret = sealSecret(generateSecret(), KEY);

    await expect(svc.enable('u1', 'wrong-password', '123456')).rejects.toThrow(
      'Incorrect password',
    );
    // The account is not switched on by a wrong password, whatever the code.
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('confirms enrolment with the correct password and a valid code', async () => {
    const secret = generateSecret();
    const { svc, user } = await fixture();
    user.twoFactorSecret = sealSecret(secret, KEY);
    const code = hotp(base32Decode(secret), stepAt(Date.now()));

    const out = await svc.enable('u1', PASSWORD, code);
    expect(out.recoveryCodes).toHaveLength(8);
    expect(user.twoFactorEnabled).toBe(true);
  });
});
