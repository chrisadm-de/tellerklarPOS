# BSI IT-Grundschutz pass — review record

<!-- qms: id=QMS-10 version=1.0 stand=2026-12-15 autor=CChristinidis freigabe=CChristinidis naechste-pruefung=2027-12-15 -->

Scope: `apps/backend/src`, `apps/web`, deployment config. Read-only audit first,
then four small fixes. Nothing was sent to a fiscal or payment interface.

## How this was produced

Seven isolated collector agents over disjoint path sets (inventory, orders,
payment/integration, auth/RBAC, sync/backup/update, public/fiscal, web/deploy).
~90 raw findings. Every headline claim was then re-read in the source by hand;
three were discarded and one narrowed. Collector prose is not reproduced here —
only claims that survived verification.

## Findings verified but NOT fixed (open)

| Sev | Where | What | BSI |
|---|---|---|---|
| Medium | `public/public-track.service.ts:36` | Unauthenticated track link returns delivery destination coordinates + rider position. | APP.3.1, CON.2 |
| Medium | `auth/auth.controller.ts:41,69` | `Secure` cookie off by default on LAN HTTP; password login has only 5/min/IP, no per-account limiter. | APP.3.1, ORP.4 |
| Medium | `integration-hub/secret-box.ts:35` | **Partly fixed.** The fallback is no longer silent (boot warning in `main.ts`), but it still exists: without `INTEGRATION_SECRET_KEY` one JWT-derived key protects both sessions and stored payment credentials, and rotating `JWT_SECRET` still destroys them. Deliberately not made a hard refusal — that would stop existing installs from booting. | CON.1 |
| Medium | `mcp/mcp-tools.builder.ts:1710` | `create_staff_member` returns plaintext password + PIN in the tool result. | APP.3.1 |
| Medium | `system/update.service.ts:87` | Self-update trusts a mutable GitHub tag; no digest/signature check. | CON.8 |
| Low | inventory purchase/invoice flows | No audit row on `createInvoice`/`recordPayment`/`cancelInvoice`/PO status; unvalidated `body.status` on three routes. | CON.8, DER.1 |
| Low | `verifactu.service.ts:636` | `verifyChain` filters by NIF not branch; `rehash` blanks unstored fields so field tampering is undetectable. | CON.8 |
| Low | payment/aggregator webhooks | Decrypt failures swallowed as generic 401; no signature-failure or key-rotation event anywhere. | DER.1 |

### Typed line prices: decided and implemented (Variant A, surcharges allowed)

Owner decision 2026-12-15: Variant A, with a surcharge above the menu price left
free. A typed line price below the menu price of the same portion is a manual
discount in substance and answers to the same cap and reason rule a checkout
discount does; a price above it is an upcharge and is not limited.

Implemented in `settlement.ts` (`linePriceDiscountPercent`,
`assertLinePriceAllowed`), wired through `createOrder` and `addItems`, and
carried to the client as `customPriceReason` on the cart item (stripped from the
public cart schema, like `customPrice` itself).

- The cap is the existing `maxManualDiscountPercent`; `discounts.unlimited` and
  owner/administrator may exceed it (`mayExceedDiscountCap` in the controller).
- The reason is required when the restaurant sets `requireDiscountReason`, and
  only for a line that is actually below the menu price.
- Both are measured per line against the menu price of the same portion. A
  CUSTOM portion is measured against the item's own price, so "half portion for
  half the price" is a 50 % discount and is capped; a larger custom portion is a
  surcharge and stays free.
- The check runs before anything is written, so a refused line creates no order
  and adds nothing to a bill.

Known consequence, accepted with the decision: the cap applies per line, not
per bill, so several lines each just under the cap can add up to more than the
cap on the bill as a whole. Variant B (a separate `prices.override` key with its
own setting) remains the option if owners later need to switch typed prices off
without touching ordinary discounts.

## Findings discarded after reading the code

- **"Refund pays out twice on point-settled bills"** (`orders.service.ts:2607`).
  Loyalty is tender, not a price reduction; `moneyPaid` already deducts
  `loyaltyDiscountAmount`. The described mechanism does not exist.
- **"MCP can mint a role named OWNER and escalate"** — `assertMayGrantKeys`
  caps at the actor's own permissions and `@@unique([restaurantId,name])`
  blocks a second `OWNER`. The real defect is only the reserved-name hole
  (fixed below), not an escalation path.
- **"Aggregator webhook accepts NaN timestamp"** — the cited lines belong to
  `createLink`, not `verifyWebhook`. Every real adapter rejects a missing
  timestamp (`if (!ts || …)`).
- **"journal/export.csv leaks cost data and skips the production.report gate"**
  (`stock-journal.controller.ts:459`). False as stated, re-checked twice because
  I had discarded it once before. Two independent reasons:
  1. The gate is not weaker. `PermissionsGuard` resolves permissions through
     `permissionSatisfied`, and `PERMISSION_IMPLIES["inventory.manage"]` already
     contains `production.report`, so every caller that passes
     `@Auth('inventory.manage')` holds it too. The only holder of
     `inventory.manage` *without* `production.report` is an explicit DENY
     override (`!production.report`), which is a deliberate act.
  2. There is no cost in the output to leak. `StockMovement` has no
     value/cost/unitCost column at all, and `exportCsv` reads through `list()`,
     which selects only the ingredient name/unit and the creator's name. Notes
     are quantities and free text ("Stock take: counted 12, system had 10");
     `Place` is a storage-location name. `entries.csv` is the endpoint that
     carries `value`/`unitCost`, and it does gate them behind
     `production.report`. The real defect in `export.csv` was silent truncation
     at 500 rows, which is fixed.

## What was fixed here

1. **`customPrice` is a discount-level privilege** (`orders.service.ts`,
   `orders.controller.ts`). `buildLine` rejects any client-typed price unless
   the controller passed `allowCustomLinePrices`, which it sets only for
   `discounts.apply` holders. Kiosk, QR menu, integrations, aggregator, MCP and
   sync inherit the closed gate. **Red-proved**: `custom-price.spec.ts` fails on
   the parent commit for the HALF/FULL case (price was silently accepted) and
   passes after.
2. **Reserved role names** (`roles/roles.service.ts`). `create()` refuses any
   name in `STAFF_ROLES`. The privilege ceiling, last-active-owner guard and
   backup `requireOwner` all compare the literal name; names are immutable
   after creation.
3. **Complete journal export** (`inventory/stock-journal.service.ts`).
   `exportCsv` pages the whole range via cursor instead of silently stopping at
   500 rows. A truncated audit ledger is indistinguishable from a complete one.
4. **Deployment hardening** (`apps/{web,backend}/Dockerfile`,
   `docker-compose.yml`, `apps/web/proxy.ts`, `docs/WEB-CSP.md`). Both runtime
   images run as `node`; the updater's Docker socket is `:ro`; CSP gains
   `CSP_ENFORCE=1` (Report-Only stays the default — the rollout doc forbids
   flipping it blindly).
5. **Typed prices are audited** (`orders.service.ts`). `buildLine` returns
   `listUnitPrice`; `createOrder`/`addItems` write one audit row per deviating
   line with the charged figure, the menu figure and the difference. Without
   it the bill balances and nothing records who chose the number. Best-effort,
   so a failed audit write never fails a booked sale.
6. **Sync push is tenant-bound** (`sync.service.ts` +
   `20261215120000_sync_tenant_binding`). `sync_tenant_of()` resolves a row's
   restaurant from the row itself along the real foreign keys, and
   `assertTenant()` runs before the version comparison inside each change's
   SAVEPOINT. The anchor is the restaurant that set the server up, resolved per
   push; a single-restaurant install resolves no anchor and behaves exactly as
   before. `permissions` and `gateway_webhook_events` are global by design.
7. **A typed price below the menu price is capped and needs a reason**
   (`settlement.ts`, `orders.service.ts`, `packages/types`). Owner decision
   2026-12-15: Variant A. `assertLinePriceAllowed` measures the deviation per
   line against the menu price of the same portion and applies the existing
   `maxManualDiscountPercent` / `requireDiscountReason` settings, with the same
   `discounts.unlimited` escape. A surcharge above the menu price stays free. A
   CUSTOM portion is measured against the item's own price. The check runs
   before anything is written, so a refused line creates no order and adds
   nothing to a bill. Detail and the accepted consequence are in the section
   below.

8. **Invoice numbers are serialised and self-healing**
   (`invoices.service.ts`). `nextInvoiceNumber` now takes
   `pg_advisory_xact_lock(hashtext('invoice|<branch>'))` before reading the
   highest number — the same approach verifactu uses — and `create()` retries
   once on the unique index if a process ever slips past the lock. The highest
   number is computed numerically over the numbers that parse, so mixed widths
   (`9999` vs `10000`) no longer break the lookup. The `0001a` fallback is gone:
   it was self-perpetuating, because as the lexically highest string it was
   returned by every later allocation and every issue then failed on the unique
   index until someone edited the row by hand. Unparseable legacy numbers are
   now ignored rather than imitated.
9. **Cancelling a voucher is a counter-entry, never a delete**
   (`accounting.service.ts`, `accounting.controller.ts`,
   `20261215140000_accounting_reversals`). `reverseExpense` and
   `reverseMovement` replace `deleteExpense`/`deleteMovement`;
   `DELETE /expenses/:id` and `DELETE /movements/:id` are gone, replaced by
   `POST …/reverse` with a mandatory reason.

   - An expense becomes `REVERSED` and keeps amount, category, payer and the
     reversal reason. Every existing APPROVED sum (cash close, ledger, budgets,
     P&L, bank matching) already filters `status = 'APPROVED'`, so the voucher
     drops out of the figures without touching any of those queries. The journal
     export lists the original and a storno that nets to zero, so the paper stays
     visible instead of disappearing.
   - Only an APPROVED expense can be cancelled. A PENDING one is rejected, a
     REJECTED one is already undone — letting either reach REVERSED would lose
     the one thing the journal reads it as: "was booked, then taken back".
   - A petty-cash voucher gets the same ADJUSTMENT a rejection writes, putting
     the money back into the box. A bank match on the cancelled voucher is
     unlinked so reconciliation stops pointing at a document that no longer
     counts.
   - A cash movement gets a mirror row with the opposite kind on the same day,
     so `netCashMovements` nets to zero while both rows stay readable. The
     unique index on `reversesId` refuses a second counter-row; a double click
     becomes a 409, not a double posting.
   - A closed day or locked period still refuses both operations through
     `assertDayOpen`: a signed close is not rewritten.

10. **A guest retry can only return the guest's own order**
    (`public/public-menu.service.ts`). The idempotency row is scoped
    `@@unique([branchId, key])`, and the key is client-supplied, so the duplicate
    branch answered with whatever order that key pointed at — in a public,
    unauthenticated response carrying items, totals, the customer row and its
    payments. It now loads the order and refuses with 409 unless
    `order.tableId` is the caller's own table. A vanished row or a `pending:`
    placeholder (winner still creating) is a 409, not a `seen!` crash and not a
    lookup of a non-order id. The kiosk path already had the same idea via its
    `type: 'KIOSK'` filter; this brings the QR path in line. Five tests, which
    the branch did not have before.

## Verification split

**Proven locally**
- backend `npx tsc --noEmit` exit 0
- backend jest: public + integration-hub + auth + roles + accounting + invoices
  167/167 pass across 24 suites, including 18 reversal, 6 invoice-retry,
  18 auth (password brake, cookie `Secure`, reserved role names) and 5
  public-order-idempotency tests
- backend jest: accounting + invoices + sync + orders 260/260 pass, including
  7 sync-guard tests (a different selection; the two counts do not sum, they
  overlap on accounting and invoices)
- web `node --test`: 145/145 pass
- `docker compose config` valid with dummy env
- eslint clean on every touched file
- one red proof per behavioural fix (customPrice)

**Proven against a real database**
- The tenant resolver and its guard ran against Postgres 16 with two seeded
  tenants: `menu_items`, `orders`, `branches` and `restaurants` resolve to
  their owner, the two-hop `order_items → orders → branches` path resolves
  correctly, `permissions` returns NULL as intended, and foreign rows are
  rejected on push and on delete while own rows are accepted.
- That run found two real bugs in the first draft of the function —
  `conkey`/`confkey` matched against the same array (so `order_items.orderId`
  mapped to `orders.branchId`), and a synthetic `{key: value}` stub passed
  down the recursion (so every two-hop path returned NULL). Both are fixed and
  re-proven. A mock-only test would have passed with either bug in place.
- Invoice numbering and both reversal operations ran against Postgres 16 with
  a fully migrated schema. `pg_advisory_xact_lock` serialised two sessions on
  the same branch (the second waited 1781 ms) and did not block a different
  branch (129 ms); the numeric maximum returned 10000 with a legacy `0001a` row
  present and mixed widths in the table. A `REVERSED` expense dropped out of the
  APPROVED sum (100 instead of 140), a counter-row netted cash movements to
  0.00, and the unique index on `reversesId` refused a second counter-row.
- That run also caught a schema-drift mistake in the first draft: the migration
  created `TIMESTAMPTZ(3)` columns while the existing tables use
  `TIMESTAMP(3)`. Corrected before it reached the schema.

**Proven in CI** (run 49600497379, commit `63d97d4`)
- CI gate, typecheck/lint/unit, Backend e2e against real Postgres
- `docker build` for backend, web, updater on linux/amd64 **and** linux/arm64 —
  this is what proves the non-root `USER node` change actually builds and the
  images still assemble

**Still unproven**
- That the non-root containers *boot* on a real host: `prisma migrate deploy`
  as uid 1000, `/data` volume ownership on a pre-existing root-owned named
  volume, and USB printing under `device_cgroup_rules`. First `compose up` on a
  target machine is the check; a failure surfaces at container start.
- Multi-tenant sync only *rejects*; it has not been exercised through the real
  HTTP push path with two live installs, only through the SQL the service runs.
- CSP enforcement against the real UI — only header logic and the 145 web tests
  are covered. The doc's observation step comes first.
- Fiscal correctness of any figure. No sandbox, no DAST, no live instance.

## What the BSI column is, and what it is not

The BSI column maps a finding to the IT-Grundschutz building block whose
requirement it touches. It is traceability, not derivation: this was a code
audit, not a Grundschutz audit. An IT-Grundschutz pass works the other way
round — Schutzbedarf, Strukturanalyse, Modellierung, Soll-Ist-Vergleich against
the Sollte-anforderungen, Maßnahmenplan. Nothing here did that, and no statement
in this document means "compliant" or "certified".

Three kinds of finding are mixed in the table, and mixing them is what makes
the BSI column look stronger than it is:

- **Genuine requirement gaps** that map cleanly to a building block: the role
  model, the session/cookie handling, audit coverage.
- **Plain code defects that Grundschutz does not address at all.** The invoice
  number race, the missing unique index, the `String()` retry bug. Grundschutz
  asks for gap-free numbering, not for `pg_advisory_xact_lock`. These are real
  and fixed; they are software quality, not a Grundschutz finding.
- **Legal duties filed under BSI.** The accounting findings are primarily §14
  UStG (gap-free invoice numbers) and GoBD / AO §146 (immutability,
  traceability, no deletion). The BSI tag is the secondary justification there.
  The tracking link is primarily DSGVO (personal data: a home address).

For a German restaurant till, BSI IT-Grundschutz is voluntary. Binding are
KassenSichV/TSE, GoBD, §14 UStG and DSGVO.

### Tag verification (2026-12-15)

Checked against the BSI IT-Grundschutz-Kompendium Edition 2023:

- **CON.1 Kryptokonzept** — correct for the `secret-box` fallback finding.
- **CON.6 Löschen und Vernichten** — the title is right but the subject is
  destroying *data carriers* (paper, disks), not deleting rows. It was removed
  from the accounting findings; the right anchor there is GoBD/AO §146, which
  the prose already cites.
- **CON.2 Datenschutz** — the tracking-link finding was tagged ORP.2
  ("Personal", i.e. staff/HR), which was wrong. Corrected to CON.2.
- **DER.1 Detektion von sicherheitsrelevanten Ereignissen** — correct for the
  swallowed webhook signature failures.
- **CON.8 Software-Entwicklung**, **ORP.4 Identitäts- und
  Berechtigungsmanagement**, **APP.3.1 Webanwendungen und Webservices**,
  **ORP.2 Personal** — confirmed titles. ORP.2 now appears only where staff
  matters, which is where it belongs.

## Process note

The changes were committed to `master` and pushed there before a review branch
existed, although a branch + proof had been requested. This branch is that
branch, cut at the same commit so the code under review is byte-identical. No
history was rewritten.
