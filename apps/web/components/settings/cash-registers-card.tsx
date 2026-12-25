"use client";

import { useI18n } from "@/lib/i18n/context";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useCashRegisterActions,
  useCashRegisters,
  type CashRegister,
} from "@/hooks/use-cash-registers";
import { ApiError } from "@/lib/api";
import { RegisterFormDialog } from "./register-form-dialog";

/**
 * Cash-register (Kasse) master data as DSFinV-K needs it: Z_KASSE_ID is the
 * serial the register is registered under at the TSE and keys every export
 * row. Lives on the fiskaltrust settings page because that is where a German
 * operator already configures fiscalisation; the export refuses to run before
 * the first register exists.
 */
export function CashRegistersCard({ branchId }: { branchId: string }) {
  const { t } = useI18n();
  const { data: registers, isLoading } = useCashRegisters(branchId);
  const act = useCashRegisterActions(branchId);
  const [editing, setEditing] = useState<CashRegister | null>(null);
  const [creating, setCreating] = useState(false);
  const fail = (e: unknown) =>
    toast.error(e instanceof ApiError ? e.message : t("Something went wrong"));

  const remove = (r: CashRegister) => {
    const label = r.name ? `${r.serial} (${r.name})` : r.serial;
    if (!window.confirm(t("Delete register {label}? This cannot be undone.", { label }))) return;
    act.remove.mutate(r.id, {
      onSuccess: () => toast.success(t("Register deleted")),
      onError: fail,
    });
  };

  return (
    <Card className="flex max-w-3xl flex-col gap-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">{t("Cash registers (DSFinV-K)")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Every export row keys on Z_KASSE_ID — the serial the register is registered under at the TSE. Create the register here before the first export; the serial cannot be changed later.")}
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>{t("Add register")}</Button>
      </div>

      {isLoading ? (
        <Skeleton className="h-24 rounded-xl" />
      ) : registers && registers.length > 0 ? (
        <div className="flex flex-col divide-y divide-border">
          {registers.map((r) => (
            <div key={r.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold text-foreground">{r.serial}</span>
                {r.name && <span className="text-sm text-foreground">{r.name}</span>}
                {r.isDefault && <Badge variant="outline">{t("Default")}</Badge>}
                {r._count.receipts > 0 && (
                  <Badge variant="outline">
                    {t("{n} receipts", { n: r._count.receipts })}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {[
                    [r.brand, r.model].filter(Boolean).join(" · ") || t("Brand/model: not set"),
                    r.swBrand ? `${r.swBrand} ${r.swVersion ?? ""}`.trim() : t("POS software: not set"),
                    r.baseCurrency,
                  ].join(" — ")}
                </span>
                <span className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditing(r)}>
                    {t("Edit")}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={r._count.receipts > 0}
                    title={r._count.receipts > 0 ? t("A register with fiscal receipts cannot be deleted") : undefined}
                    onClick={() => remove(r)}
                  >
                    {t("Delete")}
                  </Button>
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-border p-6 text-center">
          <p className="text-sm font-medium text-foreground">{t("No cash register yet")}</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            {t("Without a register the DSFinV-K export cannot run, and receipts are filed without a Z_KASSE_ID. Add the serial from your fiskaltrust.Portal cash box before sales are signed.")}
          </p>
          <Button className="mt-4" onClick={() => setCreating(true)}>
            {t("Add register")}
          </Button>
        </div>
      )}

      {creating && (
        <RegisterFormDialog branchId={branchId} onClose={() => setCreating(false)} />
      )}
      {editing && (
        <RegisterFormDialog
          branchId={branchId}
          register={editing}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}
