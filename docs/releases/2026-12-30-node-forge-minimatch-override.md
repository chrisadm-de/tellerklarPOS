# Änderungsvermerk 2026-12-30 — node-forge- und minimatch-Override

Anwendung von docs/QMS-RISIKO-UND-AENDERUNGSMANAGEMENT.md, Abschnitt 5.2. Zweiter Fall
nach dem semver-Override vom 2026-12-17.

## Anlass

Der CI-Lauf 52734941725 auf `5eca6532` (2026-12-30) fiel im Schritt
`Dependency audit (production)` durch: 31 Befunde, davon 13 hoch. `master` selbst war am
2026-12-27 um 16:43 auf `cd3b63f8` noch grün — die Advisories sind danach veröffentlicht
worden, der Baum hat sich nicht geändert.

Nach Schweregrad und Erreichbarkeit bleiben zwei Ursachen übrig; alles andere war bereits
durch bestehende Overrides abgedeckt:

| Paket | Schwere | Advisory | Gepatcht ab | Weg in den Baum |
|---|---|---|---|---|
| `node-forge` | high | GHSA-w9q8-q27m-pgqx (TLS-Client-Zertifikat-Bypass über Session-Resumption) u. a. | 1.4.5 / 1.4.6 / 1.5.0 | direkte Abhängigkeit von `apps/backend` |
| `minimatch` | moderate | GHSA-p9q2-3w37-w9wr (superlineare CPU-Last in `mergeRows`) | 11.0.25 | `archiver` → `archiver-utils` / `readdir-glob` → `glob` |

Die bestehenden Overrides erlaubten die verwundbaren Versionen: `node-forge: ^1.4.3`
löste auf 1.4.4 auf, `minimatch: ^11.0.10` auf 11.0.12.

## Änderung

Zwei Overrides in `pnpm-workspace.yaml`:

```yaml
node-forge: ^1.6.0
minimatch: ^11.0.31
```

Beide Linien sind einfach besetzt (je eine Version im Lockfile), deshalb ein Blanket-Pin
statt eines Bereichs-Overrides — anders als beim semver-Fall, wo 6.x und 7.x koexistierten.

`pnpm-lock.yaml`: 43 Zeilen, `node-forge@1.4.4` → `1.6.0`, `minimatch@11.0.12` → `11.0.31`.
pnpm hat `minimatch@11.0.31` selbst in `minimumReleaseAgeExclude` eingetragen.

## Auslieferungspfad

**Berührt.** `pnpm-workspace.yaml` und `pnpm-lock.yaml` stehen in den `paths` von
`.github/workflows/docker-publish.yml`. Ein Push auf `master` baut die Images neu und setzt
`:edge` um — den Tag, auf den `casaos/docker-compose.yml` zeigt.

## Migrationen

Keine.

## Prüfnachweis

| Prüfung | Ergebnis |
|---|---|
| `pnpm audit --prod --audit-level moderate` | **1 low, Exit 0** (vorher 31 Befunde, Exit 1) |
| `node scripts/dev/docctl.mjs licenses` | bestanden |
| SBOM (CycloneDX) | erzeugt, 1310 Einträge |
| `pnpm -r typecheck` | 3 von 3 Paketen sauber |
| Backend Lint (`eslint src test`) | 0 Fehler |
| Web Lint (`eslint .`) | 0 Fehler, 1 vorbestehende Warnung (`DocList` in `docs/compliance-eu/page.tsx`, unverändert seit `master`) |
| Backend Unit-Tests | 1137 von 1150 bestanden, 13 übersprungen, 128 von 129 Suiten |
| Web-Tests | 149 von 149 bestanden |

Zusätzlich gezielt geprüft, weil der Versionssprung Verhalten ändern könnte:

| Test | Warum | Ergebnis |
|---|---|---|
| `src/modules/verifactu` (4 Suiten, 23 Tests) | `node-forge` parst dort die PKCS#12-Zertifikate für die AEAT-Signatur | grün gegen 1.6.0 |
| `src/backup` + `src/modules/dsfinv-k` (3 Suiten, 50 Tests) | nutzen `archiver`, unter dem `minimatch` hängt | grün gegen 11.0.31 |

Die Testzahlen sind gegenüber dem Stand vor der Änderung unverändert.

## Rückfallweg

`git revert` des Commits, danach `pnpm install --lockfile-only`. Alternativ das vorherige
Image über `:sha-<commit>` des Vorgängerstands.

**Einschränkung:** Ein Rückfall stellt den roten Audit-Zustand wieder her — er behebt die
Ursache nicht. Sinnvoll nur, wenn der Override selbst ein Problem verursacht.

## Risikobezug

Registerstand aus `docs/register/qms-risiken.csv`, nicht geschätzt:

| Eintrag | Score | Restrisiko | Wirkung dieses Vermerks |
|---|---|---|---|
| R-03 (CasaOS bekommt ungeprüften master) | 16 | 8 | unverändert — dieser Commit nutzt den Pfad, er verbessert ihn nicht |
| R-06 (Sicherheitslücken werden spät geschlossen) | 12 | 6 | **unverändert.** Der Score sinkt hier nicht: die Ursache ist das fehlende `dependabot.yml`, nicht dieser einzelne Override. Der Fall belegt R-06 sogar — `master` war am 27.12. grün und wurde am 30.12. ohne Codeänderung rot, allein durch neu veröffentlichte Advisories |
| R-08 (kein eigener Versions-Tag) | 12 | 6 | unverändert |
| R-12 (Paket ohne Lizenzangabe im Auth-Pfad) | 9 | 4 | unverändert — `pause` bleibt offener Befund |

Das Register selbst wird von diesem Commit **nicht** verändert; die Werte sind der
aktuelle Stand zum Abgleich, keine Neubewertung.

## Offen

- `dependabot.yml` fehlt weiterhin, obwohl `dependabot-auto-merge.yml` existiert. Genau
  dieser Fall — Advisory ohne Codeänderung macht `master` rot — wäre die Aufgabe, die
  Dependabot übernommen hätte. Der Workflow läuft bei jedem PR und scheitert mit
  `startup_failure` (0 Jobs); das ist ein eigener Befund und nicht Teil dieses Vermerks.
  Solange das fehlt, wiederholt sich dieser Vermerk bei jedem neuen Advisory.
- Die `pause: Unknown`-Lizenz aus dem Lizenz-Gate bleibt offener Befund R-12.

## Freigabe

| Feld | Wert |
|---|---|
| Freigegeben durch | offen — Auftrag des Repository-Eigentümers vom 2026-12-30 (Push und CI-Grün) |
| Datum | 2026-12-30 |
| Grundlage | Der Audit ist ein CI-Gate; ohne diesen Override bleibt der PR blockiert |
