// Amounts in a snapshot are already priced in the restaurant's currency.
export function currencyCode(value) {
  const code = String(value ?? '').trim().toUpperCase();
  return /^[A-Z]{3}$/.test(code) ? code : '';
}

/**
 * Number grouping, decimal mark and currency position follow the market, not
 * the phone's language: a German restaurant read on an English phone still
 * shows 10.000,00 €. Mirrors packages/types/src/money-locale.ts.
 */
const NUMBER_LOCALE_BY_COUNTRY = {
  AT: 'de-AT', BE: 'nl-BE', BG: 'bg-BG', CY: 'el-CY', CZ: 'cs-CZ', DE: 'de-DE',
  DK: 'da-DK', EE: 'et-EE', ES: 'es-ES', FI: 'fi-FI', FR: 'fr-FR', GR: 'el-GR',
  HR: 'hr-HR', HU: 'hu-HU', IE: 'en-IE', IT: 'it-IT', LT: 'lt-LT', LU: 'fr-LU',
  LV: 'lv-LV', MT: 'mt-MT', NL: 'nl-NL', PL: 'pl-PL', PT: 'pt-PT', RO: 'ro-RO',
  SE: 'sv-SE', SI: 'sl-SI', SK: 'sk-SK', CH: 'de-CH', LI: 'de-LI', NO: 'nb-NO',
  IS: 'is-IS', GB: 'en-GB', IN: 'en-IN', US: 'en-US', BR: 'pt-BR', MX: 'es-MX',
  AR: 'es-AR', CO: 'es-CO', CL: 'es-CL', PE: 'es-PE', UY: 'es-UY', PY: 'es-PY',
  EC: 'es-EC', BO: 'es-BO', VE: 'es-VE', CR: 'es-CR', GT: 'es-GT', PA: 'es-PA',
  DO: 'es-DO', AU: 'en-AU', CA: 'en-CA', NZ: 'en-NZ', ZA: 'en-ZA', SG: 'en-SG',
  JP: 'ja-JP', KR: 'ko-KR', CN: 'zh-CN', TW: 'zh-TW', TH: 'th-TH', ID: 'id-ID',
  MY: 'ms-MY', PH: 'en-PH', VN: 'vi-VN', TR: 'tr-TR', AE: 'ar-AE', SA: 'ar-SA',
  IL: 'he-IL', EG: 'ar-EG', MA: 'ar-MA', RU: 'ru-RU', UA: 'uk-UA', NG: 'en-NG',
  KE: 'en-KE', GH: 'en-GH',
};

/** The market's number locale; `fallback` is the reader's language. */
export const numberLocaleFor = (country, fallback) =>
  NUMBER_LOCALE_BY_COUNTRY[String(country || '').trim().toUpperCase()] || fallback;

export const saleCurrency = (sale, restaurant) =>
  currencyCode(sale?.currency) || currencyCode(restaurant.legacySaleCurrency) || currencyCode(restaurant.currency);

const formats = new Map();
export function formatMoney(value, currency, locale = globalThis.navigator?.language, thermal = false) {
  const code = currencyCode(currency);
  const key = [locale, code, thermal].join('|');
  let format = formats.get(key);
  if (!format) {
    const options = code ? { style: 'currency', currency: code } : { minimumFractionDigits: 2 };
    if (thermal) Object.assign(options, { numberingSystem: 'latn', currencyDisplay: 'code' });
    // The ledger records two decimals, including fractional amounts for zero-minor-unit currencies.
    format = new Intl.NumberFormat(locale, { ...options, maximumFractionDigits: 2 });
    formats.set(key, format);
  }
  const amount = format.format(value);
  return thermal ? amount.replace(/[\u00a0\u202f]/g, ' ').replace(/[\u061c\u200e\u200f]/g, '').replace(/’/g, "'") : amount;
}

export const supportsUpi = (currency) => currencyCode(currency) === 'INR';
