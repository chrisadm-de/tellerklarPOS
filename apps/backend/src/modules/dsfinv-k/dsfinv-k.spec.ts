/**
 * dsfinv-k.spec.ts — the export's correctness rules, without a database.
 *
 * These assert the things an auditor's importer rejects: the decimal comma,
 * the column order, the header of every one of the twenty files, and the
 * arithmetic that has to reconcile (positions → receipt VAT → closing totals).
 *
 * Licence: AGPL-3.0-only (same as TellerKlar)
 */

import {
  buildProcessData,
  collectExport,
  renderFileChunks,
  splitGross,
  vatBuckets,
  vatKeyForRate,
  type ExportClosing,
  type ExportContext,
  type ExportReceipt,
} from './dsfinv-k.build';
import {
  formatDecimal,
  formatLocalDateTime,
  quoteText,
} from './dsfinv-k.format';
import { DSFINV_TABLES, tableByFile } from './dsfinv-k.schema';

const ctx: ExportContext = {
  register: {
    serial: 'TK-001',
    brand: 'TellerKlar',
    model: 'POS',
    swBrand: 'TellerKlar',
    swVersion: '1.53.0',
    baseCurrency: 'EUR',
    tseList: [{ id: 1, serial: 'TSE-4711' }],
  },
  company: {
    name: 'Testgastronomie GmbH',
    street: 'Hauptstr. 1',
    zip: '10115',
    city: 'Berlin',
    country: 'DEU',
    taxNumber: '29/815/08158',
    vatId: 'DE123456789',
  },
  location: {
    name: 'Filiale Mitte',
    street: 'Hauptstr. 1',
    zip: '10115',
    city: 'Berlin',
    country: 'DEU',
    vatId: 'DE123456789',
  },
  timezone: 'Europe/Berlin',
};

function sale(over: Partial<ExportReceipt> = {}): ExportReceipt {
  return {
    bonId: 'r1',
    bonTyp: 'Beleg',
    storno: false,
    start: new Date('2026-06-01T10:00:00Z'),
    end: new Date('2026-06-01T10:00:05Z'),
    operatorId: 'u1',
    operatorName: 'Anna',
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

function closing(receipts: ExportReceipt[], zNr = 1): ExportClosing {
  return {
    zNr,
    createdAt: new Date('2026-06-01T23:00:00Z'),
    businessDate: new Date('2026-06-01T00:00:00Z'),
    receipts,
  };
}

/** Split a rendered file into header + records, without trusting the count. */
function rows(text: string): string[][] {
  return text
    .split('\r\n')
    .filter((l) => l.length > 0)
    .map((l) => l.split(';').map((c) => c.replace(/^"|"$/g, '')));
}

describe('DSFinV-K decimal formatting', () => {
  it('writes a decimal comma and dots as the digit grouping symbol', () => {
    expect(formatDecimal(1234.5, 2)).toBe('1.234,50');
    expect(formatDecimal(21.4, 2)).toBe('21,40');
    expect(formatDecimal(0, 2)).toBe('0,00');
    expect(formatDecimal(1234567.891, 2)).toBe('1.234.567,89');
  });

  it('keeps the sign and rounds half away from zero', () => {
    expect(formatDecimal(-2.5, 2)).toBe('-2,50');
    expect(formatDecimal(-0.005, 2)).toBe('-0,01');
    expect(formatDecimal(0.005, 2)).toBe('0,01');
    expect(formatDecimal(-0.001, 2)).toBe('0,00');
  });

  it('writes five places for unit prices without float drift', () => {
    expect(formatDecimal(1.005, 5)).toBe('1,00500');
    expect(formatDecimal(0.1 + 0.2, 5)).toBe('0,30000');
    expect(formatDecimal(3.333333, 5)).toBe('3,33333');
  });

  it('writes integers for a zero-decimal column', () => {
    expect(formatDecimal(7, 0)).toBe('7');
    expect(formatDecimal(1234, 0)).toBe('1.234');
  });
});

describe('DSFinV-K timestamps', () => {
  it('writes local time without a zone suffix, in the branch timezone', () => {
    // 10:00 UTC is 12:00 in Berlin in June (CEST).
    expect(
      formatLocalDateTime(new Date('2026-06-01T10:00:00Z'), 'Europe/Berlin'),
    ).toBe('2026-06-01T12:00:00');
    // ... and 11:00 in January (CET).
    expect(
      formatLocalDateTime(new Date('2026-01-15T10:00:00Z'), 'Europe/Berlin'),
    ).toBe('2026-01-15T11:00:00');
  });
});

describe('DSFinV-K text quoting', () => {
  it('doubles embedded quotes and wraps the value', () => {
    expect(quoteText('Schnitzel')).toBe('"Schnitzel"');
    expect(quoteText('Café "Zur Post"')).toBe('"Café ""Zur Post"""');
    expect(quoteText('')).toBe('""');
  });
});

describe('DSFinV-K VAT keys', () => {
  it('maps the German rates to Anlage 2 keys', () => {
    expect(vatKeyForRate(19)).toBe(1);
    expect(vatKeyForRate(7)).toBe(2);
    expect(vatKeyForRate(10.7)).toBe(3);
    expect(vatKeyForRate(5.5)).toBe(4);
    expect(vatKeyForRate(0)).toBe(6);
  });

  it('uses the historical keys only for rates that only ever existed historically', () => {
    expect(vatKeyForRate(16)).toBe(21);
    expect(vatKeyForRate(5)).toBe(22);
  });

  it('refuses a rate it cannot prove instead of guessing a tax bucket', () => {
    expect(() => vatKeyForRate(12)).toThrow(/no DSFinV-K UST_SCHLUESSEL/);
    expect(() => vatKeyForRate(-1)).toThrow();
  });
});

describe('DSFinV-K gross/net split', () => {
  it('splits 119,00 € at 19% into 100,00 net and 19,00 tax', () => {
    expect(splitGross(119, 19)).toEqual({ gross: 119, net: 100, tax: 19 });
  });

  it('treats a zero-rated amount as net (no tax)', () => {
    expect(splitGross(50, 0)).toEqual({ gross: 50, net: 50, tax: 0 });
  });

  it('groups the receipt into one bucket per VAT key, summing to the total', () => {
    const buckets = vatBuckets([
      {
        quantity: 1,
        description: 'Essen',
        amount: 10.7,
        vatRate: 7,
        position: 1,
      },
      {
        quantity: 1,
        description: 'Getränk',
        amount: 11.9,
        vatRate: 19,
        position: 2,
      },
    ]);
    expect(buckets.map((b) => b.key)).toEqual([1, 2]);
    const gross = buckets.reduce((s, b) => s + b.gross, 0);
    expect(Number(gross.toFixed(2))).toBe(22.6);
    // Net + tax must reproduce the gross of each bucket.
    for (const b of buckets) {
      expect(Number((b.net + b.tax).toFixed(2))).toBe(
        Number(b.gross.toFixed(2)),
      );
    }
  });
});

describe('TSE process data', () => {
  it('fills the five TSE tax containers in the TSE order, not ours', () => {
    const data = buildProcessData(sale());
    // 7% lands in slot 2, 19% in slot 1; slots 3-5 stay 0.
    expect(data).toBe('Beleg^10.70_10.70_0.00_0.00_0.00^21.40:Bar');
  });

  it('joins multiple tenders and keeps the payment type names', () => {
    const data = buildProcessData(
      sale({
        payItems: [
          {
            description: 'BAR',
            amount: 10,
            paymentType: 'Bar',
            kind: 'payment',
          },
          {
            description: 'KARTE',
            amount: 11.4,
            paymentType: 'ECKarte',
            kind: 'payment',
          },
        ],
      }),
    );
    expect(data).toContain('10.00:Bar|11.40:ECKarte');
  });
});

describe('DSFinV-K export structure', () => {
  const output = collectExport(ctx, [closing([sale()])]);

  it('writes all twenty files the index.xml describes', () => {
    expect(DSFINV_TABLES).toHaveLength(20);
    for (const table of DSFINV_TABLES) {
      expect(output.files.has(table.file)).toBe(true);
    }
  });

  it('writes the header of every file, even a file with no rows', () => {
    const slaves = output.files.get('slaves.csv') ?? '';
    const parsed = rows(slaves);
    expect(parsed).toHaveLength(1); // header only
    expect(parsed[0][0]).toBe('Z_KASSE_ID');
  });

  it('keeps every record aligned with its own header', () => {
    for (const table of DSFINV_TABLES) {
      const text = output.files.get(table.file) ?? '';
      const parsed = rows(text);
      expect(parsed[0]).toEqual(table.columns.map((c) => c.name));
      for (const record of parsed.slice(1)) {
        expect(record).toHaveLength(table.columns.length);
      }
    }
  });

  it('writes the closing key and the period on Stamm_Abschluss', () => {
    const parsed = rows(output.files.get('cashpointclosing.csv') ?? '');
    const header = parsed[0];
    const record = parsed[1];
    const get = (name: string) => record[header.indexOf(name)];
    expect(get('Z_KASSE_ID')).toBe('TK-001');
    expect(get('Z_NR')).toBe('1');
    expect(get('TAXONOMIE_VERSION')).toBe('2.4');
    expect(get('STNR')).toBe('29/815/08158');
    expect(get('USTID')).toBe('DE123456789');
    expect(get('Z_SE_ZAHLUNGEN')).toBe('21,40');
    expect(get('Z_SE_BARZAHLUNGEN')).toBe('21,40');
  });

  it('writes one Bonpos row per charge item with a five-place unit price', () => {
    const parsed = rows(output.files.get('lines.csv') ?? '');
    const header = parsed[0];
    const body = parsed.slice(1);
    expect(body).toHaveLength(2);
    const bier = body.find((r) => r[header.indexOf('ARTIKELTEXT')] === 'Bier');
    expect(bier).toBeDefined();
    // 10,70 over 2 units = 5,35 per unit, at five places.
    expect(bier?.[header.indexOf('STK_BR')]).toBe('5,35000');
    expect(bier?.[header.indexOf('MENGE')]).toBe('2,000');
    expect(bier?.[header.indexOf('INHAUS')]).toBe('1');
    expect(bier?.[header.indexOf('GV_TYP')]).toBe('Umsatz');
  });

  it('reconciles the receipt VAT with its positions', () => {
    const parsed = rows(output.files.get('transactions_vat.csv') ?? '');
    const header = parsed[0];
    const body = parsed.slice(1);
    const total = body.reduce(
      (s, r) =>
        s +
        Number(
          String(r[header.indexOf('BON_BRUTTO')])
            .replace(/\./g, '')
            .replace(',', '.'),
        ),
      0,
    );
    expect(Number(total.toFixed(2))).toBe(21.4);
  });

  it('writes the TSE transaction when the middleware returned one', () => {
    const parsed = rows(output.files.get('transactions_tse.csv') ?? '');
    const header = parsed[0];
    const record = parsed[1];
    // TSE_ID is numeric (the join key to tse.csv); the serial is separate.
    expect(record[header.indexOf('TSE_ID')]).toBe('1');
    expect(record[header.indexOf('TSE_TANR')]).toBe('42');
    expect(record[header.indexOf('TSE_TA_SIGZ')]).toBe('7');
    // 10:00/10:01 UTC are 12:00/12:01 in Berlin.
    expect(record[header.indexOf('TSE_TA_START')]).toBe('2026-06-01T12:00:01');
  });
});

describe('DSFinV-K business cases', () => {
  it('books a discount as its own Rabatt case, not inside Umsatz', () => {
    const discounted = sale({
      totalGross: 20.4,
      chargeItems: [
        {
          quantity: 1,
          description: 'Schnitzel',
          amount: 10.7,
          vatRate: 7,
          position: 1,
        },
        {
          quantity: 1,
          description: 'Bier',
          amount: 10.7,
          vatRate: 19,
          position: 2,
        },
        {
          quantity: 1,
          description: 'Discount',
          amount: -1,
          vatRate: 7,
          position: 3,
          kind: 'discount',
        },
      ],
    });
    const out = collectExport(ctx, [closing([discounted])]);
    const parsed = rows(out.files.get('businesscases.csv') ?? '');
    const header = parsed[0];
    const cases = parsed.slice(1).map((r) => ({
      typ: r[header.indexOf('GV_TYP')],
      key: r[header.indexOf('UST_SCHLUESSEL')],
      gross: r[header.indexOf('Z_UMS_BRUTTO')],
    }));
    // businesscases.csv states 5 decimals (index.xml), not 2.
    expect(
      cases.some((c) => c.typ === 'Rabatt' && c.gross === '-1,00000'),
    ).toBe(true);
    // The 7% Umsatz row must not silently absorb the discount.
    const umsatz7 = cases.find((c) => c.typ === 'Umsatz' && c.key === '2');
    expect(umsatz7?.gross).toBe('10,70000');
  });

  it('states a tip as TrinkgeldAN and keeps it out of the payment rows', () => {
    const tipped = sale({
      totalGross: 21.4,
      payItems: [
        {
          description: 'BAR',
          amount: 23.4,
          paymentType: 'Bar',
          kind: 'payment',
        },
        { description: 'Tip', amount: -2, paymentType: 'Keine', kind: 'tip' },
      ],
    });
    const out = collectExport(ctx, [closing([tipped])]);

    const cases = rows(out.files.get('businesscases.csv') ?? '');
    const caseHeader = cases[0];
    const tip = cases
      .slice(1)
      .find((r) => r[caseHeader.indexOf('GV_TYP')] === 'TrinkgeldAN');
    expect(tip?.[caseHeader.indexOf('Z_UMS_BRUTTO')]).toBe('2,00000');

    const pays = rows(out.files.get('datapayment.csv') ?? '');
    const payHeader = pays[0];
    const types = pays.slice(1).map((r) => r[payHeader.indexOf('ZAHLART_TYP')]);
    expect(types).toEqual(['Bar']);

    // The day's payment sum is the tender, not the tender minus the tip.
    const closingRows = rows(out.files.get('payment.csv') ?? '');
    const ch = closingRows[0];
    const bar = closingRows
      .slice(1)
      .find((r) => r[ch.indexOf('ZAHLART_TYP')] === 'Bar');
    expect(bar?.[ch.indexOf('Z_ZAHLART_BETRAG')]).toBe('23,40');
  });
});

describe('DSFinV-K abandoned receipt', () => {
  const aborted = sale({
    bonId: 'r-abort',
    bonTyp: 'AVBelegabbruch',
    abortReason: 'Signatur fehlgeschlagen nach 10 Versuchen: timeout',
    totalGross: 21.4,
    chargeItems: [],
    payItems: [],
    tse: undefined,
  });
  const out = collectExport(ctx, [closing([aborted])]);

  it('writes it as AVBelegabbruch with a zero turnover and the reason in the note', () => {
    const parsed = rows(out.files.get('transactions.csv') ?? '');
    const header = parsed[0];
    const record = parsed[1];
    expect(record[header.indexOf('BON_TYP')]).toBe('AVBelegabbruch');
    expect(record[header.indexOf('UMS_BRUTTO')]).toBe('0,00');
    expect(record[header.indexOf('BON_NOTIZ')]).toContain(
      'Signatur fehlgeschlagen',
    );
  });

  it('invents neither positions nor VAT for it', () => {
    expect(rows(out.files.get('lines.csv') ?? '')).toHaveLength(1);
    expect(rows(out.files.get('transactions_vat.csv') ?? '')).toHaveLength(1);
    expect(rows(out.files.get('datapayment.csv') ?? '')).toHaveLength(1);
  });
});

describe('DSFinV-K chunked rendering', () => {
  it('produces the same bytes streamed per closing as collected at once', () => {
    const closings = [
      closing([sale()], 1),
      closing([sale({ bonId: 'r2' })], 2),
    ];
    const collected = collectExport(ctx, closings);

    for (const table of DSFINV_TABLES) {
      const streamed = [...renderFileChunks(ctx, closings, table.file)].join(
        '',
      );
      expect(streamed).toBe(collected.files.get(table.file));
    }
  });

  it('keeps a closing block together, so Stamm_Abschluss is per day', () => {
    const closings = [
      closing([sale()], 1),
      closing([sale({ bonId: 'r2' })], 2),
    ];
    const chunks = [...renderFileChunks(ctx, closings, 'cashpointclosing.csv')];
    // header + one chunk per closing with rows
    expect(chunks).toHaveLength(3);
    expect(rows(chunks[1])).toHaveLength(1); // record only, no header
    expect(rows(chunks[2])).toHaveLength(1);
  });
});

describe('DSFinV-K schema catalogue', () => {
  it('declares a decimals count for every numeric column', () => {
    for (const table of DSFINV_TABLES) {
      for (const column of table.columns) {
        if (column.type === 'num') {
          expect(Number.isInteger(column.decimals)).toBe(true);
          expect(column.decimals).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('resolves every file name the export writes', () => {
    for (const table of DSFINV_TABLES) {
      expect(tableByFile(table.file)?.table).toBe(table.table);
    }
    expect(tableByFile('does-not-exist.csv')).toBeUndefined();
  });
});
