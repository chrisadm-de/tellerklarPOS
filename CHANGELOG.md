# Changelog

## Fork changes

This repository is a modified fork of
[Nodedr OrderRestro](https://github.com/Raktim94/nodedr-restaurant-pos).
AGPL-3.0 §5(a) requires a modified version to carry prominent notices that
files were changed, with the date of each change. That is what this file is.

Upstream history is preserved unchanged in `git log`; the entries below are
the fork's own commits, from the fork point onwards.

Upstream does keep release notes, but only per version and only in
`docs/CHANGELOG-1.<minor>.<patch>.md` (1.27.0 through 1.47.8 at the fork
point). Those files describe the upstream *product*; they are not a record of
what this fork changed, so they are deliberately not repeated here. The two
records answer different questions: `docs/CHANGELOG-*` says what a 1.x version
of the product contains, this file says which files the fork modified and when.

### 2026-11-27

**Tax: German VAT end-to-end**

- `packages/types/src/tax.ts` — `EU_VAT` example rates corrected to the German
  reality (7 % reduced / 19 % standard, previously "10 % Germany"), and a
  `defaultRate` field added per regime so new menu items no longer default to
  the Indian 5 % GST rate.
- `apps/web/components/menu/add-item-dialog.tsx`,
  `apps/web/components/inventory/voucher-add-item-dialog.tsx` — the tax-rate
  default and placeholder follow the branch's tax regime.
- `apps/backend/src/modules/inventory/invoice-text.ts` — the supplier-invoice
  parser now recognises EU VAT IDs (German USt-IdNr. with check-digit
  validation), euro amounts in `1.234,56` format, and the `USt.` / `MwSt.` /
  `VAT` / `IVA` tax labels. Previously GSTIN / INR / CGST-SGST only.
- `apps/web/components/inventory/create-invoice-dialog.tsx`,
  `apps/web/hooks/use-inventory.ts` — the parsed invoice carries `vatId`,
  `vatIdValid` and a currency of `INR` or `EUR`.
- `apps/backend/src/ai/prompts/system-guide.prompt.ts`,
  `apps/web/components/marketing/features.tsx` — documentation wording covers
  VAT alongside GST.

**Fiscalisation: KassenSichV (Germany)**

- `apps/backend/src/modules/fiskaltrust-de/` — new module (service, controller,
  module, constants, 14 specs). Signs receipts through fiskaltrust.Middleware,
  either BYODC (`POST /json/v1/sign` on the LAN) or fiskaltrust Cloud
  (`POST /v2/sign`). German case values are taken from the published tables
  (v=0, `0x4445_…`), not copied from the Greek module (v=2, `0x4752_…`).
- `apps/backend/prisma/schema.prisma` — `FtReceipt` model plus
  `FtReceiptStatus` and `FtReceiptDocumentType` enums.
- `apps/backend/src/modules/orders/orders.service.ts` — the fiscal row is
  written inside the checkout transaction (sale) and inside the refund
  transaction (correction), so neither can commit without it.
- Gated on `country === 'DE'`, not on the environment flag alone: the existing
  Greek module fiscalises every branch once enabled, which would sign a German
  branch with Greek rules.

### 2026-11-28

**Missed database migration for `MyDataReceipt` (CI fix)**

- `apps/backend/prisma/migrations/20261126170000_mydata_receipt_base_table/` —
  the `MyDataReceipt` table was defined in `schema.prisma` but no migration
  ever created it. The later migration `20261126180000` ALTERs that table, so a
  database built from the migrations alone failed with
  `ERROR: relation "MyDataReceipt" does not exist` (SQLSTATE 42P01). This broke
  the CI job at the "Prisma client + migrations + seed" step. The missing base
  migration was reconstructed from the model as it stood before the ALTER and
  is written idempotently (`IF NOT EXISTS`), so a database previously built with
  `prisma db push` is unaffected.
  Verified: all 80 migrations replay cleanly against an empty Postgres 16, and
  all 128 schema models now have a table.

**Fork identity (AGPL-3.0 §13 and upstream trademark policy)**

- `apps/web/lib/fork.ts` — new central constant holding the fork's name, its
  source URL and its issue tracker.
- `apps/web/app/(dashboard)/settings/page.tsx` — the §13 source offer now
  points at this fork's repository. It previously pointed at upstream, which
  does not contain the modifications this build ships, so the offer was wrong.
- `apps/web/app/docs/api/page.tsx`, `apps/web/app/docs/compliance-india/page.tsx`,
  `apps/web/app/docs/accessibility/page.tsx` — repository links follow the fork.
- `apps/web/components/layout/logo.tsx`, `brand-footer.tsx`,
  `apps/web/components/layout/app-shell.tsx` — the fallback product name and the
  footer credit use the fork's own name instead of the upstream mark.
- `apps/web/public/logo.png`, `apps/web/public/brand-lockup.png` — replaced with
  a fork-owned mark, as the trademark policy requires ("give a fork its own name
  and its own logo").

### 2026-12-03

**Accounting: cash movements, period closings, fiskaltrust daily closing**

- New `CashMovement` model (`cash_movements`, migration
  `20261203190000_cash_movements`), with `accounting.calc.ts` extended for it,
  CRUD routes, a preview endpoint and the matching UI on the accounting page
  (`apps/web/app/(dashboard)/accounting/page.tsx`, `use-accounting.ts`,
  `packages/types/src/accounting.ts`). `445fde0` corrected the migration to the
  mapped table names, `e74b639` cast the Prisma `Decimal` to a number in the
  preview.
- `PeriodClosing` (month/year) per branch (migration
  `20261203220000_period_closings`): locking a period snapshots the P&L and cash
  figures, and the lock freezes cash movements, till-paid expenses and day
  closings inside the span.
- Report schedules gained a `YEARLY` frequency that sends the previous calendar
  year on 1 January (migration `20261203210000_report_frequency_yearly`).
- `accounting.service.ts` `closeDay()` now queues a fiskaltrust daily-closing
  receipt (`0x4445…0007`) in the pending queue; the existing five-minute worker
  signs it, so there is no extra cron job and no synchronous POST in the closing
  path. DE-gated and idempotent. The surrounding receipt hardening followed on
  2026-12-06: the daily closing got its own `FtReceiptDocumentType` instead of
  riding on SALE (`f541267`), idempotency was moved into the database
  (`3ad4b18`) against the actual `FtReceipt` table name (`119c93d`), and
  SIGNING-stranded receipts gained an operator requeue (`3ad4b18`).
- `83705c6`, `5a98b5e` — schema repairs after merging the ported work: restored
  closing braces, and physical index/foreign-key names canonicalised to the
  `@@map` names (cash movements, period closings, FtReceipt, outgoing invoices).

### 2026-12-04

**ZVT card-terminal protocol documentation**

- `docs/zvt/PA00P015_13.13_final.pdf`, `docs/zvt/PA00P016_04_en.pdf` — the
  official ZVT protocol specifications added as reference material. Third-party
  documents: no branding, content unchanged.
- `docs/zvt/README.md` — integration note recording the command codes verified
  against `PA00P015_13.13`, so a ZVT implementation can be written against
  checked values instead of guesswork.

### 2026-12-05

**Product renamed, images and install paths moved to this fork**

- Product name is now **TellerKlar** in every user-visible string: the UI
dictionaries, the five staff catalogs, web and backend copy, the mobile app's
`appName`/display strings/store listings, the `.deb` title and description, the
systemd unit `Description`, and the CasaOS `x-casaos` metadata. The upstream mark
had to go: the trademark policy requires a fork to carry its own name.

  Deliberately **not** renamed, because each is an external contract:
  `OrderRestroNative` (the mobile app's JS bridge global), the
  `X-OrderRestro-Event` / `-Delivery` / `-Signature` webhook headers, the
  `com.nodedr.orderrestro` app id and Java package paths, and the Debian package
  name, systemd unit name, `/etc/nodedr-orderrestro/` paths and compose project
  name — renaming those would install a second product beside an existing one
  instead of upgrading it. AGPL attribution (`based on Nodedr OrderRestro`,
  `Licence: same as TellerKlar`) is unchanged.

- `apps/web/lib/fork.ts` — `sourceUrl`/`sourceLabel`/`issuesUrl` pointed at the
  repository's pre-rename name, which 404s. The §13 source offer in Settings was
  therefore broken. Both the repo and its `/issues` now answer 200.

- **Images and updates now come from this fork, not upstream.**
  `docker-compose.yml`, `casaos/docker-compose.yml`, `packaging/deb/docker-compose.yml`,
  `mobile/demo/docker-compose.yml`, `scripts/demo/up.sh`, `mobile/demo/up.sh` use
  `ghcr.io/chrisadm-de/tellerklar-restaurant-pos-*`.
  `apps/backend/src/system/update.service.ts` checks this fork's repo and images,
  so the in-app updater can no longer pull an upstream release over this fork.

- `packaging/deb/install-linux.sh`, `scripts/quickstart.sh`, `scripts/quickstart.ps1`
  cloned/downloaded from the upstream repository; they now use this fork. CasaOS
  pinned `:1.47.8`, a tag that does not exist in this fork's GHCR namespace and
  would fail the pull — it now uses `:edge`, the only tag published today.

- `README.md` rewritten for this fork: install table, one-line/one-click/manual
  install, support section and commercial-licence section no longer point at the
  upstream sales site or the Play/Microsoft Store listings. The inherited release
  notes are labelled as upstream's. `docs/assets/hero-animated.svg` and
  `install-animated.svg` carry the new name.

- `mobile/capacitor.config.json` — `appName` only.

**B2B invoices and XRechnung** (three stages, `0ad0b1d`, `36792e8`, `6de3b92`)

- Stage 1 — data model and fiscal receipt: customer billing fields (company,
  street/city/zip/country, USt-IdNr., invoice e-mail), `OutgoingInvoice` +
  `OutgoingInvoiceLine` with an audit-stable buyer snapshot and per-branch
  sequential numbering (`BRANCH-YYYY-####`), and `FtReceipt.invoiceId` linking
  the document receipt (migration `20261205090000_outgoing_invoices`).
  `recordInvoice()` writes the PENDING row inside the issuing transaction with
  `RECEIPT_CASE_INVOICE_B2B` (`0x4445…000C`), charge items mirroring the invoice
  lines and a single SEPA pay item so Σ charge === Σ pay holds; the existing
  five-minute retry worker signs it. DE-gated. Endpoints under the new
  `invoices.manage` permission (granted to MANAGER/ACCOUNTANT by default).
- Stage 2 — XRechnung 3.0.2: `cii-writer.ts` emits UN/CEFACT CII (D16B) with
  buyer snapshot, `BilledQuantity` (BT-129/130, unit HUR), VAT `CategoryCode`
  (BT-151), per-rate breakdown (BT-116..122), totals (BT-106..115), SEPA
  payment instructions (BG-16, UNTTDID 58), seller contact (BG-6), buyer
  reference (BT-10) and business process (BT-23), every element ordered per the
  D16B XSD sequences. `assertExportable()` refuses the export with actionable
  messages when XRechnung-mandatory master data is missing (BT-10/BR-DE-15,
  BT-43/R010, BT-34/R020) instead of emitting a rejected document. Branch gains
  structured seller fields (migration `20261205103000_branch_invoice_fields`);
  `GET /v1/invoices/:id/xrechnung` returns the CII document, and CI validates a
  sample through KoSIT (`scripts/dev/validate-xrechnung-sample.mjs`).
- Stage 3 — delivery and UI: `sendByEmail()` sends a German invoice e-mail via
  the existing `EmailService` with `{invoiceNumber}_xrechnung.xml` attached,
  audited as `invoice.emailed`; the accounting page gains an invoices tab
  (issue form, list with status, mark paid, XRechnung download, e-mail dialog
  pre-filled from the buyer's billing address).

**German locale**

- `apps/web/lib/i18n/dictionaries/de.json` (424 keys), `locales.ts`,
  `context.tsx` — German registered as a UI language.
- `apps/web/lib/i18n/staff/de.json` — the German staff catalog, 3,857 keys, and
  four shared keys added to the other four catalogs. Followed by `d1d1f6d`,
  which removed the remaining hardcoded settings/accounting literals (27
  catalog keys across all five staff catalogs; the AGPL licence text now goes
  through `t()`).

Verified: 850 backend unit tests, 142 web tests, 21 mobile tests, `tsc --noEmit`
in both apps, ESLint clean in both, and the full CI run on GitHub
(typecheck, lint, unit, build, backend e2e against real Postgres 16, XRechnung
KoSIT validation, mobile offline layer).

### 2026-12-06

**Greek myDATA module removed**

- `apps/backend/src/modules/mydata/` deleted (service, controller, module,
  spec, ESC/POS patch note, schema fragment, README). The fork targets Germany;
  the module only ran behind `MYDATA_ENABLED`, which no deploy file — root
  compose, CasaOS, deb compose, `.env.example`, deb env — ever set.
- `orders.service.ts` no longer calls it at checkout or on refund;
  `MyDataModule` removed from `app.module.ts` and `orders.module.ts`.
- `MyDataReceipt` and both enums (`MyDataReceiptStatus`, `MyDataDocumentType`)
  removed from `schema.prisma`. Their two migrations were withdrawn and
  `20261206230000_drop_mydata_receipt` drops the table and types with
  `IF EXISTS`, so a database built from the current chain is unaffected while
  one that still had the table gets cleaned up.
- **Data was discarded deliberately** (owner's decision, variant B): any sandbox
  MARKs in `MyDataReceipt` are gone. `prisma migrate deploy` still works on a
  database that already recorded the withdrawn migrations; only `migrate
  dev`/`status` will report them as missing locally.
- Docs: `docs/DSGVO-TOMS.md` no longer lists `MyDataReceipt` as a fiscal record
  or myDATA as a branch guard; the fiskaltrust-de comments that described the
  German module as "mirroring myDATA" now stand on their own.

**Accounting and fiscal fixes**

- Journal export: a petty-cash voucher debits the box before approval, so a
  PENDING voucher with a ledger row is now booked; a PENDING till expense (cash
  not yet out) still is not.
- GST report: an itemised return now reverses only the returned item's rate
  bucket instead of one order-wide ratio that cut unrelated rates.
- B2B invoice receipts absorb line-rounding drift on the largest line so the
  charge-item sum matches the receivable.
- Petty-cash amount fields accept a comma decimal separator.

**Deploy and CI**

- `UPDATER_TOKEN` is required (fail-closed) in the root compose and CasaOS, and
  the deb package ships the updater service it was missing.
- `docker-publish.yml` refuses to repoint `:edge` from a non-master dispatch;
  CasaOS `x-casaos.version` was 1.39.2 against 1.47.8 release notes.
- The Cashfree webhook test read the clock twice, so it flaked when the
  millisecond ticked between signature and header; now one clock read.
- B2B invoices tab translated in all five staff languages (21 new keys each).

Verified: backend 863 unit tests, `tsc --noEmit` and ESLint clean across
`apps/backend/src`; web typecheck and ESLint clean; staff-catalog parity guard
passes; full migration chain applied against a throwaway Postgres 16 with no
schema drift; CI green on `5fffe98`.

**Images renamed to `tellerklar-{backend,web,updater}`**

- The published GHCR image names still carried the upstream mark even after the
  rebrand. Renamed in one commit (`a7c8726`): the `docker-publish.yml` matrix,
  every compose `image:` reference (root, CasaOS, deb, mobile demo),
  `scripts/demo/up.sh`, `mobile/demo/up.sh`, the updater's anonymous
  tag-existence check (`update.service.ts`), the `updater/server.js` doc comment
  and the CasaOS README (which still directed installers to `raktim94` images).
- Internal compose `container_name`/`hostname` aliases and the `nodedr-orderrestro`
  Debian package naming are untouched: they are install-system contracts, not
  registry names, and stay consistent among themselves.
- Proven by Run `47624984702`: all six builds and all three multi-arch merges
  succeeded, and `ghcr.io/chrisadm-de/tellerklar-{backend,web,updater}` serve
  `:edge` and `:sha-a7c8726` for `amd64` and `arm64` (verified by anonymous
  pull). The transitional `tellerklar-restaurant-pos-*` packages from the
  pre-rename phase remain pullable.

### 2026-12-10

**Payments: Stripe for the German market**

- `apps/backend/src/payment-gateways/` — the hosted Stripe row was only seeded
  for US/GB/ES, so a German restaurant saw Stripe Terminal but no hosted
  Stripe. DE, AT and CH added, each with the availability source recorded on
  the row, and catalog specs so a market cannot be lost or claimed silently.
- `stripe-terminal.adapter.ts` — `allowed_payment_method_types` is now sent
  with Terminal intents.
- `stripe-terminal.adapter.ts`, `gateway-payments.service.ts`,
  `apps/web/components/pos/online-payment.tsx` — optional
  `simulateCardPresentment` for test-mode Terminal payments, exposed as
  `POST /gateway-payments/:id/simulate-card`. A server-driven integration gets
  no automatic presentment, so every test payment previously sat at
  `requires_payment_method` and expired. LIVE is refused before any provider
  call, in adapter and service, so a UI bug cannot reach a test helper with a
  real bill.
- `apps/web/components/pos/checkout-panel.tsx` — online payment is offered only
  for the CARD method.

**Kiosk**

- `apps/web/app/kiosk/[token]/` — the kiosk was pinned to Spanish
  (`fixedLocale="es"`), so a German-market guest saw Spanish first. Pinned to
  `DEFAULT_LOCALE`, page/layout metadata and the per-token PWA manifest moved
  from `Autopedido`/`lang="es"` to `Order here`/`lang="en"`; the language bar
  stays. E2E (`kiosk_flow.py`, `csp-nonce.mjs`) asserts the English copy and
  walks EN → ES → EN.
- `apps/web/components/kiosk/kiosk-header.tsx` — German added to the kiosk
  language allow-list (the catalog already carried all 71 keys), and the
  language group wraps instead of overflowing a narrow header.

**Brand assets**

- `logo.png` → `tellerklar-logo.png`, `brand-lockup.png` →
  `tellerklar-brand-lockup.png` in `apps/web/public` and the mobile assets, all
  references updated (Logo component, `next.config.ts` localPatterns,
  README/MSIX, mobile `index.html`/`pos.js`). Android `ic_launcher`/splash and
  MSIX asset filenames stay as the frameworks mandate; the ZVT hardware PDFs in
  `docs/zvt/` are third-party and untouched.
- `apps/web/app/{icon,apple-icon,favicon}.png`, `apps/web/public/icons/`,
  `mobile/android/app/src/main/res/` (6 icon densities, 22 splash screens),
  `windows/msix/Assets/` — the real TellerKlar mark installed across every slot,
  derived sizes rebuilt; `icon-512-maskable` is a true 512×512 within the 78 %
  safe zone (it was 419×419 while the manifest declared 512×512). Source
  masters kept in `logo_de/`.

**Tax**

- `packages/types/src/tax.ts`, `menu.service.ts`,
  `apps/web/components/menu/{add,edit}-item-dialog.tsx` — German VAT rate helper
  so the item dialogs offer 7 %/19 % and the service validates against it;
  staff i18n keys for the VAT rate errors in all five catalogs.

**Dependencies**

- `pnpm-workspace.yaml` — `unzipper` overridden to `^0.12.4` (GHSA-2756-j7rr-9464,
  Zip Slip via `exceljs@4.4.0`), `minimatch` lifted to `^11.0.10`
  (GHSA-3924-r96c-gp9w); `pnpm audit --prod --audit-level moderate` exits 0.

### 2026-12-11

**Fiscalisation: fiskaltrust settings tab**

- `apps/web/app/(dashboard)/settings/`, `apps/backend/src/modules/fiskaltrust-de/`,
  `apps/backend/prisma/migrations/20261211110000_fiskaltrust_de_settings/`,
  `docs/fiskaltrust-de.md` — fiskaltrust (KassenSichV) configurable from the UI:
  CashBox ID, access token, BYODC vs cloud mode, outlet/terminal ids. `.env.example`
  and `docker-compose.yml` carry the new variables.
- `payment-gateways.service.ts`, `settings/payment-gateways/page.tsx` — a saved
  gateway connection is shown only under the country it belongs to; the catalog
  is a hard country filter, so it disappeared from every other country's view.

**POS: split bill and print-bill copy**

- `apps/web/lib/bill.ts` — `splitShares` splits in whole cents (36.37 by two is
  18.18 + 18.19, not 2 × 18.18), `nextGuestShare` follows the guests already
  paid so the last prefill is the exact remainder.
- `apps/web/components/pos/checkout-panel.tsx` — the guest share is prefilled
  into the amount field; the hint points at the prefill button instead of
  describing it; the print-bill hint says the order stays open (NOT CLOSED) in
  all five staff languages; the print-bill buttons wrap so German labels fit on
  two lines.
- `apps/web/components/pos/online-payment.tsx` — a gateway link charges the full
  balance, and the warning now says so instead of leaving it implicit.

**Repository rename**

- The GitHub repository moved from `tellerklar-restaurant-pos-de` to
  `tellerklarPOS`. Redirects break as soon as another repo claims the old slug,
  so every self-reference was repointed in one commit (`58fef1e`):
  `apps/web/lib/fork.ts` (§13 source offer), `update.service.ts` `GITHUB_REPO`,
  `package.json`, `packaging/deb/{install-linux.sh,product.conf,tellerklar.service}`,
  `casaos/docker-compose.yml`, README, TUTORIAL, CONTRIBUTING, the staff-access
  tutorial, the install SVG and `scripts/quickstart.{sh,ps1}`.

### 2026-12-12

**Fiscal: card tender and terminal data on the receipt**

- `fiskaltrust-de.constants.ts`, `orders/settlement.ts`, `payment-gateways/`,
  migration `20261212130000_card_funding` — gateway-settled payments were booked
  as OTHER (case `0x…09`, other bank transfer) although the money came from a
  card. They now book CARD with the funding Stripe reports through
  `latest_charge.payment_method_details`: `credit` books `0x…05` Kreditkarte,
  everything else stays `0x…04` EC-/Debitkarte — girocard is the dominant German
  card, so unknown funding must default to debit, never to credit. Refunds book
  CARD with the original payment's funding.
- `fiskaltrust-de.service.ts`, `orders/{escpos-receipt,receipt.html}.ts`,
  `payment-gateways/card-terminal-lines.ts`, migration
  `20261212150000_card_terminal_lines` — the block a card terminal prints on its
  own slip (network, masked PAN last four, authorisation code, reading terminal,
  charging moment) travels to `cbPayItemLines` and is printed indented under the
  payment. PAN is masked to the last four, never stored in full.
- Printed receipts name payments in German (BAR/KARTE/KREDITKARTE/UEBERWEISUNG)
  instead of the raw enum, with the same funding distinction.

**Payments: split-pay links**

- `gateway-payments.service.ts`, `gateway-payments.controller.ts`,
  `checkout-panel.tsx` — a gateway link can charge an entered part of the
  balance, capped server-side at the remaining balance, so a split bill can be
  paid in shares through the terminal and a link can never charge more than the
  bill still owes.

**CI**

- All six workflows and `setup-workspace/action.yml` moved off the deprecated
  Node 20 action runtime.

### 2026-12-13

**Security (OWASP pass, branch `fix/owasp-k1-k2-gift-card-tender`, merged as
`ed35705`)**

- `gift-cards`, `orders/settlement.ts` — **K1**: a client-declared `GIFT_CARD`
  tender settled a bill with no money and no card balance moved (the lines only
  had to sum to the balance). `settlePayments` now refuses a client-declared
  `GIFT_CARD` line outright; the server still records one, but only after its own
  `debit()`. **K2**: gift-card issuance was unbounded and unattributed; the
  schema caps at `GIFT_CARD_MAX_VALUE` (10,000), the service re-checks past the
  pipe, and `issue()` writes an attributable `gift_card.issued` audit row. Both
  red-proofed at unit and HTTP level against a real Postgres; the old code
  answered 201 for a 100.00 GIFT_CARD line.
- `inventory` — **H1**: `PATCH /inventory/{ingredients,suppliers}/:id` were the
  only mutating routes without a `ZodValidationPipe` and the service spread the
  raw body into `prisma.update()`, so `inventory.manage` could write
  `currentStock`/`costPerUnit` directly or move a row to another branch. Update
  schemas plus an explicit field allowlist. **H2**: stored production entries
  returned every costing column to `production.record` holders (KITCHEN_STAFF,
  CHEF); `production-cost-visibility.ts` nulls them unless the caller holds
  `production.report`, and the web hides the batch-cost row and report tab.
- `sync/sync-url.ts` — SSRF/exfiltration guard on the sync server address: the
  client sent `SYNC_API_KEY` and ledger data to a URL that was only shape-checked.
  `assertSyncUrl` gates the settings endpoints and re-validates the stored URL on
  every call; `SYNC_ALLOWED_HOSTS` pins an exact host, exact
  `scheme://host:port` entries are the explicit on-prem override.
- `sync.service.ts`, `ft-url-guard.ts`, migration
  `20261213230000_sync_credential_tables` — **H4**: `sync_is_synced_table` was a
  table blacklist, so users (password, PIN and TOTP hashes, recovery hashes),
  API-key token hashes and device tokens replicated to any peer holding the
  shared key. User and role rows still sync so a new device adopts its accounts,
  but credential *columns* are stripped on capture and again on pull, and pure
  credential tables leave sync entirely; adopted accounts arrive with an
  unusable hash and need a password set locally. **H4b**: encoded literals
  (`https://2130706433`, `[::ffff:127.0.0.1]`) and DNS names resolving to
  internal addresses are resolved and refused; resolver errors cannot escape the
  guard (`5dec7d8`). **H3**: the fiskaltrust cloud base URL was a SSRF vector
  carrying a live CashBox token — `ft-url-guard` rejects non-https and
  private/loopback/link-local addresses.
- `docker-compose.yml` — `POSTGRES_PASSWORD` required via `${VAR:?}` instead of
  the `nodedr_dev_pw` default. `system/update` audit row on `apply` (the
  highest-blast-radius mutation). `integration-hub/secret-box` no longer returns
  literal ciphertext when a sealed value cannot be decrypted; it throws and asks
  for re-entry. Refund amounts bounded to the ledger's `Decimal(12,2)`.
- `invoices.service.ts` — an invoice could be issued against another tenant's
  customer by bare id and snapshot its B2B billing data; guarded with
  `findFirst({ id, branchId })`. `settlement.ts` — `changeDue` ignored cash lines
  absorbed by the excess pass (40 returned instead of 90); it now sums all cash
  lines.
- `apps/web/lib/format.ts` — 0- and 3-decimal currencies (JPY/KRW, BHD/JOD/KWD/
  OMR/TND) formatted at their real digits instead of truncating KWD 1.234 to
  1.23; the QR table page clears its stored grant on `TABLE_SESSION_LOCKED`.
  The guest ticket keeps recorded decimals in 0-decimal currencies.

### 2026-12-15

**BSI hardening**

- `orders` — a client-typed `customPrice` is a discount-level privilege:
  `buildLine` rejects it unless the controller set `allowCustomLinePrices`, which
  it does only for `discounts.apply`, so kiosk, QR menu, integrations, aggregator
  and MCP lose the staff-typed-price path entirely. `f471dcf` then records it:
  one audit row per line deviating from `listUnitPrice`, with both figures and
  the difference, best-effort so a failed audit write never turns a booked sale
  into a 500.
- Owner decision 2026-12-15 (variant A, surcharges allowed): a typed line price
  *below* the menu price of the same portion is a manual discount and answers to
  the existing `maxManualDiscountPercent` cap and `requireDiscountReason` rule; a
  price *above* it is an upcharge and stays free. Recorded consequence: the cap is
  per line, so several lines just under it can exceed it on the bill.
- `roles` — seeded role names (OWNER, ADMINISTRATOR, …) are reserved at creation;
  the privilege ceiling and last-owner checks key on the literal name.
- `sync` — a push was applied by table + primary key alone, so any enrolled
  device holding `SYNC_API_KEY` could touch every restaurant on the server.
  `sync_tenant_of()` resolves the owner through the real foreign keys and
  `assertTenant()` runs inside the change's SAVEPOINT, so a foreign row lands in
  `conflicts` and the rest of the batch still applies; no tenant path fails
  closed. Migration `20261215120000_sync_tenant_binding`.
- `auth` — password login had no per-account brake (the limiter existed but was
  only instantiated for PIN), so the only limit was 5/min/IP. `passwordAttempts`
  now allows 10 failures per 15 min, keyed by identifier, so an unknown address is
  braked like a known one and 429-vs-401 reveals nothing. The session cookie's
  `Secure` flag follows the request's real scheme (`cookie-secure.ts`, with
  `TRUST_PROXY` for a proxy-asserted `X-Forwarded-Proto`); `COOKIE_SECURE` still
  overrides both ways. README and SECURITY.md updated.
- `public` — a guest order retry answered with whatever order the client-supplied
  idempotency key pointed at inside the branch, i.e. another table's items,
  totals, customer and payments, unauthenticated. It now refuses with 409 unless
  `order.tableId` is the caller's own table. A missing `INTEGRATION_SECRET_KEY`
  (gateway credentials sealed with a key derived from `JWT_SECRET`) now warns on
  boot instead of staying silent; the fallback itself is kept so existing installs
  still boot.
- `invoices` — invoice numbers serialised with
  `pg_advisory_xact_lock(hashtext('invoice|<branch>'))` plus a single retry on the
  unique index; the highest number is computed numerically, and the
  self-perpetuating `0001a` fallback is gone. `accounting` — vouchers and expenses
  are cancelled, not deleted: `DELETE /expenses/:id` and `/movements/:id` are gone,
  `POST …/reverse` takes a mandatory reason, and the row keeps amount, category,
  payer, reason and actor (migration `20261215140000_accounting_reversals`).
- `inventory/export.csv` pages the whole range instead of silently capping at 500
  rows; the backend and web images run as the unprivileged `node` user; the
  updater's Docker socket is read-only; CSP gained an opt-in `CSP_ENFORCE=1` mode
  documented in `docs/WEB-CSP.md`.
- `docs/BSI-HARDENING-2026-12.md` — the review record itself, with the
  verification split and the accepted consequences of the price cap.

### 2026-12-17

**QMS: ISO 9001 document control**

- `docs/register/qms-dokumente.csv`, `scripts/dev/docctl.mjs` — 18 governed
  documents, each with one HTML comment under its heading (id, version, owner,
  review date), so the rendered pages are unchanged. `docctl check` verifies the
  headers; the scope is deliberate — the other 94 Markdown files stay technical
  documentation and are not claimed as QMS records.
- `docs/QMS-RISIKO-UND-AENDERUNGSMANAGEMENT.md`, `docs/register/qms-risiken.csv` —
  one register with a type column (6.1, 6.3), 11 entries, 5×5 scoring, thresholds
  at 15 (act before the next release) and 8 (measure with a date). Each entry
  cites a file, a line or a measured number. The BSI record stays the detail
  source for security findings and is referenced, not duplicated.
- `docs/QMS-KOMPETENZ-UND-LIEFERANTEN.md`,
  `docs/register/qms-{kompetenzen,lieferanten}.csv`,
  `docs/DEVELOPER-ONBOARDING.md` — competence (10 entries) and supplier (16, in
  three classes) registers for 7.2 and 8.4; two competence entries are
  deliberately not evidenced (no internal audit yet, no onboarding path).
- `.github/workflows/ci.yml` — a `docs` job runs `docctl check` on every change
  with no `code` filter, and `gate` requires it. The backend unit run writes a
  Jest JSON report, `docctl` turns it into `docs-generated/METRICS.md` kept as the
  `qms-metrics` artifact for 90 days, so test counts cited in documents come from
  the pipeline instead of being typed.
- `docctl licenses` — the licence check is a rule now, not `pnpm licenses list`
  output nobody read: an allowlist of 11 permissive licences, dual-licensed
  packages resolved through their permissive side, and nine exceptions that each
  carry a reason. An unknown licence fails the build. `pause@0.0.1` is on that
  list on purpose, visible in every run and tied to risk R-12 with a decision
  date of 2027-03-17. A CycloneDX SBOM (production tree only) is built from the
  lockfile and kept for 90 days.

**Dependencies**

- `semver` scoped to 6.3.2 and 7.8.6 for GHSA-rfgr-cjwv-66j6 (ReDoS), which
  turned master red on 2026-12-17 because the audit is a CI gate; scoped by range
  so `node-exports-info` is not dragged onto a major. First entry in the new
  release record: `docs/releases/2026-12-17-semver-override.md`.

**Docs**

- All product screenshots retaken against a de-DE/EUR demo instance at the
  original geometries (README gallery in light and dark, the whole manual series
  with dialogs populated), plus the India UPI walkthrough retaken in German on an
  INR demo stack. Rupee references in the customer-display screenshot follow.

### 2026-12-18

**Manuals**

- `docs/new-brand/tellerklar-manual.{de,en}.html`,
  `docs/new-brand/staff-access-tutorial.{de,en}.html` and their PDFs — rebuilt
  manuals in English and German, rendered with headless Chromium (A4,
  print backgrounds) against the German/EUR screenshot set. The English versions
  had carried rupee-era copy (50 INR tip, loyalty per INR, GSTIN invoice
  reader); they now say EUR, 1 point per 100 EUR net spend, and European
  formats/VAT IDs. The screenshot directory is resolved through a symlink that is
  intentionally not committed.

### 2026-12-19

**Docs and examples**

- English manual and staff-access screenshots retaken fully in English with EUR
  prices; `docs/examples/menu-items.csv` refreshed to the 8-row German example.
- `imports/templates.ts` — `MENU_EXAMPLE` regenerated through the same `toCsv()`
  rules as the CSV, which a spec pins byte-for-byte; row count 7 → 8. The static
  CI job had failed on that pin, not on an import defect.
- `apps/backend/test/imports.e2e-spec.ts` expects the 8 rows;
  `accounting/page.tsx` loses an unused toast import.

### 2026-12-20

**Compliance documentation**

- `COMPLIANCE-EU.md` replaces `COMPLIANCE-INDIA.md` (India law is out of scope
  for this fork): DSGVO roles, TOMs and data-subject rights, KassenSichV
  fiscalisation, GoBD retention and EU market notes, grounded in
  `docs/DSGVO-TOMS.md`, `docs/fiskaltrust-de.md` and `docs/verifactu.md`. The
  `/docs/compliance-india` page became `/docs/compliance-eu` with rewritten
  content; footer, security section, docs index, README, the downloads comment
  and the Prisma comment were rewired.

**Install and support links**

- Every customer-facing install one-liner, quickstart clone URL, issue link and
  download channel now names `chrisadm-de/tellerklarPOS`:
  `apps/backend/src/modules/downloads/downloads.service.ts`,
  `casaos/docker-compose.yml`, `casaos/README.md`,
  `.github/workflows/{deb-live-check,install-smoke}.yml`, ACCESSIBILITY.md,
  CONTRIBUTING.md, TUTORIAL.md, `llms.txt`, `windows/msix/STORE-LISTING.md` and
  the staff-access tutorials. The stale `docs/new-brand/screenshots-en.tmp`
  symlink from the 1.53 screenshot retakes was removed.

### 2026-12-22

**Leftover upstream links in the EU compliance docs**

- `COMPLIANCE-EU.md` — the "Questions" section still sent readers to the
  upstream issue tracker (`Raktim94/nodedr-restaurant-pos/issues`); it now
  points at this fork's tracker, matching the rest of the repoint work
  (`232e011`, `ce37b59`). That URL was left behind when the doc replaced
  `COMPLIANCE-INDIA.md` in `ce37b59`.
- `apps/web/components/marketing/marketing-footer.tsx` — a rename artifact in
  the footer prose read "A community fork of Nodedr **TellerKlar**": the link
  text was swept to the fork name while the `href` stayed on upstream, so the
  sentence linked "TellerKlar" to the upstream repository. The link text is restored to
  "Nodedr OrderRestro" (upstream attribution, which is what that anchor means).
  `tsc --noEmit` clean.

Still pointing at upstream by design: `LICENSE`, `NOTICE`, `COPYRIGHT`,
`COMMERCIAL-LICENSE.md`, `TRADEMARK_POLICY.md`; the provenance note in
`docs/QMS-KOMPETENZ-UND-LIEFERANTEN.md` and the matching `S-13` supplier row;
`apps/web/lib/fork.ts` `upstreamUrl` (attribution, not a source offer); and the
`#209` reference in `docs/ALLERGEN-DECLARATIONS-PLAN.md`, which is upstream's
issue number that happens to still resolve.

**DSFinV-K export (audit data export)**

- New module `apps/backend/src/modules/dsfinv-k/`: `GET /api/v1/dsfinv-k/export?branchId=&from=&to=`
  returns the ZIP the Betriebsprüfung asks for — the twenty CSV tables of the format plus
  `index.xml` and the GDPdU DTD, taxonomy **2.4**. Requires `accounting.manage` and
  `data.export`; every call writes a `dsfinv_k.exported` audit entry (actor, register,
  period, closing count) *before* streaming, so an interrupted export is still logged.
  Nothing is persisted server-side.
- The format's rules are applied, not approximated: decimal comma with dot grouping,
  UTF-8/semicolon/CRLF, all twenty files with headers even when empty, per-closing
  aggregation, USt-Schlüssel from Anlage 2 (2024-12-05), a discount as its own
  `GV_TYP = Rabatt` case, a tip as `TrinkgeldAN` and never as a payment row, and a
  receipt whose signing was given up as `AVBelegabbruch` with the reason in `BON_NOTIZ`
  instead of a silent gap.
- New `CashRegister` model (`cash_registers`) plus CRUD at `/v1/dsfinv-k/registers`:
  `Z_KASSE_ID` is the serial the register is registered under at the TSE and keys every
  row of the export. The serial is immutable after creation and a register with fiscal
  receipts cannot be deleted, so the audit trail keeps its attribution. `FtReceipt`
  gains `cashRegisterId` (snapshotted at signing, `ON DELETE SET NULL`) and
  `abortReason`; the fiskaltrust module now stamps the branch's default register on
  sales, refunds, daily closings and B2B invoices, and clears the abort reason when a
  FAILED receipt is requeued.
- `branches.taxNumber`: `cashpointclosing.csv` carries STNR and USTID as two separate
  mandatory fields and only the USt-IdNr. existed before.
- One additive migration (`20261222120000_dsfinv_k_export`), proven with
  `prisma migrate deploy` + an empty `migrate diff` against a throwaway Postgres.
- `docs/dsfinv-k.md` documents the endpoint, the prerequisites (register, Steuernummer,
  a closed business day), what each file contains and what stays open —
  notably that the TSE export (`.tar`) still comes from the TSE provider via the
  fiskaltrust portal, not from this software. `COMPLIANCE-EU.md`, `docs/DSGVO-TOMS.md` § 6,
  `docs/fiskaltrust-de.md` and the `/docs/compliance-eu` page no longer call the export
  "not yet implemented".
- Tests: 29 new specs on the pure core (formatting, VAT keys, splits, business cases,
  abandoned receipts, chunked rendering byte-identical to the collected export,
  header/column alignment across all twenty files); backend suite 1020 passed.

**This record itself, and the hero graphic**

- `CHANGELOG.md` (`412eff3`) — 58 fork commits from 2026-12-10 to 2026-12-20 had
  no dated notice at all, which is what AGPL-3.0 §5(a) asks for. Added as
  nine dated entries. Two structural fixes in the same commit: the
  "Images renamed to `tellerklar-*`" block had no date heading and sat under
  `## Unchanged from upstream`, so it moved into the 2026-12-06 entry; and the
  header claimed upstream keeps no changelog, which is wrong — upstream has
  `docs/CHANGELOG-1.*.md`, and the note now explains why those 32 files stay
  separate instead of being folded in.
- `docs/assets/hero-animated.svg` (`99639fe`) — the hero still showed an Indian
  bill (Rs 520.00, GST 5 %) while the rest of the fork is German/EUR. Now EUR
  with 7 % MwSt., total EUR 66.34.
- `.gitignore` (`99639fe`) — `audit9001/` ignored. The ISO 9001 readiness audit
  (report, gap analysis, audit plan, CAPA plan, document register) names open
  findings with file and line references, and this repository is public. The
  files stay on disk, untracked; the same commit had briefly staged them and was
  rewritten before it was pushed.
- `docs/new-brand/screenshots` (`99639fe`) — the local render-time symlink to
  `docs/screenshots` is committed so the manuals rebuild reproducibly; its
  target is tracked.

**Self-update: signed digests instead of a movable tag (M-23)**

Closes finding **A-09** from the ISO 9001 readiness audit (8.5.2) and the
`system/update.service.ts:87` row in `docs/BSI-HARDENING-2026-12.md`: the updater
pulled `repo:1.54.0`, so the registry decided what that installed.

- `updater/server.js` — the sidecar fetches `digests.json` and `digests.json.sig`
  from the release, verifies the signature against a public key baked into the
  image (`node:crypto`; no dependency added to a container that holds the Docker
  socket), refuses a payload whose `version` is not the requested one (a valid
  signature over an old list would otherwise replay), validates every value as
  `sha256:` + 64 hex, and pulls `repo@sha256:<index digest>` instead of a tag.
- The index digest is what gets pinned, not a platform manifest digest, or only
  one architecture would be installed. Both were proven against the live
  registry before the code was written: a pull through the engine API with
  `fromImage=repo@sha256:…` returns that same digest.
- `updater/splitImage`, `isPinned`, `imageRef` — a container created by this
  updater runs as `repo@sha256:…`. Without handling that form the next update
  would read `sha256` as its tag, and rollback and cleanup would build
  `repo:sha256:…`, an image that never existed.
- The downgrade guard compared `from`, which is a digest after the first update
  and therefore never "older" — the guard was silently dead exactly where it
  matters. It now compares `APP_VERSION`, which the images bake in
  (`versionOf()`).
- Releases before `UPDATE_SIGNED_FROM` (default `1.55.0`) keep the tag pull with
  a warning: refusing them would strand every install that predates the first
  signed release, because the update *to* that release is the one refused.
- `updater/update-signing.pub` — the trust root, baked into the image on
  purpose. A key read from a mounted file or fetched over the network would be
  as movable as the tag it protects; rotating it means a new image.
- `updater/signature.test.mjs`, `updater/testdata/` — 25 tests without network,
  Docker or a release: valid signature, tampered list, tampered signature, a
  foreign key, an empty signature, signed-but-malformed payloads, digest format,
  the signature-required boundary, digest pins, and the downgrade comparison.
  The fixture is signed with the key whose public half is committed; a test that
  silently stops proving the check would be worse than no test.
- `.github/workflows/docker-publish.yml` — new `sign` job: collects the index
  digests, signs `digests.json` with cosign **v2** (v3 forces the bundle format
  and rejects `--output-signature`, and a detached `.sig` is what the sidecar
  verifies), verifies the signature against `updater/update-signing.pub` before
  uploading, and attaches both files to the release. Fails closed when
  `UPDATE_SIGNING_KEY` is unset.
- `docs/update-signing.md` — how it works, the one-time setup (keypair, two
  secrets), how to verify by hand, and the limits.

What this does **not** close: whoever can write to this repository can change
the workflow and sign with the same key. The anchor is the repository, not the
registry — the gain is that an attack now needs full repo write access instead
of registry access alone. `--tlog-upload=false` also means there is no public
record of when a digest was signed; keyless cosign with Rekor would add that and
is deliberately not part of this step.

**Release 1.55.0 — the first release with a signed digest list**

- `package.json`, `apps/backend/package.json`, `apps/web/package.json`,
  `packages/types/package.json`, `package-lock.json` — 1.54.0 → 1.55.0. The
  workspace carried 1.54.0; the tag `v1.55.0` and this number now agree, which
  was the whole point of `7abd436`.
- `mobile/` stays at 1.47.7 on purpose: a separate Capacitor app with its own
  release line, built from the tag without reading this field.
- `UPDATE_SIGNED_FROM` is `1.55.0`, so this is the release where the updater
  starts requiring a signature. Every earlier release keeps the tag pull, so no
  install is stranded on the way up.
- Not bumped, deliberately: `casaos/docker-compose.yml` `x-casaos.version`
  (still 1.47.8) and its release notes. CasaOS tracks `:edge` and the upstream
  notes it carries are labelled as upstream's; rewriting that metadata is a
  separate change, not part of this bump.

**CI: the iOS check no longer queues on every release tag**

`v1.55.0` needed three runs to publish, and the mobile workflow failed both times
for a reason that had nothing to do with the code. `android` got a runner within
seconds; `ios-check` was cancelled after exactly 15 minutes with `runner_name:
null` and zero steps — GitHub's queue limit for a job that never got a runner, not
a workflow timeout (`mobile.yml` has neither `timeout-minutes` nor `concurrency`).
The previous day the same job ran fine on `macos-latest`.

The real problem is that it ran at all. A tag that touches no mobile code should
not queue a macOS job.

- `.github/workflows/mobile.yml` — new `changes` job computes the gate, because
  **`paths:` under `on.push` is not evaluated for tag pushes** (GitHub evaluates
  path filters only for branch pushes), so adding `paths:` there would have been
  silently useless. `ios-check` now has `needs: changes` and
  `if: needs.changes.outputs.mobile == 'true'`.
- The baseline is the previous release tag via
  `git describe --tags --abbrev=0 --match 'v[0-9]*' "$SHA^"`. `--tags` matters:
  without it `git describe` only sees annotated tags, and `v1.53.0` is a
  lightweight one. `describe` also only sees tags reachable from the commit, so
  the upstream tags that are not ancestors of `master` cannot become the baseline.
- No baseline (a first release) means **run** the check: not knowing is not the
  same as knowing the app did not change.
- Proven against this repository: `v1.55.0` → `mobile=false` (no `mobile/` change
  since `v1.54.0`), `232e011d` → `mobile=true`, root commit → `mobile=true`.

`android` is left alone: it builds from `mobile/` alone (its own `package-lock`,
no workspace references, `webDir: www`) and always runs.

**Tax: the two write paths that bypassed the German VAT check**

`assertTaxRateValid()` guarded `createItem`/`updateItem`, but two other paths
wrote `taxRatePercent` straight to the database. An invalid rate was accepted
there and only surfaced much later, at sale time, when fiskaltrust refuses the
receipt — far from whoever caused it.

- `apps/backend/src/modules/imports/menu-import.ts` — new
  `validateMenuTaxRates(rows, taxRegime, country)`. `validateMenu` is pure and
  has no branch, so the branch-aware pass sits beside it and reuses the shared
  `allowedVatRates`/`isValidVatRate` helpers, which is what keeps CSV import from
  drifting from the REST guard. Free-form regimes (`null` allowed set) pass
  through; a blank cell stays `undefined` so an update leaves the old rate alone.
- `apps/backend/src/modules/imports/imports.service.ts` — `run()` loads the
  branch's `taxRegime`/`country` once and merges tax errors into the existing row
  errors, so failing rows behave like a bad price or a missing category: preview
  lists them with line and name, and commit refuses with the same
  `UnprocessableEntityException` unless `skipInvalid` is set. That reuse is
  deliberate — a new error channel would have made CSV import the only screen
  whose invalid rows looked different.
- `apps/backend/src/mcp/mcp-tools.builder.ts` — `create_menu_item_with_recipe`
  dropped its hardcoded `taxRatePercent: 5`. **5 % is not a German rate at all**
  (valid: 0, 5.5, 7, 10.7, 19), so every item it created in a DE branch was
  guaranteed to fail fiscalisation. It now takes an optional `taxRatePercent`,
  falls back to `TAX_REGIME_PRESETS[...].defaultRate`, and validates whatever it
  resolves. On the upsert's update branch the rate is written only when the caller
  sent one, so re-syncing a recipe cannot silently rewrite an existing item's tax.
- Pinned by `imports-tax.spec.ts` and `mcp-menu-tax.spec.ts`: a 5 % row is
  rejected for DE/EU_VAT with the valid-rate list, 7 % passes, ES_IVA uses
  0/4/10/21, INDIA_GST stays free-form, and the MCP tool defaults to 7 % for DE
  rather than 5 %.
- Deliberately unchanged: the import's `taxRatePercent: r.taxRatePercent ?? 0`.
  0 is a *valid* DE/ES rate, so it cannot break a receipt; defaulting blank cells
  to the market rate instead would change what an existing file means, which is a
  separate decision.

### 2026-12-24

**QMS: stale document headers are now visible, as a warning**

`docctl check` verified that a header exists and agrees with the register, so a
content change without a version or `stand` bump was invisible. Adding a line to
`SECURITY.md` left the outcome byte-for-byte identical.

- `scripts/dev/docctl.mjs` — `check()` now asks git for each governed document's
  last commit date (`git log -1 --format=%ad --date=iso-strict`) and compares it
  with the header's `stand`. If the commit is more than **one day** newer, it warns
  that the header was not pulled along when the content last changed. The one-day
  tolerance is not slack: `stand` carries a date without a time, so a same-day
  commit legitimately lands hours after it.
- One `git log` process per document, `cwd` pinned to the repo root. Twenty-one
  documents, no hot path — deliberately not batched.
- **Warning, not error.** The first honest run reports 15 of 21 documents with
  drift, several by months (`QMS-03`: 47 days, `QMS-13`: 125 days). Turning that
  into a gate first would have blocked the next merge on all of them at once, with
  no shared picture of why. The warnings are that picture; once the backlog is
  worked off this becomes an error, the way the register mismatch already is.
- Untracked files yield no `git log` date and are skipped, so a document that is
  not committed yet cannot fail the check.

`node scripts/dev/docctl.mjs check` now reads
`21 gelenkte Dokumente · 0 Fehler · 15 Warnungen` — the 15 are the backlog, not a
regression.

**README: the front page now describes this fork, not upstream**

The README still carried the inherited Indian feature set at the fork point: 18
references to GST/GSTIN/UPI against 4 to KassenSichV/fiskaltrust/XRechnung/
DSFinV-K, and a hero line selling "UPI QR payments" as the headline. The German
work existed in the dated entries above and in the code, but a reader landing on
the front page saw a different product. Rewritten to match, with every claim
checked against the tree rather than the changelog.

- `README.md` — hero paragraph, licence-adjacent badge row, module 1's tax
  regime order and the "Why TellerKlar" bullet list now lead with KassenSichV/
  fiskaltrust (TSE), XRechnung 3.0.2 and the DSFinV-K export; UPI/GST moved to a
  per-branch option for other markets. New "German fiscalisation (added by this
  fork)" table under the 20-module scope, labelled as the upstream scope so the
  two are not confused.
- The how-to steps, the FAQ, the development notes and the keyword block follow
  the same order. The FAQ keeps a UPI/GST answer instead of dropping it — the
  capability is still in the tree and other markets use it.
- Claims that did **not** survive checking, and what the text says instead:
  - **The thermal receipt does not carry the TSE block.** `escpos-receipt.ts`
    and `receipt.html.ts` render exactly two QR blocks, UPI (unpaid bill) and
    VERI\*FACTU (paid, Spain). `FtReceipt.qrCodeData`/`tseSerial`/
    `signatureCounter` are written at signing and served by
    `GET /api/v1/fiskaltrust-de/receipt/:orderId`, but nothing prints them. The
    README says the record is retrievable and explicitly not on the receipt; the
    printing gap moves to *Not yet done* below.
  - **There is no Settings → Kassen tab.** Registers (`Z_KASSE_ID`) are created
    through `POST /api/v1/dsfinv-k/registers` only; `docs/dsfinv-k.md` documents
    the API, and the branch Steuernummer is the tax-id field on the General tab.
    An earlier draft of this rewrite named a settings tab that does not exist and
    was corrected before commit.
- Not rewritten, deliberately: the twenty module rows keep their upstream
  wording (they describe real features), and the inherited upstream release
  notes below them are untouched — they are upstream's history and are labelled
  as such.

### 2026-12-25

**TSE data printed on the receipt (KassenSichV block)**

- The TSE signature, QR content, serial, transaction number and signature
  counter were stored on `FtReceipt` and served per order, but neither receipt
  printer drew them — a German branch had to hand-write the TSE data onto the
  printed slip. Both `escpos-receipt.ts` and `receipt.html.ts` now print the
  block on a paid receipt: the QR reproduces exactly the `qrCodeData` the TSE
  signed, below it the lines an auditor reads when the camera will not scan
  (TSE-ID, Transaktion, Sig-Zähler, Beleg-Id). Fed only for `country = 'DE'`
  branches, only from a `SUBMITTED` SALE receipt, and never on a provisional
  bill.
- With the block in place the other fiscal QRs are country-gated at the print
  payload: VERI\*FACTU only resolves for `ES` branches (the service already
  self-gated; now the controller does not even ask) and the UPI pay-QR only
  prints for `IN` branches even when a stray upiVpa sits in Settings. A
  German receipt therefore prints KassenSichV and neither foreign block, as
  the format expects.
- 6 new specs on both printers: QR bytes plus auditor lines on the paid
  receipt, nothing on a provisional bill, nothing without TSE data; suite
  1039 passed.

**"Not yet done" is now checked, and its stale entry corrected**

The section had no tool and no rule, so it drifted: it still claimed the
KassenSichV block was not printed, contradicting the entry two lines above it in
the same file.

- `CHANGELOG.md` — that point is struck through and annotated rather than deleted
  (`~~…~~ **Done on 2026-12-25 (`6443819`).**`), keeping the fact that it existed.
  The gating is stated from the code, not assumed: `fiscalBlocksFor()` returns
  `tse: null` for a provisional bill and only calls `getReceiptData()` when
  `country === 'DE'`, which yields data for a `SUBMITTED` SALE receipt only.
- `scripts/dev/docctl.mjs` — new `notdone` mode, the fourth besides
  `check`/`metrics`/`licenses`. It checks what is mechanically decidable: the
  section exists, is the last one, has entries; a named commit resolves; an open
  item names a file that still exists; no strikethrough without a Done/Superseded
  marker and evidence. A dead commit or a broken structure is an error (exit 1);
  the rest are warnings, because an open item is a state, not a violation.
- Paths are checked for **open** items only. A completed item often names paths
  that no longer exist (renamed, replaced) — that is history, not a defect.
- The mode **writes nothing**, deliberately. It could reformat bullets, but that
  would delete the reasoning that makes an entry worth having.
- Proven on seven cases in a scratch repo, not just `node --check`: missing
  section, not-last section, empty section, dead commit ref, dead path on an open
  item, strikethrough without evidence, and a clean pass — each produced the
  expected exit code.
- `docs/ENGINEERING-CHECKLIST.md` — the three steps (add doc + changelog, check
  the structure, insert an entry) and the "Not yet done" rules are written down
  for the first time; they were convention only. QMS-09 header bumped to 1.2,
  `stand` 2026-12-25, register row already agreed.

**CasaOS: the "Update now" button called a hostname no container has**

- `casaos/docker-compose.yml` — `UPDATER_URL` pointed at
  `http://tellerklar-restaurant-pos-updater:8080`. No service key (`updater`), no
  `container_name` (`tellerklar-updater`) and no `hostname` carries that name, and
  the manifest declares no network `aliases` — it existed only as Compose's
  default `<project>-<service>` alias. The rebrand `55d78bba` (2026-12-06)
  renamed the URL but moved the containers to `tellerklar-updater`; compare
  `git show 55d78bba^:casaos/docker-compose.yml` with
  `git show 55d78bba:casaos/docker-compose.yml`. Every CasaOS install therefore
  failed "Update now" on name resolution. Now `http://updater:8080`, the same
  service name the repo-root `docker-compose.yml` and
  `packaging/deb/docker-compose.yml` already use.
- The button is wired correctly now but still **inert**: the updater refuses to
  move a container off an unpinned tag (`isPinned('edge') === false`) without
  `UPDATER_ALLOW_UNPINNED=true`. That ends when the manifest pins a version tag.

**Version line moved to 2.0.0, upstream base written down**

The fork's own version number claimed more than the code held, and collided with
upstream: `master` sits on upstream `v1.47.8` but carried `1.55.0`, with tags of
the same name as upstream's on different commits.

- `docs/upstream-base.md` — new document that states the base instead of
  implying it: merge-base `v1.47.8` (`d15d6766`), 175 own commits since, the
  upstream fixes not taken (menu throttle `c269f53`, login timing `35b4d00b`,
  AI payload validation `5e8245a8`, Next.js 16.5.3), and the state of every
  consumer. No QMS header on purpose: it is technical documentation, not a
  controlled document, so it is not in the register.
- `package.json`, `apps/backend`, `apps/web`, `packages/types`,
  `package-lock.json` (two places) — `1.55.0` → `2.0.0`. An own major line
  rather than an upstream number: `VERSION_RE` in `updater/server.js`,
  `isPinned()`, the downgrade guard and Debian's version ordering all accept it
  unchanged. `pnpm-lock.yaml` needed no edit — it carries `importers` with
  specifiers, no workspace versions.
- **Deliberately not changed**, each with its reason in `docs/upstream-base.md`:
  `mobile/package.json` and `android/app/build.gradle` stay on `1.47.7` (the
  Android app's version on its release track, not the server's);
  `updater/testdata/digests.json` stays on `1.54.0` — it is signed with
  `updater/update-signing.pub`, and the signature over the existing bytes was
  verified as valid, so editing the version would break both the fixture and
  `signature.test.mjs`; the upstream release notes in the README stay, they are
  upstream history.
- `casaos/docker-compose.yml` — `x-casaos.version`/`update_at` still said
  `1.47.8`/`2026-12-05` (the upstream base) while the manifest installed
  `1.55.0` code. Set to `2.0.0`/`2026-12-25` with a release note that says
  plainly that the images are still `:edge`. They stay `:edge` on purpose:
  pinning `:2.0.0` before the first publish would break every install made from
  the raw manifest URL.
- `.github/workflows/deb.yml` — the fallback for a run without a `version`
  input read `git describe --tags --abbrev=0`, which still resolves to `v1.55.0`
  because no tag exists on the 2.0.0 line yet. A push to `master` touching
  `packaging/deb/**` would therefore have built `tellerklar_1.55.0_*.deb`
  pinning `ghcr.io/...:1.55.0` — old code under a number that now means
  something else, installable by customers. The fallback now reads
  `package.json`. Verified by extracting the step's `run` block and executing it
  with the input empty: it resolves `2.0.0`, and `bash -n` passes on the block.
  **That commit alone was not enough to make the workflow green.**
- `packaging/deb/test.sh` — the install test spent ten minutes waiting and then
  reported only `app did not answer (last code 000)`. Cause on run
  [#51822948183](https://github.com/chrisadm-de/tellerklarPOS/actions/runs/51822948183):
  `2.0.0` has no tag, so `docker-publish.yml` never built it and every image the
  package pins (`ghcr.io/.../tellerklar-{backend,web,updater}:2.0.0`) returns
  `manifest unknown`. Nothing was wrong in the test's assertions — `test.sh`
  contains no version reference at all, and it is byte-identical to the run that
  passed on `232e011` with `1.55.0`. A new first step now resolves each `image:`
  line out of the packaged `docker-compose.yml` with `docker manifest inspect`
  and fails in seconds naming the missing images, instead of starting a service
  that cannot pull and waiting 120×5s. `SKIP_IMAGE_CHECK=1` bypasses it. Both
  directions measured: `tellerklar_2.0.0_amd64.deb` fails in 18s listing the
  three missing images, `tellerklar_1.55.0_amd64.deb` passes and starts. The
  workflow stayed red on `master` until `v2.0.0` was tagged and published; that
  was the preflight telling the truth, not a new break. *(Superseded the same
  day: `deb.yml` no longer pins the release version on a master push — see
  "The Debian install test can pass on master" below.)*

**The Debian install test can pass on master**

`deb.yml` built every package from `package.json` (`2.0.0`) and made the packaged
compose file pin `ghcr.io/.../<image>:2.0.0`, but `docker-publish.yml` publishes
`:2.0.0` only for a `v2.0.0` tag or a manual dispatch with a version. So each
push to `master` that touched `packaging/deb/**` built a package nothing could
install, and the job could not go green until a release was cut. The preflight
made that fail fast instead of silent, but fast and red is still red.

Chosen fix: a **snapshot package** for non-release runs, pinning the moving
`:edge` images. Rejected the alternatives on purpose. Skipping the install test
on `master` would drop the only check that a packaging change installs, upgrades
and purges; tag `v2.0.0` is a product release that publishes `:latest` and
release assets to customers, not a CI repair, and is the owner's call.
`:sha-<commit>` was not usable either: this workflow triggers on
`packaging/deb/**`, which does not run `docker-publish.yml`, so that commit would
have no image at all.

- `packaging/deb/build.sh` — new `IMAGE_TAG` (default: the package version) now
  fills the `image:` lines, while `<version>` still fills the dpkg `Version:`
  field and the changelog. The two were tied, and `edge` is not a legal dpkg
  version, so the split was required. A version not starting with a digit is
  rejected up front with a message, instead of surfacing as a `dpkg-deb` failure
  after the whole staging tree was built. Release builds are unchanged: with no
  `IMAGE_TAG` the pins are the version, as before.
- `.github/workflows/deb.yml` — a `Resolve the package version and the image tag`
  step replaces the version fallback. Dispatch with a version resolves
  `version = image_tag = <version>` (the publish path, untouched). A push to
  `master` or a pull request resolves `<package.json version>~edge.<sha7>` and
  `image_tag = edge`. The `~` suffix is deliberate: dpkg sorts
  `2.0.0~edge.abc1234` *below* `2.0.0`, so a snapshot can never outrank the
  release it leads up to, and a later `2.0.0` still upgrades over it. Still no
  `git describe` — the newest reachable tag is `v1.55.0`.
- A `Confirm the package pins the intended images` step reads the `image:` lines
  back out of each built `.deb` and fails if any `ghcr.io/` reference is not the
  resolved tag. Without it a wrong `IMAGE_TAG` would only appear as a pull
  failure on the runner, after the install had already begun.
- `packaging/deb/test.sh` — the preflight's advice now matches the two cases:
  for a release, push the `v<version>` tag, wait for docker-publish, then
  dispatch; for a snapshot, `:edge` comes from an ordinary `master` push.
  `SKIP_IMAGE_CHECK=1` still bypasses it.
- `publish` is unchanged and still gated on
  `workflow_dispatch && inputs.version != ''`, so a master push publishes no
  release assets. `docker-publish.yml` is untouched: a master push still moves
  only `:edge`/`:sha-<commit>`, never `:latest`.
- Verified without pushing: both branches of the resolve step were executed from
  the YAML (input empty → `2.0.0~edge.abc1234`/`edge`; input `v1.55.0` →
  `1.55.0`/`1.55.0`); `build.sh 2.0.0~edge.abc1234` with `IMAGE_TAG=edge`
  produced a `.deb` whose three images are `:edge`, and without `IMAGE_TAG`,
  `1.55.0` still pins `:1.55.0`; `dpkg --compare-versions` confirms
  `2.0.0~edge.* < 2.0.0`; the pin guard passes on the `:edge` package and fails
  when given `2.0.0`; `docker manifest inspect` confirms all three `:edge` tags
  exist in GHCR today, and `:2.0.0` still does not (404). `bash -n` clean on all
  five scripts; the workflow parses as YAML.

**Cash registers (Z_KASSE_ID) can be managed in the fiskaltrust settings**

Creating, renaming and deleting a Kasse was API-only (`/v1/dsfinv-k/registers`),
which kept the export working but put a prerequisite a German operator already
touches behind curl. The page a German branch already uses for fiscalisation
now carries the master data too.

- `apps/web/hooks/use-cash-registers.ts` — new React Query hook: list plus
  create/update/delete against the existing endpoints, typed off the backend's
  `listRegisters` selection (including `_count.receipts`).
- `apps/web/components/settings/cash-registers-card.tsx` — list with serial,
  label, default badge, receipt count and Stamm_Kassen summary; delete is
  disabled with an explanatory title once the register has fiscal receipts
  (the server refuses regardless, the UI just stops promising). Empty state is
  an explicit call to action: without a register the export cannot run and
  receipts are filed without a Z_KASSE_ID, so the card says so instead of
  shipping a bare "no rows" table.
- `apps/web/components/settings/register-form-dialog.tsx` — one dialog for
  create (serial required, mono font, hint pointing at the fiskaltrust.Portal
  cash box) and edit (serial field shows the value but is disabled, matching
  the server's refusal). Manufacturer/model/software fields optional, they
  fill the Stamm_Kassen export columns.
- `apps/web/app/(dashboard)/settings/fiskaltrust/page.tsx` — the card renders
  between the connection form and receipt stats, same `settings.manage` gate.
- `apps/web/lib/i18n/dictionaries/de.json`, `en.json` — 26 new keys; other
  locales fall back to English as usual.
- `docs/dsfinv-k.md` — the last open item ("Oberfläche … fehlt noch") is
  checked off. The remaining exports are still API-only by design; a printed
  ZIP needs no UI.
- Verified: `tsc --noEmit` and `eslint` clean on the four touched files; JSON
  dictionaries parse.

### 2026-12-27

**The update button is offered only where it can actually work**

Found while reviewing the k3s install (`kds-de.chriscybercheck.de`): the
settings page said "Update available" and `POST /v1/system/update/apply`
answered "This install has no updater". The message was correct — that install
has no updater sidecar — but the button should never have been offered.

- `apps/backend/src/system/update.service.ts` — `updateAvailable` now requires
  an updater *and* a running version that is comparable. The old special case
  treated only `currentVersion === 'dev'` as "any release is newer", so every
  other unversioned build (`:edge` from CasaOS, a digest-pinned k3s deployment)
  was compared through `parseSemver`, which reads `"edge"` as `0.0.0` — a
  release therefore looked newer than a build that was 24 commits ahead of it.
  Those same installs are exactly the ones `updater/server.js` refuses to move
  (`isPinned('edge') === false` without `UPDATER_ALLOW_UNPINNED`), so the button
  was a guaranteed failure. The condition is now
  `hasUpdater && currentIsPinned && isNewer(...)` with
  `currentIsPinned = /^\d+\.\d+\.\d+$/`; `building` follows the same gate, so
  no "release building" badge appears for an update that cannot be applied.
- `apps/web/app/(dashboard)/settings/updates/page.tsx` — the note that existed
  for `dev` now covers every unversioned build and names the running value, so an
  `:edge` install reads "in-app updates only work from a versioned install;
  update via your deployment instead" instead of offering a dead button.
- `apps/web/lib/i18n/staff/{de,es,fr,it,pt}.json` — the replaced string gets a
  translation in every staff catalog, and the old `dev` key is dropped so no
  catalog carries an orphan. `staff-i18n.test.ts` enforces this; it failed the
  first push with the missing key, which is how the gap surfaced rather than
  shipped.
- Unchanged behaviour: the deb package and any Compose install pinned to `x.y.z`
  keep a working button. The signed digest path was verified end-to-end against
  release `v1.55.0`: `digests.json` + `.sig` verify with the EC key from
  `updater/update-signing.pub` (`crypto.verify` → true), and GHCR
  `tellerklar-updater:1.55.0` → `sha256:74101a19…` matches the signed list.
- Still open, and the reason CasaOS stays on `:edge`: pinning
  `casaos/docker-compose.yml` to a version needs a published `2.0.0` image first.
  `tellerklar-{backend,web,updater}:2.0.0` answer 404 on GHCR today, so a pin now
  would break every install made from the raw manifest URL. Recorded in
  `docs/upstream-base.md`.
- Verified: `tsc --noEmit` clean for `apps/backend` and `apps/web`.

**A declined SumUp card payment is recorded as failed instead of waiting forever**

Reported on `kds-de.chriscybercheck.de` against the SumUp adapter with a
Virtual Solo reader: the reader showed `Transaction failed`, but the POS kept
showing "Karte am Terminal auflegen" (`Present the card on the terminal`) and
the row stayed `CREATED`. Reproduced for all six sandbox decline amounts
(11,00 € declined, 42,51 € insufficient funds, 42,55 € incorrect PIN,
42,54 € expired card, 42,41 € lost card, 42,91 € processing timeout).

- Root cause was in the service, not the adapter. `SumUp.fetchStatus` correctly
  returned `state: 'FAILED'` — confirmed by replaying the two GETs against
  `api.sumup.com` with the stored TEST credentials: the reader-checkout GET
  answers `404` (it is addressed by `checkout_id`, while `providerRef` is the
  `client_transaction_id`), and the transaction lookup then answers
  `200` with `status: "FAILED"`. A declined reader checkout never produces a
  successful transaction, so that transaction resource is the only verdict
  available. `GatewayPaymentsService.refresh()` had branches for `EXPIRED` and
  `PAID` only, so `FAILED` fell through `if (remote.state !== 'PAID') return`,
  the row was never closed, and the POS rendered the `CREATED` waiting card
  indefinitely.
- `apps/backend/src/payment-gateways/gateway-payments.service.ts` — `refresh()`
  now closes a `remote.state === 'FAILED'` attempt via `updateUnclaimed` to
  `FAILED`. `FAILED` is treated as "no money yet", not a tombstone: `refresh()`
  and `apply()` both accept a `FAILED` row, so a capture that arrives later on
  the same reference (webhook, retried tap) still settles instead of being
  dropped with the money taken.
- `apps/web/components/pos/online-payment.tsx` — a `FAILED` attempt now shows a
  decline message instead of silently reverting to the create-link form.
- `apps/web/app/(dashboard)/settings/payment-gateways/page.tsx` — the `FAILED`
  row label was "Could not create link", which is wrong for a declined card. It
  is now the neutral "Failed"; the old catalog key was dropped from every staff
  catalog so no orphan remains.
- `apps/web/lib/i18n/staff/{de,es,fr,it,pt}.json` — the new decline sentence is
  translated in all five catalogs. `staff-i18n.test.ts` enforces key parity and
  passed.
- Tests: two new cases in `gateway-payments.service.spec.ts` — a decline closes
  the row as `FAILED` without settling the order, and a later capture on an
  already-`FAILED` row still settles. 55/55 payment-gateway tests pass.
- Verified: `tsc --noEmit` clean for `apps/backend` and `apps/web`;
  `staff-i18n.test.ts` 4/4.

**OWASP pass: sync credentials, sync tenancy, menu PATCH and the AI endpoint**

A read-only hunt over the backend (~87k lines) and the web app (~56k lines) with twelve
parallel readers, then each headline finding verified against the code. The report is
`docs/OWASP-BUG-HUNT-2026-12-27.md` (QMS-22); five of its findings are fixed here, the
rest is recorded with severity and reachability.

- `apps/backend/prisma/migrations/20261227130000_sync_peer_authority_and_tenant_pull`
  — `sync_changes` gains a `tenant` column, stamped by the capture trigger and by
  `sync_seed()`, with a fallback to the row's last known tenant so a cascade delete
  (whose branch is already gone when the child trigger fires) is not mistaken for a
  global change. `pull()` filters on it, so a peer holding the shared `SYNC_API_KEY`
  no longer receives another restaurant's orders, payments and customers. The filter is
  a no-op on the shipped single-restaurant install, where `tenantAnchor()` is null.
- `apps/backend/src/sync/sync.service.ts` — `assertTenant` also checks the row already
  stored at the pushed primary key, so a peer can no longer take over a foreign row by
  re-sending its id with its own `branchId`. `holdPeerAuthority` keeps `roleId`,
  `isActive` and `restaurantId` of an existing user row at the stored values, refuses
  `roles` / `role_permissions` / `user_permission_overrides` from a peer outright, and
  refuses a peer-initiated account delete — previously any device with the shared key
  could push itself the OWNER role or deactivate the owner. A *new* account still syncs,
  so a device adopts its staff, and arrives with the unusable password hash.
- `apps/backend/src/sync/sync.service.ts` — the upsert no longer writes the columns
  `sync_scrub()` strips. The scrubbed row arrives without `passwordHash`, the record
  cast fills the column with NULL and `ON CONFLICT DO UPDATE` would have written it,
  turning a peer push of its own user row into an account lockout. The same applied to
  every scrubbed token column (`kioskToken`, `qrToken`, device tokens). Found by this
  change's own test fixture, then fixed and red-proven separately.
- `packages/types/src/menu.ts` — strict partial update schemas for categories, items and
  modifier groups, written out field by field rather than `.partial()` on the create
  schemas: `.partial()` still applies a field's `.default()` for an absent key, so a
  name-only edit of a modifier group reset `minSelect`/`maxSelect`/`isRequired` and
  replaced its options with `[]`. `.strict()` rejects an unknown key, so a body carrying
  `branchId` is a 400 rather than a cross-tenant row move.
- `apps/backend/src/modules/menu/{menu.controller,menu.service}.ts` — the three PATCH
  routes validate with those schemas, and the service writes an explicit field allowlist
  instead of spreading the body into `prisma.*.update({ data })`. A new modifier option
  must still carry a name, which the partial schema makes optional.
- `apps/backend/src/ai/{ai.controller,ai-chat.schema}.ts` — `POST /v1/ai/chat` validates
  its body (client `system` messages refused, so the server's guide prompt cannot be
  overridden; image mime list and size cap; at most 20 messages), and both AI routes are
  throttled (30/min chat, 20/min execute) instead of riding the 300/min app default.
  Still open by decision: which permission a caller needs — the endpoint currently only
  requires a valid staff session, so any account can spend the restaurant's LLM key.
- Tests: `src/modules/menu/menu-update-schema.spec.ts` (10),
  `src/ai/ai-chat.schema.spec.ts` (11), `test/sync-tenant-authority.e2e-spec.ts` (8,
  including the credential-preservation case) and `test/menu-patch-authority.e2e-spec.ts`
  (3, with a positive control). The sync guards and the credential guard were each
  removed again to prove the tests fail without them.
- Verified: backend unit 1128 passed / 13 skipped, `sync-offline` e2e 12/12, the new
  e2e 11/11, `tsc --noEmit` clean for `apps/backend` and `apps/web`, `eslint` clean on
  every touched file, and the full migration chain applies to an empty database.

### 2026-12-30

Twenty commits: the V6-V11 half of the OWASP pass, the C1-C4 export corrections,
the C7-C15 security round, and the dependency and test work they pulled in.
Missing from this file until now — recorded on 2027-01-01 from the commits
themselves rather than from memory.

**V6: a supplier payment could be lost, and the invoice driven past its total**

- `apps/backend/src/modules/inventory/supplier-invoices.service.ts` —
  `recordPayment` did a read-modify-write on `amountPaid` with no row lock, while
  the comment above it claimed concurrent payments could not be lost. Two
  payments against the same invoice read the same balance, both passed the
  remaining-balance check, and the second write overwrote the first. The row is
  now locked before the balance is read, the shape `purchase-returns.service`
  already used for `creditedAmount`.
- `apps/backend/src/modules/inventory/supplier-payments-locking.spec.ts` —
  red-proven: with the lock removed the ordering test fails, the other two pass.

**V7: a stolen session could enrol the attacker's own second factor**

- `apps/backend/src/auth/{auth.controller,two-factor.service}.ts` —
  `2fa/setup` and `2fa/enable` accepted a session cookie alone, while
  `2fa/disable` already required password *and* code. A stolen session could
  therefore enrol another authenticator: access surviving cookie expiry, with
  the real owner locked out of their own account. Both routes now re-authenticate
  with the password through one `assertPassword` helper that `disable` reuses
  instead of keeping its own inline compare — one rule, one place. `setup` is
  throttled like the other 2FA writes, since it now costs a bcrypt round.
- `packages/types/src/auth.ts`, `apps/web/hooks/use-two-factor.ts`,
  `apps/web/app/(dashboard)/settings/security/page.tsx` — the password goes into
  the setup and enable bodies; the UI asks once and reuses it for the confirm
  step, so the flow stays one screen.
- `apps/web/lib/i18n/staff/{de,es,fr,it,pt}.json` — both new strings translated.
- `apps/backend/src/auth/two-factor.service.spec.ts` — red-proven: with the two
  enrolment checks removed, exactly the two "without a valid password" tests
  fail and the positive ones still pass. 9/9 in the spec.

**V8: a customer record listed redeemable gift card codes**

- `apps/backend/src/modules/customers/customers.service.ts` — `getById` included
  `giftCards: true` with no projection, so `GET /v1/customers/:id` returned each
  card's `code` and `balance` to every `customers.manage` holder — a permission
  RESTAURANT_MANAGER and CASHIER both carry. The code is what a card is spent
  with, so a customer record became a list of redeemable values. The query now
  projects the card and the service masks the code to its last four characters.
  The balance stays: the customer page renders it, and it is not redeemable on
  its own. The full code remains reachable through `/v1/gift-cards` by the same
  permission, so masking here loses nothing.
- `apps/backend/src/modules/customers/customer-giftcard-masking.spec.ts` —
  red-proven: reverting the projection and the mask fails both load-bearing
  tests, the three controls pass.

**V9: every viewer received every table's guest-ordering token**

- `apps/backend/src/modules/tables/{tables.service,tables.controller}.ts` —
  `listFloors` included full `Table` rows with no projection, and the model
  carries the permanent `qrToken`. Every `tables.view` holder got it for every
  table — WAITER and BARTENDER hold that permission, and the token is a
  credential: whoever has it can order at that table from anywhere, with no
  session and no staff. The token is now returned only to a caller with
  `tables.manage`, `null` otherwise (which the client already renders as "no QR
  code yet"). Rows are copied before the field is cleared, so a read-only call
  cannot write through to rows another path uses.
- `apps/web/app/(dashboard)/tables/cards/page.tsx` — that page prints the codes
  from this list, so it now requires `tables.manage` and says so instead of
  rendering an empty card per table. It had no gate and no nav entry.
- `apps/web/lib/i18n/staff/{de,es,fr,it,pt}.json` — the new notice translated.
- `apps/backend/src/modules/tables/table-qr-token-exposure.spec.ts` — red-proven:
  both exposure tests fail without the strip, both controls pass.

**V10: one restaurant could read another's fiscal volume**

- `apps/backend/src/modules/fiskaltrust-de/{fiskaltrust-de.service,fiskaltrust-de.controller}.ts`
  — `GET /v1/fiskaltrust-de/stats` without a `branchId` called `stats()` with
  `where = {}`, counting `ftReceipt` across every tenant on a shared install.
  `stats()` now takes the caller's `restaurantId` as a required argument: without
  a branch it resolves that restaurant's branches and bounds every counter to
  `branchId: { in: [...] }`; with a branch it keeps to that branch, still inside
  the restaurant filter rather than trusting the branch alone. The UI always sent
  `branchId`, so nothing visible changes — the unscoped path was reachable only
  by calling the API directly.
- `fiskaltrust-de-stats-tenancy.spec.ts` — red-proven: restoring `where = {}`
  fails all three tests, including the one that pins the branch list as the bound.

**V11: legacy receipts were exported under every register**

- `apps/backend/src/modules/dsfinv-k/dsfinv-k.service.ts` — the per-register
  query was `OR: [{ cashRegisterId: register.id }, { cashRegisterId: null }]`, so
  rows written before cash registers existed were exported under *every* register
  of the branch. Running the export once per Kasse reported the same receipts and
  turnover twice, under two Z_KASSE_IDs. A legacy row has one rightful home — the
  branch's default register — so the NULL clause is added only when the register
  being exported *is* the default one. Attribution for the default register is
  unchanged, so the migration neither loses nor moves rows.
- `dsfinv-k-legacy-register.spec.ts` — red-proven: the unconditional OR fails
  both exposure tests, both controls pass.

**The dependency gate went red overnight, for the second time this month**

- `pnpm-workspace.yaml`, `pnpm-lock.yaml` — CI on `5eca6532` failed at
  `pnpm audit --prod --audit-level moderate` (31 findings, 13 high) before any
  typecheck or test ran. `master` had been green on `cd3b63f8`; the advisories
  were published afterwards and no code changed — the same shape as the semver
  case on 2026-12-17. Two causes survived severity and reachability filtering:
  node-forge (high, GHSA-w9q8-q27m-pgqx and the surrounding 1.4.x set), where the
  existing `^1.4.3` override still resolved to 1.4.4 while the advisories need
  >=1.5.0; and minimatch (moderate, GHSA-p9q2-3w37-w9wr), transitive via
  archiver > {archiver-utils,readdir-glob} > glob, where `^11.0.10` resolved to
  11.0.12 while the patch landed in 11.0.25. Both lines are single-version in the
  tree, so a blanket pin is safe here — unlike semver, where 6.x and 7.x
  coexisted and the override had to be scoped by range. Four package versions
  move in the lockfile.
- `docs/releases/2026-12-30-node-forge-minimatch-override.md` — the decision
  record, since both packages sit in paths that could change behaviour.
- Verified rather than assumed: `src/modules/verifactu` 23/23 (node-forge parses
  the PKCS#12 certificates for that path).

**C5, C6: Spain's VERI*FACTU ran dark only because no branch was Spanish**

- `apps/backend/src/modules/verifactu/{verifactu.service,verifactu.controller}.ts`,
  `.env.example` — VERI*FACTU is implemented but never certified
  (`docs/verifactu.md`), and this deployment is German: KassenSichV via
  fiskaltrust is the applicable regime. The path was inert only as a property of
  the data, not of the software — one wrong branch row and it would go live on an
  installation with no business reporting to AEAT. `VERIFACTU_ENABLED` must now
  be exactly `"true"`; anything else, including unset, is off. Off means five
  things at both entry points: `recordPaidOrder`/`recordRefund` return before the
  order is read, so no record is written and no invoice number consumed; the
  minute-sweep returns before touching the table; `submitAll` is inert if called
  directly; `sendNow` refuses with a message naming the variable instead of
  reporting a success that sent nothing; and every `/v1/verifactu/*` route
  answers 404, so the surface does not exist for a caller who guessed the path.
  The module stays registered and the service injectable, because OrdersService
  depends on it and removing it would break checkout DI.
- Three specs (`verifactu-kill-switch`, `verifactu-taxable`,
  `verifactu.integration`) — the switch is covered from the order path, the sweep
  and the route surface. The finding numbers are C5 and C6 in
  `docs/OWASP-BUG-HUNT-2026-12-27.md`: the F2 duplicate guard was an unlocked
  read-then-write placed before `lockChain()`, and the submission sweep was
  guarded by a per-process boolean. Calling this "V12" would have been wrong —
  V12 is the cash ceiling in `orders/settlement.ts`.
- `docs/register/qms-kompetenzen.csv` — K-04 now states outright that Spanish
  fiscalisation is off.

**C1-C4: the DSFinV-K export hid what it did, or counted money twice**

- `apps/backend/src/modules/dsfinv-k/{dsfinv-k.build,dsfinv-k.map,dsfinv-k.service,dsfinv-k.controller}.ts`
  — four defects on the one path an auditor actually opens, all the same failure
  in the end. C1: a PENDING/SIGNING receipt is dropped on purpose (an unsigned
  row is not a document), but the count lived only in the application log — and a
  silent gap in a fiscal export reads as an omission. The ZIP's table set is
  fixed by `index.xml`, so a note cannot get its own file without the dataset
  contradicting its index; the GDPdU header allows exactly one `<Comment>` inside
  `DataSupplier` (the DTD fixes it as `(Name, Location, Comment)`), so the note is
  appended there and the provenance line kept. C2: the refund reference derived
  the original's closing number from `cbReceiptMoment.toISOString()`, which is
  UTC — a sale at 00:30 Berlin is 22:30 UTC the previous day, so it resolved to
  the previous business day and counted one closing too low, pointing the
  correction at the wrong Z_NR. It now uses the branch-local date through the
  same `formatLocalDate` the rest of the export uses. C3: a Tagesabschluss is
  signed and belongs in the export, but its amount is the day's net till movement
  which the day's own sale receipts already carry — it now keeps its Bonkopf and
  TSE transaction while booking zero turnover and no tender rows, so the day is
  no longer counted twice against its own sales. C4: `tse.csv` was built from
  `FiskaltrustDeSettings.cashboxId` with a hardcoded `TSE_ID=1` while
  `transactions_tse.csv` joined by serial — the join resolved, but the master row
  named a different device, so a receipt could not be traced to a certified TSE.
  The master list is now derived from the serials that actually signed, one row
  per device, and each transaction looks its own device's id up instead of a
  fixed `1`; `sandbox` is excluded on both sides, matching the mapper.
- `dsfinv-k-export-integrity.spec.ts`, `dsfinv-k.spec.ts` — the export's
  self-agreement and the stated omissions.

**C7-C15: nine findings across six modules**

Each with a regression test that fails on the unfixed code, except where the
finding is a scope or a state machine. One commit, 25 files.

- `apps/backend/src/modules/inventory/inventory.service.ts` (C7) — the base unit
  labels every stored number: `currentStock`, every `StockBatch.quantityRemaining`,
  every `StockMovement.quantity`. Renaming KG to G converted nothing and
  reinterpreted 5 kg as 5 g while the batches still held 5 kg. Refused while the
  item holds stock (non-zero balance, open batch, or any movement); a fully
  consumed item may still be re-unit-ed.
- `apps/backend/src/integrations/integrations.controller.ts`,
  `apps/backend/test/referrals.e2e-spec.ts` (C8) — `/rewards` returned a
  customer's balance and personal referral code keyed by an arbitrary phone
  number, behind `orders:write` alone, while `getOrder` gates the same class of
  data behind `orders:read_customer`. Both scopes are now required (the guard
  ANDs them); the referral e2e key carries the extra scope.
- `apps/backend/src/modules/hr/{hr.controller,hr.service}.ts` (C9) — `StaffPay` is
  keyed by `userId`, so a pay profile is per person while the action is taken from
  one branch: a manager in one branch could set what another branch's payroll
  pays. The actor must now be in every branch the person works in. The finding's
  premise was partly wrong and the note is worth keeping: permissions are per
  restaurant, not per branch (`BranchAccessService` says so; `UserBranch` is not
  consulted for access), so this was never a cross-tenant hole — it was a
  cross-branch one.
- `apps/backend/src/modules/attendance/{attendance.controller,attendance.service}.ts`,
  `apps/backend/test/attendance.e2e-spec.ts` (C10) — `correct()` scoped by
  `branch.restaurantId` only and the DTO had no `branchId`, so `attendance.manage`
  in one branch could rewrite a sibling branch's timesheet. The endpoint now
  requires `branchId`, access-checks it, and the query filters on it.
- `apps/backend/src/modules/gift-cards/gift-cards.service.ts`,
  `packages/types/src/gift-cards.ts` (C11) — issuing a card bounded one card but
  not the branch's total spendable value, so a loop of valid issues could mint
  unbounded stored value. `GIFT_CARD_MAX_OUTSTANDING` (25 000) now bounds the sum
  of active balances.
- `apps/web/lib/offline-cache.ts` (C12) — the offline cache kept customers, staff,
  hr, dues, invoices, accounting and gift-cards in plain `localStorage` for up to
  seven days: readable by any script on the origin and by the next person to pick
  up a shared tablet. None of those screens is needed to keep selling while
  offline, so they are skipped.
- `apps/web/lib/csp.ts` (C13) — `connect-src` allowed `ws:`/`wss:` to any host,
  which defeats `connect-src` on a page holding an authenticated session. The
  realtime client connects to this same origin (`/socket.io` is proxied by Next),
  so `'self'` covers it, plus a configured gateway as an exact origin.
- `apps/backend/src/backup/backup.service.ts` (C14) — the operator-supplied S3
  endpoint was used for Put/Get/Delete with the stored credentials and no address
  check: an SSRF primitive reaching cloud metadata or an internal service. Refused
  when it resolves to a private or internal address, with one explicit opt-in
  (`BACKUP_ALLOW_PRIVATE=true`) for an on-prem MinIO. Enforced at the funnel every
  caller passes and before the settings probe writes.
- `apps/backend/src/system/update.service.ts`,
  `apps/web/{hooks/use-updates.ts,app/(dashboard)/settings/updates/page.tsx}`
  (C15) — the manifest check collapsed "cannot tell" into "exists", so an
  unreachable GHCR meant the update button was offered for an image nobody had
  confirmed. Now three states (published / building / unknown) and unknown says
  so instead of claiming "up to date". The finding's first half was wrong —
  `digests.json` is signature-verified against a key baked into the image and
  pulled by digest; the second half was real.
- `apps/backend/src/modules/security-c7-c14.spec.ts`,
  `apps/web/lib/{csp,offline-cache}.test.ts`, five staff i18n catalogs — the
  regression tests and the strings they need.
- Red-proven one finding at a time: C7 1/4, C9 1/3, C10 1/2, C12 1/4, C13 1/4,
  C14 3/4, with the control tests green in every run.

**The test and lint work those fixes pulled in**

- `apps/backend/src/modules/security-c7-c14.spec.ts` — cast the attendance prisma
  fake at the call site instead of widening the spec's type.
- `apps/backend/src/backup/backup.service.ts`,
  `apps/backend/src/modules/gift-cards/gift-cards.service.spec.ts`,
  `apps/backend/src/system/update.service.ts` — prettier on the three files CI
  flagged.
- `apps/backend/test/{attendance,backup-schedule}.e2e-spec.ts` — adapted for the
  C10 and C14 changes.
- `apps/backend/test/attendance.e2e-spec.ts` — a foreign branch correcting
  attendance now expects 403 rather than a silent success.
- `apps/backend/src/integrations/integrations.order-flow.spec.ts` — assert on the
  response shape instead of the string "900" appearing somewhere in the JSON.
- Verified: backend unit 1137 passed and web 149 passed, as reported by the
  morning commits (`f6df1483`, `948d8394`); the later commits on this day record
  their red-proofs per finding rather than a fresh total, and CI on the merged
  head is what actually gated the branch.

**Merged**

- PR #1 (`fix/owasp-2026-12-27`) merged as `2e3efaac`. It carries the C1-C6 work
  recorded above and in the 2026-12-27 entry; the merge itself changed no file
  content beyond bringing the branch in.

### 2027-01-01

**The dependency audit gate turned red on its own**

CI run 53125786291 on `master` (`ebe9edd0`) failed in "Dependency audit
(production)". That commit only touched a POS layout file, so nothing in it
caused the failure: eight advisories were published on 2026-12-30 and
2026-12-31, after the lockfile was last resolved, and the gate went red by
itself. Four overrides were raised.

- `pnpm-workspace.yaml` — `ws` `^8.23.0` → `^8.23.4`
  (GHSA-rx28-c24h-x234, GHSA-w7p6-25gg-jppr need ≥8.23.2; GHSA-8862-65x6-997w,
  GHSA-25qv-j4h4-x525 need ≥8.23.4), `js-yaml` `^4.3.2` → `^4.3.3`
  (GHSA-2xrw-5p2q-h55j), `glob` `^14.0.2` → `^15.0.14`
  (GHSA-c2rc-mfgr-7g6v, GHSA-hp5p-9wvv-f553 close at 14.0.9, but
  GHSA-ph72-6qx5-m2gq needs ≥15.0.5, so a patch to 14.0.9 would have left the
  gate red), and `hono` `^4.13.16` → `^4.13.26` (GHSA-fchq-xxfc-3c5m, low and
  below the gate's threshold, fixed while there).
- `pnpm-lock.yaml` — re-resolved. `archiver-utils` declares `glob ^10.0.0` and
  the override deliberately leaves that declared range; this was checked rather
  than assumed — `archiver-utils` resolves glob 15.0.20, an exceljs workbook
  and an archiver zip both round-trip in-process, and the report/backup suites
  and the full backend run pass.
- Verified: `pnpm audit --prod --audit-level moderate` exits 0, backend 1190
  passed, web 153 passed, typecheck and lint clean on both apps.

**OWASP pass 2026-12-27: findings C16 and C17**

- `apps/backend/src/backup/safe-tar.ts` — the archive scan accepted the first
  end-of-archive zero block as the end. tar writes two, and the extractor is a
  separate `tar -xzf` over the same stream, so an archive ending in a single
  zero block followed by a second gzip member passed the scan. Measured both
  ways: GNU tar 1.35 stops and extracts nothing, BusyBox tar 1.37 warns "A lone
  zero block", carries on, and writes the second member's symlink to disk — and
  the production image is `node:22-alpine`, i.e. BusyBox. The scan now requires
  a full pair of zero blocks, refuses a lone block when a header follows,
  refuses real bytes after the marker, and refuses an archive that ends without
  one. The finding's stated mechanism ("stops at the first end-of-archive block
  of the first gzip member") needed correcting: `createGunzip` decompresses
  concatenated members as one stream, verified by round-tripping two gzipped
  buffers, so "the first gzip member" is no boundary for the scanner — the
  block *count* is what differed.
- `apps/backend/src/standalone/closed-day.ts`, `standalone.service.ts`,
  `standalone.schema.ts`, `standalone.module.ts` — an offline sale may be up to
  90 days old when it syncs, so it can land in a business day whose cash count
  and Z-report were already written. The sale is recorded (the money is real)
  and flagged `SOLD_ON_CLOSED_DAY` when its business day has a `CashClosing` or
  sits inside a locked `PeriodClosing`. The flag goes to the phone's existing
  review array and into the order's review note. The business day comes from
  the branch zone, not UTC — the same trap C2 hit in the DSFinV-K export — and
  the zone is fetched once per batch rather than once per sale.
  `SaleReviewFlag` is now a union so the closed-day flag gets its own sentence
  instead of borrowing "charged at a different price".
- `mobile/www/pos/pos.js` — renders the new flag as its own block.
- `docs/OWASP-BUG-HUNT-2026-12-27.md` — C16 and C17 marked fixed, with the
  C16 correction recorded (header now `version=1.7`).
- Tests: `src/backup/safe-tar.spec.ts` (3 new),
  `src/standalone/closed-day.spec.ts` (5 new), and 2 new cases in
  `test/standalone.e2e-spec.ts`. Red-proven: the 3 tar tests fail against the
  previous scanner, the 2 e2e cases fail when the flag is not raised.
- Verified: backend 1198 passed / 13 skipped, e2e 669 passed against real
  Postgres (the two new cases included — 667 before), mobile 150 passed,
  typecheck and lint clean.

**OWASP pass 2026-12-27: findings C18 and C19**

- `packages/types/src/permissions.ts` — new `payroll.manage`, held by
  `RESTAURANT_MANAGER` in the default bundle. Salary data is not rostering:
  before this, `staff.manage` covered both, so anyone who could plan shifts
  could download every colleague's salary slip.
- `apps/backend/src/modules/hr/hr.controller.ts` — the twelve routes that touch
  pay (pay profiles, runs, slip, CSV) moved from `staff.manage` to
  `payroll.manage`; shifts, leave and leave decisions stay on `staff.manage`
  unchanged. New `GET /v1/hr/payroll/mine` returns the caller's own slips with
  no payroll permission and no branch parameter, closing the "ask a manager who
  can see everyone's" gap the finding names. Declared *above* `payroll/:id`,
  because Nest matches in declaration order and the id route would otherwise
  swallow `mine` and refuse the caller it was built for.
- `apps/backend/src/modules/hr/hr.service.ts` — `ownSlips()`; deliberately only
  `FINALIZED` and `PAID` runs, since a draft figure shown as a payslip promises
  money the books have not committed to.
- `apps/backend/src/permissions/permissions-sync.service.ts` — backfills the new
  key to `RESTAURANT_MANAGER` only, the role that already held `staff.manage`.
  Not to `WAITER`/`CASHIER`, who never had payroll. `OWNER` and `ADMINISTRATOR`
  are covered by the existing `ALWAYS_FULL_ACCESS_ROLES` rule.
- `apps/web/app/(dashboard)/team/page.tsx` — the payroll tab is gated on the new
  key, so a rostering-only manager sees it disappear rather than opening it into
  a wall of 403s.
- `apps/backend/src/modules/tables/tables.service.ts`,
  `tables.controller.ts`, `src/mcp/mcp-tools.builder.ts` — setting a table to
  `AVAILABLE` closes its live guest session and kills the ordering QR. The
  finding's permission half needed qualifying: waiters already hold
  `table.session` *as well as* the route's `tables.view`+`orders.edit`, so
  moving the route's permission would not have stopped the waiter in the
  finding's own scenario, only broken floor staff clearing paid tables. What was
  missing is the audit trail and a check on the forced close inside the service:
  a live session now closes only for a `table.session` holder, and every forced
  close writes a `table_session.closed` audit row with its reason. The route's
  own permission is deliberately unchanged. Both callers pass the actor.
- `apps/backend/src/modules/security-c18-c19.spec.ts` — 9 tests over both
  findings: route permissions, the permission split, the default bundles, the
  self-service route, the forced-close refusal, its audit row, and the
  no-session case.
- `apps/backend/src/modules/tables/table-qr-token-exposure.spec.ts` — updated
  for the service's new audit dependency.
- `docs/OWASP-BUG-HUNT-2026-12-27.md` — C18 and C19 marked fixed, with C19's
  correction recorded (header now `version=1.8`).
- Red-proven: the route-permission test fails with the decorators left on
  `staff.manage`; 2 of the 4 C19 tests fail when the service closes the session
  inline again.
- Verified: backend 1207 passed / 13 skipped, web 153 passed, mobile 150 passed,
  e2e 669 passed against real Postgres, typecheck and lint clean on backend and
  web.

**A regression this work caused, and the fix**

- `apps/web/e2e/csp-fixtures.mjs` — CI run 53162664804 failed in "Production CSP
  browser regressions". The CSP test opens `/team?tab=payroll` and prints a
  salary slip; the tab is now gated on `payroll.manage`, and the synthetic
  fixture user is an `OWNER` whose permission list is written by hand rather
  than derived from `DEFAULT_ROLE_PERMISSIONS`, so it never picked the key up.
  The tab disappeared and the click on "Finalized" timed out. The one list
  needed the key; the `/team` nav entry stays on `staff.manage` on purpose,
  since the payroll tab is what moved.
- Verified: the `Build` job passes again, all seven CI jobs green on the branch.

These six commits sit on three stacked branches, not yet on `master`, because
the audit gate fails without the dependency fix beneath them: #2 (the overrides),
#3 (C16/C17), #4 (C18/C19). Each was written to be rebased onto `master` once
the one below it lands.

## Unchanged from upstream

- `LICENSE` — the AGPL-3.0 text is byte-identical to the canonical version from
  gnu.org; only the upstream copyright header at the top is kept, as required.
- `NOTICE`, `COPYRIGHT`, `COMMERCIAL-LICENSE.md`, `TRADEMARK_POLICY.md` —
  upstream notices, kept unchanged.
- The 32 upstream release notes in `docs/CHANGELOG-1.*.md` — unchanged except
  for the TellerKlar name sweep in `55d78bb` (2026-12-06).

## Not yet done

- Queue-start receipt (`0x4445…0003`) wiring: `RECEIPT_CASE_START` exists in
  `fiskaltrust-de.constants.ts` but nothing sends it, so a queue has no start
  record. The daily-closing half of this item is done — wired on 2026-12-03
  (`de23abb`) and hardened on 2026-12-06. `RECEIPT_CASE_ZERO`,
  `RECEIPT_CASE_STOP` and `RECEIPT_CASE_CANCEL` are declared as well; only
  CANCEL is used today.
- The fork publishes no Google Play, Microsoft Store or CasaOS app-store listing;
  the README says so instead of linking upstream's.
- `logo.png` and `brand-lockup.png` were replaced in the fork-identity commit but
  were derivatives of the upstream assets. Superseded on 2026-12-10: the real
  TellerKlar mark was installed across every slot from the masters in `logo_de/`.
- ~~The fork's version number still says more than its code contains: `v1.54.0`
  and `v1.55.0` sit on a tree based on upstream 1.47.8, while upstream tags
  `v1.48.0`–`v1.52.0` exist in the repository but are not ancestors of `master`.~~
  **Superseded on 2026-12-25.** The numbering collision is gone: the fork carries
  its own line from `2.0.0` and states its base in `docs/upstream-base.md`
  instead of implying it. CasaOS still tracks `:edge`; the pin moves to `2.0.0`
  once that image is published. What remains open is the content, not the
  number: the upstream line 1.48–1.58 is still not merged, and the leftover
  upstream tags on `origin` (`v1.48.0`…`v1.52.0`) need the owner's go before
  deletion.
- ~~The KassenSichV receipt block is not printed.~~ **Done on 2026-12-25
  (`6443819`).** The TSE signature, QR content, TSE serial, transaction number and
  signature counter were stored on `FtReceipt` and served per order, but
  `escpos-receipt.ts` and `receipt.html.ts` printed only the UPI and VERI\*FACTU QR
  blocks, so a DE branch had to hand-write the TSE data onto the slip. Both
  printers now draw the block. Gating, verified in code rather than assumed:
  `fiscalBlocksFor()` in `orders.controller.ts` returns `tse: null` for a
  provisional bill and only calls `getReceiptData()` when `country === 'DE'`,
  which in turn yields data for a `SUBMITTED` SALE receipt only — so a FAILED row
  prints nothing and stays an `AVBelegabbruch` in the DSFinV-K export. Covered by
  `escpos-receipt.spec.ts` and `receipt.html.spec.ts`.
  Remaining fiscal item at the top of this list is the queue-start receipt.
- Cash-register (`Z_KASSE_ID`) management has no UI. Creating, renaming and
  deleting a register is API-only (`/api/v1/dsfinv-k/registers`), which is enough
  for the export but puts a prerequisite outside the settings screens a German
  operator already uses.
