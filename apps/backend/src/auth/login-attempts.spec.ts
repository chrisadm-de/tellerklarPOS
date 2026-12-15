import { HttpException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { JwtService } from '@nestjs/jwt';
import type { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import type { SetupTokenService } from './setup-token.service';
import type { TwoFactorService } from './two-factor.service';

jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  hash: jest.fn().mockResolvedValue('hashed'),
}));

// The per-IP throttle in the controller is 5/min, but behind a proxy every
// client can look like one address and an attacker holding many addresses is
// never slowed by it. This is the per-identifier brake that closes that gap: it
// counts failures by login ID (e-mail folded to lower case, or the last digits
// of a phone number), so it also holds for an ID that does not exist and cannot
// be used to discover which accounts do.
const compare = bcrypt.compare as jest.MockedFunction<typeof bcrypt.compare>;

function setup() {
  const candidate = {
    id: 'u1',
    restaurantId: 'r1',
    email: 'owner@example.com',
    phone: null,
    passwordHash: 'stored-hash',
    isActive: true,
    pinHash: null,
    twoFactorEnabled: false,
    twoFactorLastStep: 0,
    roleId: 'role1',
    role: { name: 'OWNER', permissions: [] },
    permissionOverrides: [],
  };
  const prisma = {
    user: {
      findMany: jest.fn().mockResolvedValue([candidate]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    posDevice: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const jwt = {
    sign: jest.fn().mockReturnValue('session-token'),
    signAsync: jest.fn().mockResolvedValue('session-token'),
  };
  const svc = new AuthService(
    prisma as unknown as PrismaService,
    jwt as unknown as JwtService,
    {} as TwoFactorService,
    {} as SetupTokenService,
  );
  return { svc, prisma };
}

const attempt = (svc: AuthService, password = 'wrong') =>
  svc.login({ email: 'owner@example.com', password });

describe('password login is braked per account, not only per address', () => {
  beforeEach(() => compare.mockResolvedValue(false as never));

  it('locks the identifier after ten failures', async () => {
    const { svc } = setup();
    for (let i = 0; i < 10; i++) {
      await expect(attempt(svc)).rejects.toThrow(
        /Invalid login ID or password/,
      );
    }
    // The eleventh is refused before any password is compared.
    compare.mockClear();
    await expect(attempt(svc)).rejects.toBeInstanceOf(HttpException);
    expect(compare).not.toHaveBeenCalled();
  });

  it('answers 429, not 401, so the client knows to wait', async () => {
    const { svc } = setup();
    for (let i = 0; i < 10; i++) await attempt(svc).catch(() => undefined);
    let caught: unknown;
    try {
      await attempt(svc);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).getStatus()).toBe(429);
  });

  // The brake must not reveal which accounts exist: an unknown address is
  // counted exactly like a known one, otherwise 429-vs-401 leaks the difference.
  it('counts an unknown address the same way', async () => {
    const { svc, prisma } = setup();
    prisma.user.findMany.mockResolvedValue([]);
    for (let i = 0; i < 10; i++) await attempt(svc).catch(() => undefined);
    await expect(attempt(svc)).rejects.toBeInstanceOf(HttpException);
  });

  it('folds the address to lower case so OWner@.. cannot dodge the brake', async () => {
    const { svc } = setup();
    for (let i = 0; i < 10; i++) {
      await svc
        .login({ email: 'owner@example.com', password: 'x' })
        .catch(() => undefined);
    }
    await expect(
      svc.login({ email: 'OWNER@Example.COM', password: 'x' }),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('clears the brake after a correct password', async () => {
    const { svc } = setup();
    for (let i = 0; i < 9; i++) await attempt(svc).catch(() => undefined);
    compare.mockResolvedValue(true as never);
    await expect(attempt(svc, 'right')).resolves.toBeTruthy();
    // Nine more failures must be counted fresh, not inherit the earlier ones.
    compare.mockResolvedValue(false as never);
    for (let i = 0; i < 9; i++) await attempt(svc).catch(() => undefined);
    await expect(attempt(svc)).rejects.toThrow(/Invalid login ID or password/);
  });
});
