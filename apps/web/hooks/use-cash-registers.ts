"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

/**
 * Cash registers (Kassen) as DSFinV-K needs them: Z_KASSE_ID is the serial the
 * register is registered under at the TSE and keys every export row. Master
 * data only — the serial is immutable after create, and a register with fiscal
 * receipts cannot be deleted (the server refuses and reports the count).
 */

export interface CashRegister {
  id: string;
  serial: string;
  name: string | null;
  brand: string | null;
  model: string | null;
  swBrand: string | null;
  swVersion: string | null;
  baseCurrency: string;
  isDefault: boolean;
  /** How many fiscal receipts already reference this register. */
  _count: { receipts: number };
}

/** Editable master data on create; serial is required only there. */
export interface CashRegisterCreateDto {
  serial: string;
  name?: string | null;
  brand?: string | null;
  model?: string | null;
  swBrand?: string | null;
  swVersion?: string | null;
  baseCurrency?: string;
  isDefault?: boolean;
}

/** Editable master data on update; a serial in the body is refused. */
export type CashRegisterUpdateDto = Omit<CashRegisterCreateDto, "serial">;

const q = (branchId: string) => `branchId=${encodeURIComponent(branchId)}`;

export function useCashRegisters(branchId: string | null) {
  return useQuery({
    queryKey: ["dsfinv-k", "registers", branchId],
    queryFn: () =>
      api.get<CashRegister[]>(`/dsfinv-k/registers?${q(branchId!)}`),
    enabled: !!branchId,
  });
}

export function useCashRegisterActions(branchId: string) {
  const qc = useQueryClient();
  const refresh = () =>
    qc.invalidateQueries({ queryKey: ["dsfinv-k", "registers", branchId] });
  return {
    create: useMutation({
      mutationFn: (dto: CashRegisterCreateDto) =>
        api.post<CashRegister>(`/dsfinv-k/registers?${q(branchId)}`, dto),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({
        registerId,
        dto,
      }: {
        registerId: string;
        dto: CashRegisterUpdateDto;
      }) =>
        api.put<CashRegister>(
          `/dsfinv-k/registers/${encodeURIComponent(registerId)}?${q(branchId)}`,
          dto,
        ),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (registerId: string) =>
        api.delete<{ deleted: true }>(
          `/dsfinv-k/registers/${encodeURIComponent(registerId)}?${q(branchId)}`,
        ),
      onSuccess: refresh,
    }),
  };
}
