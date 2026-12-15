/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
import { Prisma } from '@prisma/client';
import { InvoicesService } from './invoices.service';

// The invoice number is BRANCH-YYYY-#### and must be gap-free per branch
// (§14 UStG / GoBD). Two mechanisms protect it: an advisory lock taken inside
// the issuing transaction, and a retry on the unique index if a process ever
// slips past it. The lock's blocking behaviour and the numeric maximum were
// proven against a real Postgres; these tests pin the retry decision, which is
// what turns "a manager cannot issue an invoice" into "the second attempt
// works".
const p2002 = (target: string[], code = 'P2002') =>
  new Prisma.PrismaClientKnownRequestError('unique', {
    code,
    clientVersion: '6.0.0',
    meta: { target },
  });

const svc = () =>
  new InvoicesService(
    {} as never, // prisma
    {} as never, // fiskaltrust-de
    {} as never, // email
    {} as never, // time
  );

const retry = (run: () => Promise<unknown>) =>
  (svc() as any).issueWithNumberRetry(run);

describe('invoice number retry', () => {
  it('returns the first result when the insert succeeds', async () => {
    const run = jest.fn().mockResolvedValue('DEMO-2026-0001');
    await expect(retry(run)).resolves.toBe('DEMO-2026-0001');
    expect(run).toHaveBeenCalledTimes(1);
  });

  // The only clash that retrying can fix: another process took this exact
  // number, the transaction rolled back, so a fresh read gets a new maximum.
  it('retries when the unique index rejects the number', async () => {
    const run = jest
      .fn()
      .mockRejectedValueOnce(p2002(['branchId', 'invoiceNumber']))
      .mockResolvedValueOnce('DEMO-2026-0002');
    await expect(retry(run)).resolves.toBe('DEMO-2026-0002');
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('gives up after a bounded number of attempts instead of looping', async () => {
    const run = jest
      .fn()
      .mockRejectedValue(p2002(['branchId', 'invoiceNumber']));
    await expect(retry(run)).rejects.toThrow();
    // three tries total: the first plus two retries
    expect(run).toHaveBeenCalledTimes(3);
  });

  // A unique violation on anything else is a real bug and must surface as-is,
  // not be retried three times and then swallowed.
  it('does not retry a different unique violation', async () => {
    const run = jest
      .fn()
      .mockRejectedValue(p2002(['customerId', 'somethingElse']));
    await expect(retry(run)).rejects.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not retry an unrelated database error', async () => {
    const run = jest
      .fn()
      .mockRejectedValue(p2002(['branchId', 'invoiceNumber'], 'P2025'));
    await expect(retry(run)).rejects.toThrow();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not retry a plain application error', async () => {
    const run = jest
      .fn()
      .mockRejectedValue(new Error('Customer is missing B2B billing data'));
    await expect(retry(run)).rejects.toThrow(/missing B2B billing data/);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
