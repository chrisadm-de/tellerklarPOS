-- Cancelling a voucher is a counter-entry, never a delete.
--
-- Expense and CashMovement were hard-deleted (accounting.service.ts:189,574).
-- The audit row recorded that a delete happened and which id, never the
-- amount, category or reason, so after a delete the Z-Bon still added up while
-- the evidence of what had been booked was gone. A closed day or a locked
-- period could not be hit (assertDayOpen), so this is about an open day that is
-- later audited, not about rewriting a signed close.
--
-- expenses: REVERSED is a terminal state like REJECTED. Every APPROVED sum
-- (cash closing, ledger, budgets, P&L, bank matching, petty cash) already
-- filters status = 'APPROVED', so a reversed voucher drops out of the figures
-- without touching any of those queries. The row itself keeps amount, category,
-- payer and the reversal reason, and the journal export renders the original
-- and its storno as two vouchers that net to zero instead of losing the paper.
ALTER TYPE "ExpenseStatus" ADD VALUE IF NOT EXISTS 'REVERSED';

ALTER TABLE "expenses"
  ADD COLUMN "reversalReason" TEXT,
  ADD COLUMN "reversedById"   TEXT,
  ADD COLUMN "reversedAt"     TIMESTAMP(3);

-- cash_movements: the counter-row carries the opposite kind and the same
-- amount, and points back at the row it cancels. netCashMovements() sums signed
-- kinds, so original plus counter-row is exactly zero in expected cash.
-- "reversesId" is unique: a movement can be cancelled once, and the second
-- attempt fails on the index rather than posting a second counter-row.
-- Plain column, no FK - same reason as stock_movements.orderId: the ledger must
-- outlive whatever it refers to.
ALTER TABLE "cash_movements"
  ADD COLUMN "reversesId"   TEXT,
  ADD COLUMN "reversedById" TEXT,
  ADD COLUMN "reversedAt"   TIMESTAMP(3);

CREATE UNIQUE INDEX "cash_movements_reversesId_key" ON "cash_movements"("reversesId");
