/**
 * dsfinv-k.schema.ts — the DSFinV-K table catalogue, as data.
 *
 * Generated from the official index.xml that ships beside this file (the BZSt
 * description, version 2.4). Do not hand-edit the column lists: they are what
 * the CSV writer, the header writer and the schema test all read, so a typo
 * here becomes a file the auditor's importer rejects. Regenerate with
 * scripts/gen-dsfinv-schema.mjs.
 *
 * decimals comes from the published table definition: a money column with a
 * Decimal(12,2) in our database is 5 decimals in Bonpos_* (unit prices may be
 * fractional) and 2 in the header/total tables. Writing 2 where the spec says 5
 * loses a cent on a discounted line; writing 5 where it says 2 makes the total
 * not add up against the payment rows.
 *
 * License: AGPL-3.0-only (same as TellerKlar)
 */

export type DsfinvColumnType = 'alpha' | 'num';

export interface DsfinvColumn {
  readonly name: string;
  readonly type: DsfinvColumnType;
  /** Characters for an alpha column, as declared in index.xml. */
  readonly maxLength: number | null;
  /** Decimal places for a numeric column. 0 for an integer column. */
  readonly decimals: number;
  readonly description: string;
}

export interface DsfinvTable {
  /** CSV file name inside the export ZIP. */
  readonly file: string;
  /** DSFinV-K table name (the index.xml <Name>). */
  readonly table: string;
  readonly columns: readonly DsfinvColumn[];
}

export const TAXONOMY_VERSION = '2.4';

export const DSFINV_TABLES: readonly DsfinvTable[] = [
  {
    file: "cashpointclosing.csv",
    table: "Stamm_Abschluss",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "Z_BUCHUNGSTAG", type: "alpha", maxLength: 25, decimals: 0, description: 'Vom Erstellungsdatum abweichender Verbuchungstag' },
      { name: "TAXONOMIE_VERSION", type: "alpha", maxLength: 10, decimals: 0, description: 'Version der DFKA-Taxonomie-Kasse' },
      { name: "Z_START_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Erste BON_ID im Abschluss' },
      { name: "Z_ENDE_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Letzte BON_ID im Abschluss' },
      { name: "NAME", type: "alpha", maxLength: 60, decimals: 0, description: 'Name des Unternehmens' },
      { name: "STRASSE", type: "alpha", maxLength: 60, decimals: 0, description: 'Straße' },
      { name: "PLZ", type: "alpha", maxLength: 10, decimals: 0, description: 'Postleitzahl' },
      { name: "ORT", type: "alpha", maxLength: 62, decimals: 0, description: 'Ort' },
      { name: "LAND", type: "alpha", maxLength: 3, decimals: 0, description: 'Land' },
      { name: "STNR", type: "alpha", maxLength: 20, decimals: 0, description: 'Steuernummer des Unternehmens' },
      { name: "USTID", type: "alpha", maxLength: 15, decimals: 0, description: 'USTID' },
      { name: "Z_SE_ZAHLUNGEN", type: "num", maxLength: null, decimals: 2, description: 'Summe aller Zahlungen' },
      { name: "Z_SE_BARZAHLUNGEN", type: "num", maxLength: null, decimals: 2, description: 'Summe aller Barzahlungen' },
    ],
  },
  {
    file: "location.csv",
    table: "Stamm_Orte",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "LOC_NAME", type: "alpha", maxLength: 60, decimals: 0, description: 'Name des Standortes' },
      { name: "LOC_STRASSE", type: "alpha", maxLength: 60, decimals: 0, description: 'Straße' },
      { name: "LOC_PLZ", type: "alpha", maxLength: 10, decimals: 0, description: 'Postleitzahl' },
      { name: "LOC_ORT", type: "alpha", maxLength: 62, decimals: 0, description: 'Ort' },
      { name: "LOC_LAND", type: "alpha", maxLength: 3, decimals: 0, description: 'Land' },
      { name: "LOC_USTID", type: "alpha", maxLength: 15, decimals: 0, description: 'USTID' },
    ],
  },
  {
    file: "cashregister.csv",
    table: "Stamm_Kassen",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "KASSE_BRAND", type: "alpha", maxLength: 50, decimals: 0, description: 'Marke der Kasse' },
      { name: "KASSE_MODELL", type: "alpha", maxLength: 50, decimals: 0, description: 'Modellbezeichnung' },
      { name: "KASSE_SERIENNR", type: "alpha", maxLength: 70, decimals: 0, description: 'Seriennummer der Kasse' },
      { name: "KASSE_SW_BRAND", type: "alpha", maxLength: 50, decimals: 0, description: 'Markenbezeichnung der Software' },
      { name: "KASSE_SW_VERSION", type: "alpha", maxLength: 50, decimals: 0, description: 'Version der Software' },
      { name: "KASSE_BASISWAEH_CODE", type: "alpha", maxLength: 3, decimals: 0, description: 'Basiswährung der Kasse' },
      { name: "KEINE_UST_ZUORDNUNG", type: "alpha", maxLength: 1, decimals: 0, description: 'UmsatzsteuerNichtErmittelbar (bei späterem Zahlungseingang)' },
    ],
  },
  {
    file: "slaves.csv",
    table: "Stamm_Terminals",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "TERMINAL_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID des Terminals' },
      { name: "TERMINAL_BRAND", type: "alpha", maxLength: 50, decimals: 0, description: 'Marke der Terminals' },
      { name: "TERMINAL_MODELL", type: "alpha", maxLength: 50, decimals: 0, description: 'Modellbezeichnung des Terminals' },
      { name: "TERMINAL_SERIENNR", type: "alpha", maxLength: 70, decimals: 0, description: 'Seriennummer des Terminals' },
      { name: "TERMINAL_SW_BRAND", type: "alpha", maxLength: 50, decimals: 0, description: 'Markenbezeichnung der Software' },
      { name: "TERMINAL_SW_VERSION", type: "alpha", maxLength: 50, decimals: 0, description: 'Version der Software' },
    ],
  },
  {
    file: "pa.csv",
    table: "Stamm_Agenturen",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "AGENTUR_ID", type: "num", maxLength: null, decimals: 0, description: 'ID der Agentur' },
      { name: "AGENTUR_NAME", type: "alpha", maxLength: 60, decimals: 0, description: 'Name des Auftraggebers' },
      { name: "AGENTUR_STRASSE", type: "alpha", maxLength: 60, decimals: 0, description: 'Straße' },
      { name: "AGENTUR_PLZ", type: "alpha", maxLength: 10, decimals: 0, description: 'Postleitzahl' },
      { name: "AGENTUR_ORT", type: "alpha", maxLength: 62, decimals: 0, description: 'Ort' },
      { name: "AGENTUR_LAND", type: "alpha", maxLength: 3, decimals: 0, description: 'Land' },
      { name: "AGENTUR_STNR", type: "alpha", maxLength: 20, decimals: 0, description: 'Steuernummer des Auftraggebers' },
      { name: "AGENTUR_USTID", type: "alpha", maxLength: 15, decimals: 0, description: 'USTID des Auftraggebers' },
    ],
  },
  {
    file: "tse.csv",
    table: "Stamm_TSE",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "TSE_ID", type: "num", maxLength: null, decimals: 0, description: 'ID der TSE - wird nur zur Referenzierung innerhalb eines Kassenabschlusses verwendet' },
      { name: "TSE_SERIAL", type: "alpha", maxLength: 68, decimals: 0, description: 'Seriennummer der TSE (Entspricht laut TR-03153 Abschnitt 7.5. dem Hashwert des im Zertifikat enthaltenen Schlüssels in Octet-String-Darstellung)' },
      { name: "TSE_SIG_ALGO", type: "alpha", maxLength: 21, decimals: 0, description: 'Der von der TSE verwendete Signaturalgo-rithmus' },
      { name: "TSE_ZEITFORMAT", type: "alpha", maxLength: 31, decimals: 0, description: 'Das von der TSE verwendete Format für die Log-Time - \'unixTime\', \'utcTime\' = YYMMDDhhmmZ, \'utcTimeWithSeconds\' = YYMMDDhhmmssZ, \'generalizedTime\' = YYYYMMDDhhmmssZ, \'generalizedTimeWithMilliseconds\' = YYYYMMDDhhmmss.fffZ' },
      { name: "TSE_PD_ENCODING", type: "alpha", maxLength: 5, decimals: 0, description: 'Das Text-Encoding der ProcessData (UTF-8 oder ASCII)' },
      { name: "TSE_PUBLIC_KEY", type: "alpha", maxLength: 512, decimals: 0, description: 'Öffentlicher Schlüssel - extrahiert aus dem Zertifikat der TSE - in base64-Codierung' },
      { name: "TSE_ZERTIFIKAT_I", type: "alpha", maxLength: 1000, decimals: 0, description: 'Erste 1000 Zeichen des base64-codierten Zertifikats der TSE (in base64-Codierung)' },
      { name: "TSE_ZERTIFIKAT_II", type: "alpha", maxLength: 1000, decimals: 0, description: 'Ggf. Rest des base64-codierten Zertifikats der TSE (in base64-Codierung)' },
    ],
  },
  {
    file: "vat.csv",
    table: "Stamm_USt",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "UST_SCHLUESSEL", type: "num", maxLength: null, decimals: 0, description: 'ID des Umsatzsteuersatzes' },
      { name: "UST_SATZ", type: "num", maxLength: null, decimals: 2, description: 'Prozentsatz' },
      { name: "UST_BESCHR", type: "alpha", maxLength: 55, decimals: 0, description: 'Beschreibung' },
    ],
  },
  {
    file: "businesscases.csv",
    table: "Z_GV_Typ",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "GV_TYP", type: "alpha", maxLength: 30, decimals: 0, description: 'Geschäftsvorfall-Art' },
      { name: "GV_NAME", type: "alpha", maxLength: 40, decimals: 0, description: 'Name des Geschäftsvorfalls' },
      { name: "AGENTUR_ID", type: "num", maxLength: null, decimals: 0, description: 'ID der Agentur' },
      { name: "UST_SCHLUESSEL", type: "num", maxLength: null, decimals: 0, description: 'ID des USt-Satzes' },
      { name: "Z_UMS_BRUTTO", type: "num", maxLength: null, decimals: 5, description: 'Bruttoumsatz' },
      { name: "Z_UMS_NETTO", type: "num", maxLength: null, decimals: 5, description: 'Nettoumsatz' },
      { name: "Z_UST", type: "num", maxLength: null, decimals: 5, description: 'Umsatzsteuer' },
    ],
  },
  {
    file: "payment.csv",
    table: "Z_Zahlart",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "ZAHLART_TYP", type: "alpha", maxLength: 25, decimals: 0, description: 'Typ der Zahlart' },
      { name: "ZAHLART_NAME", type: "alpha", maxLength: 60, decimals: 0, description: 'Name der Zahlart' },
      { name: "Z_ZAHLART_BETRAG", type: "num", maxLength: null, decimals: 2, description: 'Betrag' },
    ],
  },
  {
    file: "cash_per_currency.csv",
    table: "Z_Waehrungen",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "ZAHLART_WAEH", type: "alpha", maxLength: 3, decimals: 0, description: 'Währung' },
      { name: "ZAHLART_BETRAG_WAEH", type: "num", maxLength: null, decimals: 2, description: 'Betrag' },
    ],
  },
  {
    file: "transactions.csv",
    table: "Bonkopf",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "BON_NR", type: "num", maxLength: null, decimals: 0, description: 'Bonnummer' },
      { name: "BON_TYP", type: "alpha", maxLength: 30, decimals: 0, description: 'Bontyp' },
      { name: "BON_NAME", type: "alpha", maxLength: 60, decimals: 0, description: 'Zusatz-Beschreibung zum Bontyp' },
      { name: "TERMINAL_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID des Erfassungsterminals' },
      { name: "BON_STORNO", type: "alpha", maxLength: 1, decimals: 0, description: 'Storno-Kennzeichen' },
      { name: "BON_START", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Vorgangsstarts' },
      { name: "BON_ENDE", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt der Vorgangsbeendigung' },
      { name: "BEDIENER_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'Bediener-ID' },
      { name: "BEDIENER_NAME", type: "alpha", maxLength: 50, decimals: 0, description: 'Bediener-Name' },
      { name: "UMS_BRUTTO", type: "num", maxLength: null, decimals: 2, description: 'Brutto-Gesamtumsatz' },
      { name: "KUNDE_NAME", type: "alpha", maxLength: 50, decimals: 0, description: 'Name des Leistungsempfängers' },
      { name: "KUNDE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'Kundennummer des Leistungsempfängers' },
      { name: "KUNDE_TYP", type: "alpha", maxLength: 50, decimals: 0, description: 'Art des Leistungsempfängers (z. B. Mitarbeiter)' },
      { name: "KUNDE_STRASSE", type: "alpha", maxLength: 60, decimals: 0, description: 'Straße und Hausnummer des Leistungsempfängers' },
      { name: "KUNDE_PLZ", type: "alpha", maxLength: 10, decimals: 0, description: 'PLZ des Leistungsempfängers' },
      { name: "KUNDE_ORT", type: "alpha", maxLength: 62, decimals: 0, description: 'Ort des Leistungsempfängers' },
      { name: "KUNDE_LAND", type: "alpha", maxLength: 3, decimals: 0, description: 'Land des Leistungsempfängers' },
      { name: "KUNDE_USTID", type: "alpha", maxLength: 15, decimals: 0, description: 'UStID des Leistungsempfängers' },
      { name: "BON_NOTIZ", type: "alpha", maxLength: 255, decimals: 0, description: 'Zusätzliche Informationen zum Bonkopf' },
    ],
  },
  {
    file: "datapayment.csv",
    table: "Bonkopf_Zahlarten",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "ZAHLART_TYP", type: "alpha", maxLength: 25, decimals: 0, description: 'Typ der Zahlart' },
      { name: "ZAHLART_NAME", type: "alpha", maxLength: 60, decimals: 0, description: 'Name der Zahlart' },
      { name: "ZAHLWAEH_CODE", type: "alpha", maxLength: 3, decimals: 0, description: 'Währungscode' },
      { name: "ZAHLWAEH_BETRAG", type: "num", maxLength: null, decimals: 2, description: 'Betrag in Fremdwährung' },
      { name: "BASISWAEH_BETRAG", type: "num", maxLength: null, decimals: 2, description: 'Betrag in Basiswährung (i.d.R. EUR)' },
    ],
  },
  {
    file: "lines.csv",
    table: "Bonpos",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "POS_ZEILE", type: "alpha", maxLength: 50, decimals: 0, description: 'Zeilennummer' },
      { name: "GUTSCHEIN_NR", type: "alpha", maxLength: 50, decimals: 0, description: 'Gutschein-Nr.' },
      { name: "ARTIKELTEXT", type: "alpha", maxLength: 255, decimals: 0, description: 'Artikeltext' },
      { name: "POS_TERMINAL_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID des POS-Terminals' },
      { name: "GV_TYP", type: "alpha", maxLength: 30, decimals: 0, description: 'Geschäftsvorfall-Art' },
      { name: "GV_NAME", type: "alpha", maxLength: 40, decimals: 0, description: 'Name des Geschäftsvorfalls' },
      { name: "INHAUS", type: "alpha", maxLength: 1, decimals: 0, description: 'Verzehr an Ort und Stelle' },
      { name: "P_STORNO", type: "alpha", maxLength: 1, decimals: 0, description: 'Positionsstorno-Kennzeichnung' },
      { name: "AGENTUR_ID", type: "num", maxLength: null, decimals: 0, description: 'ID der Agentur' },
      { name: "ART_NR", type: "alpha", maxLength: 50, decimals: 0, description: 'Artikelnummer' },
      { name: "GTIN", type: "alpha", maxLength: 50, decimals: 0, description: 'GTIN' },
      { name: "WARENGR_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Warengruppen-ID' },
      { name: "WARENGR", type: "alpha", maxLength: 50, decimals: 0, description: 'Bezeichnung Warengruppe' },
      { name: "MENGE", type: "num", maxLength: null, decimals: 3, description: 'Menge' },
      { name: "FAKTOR", type: "num", maxLength: null, decimals: 3, description: 'Faktor, z. B. Gebindegrößen' },
      { name: "EINHEIT", type: "alpha", maxLength: 50, decimals: 0, description: 'Maßeinheit, z. B. kg, Liter oder Stück' },
      { name: "STK_BR", type: "num", maxLength: null, decimals: 5, description: 'Preis pro Einheit inkl. USt' },
    ],
  },
  {
    file: "itemamounts.csv",
    table: "Bonpos_Preisfindung",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "POS_ZEILE", type: "alpha", maxLength: 50, decimals: 0, description: 'Zeilennummer' },
      { name: "TYP", type: "alpha", maxLength: 20, decimals: 0, description: 'Basispreis, Rabatt oder Zuschlag' },
      { name: "UST_SCHLUESSEL", type: "num", maxLength: null, decimals: 0, description: 'ID des USt-Satzes' },
      { name: "PF_BRUTTO", type: "num", maxLength: null, decimals: 5, description: 'Bruttoumsatz' },
      { name: "PF_NETTO", type: "num", maxLength: null, decimals: 5, description: 'Nettoumsatz' },
      { name: "PF_UST", type: "num", maxLength: null, decimals: 5, description: 'Umsatzsteuer' },
    ],
  },
  {
    file: "subitems.csv",
    table: "Bonpos_Zusatzinfo",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "POS_ZEILE", type: "alpha", maxLength: 50, decimals: 0, description: 'Zeilennummer' },
      { name: "ZI_ART_NR", type: "alpha", maxLength: 50, decimals: 0, description: 'Artikelnummer' },
      { name: "ZI_GTIN", type: "alpha", maxLength: 50, decimals: 0, description: 'GTIN' },
      { name: "ZI_NAME", type: "alpha", maxLength: 60, decimals: 0, description: 'Artikelbezeichnung' },
      { name: "ZI_WARENGR_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Warengruppen-ID' },
      { name: "ZI_WARENGR", type: "alpha", maxLength: 50, decimals: 0, description: 'Bezeichnung Warengruppe' },
      { name: "ZI_MENGE", type: "num", maxLength: null, decimals: 3, description: 'Menge' },
      { name: "ZI_FAKTOR", type: "num", maxLength: null, decimals: 3, description: 'Faktor, z. B. Gebindegrößen' },
      { name: "ZI_EINHEIT", type: "alpha", maxLength: 50, decimals: 0, description: 'Maßeinheit, z. B. kg, Liter oder Stück' },
      { name: "ZI_UST_SCHLUESSEL", type: "num", maxLength: null, decimals: 0, description: 'ID USt-Satz des Basispreises' },
      { name: "ZI_BASISPREIS_BRUTTO", type: "num", maxLength: null, decimals: 5, description: 'Basispreis brutto' },
      { name: "ZI_BASISPREIS_NETTO", type: "num", maxLength: null, decimals: 5, description: 'Basispreis netto' },
      { name: "ZI_BASISPREIS_UST", type: "num", maxLength: null, decimals: 5, description: 'Basispreis USt' },
    ],
  },
  {
    file: "transactions_tse.csv",
    table: "TSE_Transaktionen",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "TSE_ID", type: "num", maxLength: null, decimals: 0, description: 'Die Id der für eine Transaktion verwendeten TSE' },
      { name: "TSE_TANR", type: "num", maxLength: null, decimals: 0, description: 'Die Transaktionsnummer der TSE-Transaktion' },
      { name: "TSE_TA_START", type: "alpha", maxLength: 30, decimals: 0, description: 'Die Log-Time der StartTransaction-Operation' },
      { name: "TSE_TA_ENDE", type: "alpha", maxLength: 30, decimals: 0, description: 'Die Log-Time der FinishTransaction-Operation' },
      { name: "TSE_TA_VORGANGSART", type: "alpha", maxLength: 30, decimals: 0, description: 'Der processType der FinishTransaction-Operation' },
      { name: "TSE_TA_SIGZ", type: "num", maxLength: null, decimals: 0, description: 'Der Signaturzähler der FinishTransaction-Operation' },
      { name: "TSE_TA_SIG", type: "alpha", maxLength: 512, decimals: 0, description: 'Die Signatur der FinishTransaction-Operation' },
      { name: "TSE_TA_FEHLER", type: "alpha", maxLength: 200, decimals: 0, description: 'Beschreibung des TSE-Ausfalls oder Fehlers' },
      { name: "TSE_VORGANGSDATEN", type: "alpha", maxLength: 1000, decimals: 0, description: 'An die zertifizierte technische Sicherheitseinrichtung übergebene Daten des Vorgangs (optional)' },
    ],
  },
  {
    file: "transactions_vat.csv",
    table: "Bonkopf_USt",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "UST_SCHLUESSEL", type: "num", maxLength: null, decimals: 0, description: 'ID des USt-Satzes' },
      { name: "BON_BRUTTO", type: "num", maxLength: null, decimals: 5, description: 'Bruttoumsatz' },
      { name: "BON_NETTO", type: "num", maxLength: null, decimals: 5, description: 'Nettoumsatz' },
      { name: "BON_UST", type: "num", maxLength: null, decimals: 5, description: 'Umsatzsteuer' },
    ],
  },
  {
    file: "lines_vat.csv",
    table: "Bonpos_USt",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "POS_ZEILE", type: "alpha", maxLength: 50, decimals: 0, description: 'Zeilennummer' },
      { name: "UST_SCHLUESSEL", type: "num", maxLength: null, decimals: 0, description: 'ID des USt-Satzes' },
      { name: "POS_BRUTTO", type: "num", maxLength: null, decimals: 5, description: 'Bruttoumsatz' },
      { name: "POS_NETTO", type: "num", maxLength: null, decimals: 5, description: 'Nettoumsatz' },
      { name: "POS_UST", type: "num", maxLength: null, decimals: 5, description: 'Umsatzsteuer' },
    ],
  },
  {
    file: "allocation_groups.csv",
    table: "Bonkopf_AbrKreis",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "ABRECHNUNGSKREIS", type: "alpha", maxLength: 50, decimals: 0, description: 'z. B. Tischnummer' },
    ],
  },
  {
    file: "references.csv",
    table: "Bon_Referenzen",
    columns: [
      { name: "Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "Z_ERSTELLUNG", type: "alpha", maxLength: 30, decimals: 0, description: 'Zeitpunkt des Kassenabschlusses' },
      { name: "Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
      { name: "POS_ZEILE", type: "alpha", maxLength: 50, decimals: 0, description: 'Zeilennummer des referenzierenden Vorgangs (nicht bei Verweis aus einem Bonkopf heraus)' },
      { name: "REF_TYP", type: "alpha", maxLength: 20, decimals: 0, description: 'Art der Referenz' },
      { name: "REF_NAME", type: "alpha", maxLength: 40, decimals: 0, description: 'Beschreibung bei Art “ExterneSonstige”' },
      { name: "REF_DATUM", type: "alpha", maxLength: 30, decimals: 0, description: 'Datum des Kassenabschlusses' },
      { name: "REF_Z_KASSE_ID", type: "alpha", maxLength: 50, decimals: 0, description: 'ID der (Abschluss-) Kasse' },
      { name: "REF_Z_NR", type: "num", maxLength: null, decimals: 0, description: 'Nr. des Kassenabschlusses' },
      { name: "REF_BON_ID", type: "alpha", maxLength: 40, decimals: 0, description: 'Vorgangs-ID' },
    ],
  },
];

/** The 20 CSV file names, in index.xml order — the ZIP's file list. */
export const DSFINV_FILES: readonly string[] = DSFINV_TABLES.map((t) => t.file);

export function tableByFile(file: string): DsfinvTable | undefined {
  return DSFINV_TABLES.find((t) => t.file === file);
}

