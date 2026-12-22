-- DSFinV-K export (German audit data export): the master data and receipt
-- fields the format requires, none of which the fiscal module could supply.
--
-- 1) A cash register. The export keys every row of every table on Z_KASSE_ID —
--    the serial the register is registered under at the TSE — and Stamm_Kassen
--    additionally wants brand/model/software/version. A branch may run more
--    than one till, so this is a table, not a column on Branch. Purely
--    additive: a deployment that never creates a row exports nothing.
CREATE TABLE "cash_registers" (
  "id"           TEXT NOT NULL,
  "branchId"     TEXT NOT NULL,
  "serial"       TEXT NOT NULL,
  "name"         TEXT,
  "brand"        TEXT,
  "model"        TEXT,
  "swBrand"      TEXT,
  "swVersion"    TEXT,
  "baseCurrency" TEXT NOT NULL DEFAULT 'EUR',
  "isDefault"    BOOLEAN NOT NULL DEFAULT false,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    TIMESTAMP(3) NOT NULL,
  CONSTRAINT "cash_registers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "cash_registers_branchId_serial_key" ON "cash_registers"("branchId", "serial");

ALTER TABLE "cash_registers" ADD CONSTRAINT "cash_registers_branchId_fkey"
  FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- 2) The Steuernummer. cashpointclosing.csv carries STNR and USTID as two
--    separate mandatory fields; branches only had the generic taxId and the
--    invoiceVatId (USt-IdNr.), so STNR had no source.
ALTER TABLE "branches" ADD COLUMN "taxNumber" TEXT;

-- 3) Receipt-level fields for the export.
--    cashRegisterId: which Z_KASSE_ID the receipt belongs to. Optional and
--    ON DELETE SET NULL so deleting a register never deletes a fiscal record.
ALTER TABLE "FtReceipt"
  ADD COLUMN "cashRegisterId" TEXT,
  -- abortReason: why signing was given up. DSFinV-K must show a receipt whose
  -- TSE signature failed as BON_TYP 'AVBelegabbruch' with the reason; without
  -- it the export would drop a sale the till took money for.
  ADD COLUMN "abortReason" TEXT;

ALTER TABLE "FtReceipt" ADD CONSTRAINT "FtReceipt_cashRegisterId_fkey"
  FOREIGN KEY ("cashRegisterId") REFERENCES "cash_registers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 4) The export scans one branch's receipts of a period, closing by closing.
CREATE INDEX "FtReceipt_branchId_documentType_cbReceiptMoment_idx"
  ON "FtReceipt"("branchId", "documentType", "cbReceiptMoment");
