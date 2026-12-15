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
| High | `sync/sync.service.ts:376` | Push applies rows by table+PK with no restaurant binding; any peer with the instance-wide `SYNC_API_KEY` can write/delete any tenant's rows. | CON.9 |
| Medium | `invoices/invoices.service.ts:204` | Invoice numbers allocated by `findFirst(orderBy desc)` + taken-scan, no lock/sequence; `0001a` non-numeric fallback. §14 UStG/GoBD need gap-free numbering. | CON.8, ORP.2 |
| Medium | `accounting/accounting.service.ts:200,583` | `DELETE` hard-deletes `Expense`/`CashMovement` on an open day — breaks Z-Bon reconciliation. Needs a reversal row. | CON.6, ORP.2 |
| Medium | `public/public-track.service.ts:36` | Unauthenticated track link returns delivery destination coordinates + rider position. | APP.3.1, ORP.2 |
| Medium | `public/public-menu.service.ts:196` | Duplicate-idempotency branch returns an order scoped only by `branchId+key` to an unauthenticated caller. | APP.3.1 |
| Medium | `auth/auth.controller.ts:41,69` | `Secure` cookie off by default on LAN HTTP; password login has only 5/min/IP, no per-account limiter. | APP.3.1, ORP.4 |
| Medium | `integration-hub/secret-box.ts:35` | Silent fallback to `JWT_SECRET`, 16-char minimum; rotation destroys stored payment credentials. | CON.1 |
| Medium | `mcp/mcp-tools.builder.ts:1710` | `create_staff_member` returns plaintext password + PIN in the tool result. | APP.3.1 |
| Medium | `system/update.service.ts:87` | Self-update trusts a mutable GitHub tag; no digest/signature check. | CON.8 |
| Low | inventory purchase/invoice flows | No audit row on `createInvoice`/`recordPayment`/`cancelInvoice`/PO status; unvalidated `body.status` on three routes. | CON.8, DER.1 |
| Low | `verifactu.service.ts:636` | `verifyChain` filters by NIF not branch; `rehash` blanks unstored fields so field tampering is undetectable. | CON.8 |
| Low | payment/aggregator webhooks | Decrypt failures swallowed as generic 401; no signature-failure or key-rotation event anywhere. | DER.1 |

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
- **"journal/export.csv leaks cost data"** — narrowed. The CSV has no
  cost/value columns at all; `value` exists only in `entries.csv`, which is
  correctly gated. The real defect was silent truncation at 500 rows (fixed).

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

## Verification split

**Proven locally**
- backend `npx tsc --noEmit` exit 0
- backend jest: 32 suites / 229 tests pass (orders, roles, inventory)
- web `node --test`: 145/145 pass
- `docker compose config` valid with dummy env
- eslint clean on every touched file
- one red proof per behavioural fix (customPrice)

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
- CSP enforcement against the real UI — only header logic and the 145 web tests
  are covered. The doc's observation step comes first.
- Fiscal correctness of any figure. No sandbox, no DAST, no live instance.

## Process note

The changes were committed to `master` and pushed there before a review branch
existed, although a branch + proof had been requested. This branch is that
branch, cut at the same commit so the code under review is byte-identical. No
history was rewritten.
