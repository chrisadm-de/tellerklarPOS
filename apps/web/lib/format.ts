import type { IngredientUnit, StaffRole } from "@tellerklar-restaurant/types";

/**
 * Format money for display.
 *
 * `exact` keeps every decimal the stored value actually has, on top of the
 * currency's normal digits. The server books order totals as Decimal(12,2)
 * even in a 0-decimal currency, so a guest ticket showing a recorded 6.25 JPY
 * as "¥6" would silently disagree with the books. Normal screens keep the
 * currency's canonical digits; only a document the guest takes away uses this.
 */
export function formatCurrency(
  value: number | string,
  currency?: string,
  locale?: string,
  options: { exact?: boolean } = {},
): string {
  // While settings load, never label a payment with another restaurant's currency.
  if (!currency || !/^[a-z]{3}$/i.test(currency)) return "—";
  const amount = typeof value === "string" ? Number(value) : value;
  // money-units.ts treats BHD/JOD/KWD/OMR/TND as 3-decimal and JPY/KRW/etc as
  // 0-decimal; formatting must match the stored minor units, not assume 2.
  const c = currency.toUpperCase();
  const digits = ["BHD", "JOD", "KWD", "OMR", "TND"].includes(c)
    ? 3
    : ["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF"].includes(c)
      ? 0
      : 2;
  // Count the decimals actually recorded, without float noise: the value is
  // normally the server's decimal string ("6.25"), so read it as text.
  const recordedDecimals = options.exact
    ? (String(value).match(/\.(\d+)$/)?.[1].length ?? 0)
    : 0;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: Math.max(digits, recordedDecimals),
  }).format(amount);
}

const ROLE_LABELS = {
  OWNER: "Owner",
  ADMINISTRATOR: "Administrator",
  RESTAURANT_MANAGER: "Restaurant manager",
  CASHIER: "Cashier",
  WAITER: "Waiter",
  KITCHEN_STAFF: "Kitchen staff",
  CHEF: "Chef",
  BARTENDER: "Bartender",
  DELIVERY_STAFF: "Delivery staff",
  ACCOUNTANT: "Accountant",
  INVENTORY_MANAGER: "Inventory manager",
  STOCK_JOURNAL_MANAGER: "Stock journal manager",
} satisfies Record<StaffRole, string>;

const CODE_LABELS: Record<string, string> = {
  DINE_IN: "Dine-in", DRIVE_THRU: "Drive-thru", QR_ORDER: "QR order",
  UPI: "UPI", SMS: "SMS", WHATSAPP: "WhatsApp", SOP: "SOP", OK: "OK",
  TEST_OK: "Test passed", UID_MISMATCH: "UID mismatch",
};

const UNIT_LABELS = {
  KG: "kg", G: "g", L: "L", ML: "mL", PIECE: "pcs", DOZEN: "doz.", PACK: "pack", BOX: "box",
} satisfies Record<IngredientUnit, string>;

/** Only for predefined API values. Custom names, notes and product labels stay verbatim. */
export function createStaffFormat(
  localeTag: string,
  t: (key: string, values?: Record<string, string | number>) => string,
  restaurantCurrency?: string,
  /**
   * Locale for numbers and calendar dates, when they must follow the market
   * rather than the reader's language. A German restaurant read in English
   * shows `10.000,00 €`, not `€10,000.00`; the words stay English either way.
   */
  numberLocaleTag: string = localeTag,
) {
  return {
    localeTag,
    numberLocaleTag,
    currency: (value: string | number, currency = restaurantCurrency) => formatCurrency(value, currency, numberLocaleTag),
    number(value: number, fractionDigits?: number) {
      return value.toLocaleString(numberLocaleTag, fractionDigits === undefined ? undefined : {
        minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits,
      });
    },
    quantity(value: string | number | null | undefined) {
      if (value == null || value === "") return "";
      const numeric = Number(value);
      if (!Number.isFinite(numeric)) return String(value);
      const decimals = typeof value === "string" ? value.match(/\.(\d+)$/)?.[1].length : undefined;
      return numeric.toLocaleString(numberLocaleTag, {
        minimumFractionDigits: Math.min(decimals ?? 0, 20), maximumFractionDigits: 20,
      });
    },
    unit(code: string | null | undefined) {
      if (!code) return "";
      return Object.hasOwn(UNIT_LABELS, code) ? t(UNIT_LABELS[code as IngredientUnit]) : code;
    },
    percent(value: number, fractionDigits?: number) {
      return (value / 100).toLocaleString(numberLocaleTag, {
        style: "percent", minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits ?? 3,
      });
    },
    /** Date-only fields and business dates already have a calendar day, independent of the viewing device. */
    day(iso: string, options?: Intl.DateTimeFormatOptions) {
      return new Date(iso.slice(0, 10) + "T00:00:00Z").toLocaleDateString(numberLocaleTag, { ...options, timeZone: "UTC" });
    },
    role(name?: string, label = name ?? "") {
      return name && Object.hasOwn(ROLE_LABELS, name) ? t(ROLE_LABELS[name as StaffRole]) : label;
    },
    code(value: string) {
      const label = Object.hasOwn(CODE_LABELS, value)
        ? CODE_LABELS[value]
        : value.charAt(0).toUpperCase() + value.slice(1).toLowerCase().replaceAll("_", " ");
      return t(label);
    },
    label: t,
  };
}

export type StaffFormat = ReturnType<typeof createStaffFormat>;
