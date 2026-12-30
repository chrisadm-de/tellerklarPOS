/**
 * dsfinv-k.map.ts — Prisma rows to export structures, without touching Prisma.
 *
 * The mapping is where the format's meaning lives: which signed charge item is
 * a discount, which pay item is a tip rather than a tender, and which document
 * is a receipt, an invoice or an abandoned receipt. Keeping it pure means the
 * rules are testable against literal rows instead of a database.
 *
 * License: AGPL-3.0-only (same as TellerKlar)
 */

import type {
  ExportChargeItem,
  ExportPayItem,
  ExportReceipt,
  ExportReference,
  ZahlartTyp,
} from './dsfinv-k.build';

/** ftPayItemCase values, mirrored from fiskaltrust-de.constants.ts. */
export const PAY_CASE_LOW = {
  cash: 0x01n,
  ecCard: 0x04n,
  creditCard: 0x05n,
  online: 0x06n,
  customerCard: 0x07n,
  sepa: 0x08n,
  otherBank: 0x09n,
  change: 0x0bn,
  tip: 0x10n,
} as const;

/** The discount flag on an ftChargeItemCase (gggg = 0100 at bits 16-19). */
export const DISCOUNT_FLAG = 0x0000000000040000n;
/** The return flag on a charge/pay item case. */
export const ITEM_RETURN_FLAG = 0x0000000000020000n;

/** The stored shape of one charge item (see fiskaltrust-de.service.ts). */
export interface StoredChargeItem {
  Quantity: number;
  Description: string;
  Amount: number;
  VATRate: number;
  Position: number;
  /** Serialised bigint, as it is stored in the JSON column. */
  ftChargeItemCase?: string | null;
}

export interface StoredPayItem {
  Description: string;
  Amount: number;
  Position: number;
  ftPayItemCase: string;
}

const lowByte = (caseValue: string): bigint => {
  try {
    return BigInt(caseValue) & 0xffn;
  } catch {
    return 0n;
  }
};

const hasFlag = (
  caseValue: string | null | undefined,
  flag: bigint,
): boolean => {
  if (!caseValue) return false;
  try {
    return (BigInt(caseValue) & flag) === flag;
  } catch {
    return false;
  }
};

/**
 * Map an ftPayItemCase to a DSFinV-K ZAHLART_TYP.
 *
 * Our own enum cannot answer this: the fiscal module already collapsed
 * CARD into EC vs credit by the gateway's funding flag, and a gift card is a
 * different payment type than a bank transfer even though both are "not cash".
 */
export function zahlartFromCase(caseValue: string): ZahlartTyp {
  const low = lowByte(caseValue);
  switch (low) {
    case PAY_CASE_LOW.cash:
      return 'Bar';
    case PAY_CASE_LOW.ecCard:
      return 'ECKarte';
    case PAY_CASE_LOW.creditCard:
      return 'Kreditkarte';
    case PAY_CASE_LOW.online:
      return 'ElZahlungsdienstleister';
    case PAY_CASE_LOW.customerCard:
      return 'Guthabenkarte';
    case PAY_CASE_LOW.sepa:
    case PAY_CASE_LOW.otherBank:
      return 'Unbar';
    // Change and tip are not tenders; the caller filters them out of the
    // payment rows, and 'Keine' is only their honest label if one slips
    // through.
    case PAY_CASE_LOW.change:
    case PAY_CASE_LOW.tip:
      return 'Keine';
    default:
      return 'Unbar';
  }
}

/** Parse the JSON columns without trusting them. */
export function parseChargeItems(json: string): StoredChargeItem[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as StoredChargeItem[]) : [];
  } catch {
    return [];
  }
}

export function parsePayItems(json: string): StoredPayItem[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as StoredPayItem[]) : [];
  } catch {
    return [];
  }
}

/**
 * Charge items of a receipt, with discounts marked.
 *
 * The fiscal module books a discount as a negative charge item carrying the
 * discount flag, on the same VAT rate as the line it reduces. DSFinV-K wants it
 * as its own business case (Rabatt), not as a position — so the flag decides
 * `kind`, and the export keeps the line but files it under the right case.
 */
export function toChargeItems(
  stored: StoredChargeItem[],
  articleNumbers: Map<string, string | null>,
): ExportChargeItem[] {
  return stored.map((ci, i) => ({
    quantity: Number(ci.Quantity ?? 1),
    description: String(ci.Description ?? '').slice(0, 255),
    amount: Number(ci.Amount ?? 0),
    vatRate: Number(ci.VATRate ?? 0),
    position: Number(ci.Position ?? i + 1),
    articleNumber: articleNumbers.get(String(ci.Description ?? '')) ?? null,
    kind: hasFlag(ci.ftChargeItemCase, DISCOUNT_FLAG) ? 'discount' : 'sale',
  }));
}

/**
 * Pay items of a receipt, with tips and change marked.
 *
 * A tip is stored as a NEGATIVE pay item on its own case (TrinkgeldAN), and it
 * is not a payment of the bill. Counting it in datapayment.csv makes the
 * receipt's payments exceed its total and the day's sums disagree.
 */
export function toPayItems(stored: StoredPayItem[]): ExportPayItem[] {
  return stored.map((pi) => {
    const low = lowByte(pi.ftPayItemCase);
    const kind: ExportPayItem['kind'] =
      low === PAY_CASE_LOW.tip
        ? 'tip'
        : low === PAY_CASE_LOW.change
          ? 'change'
          : 'payment';
    return {
      description: String(pi.Description ?? '').slice(0, 60),
      amount: Number(pi.Amount ?? 0),
      paymentType: zahlartFromCase(pi.ftPayItemCase),
      kind,
    };
  });
}

/** The subset of an FtReceipt row the mapper needs. */
export interface ReceiptRow {
  id: string;
  orderId: string;
  orderNumber: string;
  documentType: 'SALE' | 'REFUND' | 'DAILY_CLOSING';
  invoiceId: string | null;
  chargeItems: string;
  payItems: string;
  totalAmount: unknown;
  cbReceiptMoment: Date;
  status: string;
  abortReason: string | null;
  tseSerial: string | null;
  tseStartTime: Date | null;
  signatureCounter: string | null;
  transactionNumber: string | null;
  ftReceiptMoment: Date | null;
  qrCodeData: string | null;
  sandbox: boolean;
}

/** The subset of an Order row the mapper needs. */
export interface OrderRow {
  id: string;
  type: string;
  createdById: string | null;
  createdByName?: string | null;
  billedAt: Date | null;
}

export interface MapOptions {
  timezone: string;
  registerSerial: string;
  /** SKU per article description, for ART_NR. */
  articleNumbers?: Map<string, string | null>;
  /** Original receipt of a refund, resolved by the caller. */
  original?: {
    bonId: string;
    moment: Date;
    zKasseId: string;
    zNr: number;
  } | null;
  /**
   * Process data the TSE signed, per receipt id. Built at export time when
   * absent, because the stored row predates this feature.
   */
  processData?: string;
}

/** BON_TYP for a row: a paid sale, an issued invoice, or an abandoned receipt. */
function bonTypFor(row: ReceiptRow): 'Beleg' | 'AVRechnung' | 'AVBelegabbruch' {
  // An invoice is settled on account: DSFinV-K files it as AVRechnung, a
  // Vorgang without payment at the counter.
  if (row.invoiceId) return 'AVRechnung';
  // Signing gave up (status FAILED with a reason): the money was taken but the
  // TSE never signed. The export must show it as an aborted receipt.
  if (row.status === 'FAILED' && row.abortReason) return 'AVBelegabbruch';
  return 'Beleg';
}

/**
 * Map one stored receipt to an export receipt.
 *
 * Returns null for a receipt that must not appear: an unsigned PENDING row is
 * not a document yet (the TSE never saw it), and including it would put an
 * amount into the audit trail that has no signature behind it.
 */
export function mapReceipt(
  row: ReceiptRow,
  order: OrderRow | undefined,
  opts: MapOptions,
): ExportReceipt | null {
  // PENDING and SIGNING rows were never signed by the TSE. A Tagesabschluss is
  // the exception: it is a document in its own right once the closing happened,
  // but it still needs its signature to be exportable.
  if (row.status === 'PENDING' || row.status === 'SIGNING') return null;

  const bonTyp = bonTypFor(row);
  const aborted = bonTyp === 'AVBelegabbruch';

  const chargeItems = aborted
    ? []
    : toChargeItems(
        parseChargeItems(row.chargeItems),
        opts.articleNumbers ?? new Map<string, string | null>(),
      );
  // An invoice never took money at the counter, so it has no tender rows.
  const payItems =
    aborted || bonTyp === 'AVRechnung'
      ? []
      : toPayItems(parsePayItems(row.payItems));

  const start = row.cbReceiptMoment;
  const end = row.ftReceiptMoment ?? row.cbReceiptMoment;

  const reference: ExportReference | undefined =
    row.documentType === 'REFUND' && opts.original
      ? {
          type: 'Beleg',
          name: 'Storno',
          date: opts.original.moment,
          zKasseId: opts.original.zKasseId,
          zNr: opts.original.zNr,
          bonId: opts.original.bonId,
        }
      : undefined;

  const receipt: ExportReceipt = {
    bonId: row.id,
    bonTyp,
    bonName:
      row.documentType === 'DAILY_CLOSING'
        ? 'Tagesabschluss'
        : row.documentType === 'REFUND'
          ? 'Storno'
          : undefined,
    // A refund is a new business case with negative amounts, flagged as a
    // Storno — that is exactly how the TSE signed it.
    storno: row.documentType === 'REFUND',
    start,
    end,
    operatorId: order?.createdById ?? null,
    operatorName: order?.createdByName ?? null,
    totalGross: Number(row.totalAmount ?? 0),
    // Verzehr an Ort und Stelle. Table ordering is dine-in by definition.
    inHouse: order?.type === 'DINE_IN' || order?.type === 'QR_ORDER',
    chargeItems,
    payItems,
    abortReason: row.abortReason ?? undefined,
    isClosing: row.documentType === 'DAILY_CLOSING',
    reference,
  };

  // TSE data only when the middleware actually returned it. A sandbox receipt
  // has a placeholder signature and no transaction number; writing it as a TSE
  // transaction would claim a signature that does not exist.
  if (row.tseSerial && row.tseSerial !== 'sandbox' && row.transactionNumber) {
    receipt.tse = {
      serial: row.tseSerial,
      transactionNumber: row.transactionNumber,
      start: row.tseStartTime ?? row.cbReceiptMoment,
      end: row.ftReceiptMoment ?? row.tseStartTime ?? row.cbReceiptMoment,
      processType: 'Kassenbeleg-V1',
      signatureCounter: row.signatureCounter ?? '',
      signature: row.qrCodeData ?? '',
      processData: opts.processData ?? '',
    };
  }

  return receipt;
}
