/* eslint-disable @typescript-eslint/require-await -- hand-built prisma fake is the point */
/**
 * Regression for the OWASP pass 2026-12-27, findings C1-C4 (DSFinV-K export
 * integrity). Each block fails if its fix is reverted; the control tests guard
 * the ordinary behaviour so a fix cannot "pass" by breaking the export.
 *
 *   C1  a skipped receipt was only in the application log, never in the ZIP
 *   C2  Z_NR of a refund's original was derived from the UTC date, not the
 *       branch's local business date
 *   C3  the Tagesabschluss was exported as an ordinary Beleg carrying its net
 *       till movement, double-counting the day against its own sale receipts
 *   C4  tse.csv declared the fiskaltrust CashBox id (a portal GUID) while
 *       transactions_tse.csv carried the serial the middleware returned, so the
 *       two could not be joined
 */

import {
  collectExport,
  withDatasetComment,
  type ExportClosing,
  type ExportContext,
  type ExportReceipt,
} from './dsfinv-k.build';
import { DsfinvKService } from './dsfinv-k.service';

function rows(text: string): string[][] {
  return text
    .split('\r\n')
    .filter((l) => l.length > 0)
    .map((l) => l.split(';').map((c) => c.replace(/^"|"$/g, '')));
}

/** Header-indexed record lookup, so a column reorder does not hide a value. */
function table(output: { files: Map<string, string> }, file: string) {
  const parsed = rows(output.files.get(file) ?? '');
  const header = parsed[0] ?? [];
  const records = parsed.slice(1).map((r) => {
    const rec: Record<string, string> = {};
    header.forEach((h, i) => (rec[h] = r[i]));
    return rec;
  });
  return records;
}

function sale(over: Partial<ExportReceipt> = {}): ExportReceipt {
  return {
    bonId: 'sale-1',
    bonTyp: 'Beleg',
    storno: false,
    start: new Date('2026-06-01T10:00:00Z'),
    end: new Date('2026-06-01T10:00:05Z'),
    totalGross: 21.4,
    inHouse: true,
    chargeItems: [
      {
        quantity: 1,
        description: 'Schnitzel',
        amount: 10.7,
        vatRate: 7,
        position: 1,
      },
      {
        quantity: 2,
        description: 'Bier',
        amount: 10.7,
        vatRate: 19,
        position: 2,
      },
    ],
    payItems: [
      { description: 'BAR', amount: 21.4, paymentType: 'Bar', kind: 'payment' },
    ],
    tse: {
      serial: 'TSE-4711',
      transactionNumber: '42',
      start: new Date('2026-06-01T10:00:01Z'),
      end: new Date('2026-06-01T10:00:04Z'),
      processType: 'Kassenbeleg-V1',
      signatureCounter: '7',
      signature: 'sig==',
      processData: '',
    },
    ...over,
  };
}

/** A signed Tagesabschluss: a document, but not a sale. */
function closingReceipt(over: Partial<ExportReceipt> = {}): ExportReceipt {
  return sale({
    bonId: 'closing-1',
    isClosing: true,
    bonName: 'Tagesabschluss',
    totalGross: 100,
    chargeItems: [],
    payItems: [
      { description: 'BAR', amount: 100, paymentType: 'Bar', kind: 'payment' },
    ],
    tse: {
      serial: 'TSE-4711',
      transactionNumber: '43',
      start: new Date('2026-06-01T22:00:00Z'),
      end: new Date('2026-06-01T22:00:01Z'),
      processType: 'Kassenbeleg-V1',
      signatureCounter: '8',
      signature: 'sig2==',
      processData: '',
    },
    ...over,
  });
}

function ctx(tseList = [{ id: 1, serial: 'TSE-4711' }]): ExportContext {
  return {
    register: {
      serial: 'TK-001',
      baseCurrency: 'EUR',
      tseList,
    },
    company: { name: 'Test GmbH', country: 'DEU', taxNumber: '29/815/08158' },
    location: { name: 'Mitte', country: 'DEU' },
    timezone: 'Europe/Berlin',
  };
}

function closing(receipts: ExportReceipt[], zNr = 1): ExportClosing {
  return {
    zNr,
    createdAt: new Date('2026-06-01T23:00:00Z'),
    businessDate: new Date('2026-06-01T00:00:00Z'),
    receipts,
  };
}

// ─── C3: the Tagesabschluss is a document, not turnover ─────────────────────
describe('C3 the Tagesabschluss is not counted as turnover', () => {
  const output = collectExport(ctx(), [closing([sale(), closingReceipt()])]);

  const control = () => collectExport(ctx(), [closing([sale()])]);

  it('keeps the closing out of the day payment totals', () => {
    // Only the sale's 21.40 is tendered value; the closing states the day's
    // movement, which the sale receipts already carry.
    const withClosing = table(output, 'payment.csv');
    const withoutClosing = table(control(), 'payment.csv');
    expect(withClosing).toEqual(withoutClosing);
    expect(
      withClosing.find((r) => r.ZAHLART_TYP === 'Bar')?.Z_ZAHLART_BETRAG,
    ).toBe('21,40');
  });

  it('keeps the closing out of the closing totals', () => {
    const rec = table(output, 'cashpointclosing.csv')[0];
    expect(rec.Z_SE_ZAHLUNGEN).toBe('21,40');
    expect(rec.Z_SE_BARZAHLUNGEN).toBe('21,40');
  });

  it('still exports the closing as a signed receipt with zero turnover', () => {
    const bon = table(output, 'transactions.csv').find(
      (r) => r.BON_ID === 'closing-1',
    );
    // The document exists (it was signed), but it books nothing of its own.
    expect(bon).toBeDefined();
    expect(bon?.BON_NAME).toBe('Tagesabschluss');
    expect(bon?.UMS_BRUTTO).toBe('0,00');
    expect(bon?.BON_NOTIZ).toContain('Tagesabschluss');
  });

  it('writes no tender rows for the closing', () => {
    const tenders = table(output, 'datapayment.csv').filter(
      (r) => r.BON_ID === 'closing-1',
    );
    expect(tenders).toEqual([]);
  });

  it('keeps the sale untouched by the closing fix', () => {
    const bon = table(output, 'transactions.csv').find(
      (r) => r.BON_ID === 'sale-1',
    );
    expect(bon?.UMS_BRUTTO).toBe('21,40');
  });
});

// ─── C4: tse.csv and transactions_tse.csv join on the signing device ────────
describe('C4 TSE master rows join the transactions by serial', () => {
  const output = collectExport(
    ctx([
      { id: 1, serial: 'TSE-4711' },
      { id: 2, serial: 'TSE-9999' },
    ]),
    [
      closing([
        sale(),
        sale({
          bonId: 'sale-2',
          tse: {
            serial: 'TSE-9999',
            transactionNumber: '99',
            start: new Date('2026-06-01T11:00:00Z'),
            end: new Date('2026-06-01T11:00:01Z'),
            processType: 'Kassenbeleg-V1',
            signatureCounter: '3',
            signature: 'sig3==',
            processData: '',
          },
        }),
      ]),
    ],
  );

  it('declares one master row per device', () => {
    const masters = table(output, 'tse.csv');
    expect(masters.map((m) => m.TSE_SERIAL).sort()).toEqual([
      'TSE-4711',
      'TSE-9999',
    ]);
  });

  it('points each transaction at the id of its own device', () => {
    const tx = table(output, 'transactions_tse.csv');
    const byBon = new Map(tx.map((r) => [r.BON_ID, r.TSE_ID]));
    const masters = table(output, 'tse.csv');
    const idOf = (serial: string) =>
      masters.find((m) => m.TSE_SERIAL === serial)?.TSE_ID ?? 'missing';

    expect(byBon.get('sale-1')).toBe(idOf('TSE-4711'));
    expect(byBon.get('sale-2')).toBe(idOf('TSE-9999'));
    // The discriminating assertion: a fixed id would make these equal.
    expect(byBon.get('sale-1')).not.toBe(byBon.get('sale-2'));
  });

  it('every transactions_tse row resolves to a declared master', () => {
    const masters = new Set(table(output, 'tse.csv').map((m) => m.TSE_ID));
    for (const r of table(output, 'transactions_tse.csv')) {
      expect(masters.has(r.TSE_ID)).toBe(true);
    }
  });
});

// ─── C1: what was left out is stated in the dataset header ─────────────────
describe('C1 the dataset header states what was skipped', () => {
  const xml = `<?xml version="1.0"?>
<DataSet>
  <DataSupplier>
    <Name />
    <Location />
    <Comment>Datentraegerueberlassung nach GDPdU vom 12.11.2010</Comment>
  </DataSupplier>
</DataSet>`;

  it('keeps the provenance comment and appends the note', () => {
    const out = withDatasetComment(xml, '3 Beleg(e) ohne TSE-Signatur');
    expect(out).toContain('Datentraegerueberlassung nach GDPdU');
    expect(out).toContain('3 Beleg(e) ohne TSE-Signatur');
    // The DTD allows exactly one Comment in DataSupplier.
    expect(out.match(/<Comment>/g)).toHaveLength(1);
  });

  it('leaves the document alone when nothing was skipped', () => {
    expect(withDatasetComment(xml, '')).toBe(xml);
    expect(withDatasetComment(xml, '   ')).toBe(xml);
  });

  it('escapes a note that would otherwise break the XML', () => {
    const out = withDatasetComment(xml, 'a & b < c');
    expect(out).toContain('a &amp; b &lt; c');
    expect(out).not.toContain('a & b < c');
  });

  it('adds the required Comment when the asset has none', () => {
    const bare = `<DataSupplier>\n    <Name />\n    <Location />\n  </DataSupplier>`;
    const out = withDatasetComment(bare, 'x');
    expect(out).toContain('<Comment>x</Comment>');
    expect(out.indexOf('<Comment>')).toBeGreaterThan(
      out.indexOf('</Location>'),
    );
    expect(out.indexOf('<Comment>')).toBeLessThan(
      out.indexOf('</DataSupplier>'),
    );
  });
});

// ─── C2: the refund reference uses the local business date ─────────────────
function serviceHarness(originalMoment: Date) {
  const countArgs: { businessDate?: { lt: Date } }[] = [];
  let receiptCall = 0;
  const prisma = {
    branch: {
      findFirst: async () => ({
        id: 'b1',
        name: 'Hauptfiliale',
        address: 'Weg 1',
        invoiceStreet: null,
        invoiceCity: 'Berlin',
        invoiceZip: '10115',
        invoiceVatId: null,
        taxId: null,
        taxNumber: null,
        country: 'DE',
        restaurant: { name: 'R', legalName: 'R GmbH' },
        cashRegisters: [
          {
            id: 'reg-1',
            serial: 'TK-001',
            name: 'Kasse 1',
            brand: null,
            model: null,
            swBrand: null,
            swVersion: null,
            baseCurrency: 'EUR',
            isDefault: true,
          },
        ],
      }),
    },
    cashClosing: {
      findMany: async () => [
        {
          id: 'c1',
          businessDate: new Date('2026-06-02T00:00:00Z'),
          createdAt: new Date('2026-06-02T22:00:00Z'),
        },
      ],
      count: async (args: { where: { businessDate?: { lt: Date } } }) => {
        countArgs.push(args.where);
        return 1;
      },
    },
    fiskaltrustDeSettings: { findUnique: async () => null },
    ftReceipt: {
      findMany: async () => {
        receiptCall += 1;
        if (receiptCall === 1) {
          // The per-register read: one refund that references an earlier sale.
          return [
            {
              id: 'refund-1',
              orderId: 'o2',
              orderNumber: 'ORD-2',
              documentType: 'REFUND',
              invoiceId: null,
              chargeItems: JSON.stringify([]),
              payItems: JSON.stringify([]),
              totalAmount: -5,
              cbReceiptMoment: new Date('2026-06-02T09:00:00Z'),
              status: 'SUBMITTED',
              abortReason: null,
              tseSerial: 'TSE-4711',
              tseStartTime: null,
              signatureCounter: '9',
              transactionNumber: '50',
              ftReceiptMoment: null,
              qrCodeData: 'sig',
              sandbox: false,
              originalReceiptId: 'sale-1',
            },
          ];
        }
        // The original-receipt lookup.
        return [
          {
            id: 'sale-1',
            cbReceiptMoment: originalMoment,
            cashRegister: { serial: 'TK-001' },
          },
        ];
      },
    },
    order: { findMany: async () => [] },
    orderItem: { findMany: async () => [] },
  };
  const time = { tzForBranch: async () => 'Europe/Berlin' };
  return {
    svc: new DsfinvKService(prisma as never, time as never),
    countArgs,
  };
}

describe('C2 the refund reference uses the local business date', () => {
  it('resolves a late-evening original to its local day, not the UTC day', async () => {
    // 2026-06-01 22:30 UTC is 2026-06-02 00:30 in Berlin: the sale belongs to
    // the 2nd. The old code took the ISO/UTC date (the 1st) and counted one
    // closing too low, so the correction pointed at the wrong Z_NR.
    const { svc, countArgs } = serviceHarness(new Date('2026-06-01T22:30:00Z'));
    await svc.planPeriod('r1', 'b1', '2026-06-02', '2026-06-02');

    const refundCount = countArgs.at(-1);
    expect(refundCount?.businessDate?.lt).toEqual(
      new Date('2026-06-02T00:00:00.000Z'),
    );
    expect(refundCount?.businessDate?.lt).not.toEqual(
      new Date('2026-06-01T00:00:00.000Z'),
    );
  });

  it('leaves a midday original on its own local day', async () => {
    const { svc, countArgs } = serviceHarness(new Date('2026-06-02T10:00:00Z'));
    await svc.planPeriod('r1', 'b1', '2026-06-02', '2026-06-02');
    expect(countArgs.at(-1)?.businessDate?.lt).toEqual(
      new Date('2026-06-02T00:00:00.000Z'),
    );
  });
});
