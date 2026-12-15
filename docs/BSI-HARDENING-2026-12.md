# BSI IT-Grundschutz pass — review record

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
| Medium | `invoices/invoices.service.ts:181-227` | Number allocation is `findFirst(orderBy desc)` + taken-scan inside the creating transaction, with no `pg_advisory_xact_lock` and no `FOR UPDATE` (verifactu does take an advisory lock). The unique index `outgoing_invoices_branchId_invoiceNumber_key` is the only guard, and a collision aborts the whole transaction with no retry. Worse than described: the `0001a` branch is self-perpetuating - once that string is the lexically highest number, every later allocation returns it again and every issue fails permanently until someone edits the row by hand. | CON.8, ORP.2 |
| Medium | `accounting/accounting.service.ts:189-200,574-583` | `prisma.expense.delete()` / `prisma.cashMovement.delete()` are real hard deletes. `assertDayOpen` protects closed days and locked periods, so only an open day can be hit - but there is no reversal/void route at all (the only expense routes are create/approve/reject/delete), so deleting is the only in-app way to correct a voucher. The audit row records *that* a delete happened and the id, never the amount, category or reason, so the Z-Bon stays internally consistent while the evidence of the voucher is gone. | CON.6, ORP.2 |
| Medium | `public/public-track.service.ts:36` | Unauthenticated track link returns delivery destination coordinates + rider position. | APP.3.1, ORP.2 |
| Medium | `public/public-menu.service.ts:196` | Duplicate-idempotency branch returns an order scoped only by `branchId+key` to an unauthenticated caller. | APP.3.1 |
| Medium | `auth/auth.controller.ts:41,69` | `Secure` cookie off by default on LAN HTTP; password login has only 5/min/IP, no per-account limiter. | APP.3.1, ORP.4 |
| Medium | `integration-hub/secret-box.ts:35` | Silent fallback to `JWT_SECRET`, 16-char minimum; rotation destroys stored payment credentials. | CON.1 |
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

## Verification split

**Proven locally**
- backend `npx tsc --noEmit` exit 0
- backend jest: sync + orders suites 178/178 pass, including 7 guard tests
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

## Process note

The changes were committed to `master` and pushed there before a review branch
existed, although a branch + proof had been requested. This branch is that
branch, cut at the same commit so the code under review is byte-identical. No
history was rewritten.
