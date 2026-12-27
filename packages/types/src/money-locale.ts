// How numbers, money and calendar dates are written for a market.
//
// Grouping and the decimal mark are a property of the market, not of the
// language a staff member happens to read. A German restaurant viewed in
// English must still show 10.000,00 € — the English UI only changes the
// words, not 10,000.00. Indian grouping (12,34,567.00) is likewise decided by
// the country, never by the interface language.

/**
 * Country (ISO 3166-1 alpha-2) -> the locale whose number and date formats
 * that market uses. Countries that share a numbering convention are grouped;
 * the language part of the tag only breaks ties inside one convention.
 */
const NUMBER_LOCALE_BY_COUNTRY: Record<string, string> = {
  // Euro area and the European convention (1.234.567,89)
  AT: "de-AT",
  BE: "nl-BE",
  BG: "bg-BG",
  CY: "el-CY",
  CZ: "cs-CZ",
  DE: "de-DE",
  DK: "da-DK",
  EE: "et-EE",
  ES: "es-ES",
  FI: "fi-FI",
  FR: "fr-FR",
  GR: "el-GR",
  HR: "hr-HR",
  HU: "hu-HU",
  IE: "en-IE",
  IT: "it-IT",
  LT: "lt-LT",
  LU: "fr-LU",
  LV: "lv-LV",
  MT: "mt-MT",
  NL: "nl-NL",
  PL: "pl-PL",
  PT: "pt-PT",
  RO: "ro-RO",
  SE: "sv-SE",
  SI: "sl-SI",
  SK: "sk-SK",
  // Rest of Europe and the wider European convention
  CH: "de-CH",
  LI: "de-LI",
  NO: "nb-NO",
  IS: "is-IS",
  GB: "en-GB",
  // Markets the fork already ships for
  IN: "en-IN",
  US: "en-US",
  BR: "pt-BR",
  MX: "es-MX",
  AR: "es-AR",
  CO: "es-CO",
  CL: "es-CL",
  PE: "es-PE",
  UY: "es-UY",
  PY: "es-PY",
  EC: "es-EC",
  BO: "es-BO",
  VE: "es-VE",
  CR: "es-CR",
  GT: "es-GT",
  PA: "es-PA",
  DO: "es-DO",
  // Common English-speaking and other markets, so a stray setting still
  // lands on that market's own convention instead of the interface language
  AU: "en-AU",
  CA: "en-CA",
  NZ: "en-NZ",
  ZA: "en-ZA",
  SG: "en-SG",
  JP: "ja-JP",
  KR: "ko-KR",
  CN: "zh-CN",
  TW: "zh-TW",
  TH: "th-TH",
  ID: "id-ID",
  MY: "ms-MY",
  PH: "en-PH",
  VN: "vi-VN",
  TR: "tr-TR",
  AE: "ar-AE",
  SA: "ar-SA",
  IL: "he-IL",
  EG: "ar-EG",
  MA: "ar-MA",
  RU: "ru-RU",
  UA: "uk-UA",
  NG: "en-NG",
  KE: "en-KE",
  GH: "en-GH",
};

/**
 * The locale that decides number grouping, decimal mark and date order for a
 * market. `fallback` (normally the reader's interface language) is used only
 * when the country is unknown or missing.
 */
export function numberLocaleFor(
  country: string | null | undefined,
  fallback: string,
): string {
  const code = String(country ?? "")
    .trim()
    .toUpperCase();
  return NUMBER_LOCALE_BY_COUNTRY[code] ?? fallback;
}

/** True when the market writes 1.234,56 rather than 1,234.56. */
export function usesDecimalComma(
  country: string | null | undefined,
  fallback = "en-GB",
): boolean {
  return (
    new Intl.NumberFormat(numberLocaleFor(country, fallback))
      .formatToParts(1234.5)
      .find((part) => part.type === "decimal")?.value === ","
  );
}
