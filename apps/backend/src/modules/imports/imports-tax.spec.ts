import type { TaxRegime } from '@tellerklar-restaurant/types';
import { UnprocessableEntityException } from '@nestjs/common';
import { parseCsv } from './csv';
import { validateMenu, validateMenuTaxRates } from './menu-import';
import { ImportsService } from './imports.service';

const H = 'name,category,price,tax_rate_percent\n';
const rows = (csv: string) => validateMenu(parseCsv(csv)).rows;

describe('validateMenuTaxRates', () => {
  it('keeps the fiscalisable German rates and rejects everything else', () => {
    const csv =
      H +
      'Zero,C,1,0\nReduced,C,1,5.5\nFood,C,1,7\nMid,C,1,10.7\nFull,C,1,19\n' +
      'Bad,C,1,5\nBad2,C,1,20';
    const out = validateMenuTaxRates(rows(csv), 'EU_VAT', 'DE');
    expect(out.rows.map((r) => r.taxRatePercent)).toEqual([
      0, 5.5, 7, 10.7, 19,
    ]);
    expect(out.errors.map((e) => e.line)).toEqual([7, 8]);
    expect(out.errors[0].messages[0]).toMatch(
      /Tax rate 5% is not a valid rate for this branch \(DE\/EU_VAT\)/,
    );
    expect(out.errors[0].messages[0]).toMatch(/0%, 5\.5%, 7%, 10\.7%, 19%/);
  });

  it('uses the Spanish IVA set for ES_IVA', () => {
    const out = validateMenuTaxRates(
      rows(H + 'A,C,1,4\nB,C,1,10\nC,C,1,21\nD,C,1,7'),
      'ES_IVA',
      'ES',
    );
    expect(out.rows).toHaveLength(3);
    expect(out.errors).toHaveLength(1);
    expect(out.errors[0].line).toBe(5);
  });

  it('leaves other regimes free-form and blank rates untouched', () => {
    const csv = 'name,category,price,tax_rate_percent\nA,C,1,12.5\nB,C,1,';
    const input = rows(csv);
    const india = validateMenuTaxRates(input, 'INDIA_GST', 'IN');
    expect(india.errors).toEqual([]);
    expect(india.rows).toHaveLength(2);
    const de = validateMenuTaxRates(input, 'EU_VAT', 'DE');
    expect(de.errors.map((e) => e.line)).toEqual([2]); // 12.5 rejected, blank kept
    expect(de.rows[0].taxRatePercent).toBeUndefined();
  });

  it('rejects 5% for a German branch even though it is valid in India', () => {
    const out = validateMenuTaxRates(rows(H + 'A,C,1,5'), 'EU_VAT', 'DE');
    expect(out.rows).toHaveLength(0);
    expect(out.errors).toHaveLength(1);
  });
});

describe('ImportsService menu import with a branch tax regime', () => {
  const csvFile = (csv: string) => ({
    buffer: Buffer.from(csv, 'utf8'),
    originalname: 'menu.csv',
  });
  const service = (
    branch: { taxRegime: TaxRegime; country: string } | null,
  ) => {
    const prisma = {
      branch: { findUnique: jest.fn().mockResolvedValue(branch) },
      menuCategory: { findMany: jest.fn().mockResolvedValue([]) },
      kitchenStation: { findMany: jest.fn().mockResolvedValue([]) },
      menuItem: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const svc = new ImportsService(prisma as never, audit as never);
    return { svc, prisma, audit };
  };

  it('preview reports the offending row instead of accepting it', async () => {
    const { svc } = service({ taxRegime: 'EU_VAT', country: 'DE' });
    const res = await svc.run(
      'menu',
      'b1',
      'u1',
      csvFile(H + 'Ok,C,1,7\nBroken,C,1,5'),
      { commit: false, updateExisting: true, skipInvalid: false },
    );
    expect(res.summary.create).toBe(1);
    expect(res.errors).toHaveLength(1);
    expect(res.errors[0]).toMatchObject({ line: 3, name: 'Broken' });
    expect(res.errors[0].messages.join(' ')).toMatch(/not a valid rate/);
  });

  it('commit refuses the whole import with a 422 naming the row', async () => {
    const { svc, audit } = service({ taxRegime: 'EU_VAT', country: 'DE' });
    const run = svc.run('menu', 'b1', 'u1', csvFile(H + 'Broken,C,1,5'), {
      commit: true,
      updateExisting: true,
      skipInvalid: false,
    });
    await expect(run).rejects.toBeInstanceOf(UnprocessableEntityException);
    await expect(
      svc.run('menu', 'b1', 'u1', csvFile(H + 'Broken,C,1,5'), {
        commit: true,
        updateExisting: true,
        skipInvalid: false,
      }),
    ).rejects.toMatchObject({
      response: {
        errors: [
          expect.objectContaining({
            line: 2,
            name: 'Broken',
            messages: [expect.stringMatching(/not a valid rate/)],
          }),
        ],
      },
    });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('accepts a valid DE rate and imposes nothing on free-form regimes', async () => {
    const de = service({ taxRegime: 'EU_VAT', country: 'DE' });
    const ok = await de.svc.run('menu', 'b1', 'u1', csvFile(H + 'Food,C,1,7'), {
      commit: false,
      updateExisting: true,
      skipInvalid: false,
    });
    expect(ok.errors).toEqual([]);
    expect(ok.summary.create).toBe(1);

    const india = service({ taxRegime: 'INDIA_GST', country: 'IN' });
    const free = await india.svc.run(
      'menu',
      'b1',
      'u1',
      csvFile(H + 'A,C,1,5\nB,C,1,12.5'),
      { commit: false, updateExisting: true, skipInvalid: false },
    );
    expect(free.errors).toEqual([]);
    expect(free.summary.create).toBe(2);
  });
});
