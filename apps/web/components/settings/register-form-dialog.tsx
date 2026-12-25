"use client";

import { useI18n } from "@/lib/i18n/context";
import { useState } from "react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useCashRegisterActions,
  type CashRegister,
  type CashRegisterUpdateDto,
} from "@/hooks/use-cash-registers";
import { ApiError } from "@/lib/api";

const errMsg = (e: unknown, fallback: string) =>
  e instanceof ApiError ? e.message : fallback;

// Mounted only while open (conditional mount, same pattern as
// CreateRoleDialog), so the form always starts fresh.
export function RegisterFormDialog({
  branchId,
  register,
  onClose,
}: {
  branchId: string;
  /** Present when editing an existing register; absent when creating. */
  register?: CashRegister;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const act = useCashRegisterActions(branchId);

  const [serial, setSerial] = useState(register?.serial ?? "");
  const [name, setName] = useState(register?.name ?? "");
  const [brand, setBrand] = useState(register?.brand ?? "");
  const [model, setModel] = useState(register?.model ?? "");
  const [swBrand, setSwBrand] = useState(register?.swBrand ?? "");
  const [swVersion, setSwVersion] = useState(register?.swVersion ?? "");
  const [currency, setCurrency] = useState(register?.baseCurrency ?? "EUR");

  const editing = !!register;
  const busy = act.create.isPending || act.update.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (editing) {
      const dto: CashRegisterUpdateDto = {
        name: name.trim() || null,
        brand: brand.trim() || null,
        model: model.trim() || null,
        swBrand: swBrand.trim() || null,
        swVersion: swVersion.trim() || null,
        baseCurrency: currency.trim().toUpperCase() || undefined,
      };
      act.update.mutate(
        { registerId: register.id, dto },
        { onSuccess: () => { toast.success(t("Register saved")); onClose(); }, onError: (err) => toast.error(errMsg(err, t("Something went wrong"))) },
      );
    } else {
      if (!serial.trim()) return;
      act.create.mutate(
        {
          serial: serial.trim(),
          name: name.trim() || null,
          brand: brand.trim() || null,
          model: model.trim() || null,
          swBrand: swBrand.trim() || null,
          swVersion: swVersion.trim() || null,
          baseCurrency: currency.trim().toUpperCase() || undefined,
        },
        { onSuccess: () => { toast.success(t("Register created")); onClose(); }, onError: (err) => toast.error(errMsg(err, t("Something went wrong"))) },
      );
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {editing ? t("Edit register") : t("Add register")}
          </DialogTitle>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reg-serial">{t("Serial (Z_KASSE_ID)")}</Label>
            <Input
              id="reg-serial"
              value={serial}
              onChange={(e) => setSerial(e.target.value)}
              placeholder="TK-001"
              className="font-mono"
              maxLength={70}
              required
              disabled={editing}
              autoFocus={!editing}
            />
            <p className="text-xs text-muted-foreground">
              {editing
                ? t("The serial is fixed: receipts already reference it.")
                : t("Exactly the serial the register is registered under at the TSE — as shown for your cash box in the fiskaltrust.Portal. It cannot be changed later.")}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reg-name">{t("Label (optional)")}</Label>
              <Input id="reg-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={t("Counter, bar…")} maxLength={60} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reg-currency">{t("Currency")}</Label>
              <Input id="reg-currency" value={currency} onChange={(e) => setCurrency(e.target.value)} maxLength={3} className="font-mono uppercase" aria-describedby="reg-currency-hint" />
              <p id="reg-currency-hint" className="text-xs text-muted-foreground">{t("ISO code, e.g. EUR.")}</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reg-brand">{t("Manufacturer (optional)")}</Label>
              <Input id="reg-brand" value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={50} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reg-model">{t("Model (optional)")}</Label>
              <Input id="reg-model" value={model} onChange={(e) => setModel(e.target.value)} maxLength={50} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reg-swbrand">{t("POS software (optional)")}</Label>
              <Input id="reg-swbrand" value={swBrand} onChange={(e) => setSwBrand(e.target.value)} maxLength={50} />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="reg-swversion">{t("Software version (optional)")}</Label>
              <Input id="reg-swversion" value={swVersion} onChange={(e) => setSwVersion(e.target.value)} maxLength={50} />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {t("Manufacturer and software details fill the Stamm_Kassen export columns. Empty fields are exported as a placeholder instead of being guessed.")}
          </p>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={busy || (!editing && !serial.trim())}>
              {editing ? t("Save") : t("Create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
