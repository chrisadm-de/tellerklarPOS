"use client";

import { createContext, useContext, useMemo } from "react";
import { numberLocaleFor } from "@tellerklar-restaurant/types";
import { createStaffFormat } from "@/lib/format";
import { useI18n } from "@/lib/i18n/context";
import { LOCALE_TAGS } from "@/lib/i18n/locales";

export const StaffCurrencyContext = createContext<string | undefined>(
  undefined,
);
/** The branch's country, so money and dates follow the market, not the reader's language. */
export const StaffCountryContext = createContext<string | undefined>(undefined);

export function useStaffFormat() {
  const { locale, t } = useI18n();
  const currency = useContext(StaffCurrencyContext);
  const country = useContext(StaffCountryContext);
  const languageTag = LOCALE_TAGS[locale];
  const numberTag = numberLocaleFor(country, languageTag);
  return useMemo(
    () => createStaffFormat(languageTag, t, currency, numberTag),
    [languageTag, t, currency, numberTag],
  );
}

export type { StaffFormat } from "@/lib/format";
