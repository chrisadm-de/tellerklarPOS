import type { Metadata } from "next";
import { DocList, DocPage, DocSection } from "@/components/marketing/doc-page";
import { FORK } from "@/lib/fork";

export const metadata: Metadata = {
  title: "EU compliance notes — TellerKlar",
  description: "How TellerKlar's architecture relates to DSGVO/GDPR, KassenSichV fiscalization, and GOBD retention.",
};

export default function ComplianceEuPage() {
  return (
    <DocPage title="EU compliance notes" updated="20 December 2026">
      <DocSection heading="This is not legal advice">
        <p>
          This page explains how TellerKlar is built with reference to EU and
          German law, so a restaurant operator deploying it can have an informed
          conversation with their own advisor — it is not a legal opinion, a
          certification, or a substitute for review by a qualified lawyer,
          Steuerberater, or data-protection officer. Laws referenced here
          (DSGVO/GDPR, AO, KassenSichV, GOBD, UStG, BDSG) are current as of
          this page&rsquo;s last-updated date and may have changed since.
        </p>
      </DocSection>

      <DocSection heading="Rollen (who is who)">
        <p>
          TellerKlar is self-hosted software, not a cloud service Nodedr
          Infotech operates on your behalf. When a restaurant deploys
          TellerKlar on its own server, <strong className="text-foreground">
          that restaurant is the Verantwortlicher</strong> (controller, Art. 4
          No. 7 DSGVO) for the customer and staff personal data it collects
          through the app. Nodedr Infotech does not receive, store, or process
          that data on its own infrastructure in a self-hosted deployment, so
          it acts as the Hersteller (software producer) with no access to
          instance data. The fiskaltrust.Middleware acts as an
          Auftragsverarbeiter (processor, Art. 28) for receipt data it must
          process under the KassenSichV — the operator concludes its AV-Vertrag
          with fiskaltrust (the provider offers one directly).
        </p>
        <p>
          The full role table, plus the operator&rsquo;s obligations (Art. 13/14
          information duties, Art. 30 processing records, breach notification),
          is in <code>docs/DSGVO-TOMS.md</code> in the repository.
        </p>
      </DocSection>

      <DocSection heading="DSGVO — what the software supports">
        <p>
          TellerKlar&rsquo;s data model and controls a deploying restaurant can
          use to meet the Regulation:
        </p>
        <ul className="list-disc pl-6 space-y-2">
          <li>
            <strong>Betroffenenrechte (Art. 12&ndash;17):</strong> customer
            records (name, phone, order/visit history, loyalty points) are
            editable and deletable by any staff member with the{" "}
            <code>customers.manage</code> permission — supporting access
            (Art. 15), rectification and erasure (Art. 16/17) requests. The
            one-month response window (Art. 12(3)) and the access workflow are
            operator process obligations.
          </li>
          <li>
            <strong>Datensparsamkeit (Art. 5):</strong> only the fields the
            POS/CRM/loyalty features actually use are collected; guest
            table-session tokens are stored only as a SHA hash, never in
            plaintext.
          </li>
          <li>
            <strong>Art. 32 TOMs:</strong> bcrypt and PIN hashing with
            server-side session invalidation, rate-limited authentication,
            RBAC with branch scoping, an audit log that becomes
            pseudonymous when an account is deleted (SetNull), upload
            file-signature validation, and secrets sealed with AES-256-GCM —
            all verified in a security audit rather than just claimed.
          </li>
          <li>
            <strong>Datenschutz by default (Art. 25):</strong> guests can use a
            table without an account; buyer data is captured only for B2B
            invoices and stored as a snapshot, so later corrections happen via
            invoice correction rather than rewriting old documents (GOBD).
          </li>
          <li>
            <strong>Data residency:</strong> the whole stack runs on hardware
            the operator controls; external network outputs are fiskaltrust
            (receipt data), an optional SMTP provider, and an anonymous update
            check — no telemetry, no analytics.
          </li>
        </ul>
        <p>
          What TellerKlar does <em>not</em> provide out of the box: a built-in
          consent-capture flow, an automated in-app retention/deletion run
          (an operator API/SQL run is required — a template rule for stale
          guest accounts is in <code>docs/DSGVO-TOMS.md</code> § 3.2), and an
          automated breach-management workflow. These are organizational
          obligations the deploying restaurant needs to put in place itself.
        </p>
      </DocSection>

      <DocSection heading="KassenSichV and fiscal law (Germany)">
        <p>
          Every paid sale of a German branch is signed by a TSE via the
          fiskaltrust.Middleware (§ 146a AO). Branch-level configuration lives
          in Settings → fiskaltrust (requires <code>settings.manage</code>) and
          can be verified with a health check; the access token is stored
          AES-256-GCM sealed. TellerKlar does not replace the operator&rsquo;s
          Finanzamt registration (Eröffnungsanzeige) or the TSE provider
          contract — <strong className="text-foreground">implemented, not
          certified</strong>.
        </p>
        <p>
          Fiscal records (<code>FtReceipt</code>) and invoices are not
          deletable until the ten-year AO retention period ends — the DSGVO
          exception in Art. 17(3)(b) applies. A double-entry accounting journal
          export (CSV/XLSX) can be handed to your Steuerberater. Decommissioned
          cash registers require TSE-Aussonderung (§ 146a(4) AO), an operator
          duty. The DSFinV-K audit export is available at{" "}
          <code>GET /api/v1/dsfinv-k/export</code>: a ZIP of the twenty CSV
          tables plus <code>index.xml</code> and the GDPdU DTD (taxonomy 2.4),
          streamed to the auditor without a stored artifact and audited on
          every call. It needs a configured cash register (<code>Z_KASSE_ID</code>)
          and a closed business day, because the format groups by
          Kassenabschluss; the TSE&rsquo;s own export comes from the TSE provider
          via the fiskaltrust portal, not from this software. Design notes:{" "}
          <code>docs/DSGVO-TOMS.md</code> § 6 and <code>docs/dsfinv-k.md</code>.
          B2B invoices support XRechnung per EN 16931 (§ 14 UStG); sequential
          numbering and HSN/SAC specifics for your registration should be
          confirmed with your Steuerberater.
        </p>
      </DocSection>

      <DocSection heading="Other EU markets">
        <p>
          Spain&rsquo;s VERI\*FACTU (RD 1007/2023) chain-and-report module is
          implemented in this codebase but <strong className="text-foreground">
          not certified</strong>, and the producer&rsquo;s Declaración
          Responsable has not been issued — do not tell a customer it is
          compliant until both are done (see <code>docs/verifactu.md</code>).
          The Greek myDATA module was removed from this fork. For other EU
          countries the DSGVO sections apply; local fiscal rules are out of
          scope for this page.
        </p>
      </DocSection>

      <DocSection heading="Questions">
        <p>
          For questions about this software&rsquo;s architecture or security
          posture,{" "}
          <a href={FORK.issuesUrl} className="text-primary underline underline-offset-4">
            open an issue on GitHub
          </a>
          . For questions about your own restaurant&rsquo;s legal obligations as
          a Verantwortlicher or under the KassenSichV / GOBD, please consult a
          qualified lawyer or Steuerberater — this page cannot answer those for
          your specific situation.
        </p>
      </DocSection>
    </DocPage>
  );
}
