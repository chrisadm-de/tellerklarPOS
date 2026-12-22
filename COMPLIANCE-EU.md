# EU / Germany compliance notes (TellerKlar)

Last updated 20 December 2026. Replaces COMPLIANCE-INDIA.md for EU-oriented deployments (DE fork).

## This is not legal advice

This document explains how TellerKlar is built with reference to EU and German law, so a restaurant operator deploying it can have an informed conversation with their own advisor — it is not a legal opinion, a certification, or a substitute for review by a qualified lawyer, tax advisor (Steuerberater), or data-protection officer. Laws referenced here (DSGVO/GDPR, AO, KassenSichV, GOBD, UStG, BDSG) are current as of this document's last-updated date and may have changed since.

## Rollen (who is who)

| Rolle | Who | Obligations |
|---|---|---|
| **Verantwortlicher** (Art. 4 Nr. 7 DSGVO) | The operator of the TellerKlar instance (restaurant/group). | Information duties (Art. 13/14), deletion concept, data-subject rights, Art. 30 processing records, breach notification (Art. 33/34). |
| **Auftragsverarbeiter** (Art. 28) | 1. The server host (in self-hosting: the operator itself). 2. **fiskaltrust** as TSE/Middleware operator — processes receipt data mandatorily (KassenSichV/§ 146a AO). 3. Optional SMTP provider. | DPA/AV-Verträge; fiskaltrust and SMTP providers offer them directly. |
| **Hersteller** (software producer) | This software (TellerKlar fork). | Product TOMs, data-sparing defaults, KassenSichV manufacturer duties (§ 146a AO); no access to instance data. |

## DSGVO — what the software supports

- **Rechtsgrundlagen and data categories:** staff data (contract, § 26 BDSG), customer/loyalty data (consent for marketing / legitimate interest for the account), delivery addresses, guest table-session grants (hashed tokens only, datensparsam per § 165 TDDDG), fiscal records (legal duty), invoices (legal duty). Full table with models and legal bases: `docs/DSGVO-TOMS.md` § 2.
- **Betroffenenrechte (Art. 12–17):** customer records are editable and deletable by staff with the `customers.manage` permission (`DELETE` cascades cleanly); access (Art. 15) is served via export + SQL/API query — there is no dedicated self-service endpoint. Response window is 1 month (Art. 12(3)) and is an operator process obligation. Guest order sessions store only a SHA-hash of the bearer token, so no plaintext credential is exposed.
- **Art. 32 TOMs in the product:** bcrypt/PIN hashing with server-side session invalidation, rate-limited auth, RBAC with branch scoping (`UserBranch`, `BranchAccessService`), AuditLog with pseudonymization on account deletion (SetNull), file-type validation, secrets sealed with AES-256-GCM, no telemetry/analysis channels, server-side money calculations. Full verified list: `docs/DSGVO-TOMS.md` § 4; independent audit: `SECURITY-AUDIT-REPORT.md`, `docs/AUDIT-2026-11.md`.
- **Datenschutz by default (Art. 25):** guests can use a table without an account; invoice buyer data is captured only for B2B invoices and stored as a snapshot — later corrections happen via invoice correction, not by rewriting old documents (GOBD).
- **Data residency:** the entire stack (Postgres, API, web app) runs on hardware the operator controls; external outputs are fiskaltrust (receipt data), optional SMTP, and an anonymous update check only.
- **What the software does NOT provide out of the box:** consent-capture flow, automated in-app retention/deletion runs (an operator API/SQL run is required; a possible rule template is in `docs/DSGVO-TOMS.md` § 3.2), automated breach-management workflow. Backups run on a schedule but do not rotate automatically.

## Steuer- und Kassenrecht (DE)

- **KassenSichV / § 146a AO:** every paid sale of a German branch is signed by a TSE via the fiskaltrust.Middleware; a DE branch's fiskaltrust connection can be verified with a health check (Settings → fiskaltrust, requires `settings.manage`). TellerKlar does not replace the operator's Finanzamt registration (Eröffnungsanzeige) or the TSE provider contract — **implemented, not certified**.
- **Aufbewahrung (§ 147 AO, GOBD):** fiscal records (`FtReceipt`, invoices) are **not deletable** until the 10-year retention period ends (GDPR exception Art. 17(3)(b)); accounting journal export (`GET /api/v1/accounting/export/journal?from=&to=&format=csv|xlsx`) can be handed to the accountant. Decommissioned cash registers require TSE-Aussonderung (§ 146a(4) AO) — operator duty.
- **Rechnungen (§ 14 UStG, XRechnung):** B2B outgoing invoices carry a buyer-data snapshot and XRechnung support per EN 16931; receipts show branch VAT ID and itemized tax breakup. Sequential numbering / HSN-SAC specifics for your individual registration should be confirmed with your Steuerberater.
- **DSFinV-K export:** implemented (`GET /api/v1/dsfinv-k/export?branchId=&from=&to=`), producing the ZIP with the twenty CSV tables plus `index.xml` and the GDPdU DTD (taxonomy 2.4). It requires `accounting.manage` **and** `data.export`, streams every file without persisting an artifact, and writes one `dsfinv_k.exported` audit entry per call with actor, register, period and closing count. Prerequisite is a configured cash register (Kasse, `Z_KASSE_ID`) per branch and a closed business day — the export groups by Kassenabschluss, as the format requires. What the export cannot supply is the TSE's own export: the auditor's TSE data package (`.tar`) comes from the TSE provider via the fiskaltrust portal, not from this software. Design notes: `docs/DSGVO-TOMS.md` § 6, operating guide: `docs/dsfinv-k.md`.

## EU-Marktkontext (beyond Germany)

- **Spain (VERI\*FACTU, RD 1007/2023):** implemented in this codebase (chained unalterable log, mTLS reporting to AEAT) but **not certified**; no *Declaración Responsable* issued — do not tell a customer it is compliant until both are done. Details: `docs/verifactu.md`.
- **Greece (myDATA):** module was removed from this DE fork; no GR operation.
- Other EU countries: the general DSGVO sections apply; local fiscal rules are out of scope for this document.

## Questions

For questions about this software's architecture or security posture, [open an issue on GitHub](https://github.com/chrisadm-de/tellerklarPOS/issues). For questions about your specific legal obligations (DSGVO roles, GOBD, KassenSichV), please consult a qualified lawyer or Steuerberater — this document cannot answer those for your individual situation.
