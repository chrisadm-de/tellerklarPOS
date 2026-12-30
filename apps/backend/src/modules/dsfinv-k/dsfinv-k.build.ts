/**
 * dsfinv-k.build.ts — the export's pure core: closings + receipts in, CSV text out.
 *
 * Kept free of Prisma and Nest so the correctness rules below can be tested
 * without a database and reviewed without reading a query. The service layer
 * only loads data and hands it here.
 *
 * Structure follows the BZSt description: an export is ONE set of twenty files
 * covering a period, and inside it every row hangs on a Kassenabschluss
 * (Z_KASSE_ID + Z_ERSTELLUNG + Z_NR). A period usually holds many closings, so
 * the same file repeats the closing key once per closing block — that is the
 * grouping the auditor reads. Receipt rows additionally carry BON_ID.
 *
 * License: AGPL-3.0-only (same as TellerKlar)
 */

import {
  DSFINV_TABLES,
  TAXONOMY_VERSION,
  tableByFile,
} from './dsfinv-k.schema';
import {
  RECORD_DELIMITER,
  formatCell,
  formatLocalDate,
  formatLocalDateTime,
  headerRecord,
  joinRecord,
  type FormatWarning,
} from './dsfinv-k.format';

/** One charge line as it was signed (mirrors FtChargeItem in the fiscal module). */
export interface ExportChargeItem {
  quantity: number;
  description: string;
  /** Gross amount; negative on a return line. */
  amount: number;
  vatRate: number;
  position: number;
  /** Article number, when the menu item carries a SKU. */
  articleNumber?: string | null;
  /**
   * What the line is. A discount is not a position of its own in the Bonpos:
   * the fiscal module books it as a negative charge item flagged as a
   * discount, so the export must show it as a business case (GV_TYP Rabatt)
   * and keep it out of the position rows — otherwise the item sums would
   * double-count the reduction.
   */
  kind?: 'sale' | 'discount';
}

/** DSFinV-K payment types (Anlage, spec 2.4 p.61). */
export type ZahlartTyp =
  | 'Bar'
  | 'Unbar'
  | 'Keine'
  | 'ECKarte'
  | 'Kreditkarte'
  | 'ElZahlungsdienstleister'
  | 'Guthabenkarte';

/** One payment as it was signed (mirrors FtPayItem). */
export interface ExportPayItem {
  description: string;
  amount: number;
  paymentType: ZahlartTyp;
  /**
   * A tip to the employee is a separate business case (GV_TYP TrinkgeldAN)
   * booked as a NEGATIVE pay item, and change given back (Wechselgeld) is a
   * till movement. Neither is a payment in datapayment.csv: listing them there
   * would make the payment sums of a receipt exceed the receipt total.
   */
  kind?: 'payment' | 'tip' | 'change';
}

export interface ExportTse {
  serial: string;
  transactionNumber: string;
  start: Date;
  end: Date;
  /** TSE_TA_VORGANGSART, e.g. "Kassenbeleg-V1". */
  processType: string;
  signatureCounter: string;
  signature: string;
  /** TSE_VORGANGSDATEN, built by buildProcessData(). */
  processData: string;
  /** TSE_TA_FEHLER; set only when the TSE reported a fault. */
  error?: string;
}

/**
 * BON_TYP values this export can produce.
 *
 * A refund of a paid sale is NOT 'AVBelegstorno': that type cancels an
 * "anderer Vorgang" (an AV receipt that was never paid). A paid sale reversed
 * at the till is a regular Beleg with negative amounts, BON_STORNO = 1 and a
 * reference back to the original — which is exactly how the TSE signed it
 * (IsReturn flag on a new business case).
 */
export type BonTyp = 'Beleg' | 'AVRechnung' | 'AVBelegabbruch';

export interface ExportReference {
  type: string;
  name: string;
  date: Date;
  zKasseId: string;
  zNr: number;
  bonId: string;
  /** 1-based line the reference belongs to; empty for a receipt-level link. */
  position?: string;
}

export interface ExportReceipt {
  /** BON_ID — the receipt's stable id, max 40 chars. */
  bonId: string;
  bonTyp: BonTyp;
  /** Free-text addition, e.g. "Storno" on a return. */
  bonName?: string;
  storno: boolean;
  start: Date;
  end: Date;
  operatorId?: string | null;
  operatorName?: string | null;
  /** Gross total of the receipt, as signed. */
  totalGross: number;
  /** Verzehr an Ort und Stelle — 1 for dine-in, 0 for takeaway/delivery. */
  inHouse: boolean;
  chargeItems: ExportChargeItem[];
  payItems: ExportPayItem[];
  tse?: ExportTse;
  /** Reason a receipt was abandoned (AVBelegabbruch only). */
  abortReason?: string;
  /**
   * A Tagesabschluss (documentType DAILY_CLOSING). It IS a signed document, so
   * it keeps its Bonkopf and its TSE transaction, but the day it closes is
   * already represented by cashpointclosing.csv and by the day's own sale
   * receipts. Its net till movement must therefore not enter any turnover or
   * payment total, or the day is counted twice against itself.
   */
  isClosing?: boolean;
  reference?: ExportReference;
}

/**
 * State, in the dataset's own header, what the export left out.
 *
 * The ZIP carries exactly the tables index.xml declares; adding a 21st file for
 * a note would make the dataset disagree with its own index and be rejected by
 * an importer. The DTD fixes DataSupplier to `(Name, Location, Comment)` —
 * exactly one Comment — so the note is appended to that one Comment and the
 * provenance line already in the asset is kept.
 *
 * PENDING/SIGNING receipts are dropped on purpose (an unsigned row is not a
 * document), but a silent gap in a fiscal export is what an auditor reads as an
 * omission. This makes the gap explicit and countable in the file they receive,
 * not only in the application log.
 */
export function withDatasetComment(xml: string, note: string): string {
  if (!note.trim()) return xml;
  const esc = (v: string) =>
    v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const m = /<Comment>([^<]*)<\/Comment>/;
  const found = m.exec(xml);
  const appended = `${esc(note.trim())}`;
  if (!found) {
    // No Comment at all: the DTD requires one, so add it after Location. The
    // asset writes it self-closing (`<Location />`), so matching only
    // `</Location>` would silently do nothing — the note would be dropped
    // exactly when it matters. Handle both forms.
    const emptyLoc = /<Location\s*\/>/;
    if (emptyLoc.test(xml)) {
      return xml.replace(
        emptyLoc,
        `<Location />\n    <Comment>${appended}</Comment>`,
      );
    }
    const pairedLoc = /<Location>[\s\S]*?<\/Location>/;
    if (pairedLoc.test(xml)) {
      return xml.replace(
        pairedLoc,
        (m) => `${m}\n    <Comment>${appended}</Comment>`,
      );
    }
    // Last resort: still inside DataSupplier, before its closing tag.
    return xml.replace(
      '</DataSupplier>',
      `  <Comment>${appended}</Comment>\n  </DataSupplier>`,
    );
  }
  const merged = found[1].trim()
    ? `${esc(found[1].trim())}; ${appended}`
    : appended;
  return xml.replace(found[0], `<Comment>${merged}</Comment>`);
}

export interface ExportClosing {
  /** Z_NR — consecutive closing number per register, 1-based. */
  zNr: number;
  /** Closing instant (Z_ERSTELLUNG). */
  createdAt: Date;
  /** Business day the closing covers (Z_BUCHUNGSTAG). */
  businessDate: Date;
  receipts: ExportReceipt[];
}

export interface ExportRegister {
  /** Z_KASSE_ID — serial the register is registered under at the TSE. */
  serial: string;
  name?: string | null;
  brand?: string | null;
  model?: string | null;
  swBrand?: string | null;
  swVersion?: string | null;
  baseCurrency: string;
  /**
   * The TSE(s) this export declares, one entry per TSE that actually signed a
   * receipt in the period.
   *
   * `serial` must be the serial the middleware returned on the receipts, not
   * the fiskaltrust CashBox id: the CashBox id is a portal GUID, and tse.csv
   * naming it left the real TSE undeclared while transactions carried a serial
   * that appeared in no master row — the auditor's cross-check failed. `id` is
   * the numeric TSE_ID that joins transactions_tse.csv to tse.csv.
   */
  tseList?: ExportTseMaster[];
}

/** One TSE master record (Stamm_TSE). */
export interface ExportTseMaster {
  /** TSE_ID — NUMERIC, joins transactions_tse.TSE_ID to tse.TSE_ID. */
  id: number;
  /** TSE_SERIAL — the serial the middleware reported, not a CashBox id. */
  serial: string;
  signatureAlgorithm?: string;
  timeFormat?: string;
  publicKey?: string;
  certificate?: string;
}

export interface ExportCompany {
  name: string;
  street?: string | null;
  zip?: string | null;
  city?: string | null;
  /** ISO alpha-3, e.g. DEU. */
  country: string;
  /** Steuernummer (STNR). */
  taxNumber?: string | null;
  /** USt-IdNr (USTID). */
  vatId?: string | null;
}

export interface ExportLocation {
  name: string;
  street?: string | null;
  zip?: string | null;
  city?: string | null;
  country: string;
  vatId?: string | null;
}

/** Everything an export needs that is not per-closing. */
export interface ExportContext {
  register: ExportRegister;
  company: ExportCompany;
  location: ExportLocation;
  timezone: string;
}

export interface BuildOutput {
  /** CSV text per file, header included, CRLF terminated. */
  files: Map<string, string>;
  warnings: FormatWarning[];
  /** Rows written per file — lets the caller log an empty export honestly. */
  rowCounts: Map<string, number>;
}

const EMPTY = '';

const round2 = (n: number) => Math.round(n * 100 + Number.EPSILON) / 100;

/**
 * UST_SCHLUESSEL for a VAT percentage, from Anlage 2 (revision 2024-12-05).
 *
 * Keys 1-4 are the "rate in force at the time of the transaction", so 19 is
 * always key 1 and 7 always key 2 regardless of the receipt's year. Keys 11+
 * are the published historical exceptions; they are only used for the rates
 * that only ever existed as historical (16/5/9.5/9/8.4).
 *
 * A rate outside this table throws: writing a guessed tax bucket would
 * misstate the auditor's VAT reconciliation, which is worse than a failed
 * export the operator can act on.
 */
export function vatKeyForRate(rate: number): number {
  switch (rate) {
    case 19:
      return 1;
    case 7:
      return 2;
    case 10.7:
      return 3; // §24 Abs.1 Nr.3 UStG Durchschnittssatz
    case 5.5:
      return 4; // §24 Abs.1 Nr.1 UStG Durchschnittssatz
    case 0:
      return 6; // Umsatzsteuerfrei
    case 16:
      return 21;
    case 5:
      return 22;
    case 9.5:
      return 23;
    case 9:
      return 33;
    case 8.4:
      return 43;
    default:
      // "Nicht steuerbar" (key 5) is a legal statement about the transaction,
      // not something a percentage can imply — so it is never inferred.
      throw new Error(
        `VAT rate ${rate}% has no DSFinV-K UST_SCHLUESSEL; the line cannot be exported`,
      );
  }
}

const VAT_KEY_DESCRIPTION: Record<number, string> = {
  1: 'Allgemeiner Steuersatz § 12 Abs. 1 UStG',
  2: 'Ermäßigter Steuersatz § 12 Abs. 2 UStG',
  3: 'Durchschnittssatz § 24 Abs. 1 Nr. 3 UStG',
  4: 'Durchschnittssatz § 24 Abs. 1 Nr. 1 UStG',
  5: 'Nicht steuerbar',
  6: 'Umsatzsteuerfrei',
  7: 'Umsatzsteuer nicht ermittelbar',
  21: 'Historischer allgemeiner Steuersatz § 12 Abs. 1 UStG',
  22: 'Historischer ermäßigter Steuersatz § 12 Abs. 2 UStG',
  23: 'Historischer Durchschnittssatz § 24 Abs. 1 Nr. 3 UStG',
  33: 'Historischer Durchschnittssatz § 24 Abs. 1 Nr. 3 UStG',
  43: 'Historischer Durchschnittssatz § 24 Abs. 1 Nr. 3 UStG',
};

/** Net and tax split of a gross amount, as the receipt states it. */
export function splitGross(
  gross: number,
  rate: number,
): { gross: number; net: number; tax: number } {
  const g = round2(gross);
  if (rate === 0) return { gross: g, net: g, tax: 0 };
  const net = round2(g / (1 + rate / 100));
  return { gross: g, net, tax: round2(g - net) };
}

/** The VAT buckets of one receipt, summed from its charge lines. */
export function vatBuckets(
  items: ExportChargeItem[],
): Array<{ key: number; gross: number; net: number; tax: number }> {
  const byKey = new Map<number, { gross: number; net: number; tax: number }>();
  for (const it of items) {
    const key = vatKeyForRate(it.vatRate);
    const split = splitGross(it.amount, it.vatRate);
    const acc = byKey.get(key) ?? { gross: 0, net: 0, tax: 0 };
    acc.gross = round2(acc.gross + split.gross);
    acc.net = round2(acc.net + split.net);
    acc.tax = round2(acc.tax + split.tax);
    byKey.set(key, acc);
  }
  return [...byKey.entries()]
    .sort(([a], [b]) => a - b)
    .map(([key, v]) => ({ key, ...v }));
}

/**
 * `TSE_VORGANGSDATEN` in the published shape:
 *   `Beleg^<gross per tax slot, "_"-joined>^<payments "amount:type" joined "|">`
 *
 * The tax slots are the TSE's own five containers, in ITS order, not the order
 * of our rate list: slot 1 = 19%, 2 = 7%, 3 = 10.7%, 4 = 5.5%, 5 = all zero
 * rates. A wrong slot makes the auditor's signature check fail even when every
 * amount is right.
 */
export function buildProcessData(receipt: ExportReceipt): string {
  const slotRates = [19, 7, 10.7, 5.5, 0];
  /**
   * The TSE container a rate is booked in. The historical rates share the
   * container of the base rate they replaced (16% was the 19% slot, 5% the 7%
   * slot), because that is the container the TSE actually signed.
   */
  const slotOf = (rate: number): number | null => {
    switch (rate) {
      case 19:
      case 16:
        return 19;
      case 7:
      case 5:
        return 7;
      case 10.7:
      case 9.5:
      case 9:
      case 8.4:
        return 10.7;
      case 5.5:
        return 5.5;
      case 0:
        return 0;
      default:
        return null;
    }
  };
  const sums = slotRates.map((rate) =>
    round2(
      receipt.chargeItems
        .filter((it) => slotOf(it.vatRate) === rate)
        .reduce((s, it) => s + it.amount, 0),
    ),
  );
  const fmt = (n: number) => n.toFixed(2);
  const payments = receipt.payItems
    .map(
      (p) =>
        `${fmt(p.amount)}:${p.paymentType === 'Keine' ? 'Keine' : p.paymentType}`,
    )
    .join('|');
  return `${receipt.bonTyp}^${sums.map(fmt).join('_')}^${payments}`;
}

/** One complete CSV record, already quoted and joined — no line ending. */
export type RecordSink = (file: string, record: string) => void;

/** Writes records by column NAME, so a schema reorder can never misalign them. */
class RowWriter {
  readonly warnings: FormatWarning[] = [];
  readonly rowCounts = new Map<string, number>();

  constructor(
    private readonly sink: RecordSink,
    private readonly onWarning: (w: FormatWarning) => void,
    /** Render only this file; every other write is skipped before formatting. */
    private readonly only: string | null = null,
  ) {}

  write(
    file: string,
    values: Record<string, string | number | null | undefined>,
  ): void {
    if (this.only !== null && file !== this.only) return;
    const table = tableByFile(file);
    if (!table) throw new Error(`unknown DSFinV-K file ${file}`);
    const cells = table.columns.map((c) =>
      formatCell(c, values[c.name], file, (w) => {
        this.warnings.push(w);
        this.onWarning(w);
      }),
    );
    this.sink(file, joinRecord(cells));
    this.rowCounts.set(file, (this.rowCounts.get(file) ?? 0) + 1);
  }
}

/** Header plus every record of one file, as the bytes of that ZIP entry. */
export function renderFile(
  ctx: ExportContext,
  closings: ExportClosing[],
  file: string,
  onWarning: (w: FormatWarning) => void = () => undefined,
): { text: string; rowCount: number } {
  const table = tableByFile(file);
  if (!table) throw new Error(`unknown DSFinV-K file ${file}`);
  let body = '';
  const writer = new RowWriter(
    (_f, record) => {
      body += record + RECORD_DELIMITER;
    },
    onWarning,
    file,
  );
  writeAll(writer, ctx, closings);
  // The header is written even for a table with no rows: the format requires
  // all twenty files and an absent file is a rejected export.
  return {
    text: headerRecord(table.columns) + RECORD_DELIMITER + body,
    rowCount: writer.rowCounts.get(file) ?? 0,
  };
}

/**
 * One file as a sequence of chunks: header first, then one chunk per closing.
 *
 * Chunking per closing is what keeps memory flat on a big period — a day of
 * receipts is a few hundred kilobytes, a year is gigabytes — while still
 * writing all twenty tables in index.xml order.
 */
export function* renderFileChunks(
  ctx: ExportContext,
  closings: ExportClosing[],
  file: string,
  onWarning: (w: FormatWarning) => void = () => undefined,
): Generator<string> {
  const table = tableByFile(file);
  if (!table) throw new Error(`unknown DSFinV-K file ${file}`);
  // The header is written even for a table with no rows: the format requires
  // all twenty files and an absent file is a rejected export.
  yield headerRecord(table.columns) + RECORD_DELIMITER;
  for (const closing of closings) {
    const parts: string[] = [];
    const writer = new RowWriter(
      (_f, record) => parts.push(record),
      onWarning,
      file,
    );
    // One closing at a time also keeps the aggregates honest: Stamm_Abschluss
    // sums the receipts of ITS closing, never the whole period.
    writeAll(writer, ctx, [closing]);
    if (parts.length > 0) {
      yield parts.map((r) => r + RECORD_DELIMITER).join('');
    }
  }
}

/** Collects a whole export into strings — for tests and small exports. */
export function collectExport(
  ctx: ExportContext,
  closings: ExportClosing[],
): BuildOutput {
  const rows = new Map<string, string[]>();
  const writer = new RowWriter(
    (file, record) => {
      const list = rows.get(file) ?? [];
      list.push(record);
      rows.set(file, list);
    },
    () => undefined,
  );
  writeAll(writer, ctx, closings);

  const files = new Map<string, string>();
  for (const table of DSFINV_TABLES) {
    const body = (rows.get(table.file) ?? [])
      .map((r) => r + RECORD_DELIMITER)
      .join('');
    files.set(
      table.file,
      headerRecord(table.columns) + RECORD_DELIMITER + body,
    );
  }
  return { files, warnings: writer.warnings, rowCounts: writer.rowCounts };
}

/** Build every file for a whole export period. */
function writeAll(
  w: RowWriter,
  ctx: ExportContext,
  closings: ExportClosing[],
): void {
  const { register, company, location } = ctx;
  const tz = ctx.timezone;

  // Stamm tables describe the register once per closing, because every row of
  // every table must be reachable from a closing key. Emitting them per closing
  // is what the format's own grouping expects.
  for (const closing of closings) {
    const key = {
      Z_KASSE_ID: register.serial,
      Z_ERSTELLUNG: formatLocalDateTime(closing.createdAt, tz),
      Z_NR: closing.zNr,
    };

    // Turnover-bearing receipts only. An abandoned receipt booked nothing, and
    // a Tagesabschluss is the day's own summary: its net till movement is
    // already represented by cashpointclosing.csv and by the day's sale
    // receipts, so counting it here would report the day twice against itself.
    const booked = closing.receipts.filter(
      (r) => r.bonTyp !== 'AVBelegabbruch' && !r.isClosing,
    );
    const tenders = (r: ExportReceipt) =>
      r.payItems.filter((p) => !p.kind || p.kind === 'payment');
    const allPayments = round2(
      booked.reduce(
        (s, r) => s + tenders(r).reduce((a, p) => a + p.amount, 0),
        0,
      ),
    );
    const cashPayments = round2(
      booked.reduce(
        (s, r) =>
          s +
          tenders(r)
            .filter((p) => p.paymentType === 'Bar')
            .reduce((a, p) => a + p.amount, 0),
        0,
      ),
    );
    const bonIds = closing.receipts.map((r) => r.bonId);

    // ── Stamm_Abschluss ──────────────────────────────────────────────────────
    w.write('cashpointclosing.csv', {
      ...key,
      Z_BUCHUNGSTAG: formatLocalDate(closing.businessDate, tz),
      // Column name is the German TAXONOMIE_VERSION; the constant is ours.
      TAXONOMIE_VERSION: TAXONOMY_VERSION,
      Z_START_ID: bonIds[0] ?? EMPTY,
      Z_ENDE_ID: bonIds[bonIds.length - 1] ?? EMPTY,
      NAME: company.name,
      STRASSE: company.street ?? EMPTY,
      PLZ: company.zip ?? EMPTY,
      ORT: company.city ?? EMPTY,
      LAND: company.country,
      STNR: company.taxNumber ?? EMPTY,
      USTID: company.vatId ?? EMPTY,
      Z_SE_ZAHLUNGEN: allPayments,
      Z_SE_BARZAHLUNGEN: cashPayments,
    });

    // ── Stamm_Orte ───────────────────────────────────────────────────────────
    w.write('location.csv', {
      ...key,
      LOC_NAME: location.name,
      LOC_STRASSE: location.street ?? EMPTY,
      LOC_PLZ: location.zip ?? EMPTY,
      LOC_ORT: location.city ?? EMPTY,
      LOC_LAND: location.country,
      LOC_USTID: location.vatId ?? EMPTY,
    });

    // ── Stamm_Kassen ─────────────────────────────────────────────────────────
    w.write('cashregister.csv', {
      ...key,
      KASSE_BRAND: register.brand ?? 'TellerKlar',
      KASSE_MODELL: register.model ?? 'POS',
      // One device is one Kasse here, so the register serial is both the
      // Z_KASSE_ID and the hardware serial number.
      KASSE_SERIENNR: register.serial,
      KASSE_SW_BRAND: register.swBrand ?? 'TellerKlar',
      KASSE_SW_VERSION: register.swVersion ?? EMPTY,
      KASSE_BASISWAEH_CODE: register.baseCurrency,
      KEINE_UST_ZUORDNUNG: '0',
    });

    // ── Stamm_TSE ────────────────────────────────────────────────────────────
    for (const tse of register.tseList ?? []) {
      w.write('tse.csv', {
        ...key,
        TSE_ID: tse.id,
        TSE_SERIAL: tse.serial,
        TSE_SIG_ALGO: tse.signatureAlgorithm ?? 'ecdsa-plain-SHA256',
        TSE_ZEITFORMAT: tse.timeFormat ?? 'unixTime',
        TSE_PD_ENCODING: 'UTF-8',
        TSE_PUBLIC_KEY: tse.publicKey ?? EMPTY,
        TSE_ZERTIFIKAT_I: tse.certificate ?? EMPTY,
        TSE_ZERTIFIKAT_II: EMPTY,
      });
    }

    // ── Stamm_USt: only the keys this closing actually used ──────────────────
    const rateByKey = new Map<number, number>();
    for (const r of booked) {
      for (const it of r.chargeItems) {
        rateByKey.set(vatKeyForRate(it.vatRate), it.vatRate);
      }
    }
    for (const k of [...rateByKey.keys()].sort((a, b) => a - b)) {
      w.write('vat.csv', {
        ...key,
        UST_SCHLUESSEL: k,
        UST_SATZ: rateByKey.get(k) ?? 0,
        UST_BESCHR: VAT_KEY_DESCRIPTION[k] ?? EMPTY,
      });
    }

    // ── Z_GV_Typ: one row per business-case type and VAT key ────────────────
    // A discount is its own business case (GV_TYP Rabatt) with a negative
    // amount, not a reduction of the Umsatz row: the TSE signed it as a
    // separate charge item, and the auditor reconciles the two against the
    // Bonpos. Folding it into Umsatz would hide the reduction and break the
    // match with lines.csv.
    const caseByType = new Map<
      string,
      Map<number, { gross: number; net: number; tax: number }>
    >();
    const addCase = (
      gvTyp: string,
      buckets: Array<{ key: number; gross: number; net: number; tax: number }>,
    ) => {
      let perKey = caseByType.get(gvTyp);
      if (!perKey) {
        perKey = new Map();
        caseByType.set(gvTyp, perKey);
      }
      for (const b of buckets) {
        const acc = perKey.get(b.key) ?? { gross: 0, net: 0, tax: 0 };
        acc.gross = round2(acc.gross + b.gross);
        acc.net = round2(acc.net + b.net);
        acc.tax = round2(acc.tax + b.tax);
        perKey.set(b.key, acc);
      }
    };
    let tipTotal = 0;
    for (const r of booked) {
      addCase(
        'Umsatz',
        vatBuckets(r.chargeItems.filter((it) => it.kind !== 'discount')),
      );
      addCase(
        'Rabatt',
        vatBuckets(r.chargeItems.filter((it) => it.kind === 'discount')),
      );
      // Tip to the employee: booked as a NEGATIVE pay item in the fiscal
      // module (TrinkgeldAN), stated here as its own business case. It carries
      // no VAT — a tip is not consideration for the restaurant's supply.
      const tips = r.payItems.filter((p) => p.kind === 'tip');
      if (tips.length > 0) {
        tipTotal = round2(
          tipTotal + tips.reduce((a, p) => a + Math.abs(p.amount), 0),
        );
      }
    }
    for (const [gvTyp, perKey] of caseByType) {
      for (const [k, v] of [...perKey.entries()].sort(([a], [b]) => a - b)) {
        w.write('businesscases.csv', {
          ...key,
          GV_TYP: gvTyp,
          GV_NAME: EMPTY,
          UST_SCHLUESSEL: k,
          Z_UMS_BRUTTO: v.gross,
          Z_UMS_NETTO: v.net,
          Z_UST: v.tax,
        });
      }
    }
    if (tipTotal !== 0) {
      w.write('businesscases.csv', {
        ...key,
        GV_TYP: 'TrinkgeldAN',
        GV_NAME: EMPTY,
        UST_SCHLUESSEL: 7, // Umsatzsteuer nicht ermittelbar: no VAT on a tip
        Z_UMS_BRUTTO: tipTotal,
        Z_UMS_NETTO: tipTotal,
        Z_UST: 0,
      });
    }

    // ── Z_Zahlart / Z_Waehrungen ─────────────────────────────────────────────
    // Only real tenders. A tip (negative pay item) and change given back are
    // not payments: counting them here would make the day's payment sum
    // disagree with the receipts it is derived from.
    const byType = new Map<ZahlartTyp, number>();
    for (const r of booked) {
      for (const p of r.payItems.filter(
        (x) => !x.kind || x.kind === 'payment',
      )) {
        byType.set(
          p.paymentType,
          round2((byType.get(p.paymentType) ?? 0) + p.amount),
        );
      }
    }
    for (const [type, amount] of [...byType.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      w.write('payment.csv', {
        ...key,
        ZAHLART_TYP: type,
        ZAHLART_NAME: type,
        Z_ZAHLART_BETRAG: amount,
      });
    }
    const cashTotal = byType.get('Bar') ?? 0;
    if (cashTotal !== 0) {
      w.write('cash_per_currency.csv', {
        ...key,
        ZAHLART_WAEH: register.baseCurrency,
        ZAHLART_BETRAG_WAEH: cashTotal,
      });
    }

    // ── Per receipt ──────────────────────────────────────────────────────────
    for (const [index, r] of closing.receipts.entries()) {
      const bonKey = { ...key, BON_ID: r.bonId };
      const aborted = r.bonTyp === 'AVBelegabbruch';

      w.write('transactions.csv', {
        ...bonKey,
        // BON_NR is an integer column: the receipt's ordinal inside its
        // closing, so it never depends on a global sequence we do not keep.
        BON_NR: index + 1,
        BON_TYP: r.bonTyp,
        BON_NAME: r.bonName ?? (aborted ? 'Belegabbruch' : EMPTY),
        TERMINAL_ID: register.serial,
        BON_STORNO: r.storno ? '1' : '0',
        BON_START: formatLocalDateTime(r.start, tz),
        BON_ENDE: formatLocalDateTime(r.end, tz),
        BEDIENER_ID: r.operatorId ?? EMPTY,
        BEDIENER_NAME: r.operatorName ?? EMPTY,
        // Nothing was booked on an abandoned receipt, so its turnover is 0.
        // The amount that actually changed hands is kept in the note: the
        // auditor must see it, but it must not enter any VAT total. A
        // Tagesabschluss is the same case from the other side: it IS signed,
        // but what it states is the day's total, which its own sale receipts
        // already carry — so its Bonkopf turnover is 0 and the note names the
        // net till movement for the auditor.
        UMS_BRUTTO: aborted || r.isClosing ? 0 : r.totalGross,
        BON_NOTIZ: aborted
          ? `Belegabbruch: ${r.abortReason ?? 'ohne Signatur'} (erhoben: ${r.totalGross.toFixed(2)} EUR)`
          : r.isClosing
            ? `Tagesabschluss (Netto-Kassenbewegung: ${r.totalGross.toFixed(2)} EUR, im Abschluss ausgewiesen)`
            : EMPTY,
      });

      // The tenders of this receipt. Tip and change are excluded for the same
      // reason as in payment.csv: they are not payments of the bill. The
      // closing's "payment" is the net till movement, which payment.csv and
      // cash_per_currency.csv already state per day — repeating it here would
      // make the per-receipt tenders disagree with the day's total.
      for (const p of r.isClosing
        ? []
        : r.payItems.filter((x) => !x.kind || x.kind === 'payment')) {
        w.write('datapayment.csv', {
          ...bonKey,
          ZAHLART_TYP: p.paymentType,
          ZAHLART_NAME: p.description || p.paymentType,
          ZAHLWAEH_CODE: register.baseCurrency,
          ZAHLWAEH_BETRAG: p.amount,
          BASISWAEH_BETRAG: p.amount,
        });
      }

      // An abandoned receipt has no VAT split and no positions: nothing was
      // booked, and inventing lines would put a phantom sale into the totals.
      if (!aborted) {
        for (const b of vatBuckets(r.chargeItems)) {
          w.write('transactions_vat.csv', {
            ...bonKey,
            UST_SCHLUESSEL: b.key,
            BON_BRUTTO: b.gross,
            BON_NETTO: b.net,
            BON_UST: b.tax,
          });
        }

        for (const [i, it] of r.chargeItems.entries()) {
          const pos = String(it.position || i + 1);
          const unit =
            it.quantity !== 0 ? round2(it.amount / it.quantity) : it.amount;
          w.write('lines.csv', {
            ...bonKey,
            POS_ZEILE: pos,
            ARTIKELTEXT: it.description,
            POS_TERMINAL_ID: register.serial,
            // A discount is a business case of its own; the auditor matches
            // this row against the Rabatt row in businesscases.csv.
            GV_TYP: it.kind === 'discount' ? 'Rabatt' : 'Umsatz',
            // Verzehr an Ort und Stelle: the distinction a restaurant audit
            // actually asks about (7% food on premises vs. takeaway).
            INHAUS: r.inHouse ? '1' : '0',
            P_STORNO: it.amount < 0 ? '1' : '0',
            ART_NR: it.articleNumber ?? EMPTY,
            MENGE: it.quantity,
            FAKTOR: 1,
            EINHEIT: 'Stueck',
            STK_BR: unit,
          });
          const split = splitGross(it.amount, it.vatRate);
          w.write('lines_vat.csv', {
            ...bonKey,
            POS_ZEILE: pos,
            UST_SCHLUESSEL: vatKeyForRate(it.vatRate),
            POS_BRUTTO: split.gross,
            POS_NETTO: split.net,
            POS_UST: split.tax,
          });
        }
      }

      if (r.tse) {
        w.write('transactions_tse.csv', {
          ...bonKey,
          // The TSE_ID of THIS transaction's TSE, looked up by the serial the
          // middleware put on the receipt. A fixed 1 was only ever right while
          // exactly one TSE was assumed; with the master list it would join two
          // different TSEs to one master row.
          TSE_ID:
            register.tseList?.find((t) => t.serial === r.tse?.serial)?.id ?? 1,
          TSE_TANR: Number(r.tse.transactionNumber) || 0,
          TSE_TA_START: formatLocalDateTime(r.tse.start, tz),
          TSE_TA_ENDE: formatLocalDateTime(r.tse.end, tz),
          TSE_TA_VORGANGSART: r.tse.processType,
          TSE_TA_SIGZ: Number(r.tse.signatureCounter) || 0,
          TSE_TA_SIG: r.tse.signature,
          TSE_TA_FEHLER: r.tse.error ?? EMPTY,
          TSE_VORGANGSDATEN: r.tse.processData,
        });
      }

      if (r.reference) {
        w.write('references.csv', {
          ...bonKey,
          POS_ZEILE: r.reference.position ?? EMPTY,
          REF_TYP: r.reference.type,
          REF_NAME: r.reference.name,
          REF_DATUM: formatLocalDate(r.reference.date, tz),
          REF_Z_KASSE_ID: r.reference.zKasseId,
          REF_Z_NR: r.reference.zNr,
          REF_BON_ID: r.reference.bonId,
        });
      }
    }
  }
}

/** A one-line summary for the caller's log, so an empty export is not silent. */
export function describeExport(output: BuildOutput): string {
  return DSFINV_TABLES.map(
    (t) => `${t.file}=${output.rowCounts.get(t.file) ?? 0}`,
  ).join(' ');
}
