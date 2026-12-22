/**
 * dsfinv-k.format.ts — writing one cell the way DSFinV-K expects it.
 *
 * The format is fixed by the BZSt description: UTF-8, semicolon separated,
 * CRLF, text in double quotes, and — the part that is easy to get wrong — a
 * COMMA as the decimal separator with a DOT as the digit grouping symbol.
 * Writing "1234.50" into a money column produces a file every German importer
 * rejects, and writing it in only one of the twenty files produces a file whose
 * totals do not reconcile.
 *
 * Every write goes through this module so the rule exists once.
 *
 * License: AGPL-3.0-only (same as TellerKlar)
 */

import type { DsfinvColumn } from './dsfinv-k.schema';

/** Thrown when a value cannot be written without producing invalid data. */
export class DsfinvFormatError extends Error {
  constructor(
    readonly column: string,
    readonly reason: string,
  ) {
    super(`${column}: ${reason}`);
    this.name = 'DsfinvFormatError';
  }
}

/**
 * A monetary/decimal value in DSFinV-K notation: grouped with dots, decimal
 * comma, exactly `decimals` places, half-up rounding.
 *
 * Deliberately string-based: Number arithmetic on cents loses the last digit at
 * 5 decimal places (spec requires 5 for unit prices), and the auditor compares
 * the export against the receipt, where a cent is visible.
 */
export function formatDecimal(
  value: number | string,
  decimals: number,
): string {
  // Work in integers scaled by 10^decimals to avoid float drift entirely.
  const scale = 10 ** decimals;
  const raw = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(raw)) {
    throw new DsfinvFormatError('decimal', `not a finite number: ${value}`);
  }
  // Half-up on the absolute value, then re-apply the sign: DSFinV-K writes
  // returns as negative amounts and rounds away from zero, not toward it.
  const scaled = Math.round(Math.abs(raw) * scale + Number.EPSILON);
  const sign = raw < 0 && scaled !== 0 ? '-' : '';
  const digits = String(scaled).padStart(decimals + 1, '0');
  const whole =
    decimals === 0 ? digits : digits.slice(0, digits.length - decimals);
  const frac = decimals === 0 ? '' : digits.slice(digits.length - decimals);
  // Digit grouping with dots, as the index.xml declares.
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return sign + grouped + (decimals === 0 ? '' : ',' + frac);
}

/**
 * DSFinV-K local timestamp: `YYYY-MM-DDTHH:MM:SS`, no zone suffix, in the
 * branch's local time — the auditor reads it against the receipt.
 */
export function formatLocalDateTime(d: Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:${get('second')}`;
}

/** `YYYY-MM-DD` in the branch's local time — Z_BUCHUNGSTAG and similar. */
export function formatLocalDate(d: Date, tz: string): string {
  return formatLocalDateTime(d, tz).slice(0, 10);
}

/**
 * Quote a text cell. Embedded quotes are doubled (RFC 4180), which is what the
 * TextEncapsulator in index.xml means. An empty value stays an unquoted empty
 * field: the format has no NULL, and `""` in a numeric column is rejected.
 *
 * No spreadsheet-injection apostrophe is added: this file goes to a tax
 * importer, and a leading `'` would corrupt a name that legitimately starts
 * with `-` or `+`.
 */
export function quoteText(s: string): string {
  return `"${s.replace(/"/g, '""')}"`;
}

export interface FormatWarning {
  file: string;
  column: string;
  reason: string;
}

/**
 * Format one cell for a known column. Returns the already-quoted/encoded
 * string, or an empty string for a missing value.
 *
 * `maxLength` is enforced by truncation and reported: the importer rejects a
 * file whose column overruns its declared width, and silently dropping the
 * whole row would lose a receipt the till actually issued.
 */
export function formatCell(
  column: DsfinvColumn,
  value: string | number | null | undefined,
  file: string,
  warn: (w: FormatWarning) => void,
): string {
  if (value === null || value === undefined || value === '') {
    // A missing NUMERIC column stays a bare empty field (an importer reads
    // `""` there as a failed parse), but a missing TEXT column is written as an
    // empty quoted value. Mixing the two inside one file is what makes an
    // importer read a shifted row.
    return column.type === 'num' ? '' : '""';
  }
  if (column.type === 'num') {
    return quoteText(formatDecimal(value, column.decimals));
  }
  let s = String(value);
  if (column.maxLength !== null && s.length > column.maxLength) {
    warn({
      file,
      column: column.name,
      reason: `truncated from ${s.length} to ${column.maxLength} characters`,
    });
    s = s.slice(0, column.maxLength);
  }
  return quoteText(s);
}

/** Join formatted cells into one CSV record (no line ending). */
export function joinRecord(cells: string[]): string {
  return cells.join(';');
}

/** The header record of a table: every column name, quoted, in index order. */
export function headerRecord(columns: readonly DsfinvColumn[]): string {
  return columns.map((c) => quoteText(c.name)).join(';');
}

export const RECORD_DELIMITER = '\r\n';
