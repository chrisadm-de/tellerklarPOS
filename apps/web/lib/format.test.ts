import assert from "node:assert/strict";
import { test } from "node:test";
import { numberLocaleFor } from "@tellerklar-restaurant/types";
import { createStaffFormat, formatCurrency } from "./format.ts";
import { LOCALE_TAGS } from "./i18n/locales.ts";

test("a staff screen waiting for settings never displays another restaurant's currency", () => {
  const current = createStaffFormat(LOCALE_TAGS.en, (key) => key, "BRL");
  const loading = createStaffFormat(LOCALE_TAGS.en, (key) => key);
  assert.equal(current.currency(25), "R$25.00");
  assert.equal(loading.currency(25), "—");
});

test("currency digits match the stored minor units (0- and 3-decimal currencies)", () => {
  // money-units.ts converts minor units with these same digits; the display
  // must not truncate a 3-decimal total (e.g. KWD 1.234) to 2 decimals.
  // Intl separates code and amount with a narrow no-break space, so the
  // separators are normalised before comparing.
  const norm = (v: string) => v.replaceAll(/[\s\u00a0\u202f]/g, " ");
  assert.equal(norm(formatCurrency(1.234, "KWD", LOCALE_TAGS.en)), "KWD 1.234");
  assert.equal(norm(formatCurrency(2, "BHD", LOCALE_TAGS.en)), "BHD 2.000");
  assert.equal(norm(formatCurrency(2, "JPY", LOCALE_TAGS.en)), "JP¥2");
  // A 4th decimal is rounded (half-up) to the currency's digits.
  assert.equal(norm(formatCurrency(1.2345, "KWD", LOCALE_TAGS.en)), "KWD 1.235");
});

test("guest prices follow the selected language and the restaurant currency", () => {
  assert.match(formatCurrency(25, "BRL", LOCALE_TAGS.pt), /^R\$\s25,00$/);
  assert.match(formatCurrency(25, "EUR", LOCALE_TAGS.it), /^25,00\s€$/);
  assert.match(formatCurrency(25, "CHF", LOCALE_TAGS.it), /^25,00\sCHF$/);
  assert.equal(formatCurrency(25, "BRL", LOCALE_TAGS.en), "R$25.00");
  assert.match(formatCurrency(25, "EUR", LOCALE_TAGS.pt), /^€\s25,00$/);
  assert.match(formatCurrency(25, "EUR", LOCALE_TAGS.es), /^25,00\s€$/);
  assert.match(formatCurrency(25, "EUR", LOCALE_TAGS.fr), /^25,00\s€$/);
});

test("staff prices use the current restaurant currency unless a record supplies its own", () => {
  const pt = createStaffFormat(LOCALE_TAGS.pt, (key) => key, "BRL");
  const fr = createStaffFormat(LOCALE_TAGS.fr, (key) => key, "EUR");
  assert.match(pt.currency(25), /^R\$\s25,00$/);
  assert.match(fr.currency(25), /^25,00\s€$/);
  assert.match(pt.currency(25, "EUR"), /^€\s25,00$/);
});

test("a European market keeps European grouping even when the UI is English", () => {
  // The number format belongs to the market; the words belong to the reader.
  const norm = (v: string) => v.replaceAll(/[\s\u00a0\u202f]/g, " ");
  const deInEnglish = createStaffFormat(LOCALE_TAGS.en, (key) => key, "EUR", "de-DE");
  assert.equal(norm(deInEnglish.currency(10000)), "10.000,00 €");
  assert.equal(deInEnglish.number(1234567.5, 2), "1.234.567,50");
  assert.equal(deInEnglish.day("2026-11-05"), "5.11.2026");
  // The language tag still drives the words.
  assert.equal(deInEnglish.localeTag, "en-GB");
  assert.equal(deInEnglish.numberLocaleTag, "de-DE");
  // India keeps lakh grouping no matter which language the cashier reads.
  const inrInEnglish = createStaffFormat(LOCALE_TAGS.en, (key) => key, "INR", "en-IN");
  assert.equal(norm(inrInEnglish.currency(1234567.5)), "₹12,34,567.50");
  // Without a market tag nothing changes for an existing installation.
  const plain = createStaffFormat(LOCALE_TAGS.en, (key) => key, "BRL");
  assert.equal(plain.currency(1234.5), "R$1,234.50");
});

test("numberLocaleFor gives every euro-area country its own convention", () => {
  // Ireland and Malta write 1,234.56 like the UK; the rest of the euro area
  // writes 1.234,56. Both are correct for their market - that is the point.
  const decimal = (country: string) =>
    new Intl.NumberFormat(numberLocaleFor(country, "en-GB"))
      .formatToParts(1234.5)
      .find((p) => p.type === "decimal")?.value;
  for (const country of ["AT","BE","CY","DE","EE","ES","FI","FR","GR","HR","IT","LT","LU","LV","NL","PT","SI","SK"]) {
    assert.equal(decimal(country), ",", `${country} must use a decimal comma`);
  }
  for (const country of ["IE", "MT"]) {
    assert.equal(decimal(country), ".", `${country} keeps a decimal point`);
  }
  // Unknown or missing country falls back to the reader's language.
  assert.equal(numberLocaleFor("ZZ", "en-GB"), "en-GB");
  assert.equal(numberLocaleFor(null, "de-DE"), "de-DE");
});

test("staff prices, report numbers and calendar days follow each active locale independently", () => {
  const pt = createStaffFormat(LOCALE_TAGS.pt, (key) => key);
  const en = createStaffFormat(LOCALE_TAGS.en, (key) => key);
  assert.match(pt.currency("1234.5", "BRL"), /^R\$\s1\.234,50$/);
  assert.equal(en.currency("1234.5", "BRL"), "R$1,234.50");
  assert.equal(pt.number(1234.5, 2), "1.234,50");
  assert.equal(en.number(1234.5, 2), "1,234.50");
  assert.equal(pt.percent(12.5, 2), "12,50%");
  assert.equal(en.percent(12.5, 2), "12.50%");
  assert.equal(pt.day("2026-11-05"), "05/11/2026");
  assert.equal(pt.day("2026-11-05T00:00:00.000Z"), "05/11/2026");
  assert.equal(en.day("2026-11-05", { month: "long" }), "November");
});

test("staff role labels translate seeded roles and preserve custom labels and names", () => {
  const fmt = createStaffFormat("pt-BR", (key) => key === "Owner" ? "Proprietário" : key);
  assert.equal(fmt.role("OWNER", "OWNER"), "Proprietário");
  assert.equal(fmt.role("SHIFT_HOST", "Owner"), "Owner");
  assert.equal(fmt.role("SHIFT_HOST"), "SHIFT_HOST");
  assert.equal(fmt.role(undefined), "");
});

test("predefined status formatting treats an unfamiliar code as text", () => {
  const fmt = createStaffFormat("en-GB", (label) => label);
  assert.equal(fmt.code("TEST_OK"), "Test passed");
  assert.equal(fmt.code("constructor"), "Constructor");
});

test("inventory display preserves decimal precision and recognizes only fixed stock units", () => {
  const fmt = createStaffFormat("pt-BR", (label) => label === "pcs" ? "un." : label);
  assert.equal(fmt.quantity("1.2500"), "1,2500");
  assert.equal(fmt.quantity("0.000125"), "0,000125");
  assert.equal(fmt.quantity(null), "");
  assert.equal(fmt.unit("PIECE"), "un.");
  assert.equal(fmt.unit("KG"), "kg");
  assert.equal(fmt.unit("house scoop"), "house scoop");
});
