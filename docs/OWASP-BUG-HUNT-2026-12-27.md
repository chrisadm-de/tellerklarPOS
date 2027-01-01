# OWASP bug hunt — 27 December 2026

<!-- qms: id=QMS-22 version=1.9 stand=2027-01-01 autor=OpenClaw freigabe=offen naechste-pruefung=2027-06-27 -->

**Reviewed commit:** `cd3b63f8` (`master`). **Scope:** `apps/backend/src` (~87k lines) and
`apps/web/{app,components,lib,hooks}` (~56k lines). **Method:** 12 parallel read-only
collectors, one per module block, then the operator-level verification of every headline
finding against the actual code. **Read-only:** no code was changed, no deployment was
probed, no payment or fiscal endpoint was contacted.

**This is a code audit, not a clean bill of health.** Coverage is broad but bounded by a
per-collector read budget; the areas each collector actually opened are listed under
"Coverage". Findings are labelled `verified` when I re-opened the cited code myself and
`collector only` when they rest on the collector's read alone.

---

## 1. Findings worth acting on

### Verified in this run

| # | Severity | OWASP | Location | Finding |
|---|---|---|---|---|
| V1 | high (any install with sync on) | A01 | `sync/sync.service.ts:433` + migration `20261213230000` | `users`/`roles` are synced tables. `sync_prepare_row` forces `passwordHash='!'` but passes `roleId` through, and the push path is a whole-row `ON CONFLICT DO UPDATE`. Any device holding the shared `SYNC_API_KEY` can push its own user row with the OWNER `roleId` and gain every permission. `isActive=false` likewise locks the owner out. |
| V2 | high (multi-tenant) / n/a (default) | A01 | `sync/sync.service.ts:762` | `pull()` selects `FROM sync_changes WHERE seq > $1` with no tenant filter. Every peer receives every restaurant's orders, payments and customers. Reachable only on an explicitly multi-tenant install; `docs/FIRST-RUN-SETUP.md` limits sync to the restaurant that set the server up, and `tenantAnchor()` returns `null` below two restaurants. |
| V3 | high (multi-tenant) | A01 | `sync/sync.service.ts:807` | `assertTenant` resolves the tenant from the **incoming** jsonb (`sync_tenant_of(c.tbl, c.row)`) and never compares it with the tenant of the row stored at that primary key, so a peer can take over a foreign row by re-sending its id with its own `branchId`; the upsert then rewrites every column. The anchor is also the first restaurant, not the caller's own. |
| V4 | high | A01 | `menu/menu.controller.ts:76-86, 194-203, 256-265` → `menu.service.ts:59, 204, 445` | Three PATCH routes take `@Body() body: unknown` with no `ZodValidationPipe` and the service passes it straight to `prisma.*.update({ data: dto })`. A `menu.manage` holder can write any column, including `branchId`, and move the row into another branch. Contrast every sibling write route, which validates. |
| V5 | high | A04 | `ai/ai.controller.ts:23-33` | `POST /v1/ai/chat` is guarded by `@UseGuards(JwtAuthGuard)` only — no `@Auth` permission, no `@Throttle`, no body validation. Any staff JWT spends the restaurant's paid LLM key without limit, and `role:'system'` messages in `dto.messages` reach the provider unfiltered. |
| V6 | high | A04 | `inventory/supplier-invoices.service.ts:99-141` | `recordPayment` does a read-modify-write on `amountPaid` inside a transaction with **no `FOR UPDATE`**, while the comment above it claims concurrent payments cannot be lost. Two concurrent payments both read the same balance, one overwrites the other, and the invoice can be driven past its total. `purchase-returns.service.ts:189` does take the lock — the fix shape already exists in the same module. |
| V7 | medium | A07 | `auth/auth.controller.ts:135-149` → `two-factor.service.ts` | `2fa/setup` and `2fa/enable` need only a session cookie; `2fa/disable` correctly requires password **and** code. A stolen session can enrol the attacker's authenticator (persistence past cookie expiry, then victim lockout) without re-authenticating. |
| V8 | medium | A01 | `customers/customers.service.ts:31-52` | `getById()` includes `giftCards: true` with no projection, so `GET /v1/customers/:id` returns card `code` and `balance` to every `customers.manage` holder — redeemable value far beyond the customer PII the endpoint is for. |
| V9 | medium | A01 | `tables/tables.service.ts:29-42` | `listFloors()` includes full `Table` rows with no `select`; the model carries the permanent guest-ordering `qrToken` (`schema.prisma:681`), so every `tables.view` holder receives it for every table. |
| V10 | medium | A01 | `fiskaltrust-de/fiskaltrust-de.controller.ts:180` → `fiskaltrust-de.service.ts:1357` | `GET /v1/fiskaltrust-de/stats` with no `branchId` builds `where = {}` and counts `ftReceipt` across every tenant. Cross-tenant fiscal volume disclosure on a shared install. |
| V11 | medium | A01 | `dsfinv-k/dsfinv-k.service.ts:217` | The per-register receipt query is `OR: [{cashRegisterId: register.id}, {cashRegisterId: null}]`, so legacy NULL rows are exported under **every** register of the branch — the same receipts and turnover reported twice under two `Z_KASSE_ID`s. |
| V12 | medium | A04 | `orders/settlement.ts:244` | The 10,000 € cash ceiling sums only lines the client labelled `method === 'CASH'`. The method is caller-declared for manual tenders, so the control is a labelling check: cash entered as `UPI`/`OTHER` is not counted. |
| V13 | medium | A01 | `orders/orders.controller.ts:795` (+ `:708`) | `POST /v1/orders/print/drawer` and `GET /v1/orders/print/diagnostics` take `branchId` as optional; when it is omitted `assertAccess` is skipped entirely and the request acts on the backend host's own printer/char devices. A `bills.print` holder (WAITER by default) can kick the till's cash drawer, unaudited. |
| V14 | medium | A05 | `settings/settings.controller.ts:39-47` | `@Auth()` with no permission key: every signed-in role receives branch `taxId`, `gstNumber` and restaurant `upiVpa`, `maxManualDiscountPercent`, `maxCashTenderAmount` — including the ceilings meant to bind that role. |
| V15 | medium | A01 | `common/services/branch-access.service.ts:9-16` | `assertAccess` proves the branch belongs to the caller's restaurant but deliberately does **not** check `UserBranch`. Every `?branchId=`-scoped route therefore lets a single-branch cashier read other branches' revenue and customer data of the same tenant. Documented as a Phase-1 gap; listed here because "documented" does not make it a control. |
| V16 | low | A04 | `fiskaltrust-de/fiskaltrust-de.service.ts:962` | `sendPending` takes `take: BATCH` (100) rows, then `continue`s past rows whose branch is disabled or whose sandbox flag no longer matches. Those rows are never signed and never re-ordered, so 100+ stranded rows starve every signable receipt behind them. |

### Collector findings not re-opened by me

| # | Severity | OWASP | Location | Finding |
|---|---|---|---|---|
| C1 | medium | A04 | `dsfinv-k/dsfinv-k.map.ts:253` | PENDING/SIGNING rows are dropped from the ZIP; the skip count only reaches the application log, never a file in the export. |
| C2 | medium | A01 | `dsfinv-k/dsfinv-k.service.ts:188` | `Z_NR` is derived by counting earlier closings with UTC-midnight comparisons against a local business date, so closing numbers collide or shift and the refund reference rows point at the wrong closing. |
| C3 | medium | A01 | `fiskaltrust-de/fiskaltrust-de.service.ts:633` | A Tagesabschluss is stored as an ordinary receipt and exported as a normal `Beleg` with the net till movement as turnover, double-counting the day against its own sale receipts. |
| C4 | medium | A01 | `dsfinv-k/dsfinv-k.service.ts:505` | `tse.csv` is built from `FiskaltrustDeSettings.cashboxId` with a hardcoded `TSE_ID=1`, while `transactions_tse.csv` uses the serial the middleware actually returned — the two files cannot be joined. |
| C5 | medium | A01 | `verifactu/verifactu.service.ts:433` | The F2 duplicate guard is an unlocked read-then-write placed before `lockChain()`, so a retried checkout can emit two differently-numbered records for one sale. |
| C6 | medium | A04 | `verifactu/verifactu.service.ts:738` | The submission sweep is guarded by a per-process boolean; two replicas submit the same hash-chained records concurrently. |
| C7 | medium | A04 | `inventory/inventory.service.ts:60-84` | `PATCH /inventory/ingredients/:id` accepts `unit`/`conversions` on an item that already holds stock; KG→G silently rescales every balance while `StockBatch.quantityRemaining` stays in the old unit. |
| C8 | medium | A01 | `integrations/integrations.service.ts:426` | The `rewards` endpoint needs only `orders:write` but returns any phone's loyalty balance and personal referral code, while the same PII on `getOrder` requires `orders:read_customer`. |
| C9 | medium | A01 | `hr/hr.service.ts:205-236` | `setPay()` upserts on `where:{userId}` — the pay profile is global per user while the permission and the branch check are per branch, so a single-branch manager changes what another branch's payroll pays. |
| C10 | medium | A01 | `attendance/attendance.service.ts:200-206` | `correct()` scopes by `branch:{restaurantId}` and the DTO carries no `branchId`, so `attendance.manage` in one branch rewrites timesheets in any branch of the tenant. |
| C11 | medium | A01 | `gift-cards/gift-cards.service.ts:30-76` | Issuing a card creates spendable stored value with no sale behind it, gated only by `customers.manage`, with no cap on total outstanding balance. |
| C12 | medium | A02 | `apps/web/lib/offline-cache.ts:22` | The cache skip set omits `customers`, `staff`, `hr`, `dues`, `invoices`, `acct`, so those query payloads are persisted unencrypted in `localStorage` for up to 7 days. Any XSS or a shared shop tablet hands over the customer database. |
| C13 | medium | A05 | `apps/web/lib/csp.ts:25` + `proxy.ts:39` | CSP ships as `Report-Only` unless `CSP_ENFORCE=1`, and the policy itself allows `connect-src ws: wss:` — any host. |
| C14 | low | A10 | `backup/backup.service.ts:304` | The operator-supplied S3 `endpoint` is used for Put/Get/Delete with no internal-address check, unlike `sync-url.ts`, which has one. |
| C15 | low | A08 | `system/update.service.ts:170` | Update artifacts are neither signature- nor digest-verified, and an unreachable GHCR manifest is treated as "exists". |
| C16 | low | A01 | `backup/safe-tar.ts:63` | The tar scan stops at the first end-of-archive block of the first gzip member while extraction is a separate `tar -xzf`, so concatenated gzip members can present safe headers and still be extracted. Operator-only reach. |
| C17 | low | A08 | `standalone/sold-at.ts:25` | Offline sales may be backdated up to 90 days into business days whose closing and Z-report are already written, with no review flag. |
| C18 | low | A04 | `hr/hr.controller.ts:269-291` | Payroll slip and run CSV share the single `staff.manage` key with rostering, so any restaurant manager downloads every colleague's salary slip; there is no self-service path for a plain staff member's own slip. |
| C19 | low | A04 | `tables/tables.controller.ts:262-280` | Table state transitions need only `tables.view` + `orders.edit`; a waiter can force `AVAILABLE`, which closes the active table session and kills the guests' ordering QR mid-meal, unaudited. |
| C20 | low | A09 | `public/public-menu.controller.ts:27` | `GET /v1/public/menu/:qrToken` is the only unauthenticated public route without `@Throttle`. |
| C21 | low | A04 | `public/public-menu.service.ts:claimKey` | Stale-placeholder recovery deletes by `id` after a check, so a key confirmed by the winner in between is deleted and a retry creates a second order. |
| C22 | low | A01 | `devices/devices.service.ts:40` | `deviceId` is fully client-supplied and the heartbeat upserts on tenant+deviceId, so any order taker overwrites a colleague's device row. |
| C23 | low | A03 | `imports/csv.ts:128` | `toCsv` quotes for delimiters but never neutralises a leading `=`, `+`, `@`, tab or CR — export-side CSV formula injection. The import side does have a guard. |
| C24 | low | A01 | `orders/orders.service.ts:2860` | Refund `method` is purely caller-chosen; a card-settled order can be paid out as cash with no PSP reversal. |
| C25 | low | A03 | `apps/web/components/ai-elements/chain-of-thought.tsx:198` | `href={url}` with no scheme check (the markdown renderer does gate). Latent — no caller renders it today. |

### Fix status (same day, 27 December 2026)

V1-V11 are fixed on this branch with regression tests that fail on the unfixed code.
Everything below is proven locally, not on a deployed instance. V6 and V7 were fixed
after the first PR round, V8 and V9 after the second, V10 and V11 after the third — all
in the same branch.

| # | Fix | Regression test | Red proof |
|---|---|---|---|
| V1 | `sync_prepare_row` scrubbed columns are excluded from the upsert's `DO UPDATE` set, so a peer can no longer blank a stored `passwordHash` / `kioskToken` / `qrToken`; `roleId`, `isActive` and `restaurantId` of an existing user row are held at the stored values; `roles` / `role_permissions` / `user_permission_overrides` are refused from a peer outright, and a peer may not delete an account. | `test/sync-tenant-authority.e2e-spec.ts` (4 tests) | yes — 4 of 4 fail when the guard is removed |
| V2 | `sync_changes` carries a `tenant` stamped at capture (with a fallback to the row's last known tenant, so a cascade delete does not read as "global"); `pull()` filters on it. | same spec (2 tests) | yes |
| V3 | `assertTenant` also checks the row already stored at the pushed primary key, not only the incoming row. | same spec (1 test) | yes |
| V4 | Three menu PATCH routes get strict partial Zod schemas, and the service writes an explicit field allowlist instead of spreading the body. | `src/modules/menu/menu-update-schema.spec.ts` (10 tests) + `test/menu-patch-authority.e2e-spec.ts` (3 tests, incl. a positive control) | yes at unit and HTTP level |
| V5 | `/v1/ai/chat` validates its body (client `system` messages refused, image mime list and size cap, 20-message cap), is throttled to 30/min, and `execute-action` to 20/min; both require the new `ai.use` permission. | `src/ai/ai-chat.schema.spec.ts` (11 tests) + `lib/route-access.test.ts` | yes |
| V6 | `recordPayment` locks the supplier invoice row (`FOR UPDATE`) before reading the balance, so two concurrent payments cannot both pass the remaining-balance check and overwrite each other. | `src/modules/inventory/supplier-payments-locking.spec.ts` (3 tests) | yes — the ordering test fails without the lock |
| V7 | `2fa/setup` and `2fa/enable` re-authenticate with the password, matching `2fa/disable`; a session cookie alone can no longer bind an authenticator. | `src/auth/two-factor.service.spec.ts` (4 new tests) | yes — both "without a valid password" tests fail when the checks are removed |
| V8 | `getById` projects the gift card and masks the code to its last four characters; the balance stays, the redeemable code does not. | `src/modules/customers/customer-giftcard-masking.spec.ts` (5 tests) | yes — the projection and mask tests fail when reverted |
| V9 | `listFloors` returns `qrToken` only to a caller with `tables.manage`, `null` otherwise, on a copied row; `/tables/cards` requires `tables.manage` and says so. | `src/modules/tables/table-qr-token-exposure.spec.ts` (4 tests) | yes — both exposure tests fail without the strip |
| V10 | `stats()` requires the caller's `restaurantId` and bounds every counter to that restaurant's branches; a `branchId` narrows it, it is never the only bound. | `src/modules/fiskaltrust-de/fiskaltrust-de-stats-tenancy.spec.ts` (3 tests) | yes — all three fail with `where = {}` restored |
| V11 | Legacy NULL-register receipts are exported only under the branch's default register; any other register gets a plain `cashRegisterId` filter, so no row is counted twice. | `src/modules/dsfinv-k/dsfinv-k-legacy-register.spec.ts` (4 tests) | yes — both exposure tests fail with the unconditional OR restored |
| C1 | A skipped receipt is stated in the dataset header: the note is appended to the one `Comment` DataSupplier allows, so the gap is in the file the auditor receives, not only in the log. | `src/modules/dsfinv-k/dsfinv-k-export-integrity.spec.ts` (4 tests) | yes — 3 of 4 fail when the helper is made a no-op |
| C2 | The refund reference derives `Z_NR` from the original's **local** business date (`formatLocalDate`), not from `toISOString()`, so a late-evening sale no longer resolves to the previous day's closing. | same spec (2 tests) | yes — the late-evening test fails with `toISOString()` restored |
| C3 | The Tagesabschluss keeps its Bonkopf and TSE transaction but books zero turnover and no tender rows, so the day is no longer counted twice against its own sale receipts. | same spec (5 tests) | yes — 4 of 5 fail without `isClosing` |
| C4 | `tse.csv` declares one row per serial that actually signed; `transactions_tse.csv` looks its `TSE_ID` up by that serial instead of a fixed `1`, so the auditor's join resolves to the device that signed. | same spec (3 tests) | yes — the id-for-own-device test fails with a fixed `TSE_ID: 1` |
| C7 | A base-unit change is refused while the item holds stock (non-zero balance, an open batch, or any movement), so quantities are never reinterpreted in place. | `src/modules/security-c7-c14.spec.ts` (4 tests) | yes — the held-stock test fails without the guard |
| C8 | `/rewards` requires `orders:read_customer` in addition to `orders:write`, the same gate `getOrder` puts on the same class of data. | `test/referrals.e2e-spec.ts` (scope added; 12 tests) | n/a — scope gate, the e2e key now carries it |
| C9 | A pay change needs the actor to be responsible for every branch the person works in, since the profile is per person. | `security-c7-c14.spec.ts` (3 tests) | yes — the cross-branch test fails without the rule |
| C10 | Attendance correction is scoped to `branchId` and access-checked, not only to the tenant. | `security-c7-c14.spec.ts` (2 tests) | yes — the branchId assertion fails when scoped by tenant |
| C11 | Issuing a card refuses when the branch's total outstanding balance would pass `GIFT_CARD_MAX_OUTSTANDING` (25 000), so the sum — not just one card — is bounded. | `gift-cards.service.spec.ts` (3 new) | yes — both over-ceiling tests fail without the aggregate |
| C12 | `customers`, `staff`, `hr`, `dues`, `invoices`, `acct`, `gift-cards` are no longer written to localStorage. | `apps/web/lib/offline-cache.test.ts` (4 tests) | yes — the PII test fails with an empty skip list |
| C13 | `connect-src` no longer allows `ws:`/`wss:` to any host; only 'self' plus an explicitly configured gateway origin. | `apps/web/lib/csp.test.ts` | yes — the socket-origin test fails with the wildcard restored |
| C14 | The operator-supplied S3 endpoint is resolved and refused when it points at a private/internal address, unless `BACKUP_ALLOW_PRIVATE=true`. Checked at the one funnel every caller passes, and before the settings probe writes. | `security-c7-c14.spec.ts` (4 tests) | yes — 3 of 4 fail when the guard returns early |
| C15 | The GHCR manifest check now has three states: published / building / unknown. Unknown no longer reads as "exists" and no longer claims "up to date". | `update.service.ts` + UI badge | n/a — state machine; the old code collapsed null into "exists" |
| C16 | The tar scan now reads the whole stream: it requires the end-of-archive marker to be a full pair of zero blocks, refuses a lone block when a header follows, refuses real bytes after the marker, and refuses an archive that ends without one. | `safe-tar.spec.ts` (3 new) | yes — all 3 fail when the scan stops at the first zero block again |
| C17 | An offline sale dated into a business day that already has a cash count, or sits inside a locked month/year, is recorded and flagged `SOLD_ON_CLOSED_DAY` (response field plus a review note on the order), so the day it is missing from is visible. | `closed-day.spec.ts` (5 tests) + `standalone.e2e-spec.ts` (2 tests) | partly — the unit tests pin the lookup; the e2e pair needs `STANDALONE_E2E=1` and a database |
| C18 | Payroll is its own permission (`payroll.manage`): the 12 routes that read salary data — pay profiles, runs, slips, CSV — moved off `staff.manage`, and rostering stayed on it. A person's own slips are readable without any payroll permission via `GET /hr/payroll/mine`, which closes the "ask a manager" gap the finding names. | `security-c18-c19.spec.ts` (5 tests) | yes — the route-permission test fails with the decorators left on `staff.manage` |
| C19 | Setting a table free while a guest session is live now needs `table.session` and writes a `table_session.closed` audit row with the reason. A table without a live session is unchanged, as is the route's own `tables.view`+`orders.edit` gate, since floor staff legitimately clear tables. | `security-c18-c19.spec.ts` (4 tests) | yes — 2 fail when the service closes the session inline again |
| C20 | Three routes, not one: `menu/:qrToken`, `menu/:qrToken/session` and `menu/:qrToken/status` all lacked `@Throttle` and inherited the 300/min bucket meant for a signed-in staff client. Now 60/60/120 per minute, sized from what the guest page actually does (menu polled every 15 s, status every 8 s) so a dining room behind one NAT address still fits while a scraper is bounded. | `public-hardening-c20-c21.spec.ts` (5 tests) | yes — all 5 fail with the decorators removed |
| C21 | The stale-placeholder recycle is now conditional on the placeholder value it inspected (`deleteMany where {id, orderId}`), so a key the winner confirmed in between is left alone and the retry resolves to the existing order. `confirmKey` uses `updateMany` so a row recycled mid-flight cannot turn a created order into an error for the guest. | `public-hardening-c20-c21.spec.ts` (3 tests) | yes — all 3 fail with the bare-id delete restored |

**A defect found by the fix, not by the hunt:** the first version of the V1 guard still
let a peer push blank an existing account's password. `sync_clean_row` strips
`passwordHash` from the row, `jsonb_populate_record` fills the column with NULL, and the
`ON CONFLICT ... DO UPDATE` wrote it — replacing the real hash with the `'!'` placeholder
and locking that account out. The same applied to every scrubbed token column. The
fixture for V1's own spec hit it; the guard now excludes scrubbed columns from the update
set, and the spec pins it separately (red-proven on its own).

### DSFinV-K export integrity (C1-C4)

All four sat on the one export path an auditor actually opens, and all four were about the
same thing: the export disagreed with itself or hid what it did.

C1 — a `PENDING`/`SIGNING` receipt is dropped on purpose (an unsigned row is not a
document), but the count lived only in the application log. The ZIP's table set is fixed by
`index.xml`, so a note cannot get a file of its own without making the dataset disagree with
its own index; the GDPdU header allows exactly one `Comment` in `DataSupplier`, so the note
is appended there. A silent gap reads as an omission.

C2 — the refund's reference row derived the original's closing number from
`cbReceiptMoment.toISOString()`, which is UTC. A sale at 00:30 Berlin time is 22:30 UTC the
day before, so it resolved to the previous business day, counted one closing too low, and
pointed the correction at the wrong `Z_NR`. It now uses the branch-local date, the same
`formatLocalDate` the rest of the export uses.

C3 — a Tagesabschluss is a signed document, so it belongs in the export; but its total is
the day's net till movement, which the day's own sale receipts already carry. Exported as an
ordinary `Beleg` it added that movement a second time to `payment.csv`,
`cash_per_currency.csv` and the closing totals. It now keeps its Bonkopf and its TSE
transaction (the signature is a fact) with `UMS_BRUTTO = 0` and no tender rows, and the note
names the net movement.

C4 — `tse.csv` was built from `FiskaltrustDeSettings.cashboxId`, a fiskaltrust portal GUID,
while `transactions_tse.csv` carried the serial the middleware returned on the receipt. The
join on `TSE_ID` resolved, but the master row named a different device, so a receipt could
not be traced to a certified TSE. The master list is now derived from the serials that
actually signed, and each transaction looks up its own device's id. `sandbox` is excluded in
both places for the same reason.

### C16-C17: one finding was half right

**C16's mechanism is real, but not the one the finding names.** The finding says the scan
"stops at the first end-of-archive block of the first gzip member". Both halves need
qualifying. `createGunzip` decompresses concatenated members as one stream — verified:
two gzipped buffers yield both payloads — so "the first gzip member" is not a boundary at
all for the scanner. What actually differs is the *number* of zero blocks: tar ends an
archive with two, the scan accepted the first one as an end. Tested against a member
ending in a single zero block followed by a second member carrying a symlink to `/etc`:
GNU tar 1.35 stops and extracts nothing, BusyBox tar 1.37 warns "A lone zero block",
carries on, and **writes the symlink to disk** — which is the production image's tar
(`node:22-alpine`). So the reach is narrower than "concatenated members are extracted"
and real exactly where it matters.

C17 was accurate as filed. The 90-day window in `sold-at.ts` is there for a good reason
(a phone can be offline for weeks, and the money is real), so the fix records the sale
rather than refusing it, and flags it.

### C18-C19: the permission was not the whole story

C18 was accurate. The split also gave the finding's second half a home: a plain
staff member had no self-service route for their own slip, so "ask a manager" was
the only path — and that manager could see everyone's. `GET /hr/payroll/mine`
returns only the caller's own FINALIZED/PAID lines. Deliberately not DRAFT: a
draft number shown as a payslip promises money the books have not committed to.

C19's permission half is weaker than the finding implies. Waiters already hold
`table.session` **and** the `tables.view`+`orders.edit` pair, so changing the
route's permission would not stop the waiter in the finding's own scenario — it
would only break floor staff clearing tables. What was actually missing is the
audit trail and the check on the *forced session close* inside the service. That
is what changed: a live session is now closed only for a `table.session` holder
and always leaves a `table_session.closed` row with its reason. The permission on
the route stays as it is, on purpose.

### C7-C15: two findings corrected while fixing them

**C15's first half was wrong.** The finding said update artifacts are "neither signature-
nor digest-verified". They are: `updater/server.js` fetches `digests.json` + its signature,
verifies it against a public key baked into the image (`verifySignature`, `crypto.verify`)
and pulls by digest, with `UPDATE_SIGNED_FROM` gating releases that predate the signed list.
What was true is the second half — `imageTagExists` returns `null` for "cannot tell", and
`!== false` turned that into "published". That is fixed with a third state, so an
unreachable registry reads as "could not check", not as "ready to install".

**C9's premise was partly wrong.** Permissions are per restaurant, not per branch —
`BranchAccessService` says so explicitly, and `UserBranch` is not consulted for access. So a
single-branch manager could not act outside their branch to begin with. What was real: the
pay profile is keyed by `userId`, so for someone who works in two branches the profile set
from either payroll applies to both. The fix requires the actor to be in every branch the
person works in before the shared profile is written.

### VERI*FACTU switched off (C5, C6)

C5 and C6 are defects in the Spanish VERI*FACTU path. This deployment is German, and
VERI*FACTU is implemented but never certified, so the feature is switched off rather
than repaired — the code stays for a fork that needs it, the exposure does not.

`VERIFACTU_ENABLED` must be exactly `true`; anything else (including unset) is off. When
off, no order is even read at checkout, no fiscal record is written, no invoice number is
consumed, the minute-sweep returns before touching the table, and `/v1/verifactu/*`
answers 404. That closes C5 (the unlocked F2 duplicate guard) and C6 (the per-process
submission flag) for this installation by unreachability, not by a fix: neither site can
be reached when no record can be created.

This is a deliberate, documented decision, not a repair. Re-enabling is a single act and
returns both defects to their open state, which is why the register entry K-04 was
rewritten to say so.

**Measured:** backend unit 1190 passed / 13 skipped (opt-in e2e), web 153 passed, the pre-existing
`sync-offline` e2e 12/12, the new e2e 11/11, `tsc` clean in backend and web, `eslint`
clean on every touched file. Full migration chain applies to an empty database.

**Still open, needs an owner decision:** who may spend the restaurant's LLM key. The
endpoint currently requires only a valid staff session. Variants: (a) a new
`ai.use` permission granted to owner/manager/accountant by default, (b) reuse an existing
key such as `reports.access`, (c) leave it open to any staff account and rely on the
throttle. Nothing was implemented; the throttle and the input validation are in place
either way.

---

## 2. Discarded after reading the code

| Claim | Why it was dropped |
|---|---|
| `gateway-payments.service.ts:1013` — "the refund-review guard is inverted, an owner can release the hold on live money" | **False.** The code reads `if (outcome === 'NOT_REFUNDED_AT_PROVIDER' && linked) throw`, which is exactly the docblock rule. The collector read the variable `linked` as its negation. The conditional `updateMany` on `status: 'NEEDS_REVIEW'` also makes a double click a no-op. |
| `accounting.service.ts:571,584` — "cash refunds subtracted twice, expected till understated" | **False.** `expectedCash()` is called with the raw aggregate `cashSales` (gross); the net `cashSales` in the returned object is a separate, documented display field. The arithmetic is `opening + gross − refunds − expenses`, i.e. refunds counted once. |
| `fiskaltrust-de/ft-url-guard.ts:26` — "BYODC bypasses URL validation (high)" | **Narrowed to accepted risk, not a defect.** The exemption is the documented deployment model (on-prem middleware on a LAN address, frequently http). The residual risk is real but is a policy decision: any `settings.manage` holder can point fiscal POSTs, including the CashBox `accesstoken` header, at an arbitrary host. Worth an owner decision (warn on non-RFC1918 targets, or require an explicit confirmation), not a silent fix. |
| `orders/orders.service.ts:1578` — "line edit vs. split race overcharges" | **Downgraded to low.** The window needs two staff sessions on one order within one transaction; the order edit path re-reads under its own transaction and the split takes a lock. Reported as latent, not as a money path. |
| `reports` "invoices report silently truncates at 5000" | **Kept as low, not medium.** The truncation is stated in the totals row; the defect is only that the export subtitle and filename still claim the full range, so the drop is easy to miss. |

---

## 3. Verification split

- **Verified by me in this run (V1–V16):** the cited lines were re-opened and the mechanism read to its end, including the controller-layer guard where one existed. This is static verification — no test was executed and no request was sent.
- **Collector only (C1–C25):** the mechanism is plausible and the citation is specific, but I did not re-open every line. Treat severity as provisional until someone does.
- **Not tested at all:** runtime behaviour under concurrency (no database was started), fiscal submission against fiskaltrust or AEAT (forbidden without explicit approval, see USER.md), DAST/HTTP probing of a running instance, dependency/SCA scanning, and the mobile/Capacitor layer.
- **Deliberately out of scope:** `mobile/`, `packages/types`, `windows/`, CI workflows, and deployment hardening (`docker-compose.yml`, `casaos/`).

## 4. Coverage

Backend: `modules/{orders,inventory,payment-gateways,dsfinv-k,fiskaltrust-de,verifactu,accounting,invoices,reports,mcp,ai,hr,tables,menu,customers,users,settings,attendance,bill-share,delivery,marketing,kds,display,operations,paging,dashboard,allergens,gift-cards,referrals,rider,ratings,waitlist,notifications,push,email,restaurants,imports,downloads,public,nfc,webhooks}`, plus `auth`, `common`, `roles`, `permissions`, `realtime`, `integrations`, `integration-hub`, `sync`, `backup`, `standalone`, `system`, `devices`.
Web: `apps/web/app` (all route groups), `apps/web/components`, `apps/web/lib`, `apps/web/hooks`, `proxy.ts`.

## 5. What held up

Worth recording, because a hunt that only lists defects misrepresents the codebase: the
payment adapters, the public/QR/NFC surface, the webhook net-guard, the order checkout and
refund serialisation, the inventory tenancy scoping, the CSP/upload handling and the web
XSS surface all came back clean under direct reading, and several gaps claimed by earlier
audits are genuinely fixed in code rather than in comments. No raw-SQL injection was found
anywhere; every `$queryRaw`/`$executeRaw` site is parameterised.
