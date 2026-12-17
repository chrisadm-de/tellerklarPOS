# Risiko- und Änderungsmanagement
<!-- qms: id=QMS-19 version=1.0 stand=2026-12-17 autor=CChristinidis freigabe=CChristinidis naechste-pruefung=2027-12-17 -->

Dieses Dokument regelt den Umgang mit Risiken und Chancen (ISO 9001:2015, 6.1) und die
Planung von Änderungen (6.3). Es ergänzt die Dokumentenlenkung (QMS-18) und die
Freigabe von Releases (8.6).

## 1. Warum ein Register und nicht drei

Sicherheitsrisiken sind im Projekt bereits vorbildlich erfasst (docs/BSI-HARDENING-2026-12.md,
SECURITY-AUDIT-REPORT.md, docs/AUDIT-2026-11.md). Prozess- und Geschäftsrisiken waren es nicht.

Ein zweites Register für die fehlenden Kategorien wäre der falsche Weg: Risiken konkurrieren
um dieselbe Aufmerksamkeit und dieselben Ressourcen. Getrennte Listen führen dazu, dass die
eine gepflegt und die andere vergessen wird. Deshalb **ein** Register mit einer Typ-Spalte.

| Typ | Bedeutung | Beispiel |
|---|---|---|
| `technisch` | Funktions-, Sicherheits- oder Datenrisiko | unverschlüsselte Backups |
| `prozess` | Risiko aus Arbeitsweise, Wissen, Organisation | Wissen hängt an einer Person |
| `geschäftlich` | Risiko aus Markt, Abhängigkeiten, Wettbewerb | Rückstand zum Upstream |

Das BSI-Register bleibt bestehen und ist die **Detailquelle** für technische
Sicherheitsbefunde. Es wird nicht dupliziert: jeder Sicherheitsbefund, der eine
Managemententscheidung braucht, erhält einen Verweis aus dem Risikoregister.

## 2. Bewertung

`docs/register/qms-risiken.csv`, eine Zeile je Risiko.

| Spalte | Bedeutung |
|---|---|
| `Eintritt` | Wahrscheinlichkeit 1 (selten) bis 5 (fast sicher) |
| `Auswirkung` | Schaden 1 (gering) bis 5 (existenzbedrohend) |
| `Score` | Produkt aus beiden, 1 bis 25 |
| `Restrisiko` | Score nach Wirksamkeit der Maßnahme |
| `Entscheidung` | `reduzieren`, `akzeptieren`, `vermeiden`, `übertragen` |
| `Prüfung` | Datum der nächsten Bewertung |

Die Skala ist bewusst grob. Eine 5×5-Matrix ist in einem kleinen Team belastbarer als jede
Verfeinerung, weil sie in einem Satz erklärbar bleibt.

**Schwellen:**

| Score | Bedeutung | Konsequenz |
|---|---|---|
| ≥ 15 | rot | Behandlung vor dem nächsten Release; Fortschritt in der Managementbewertung |
| 8–14 | gelb | Maßnahme mit Verantwortlichem und Termin |
| ≤ 7 | grün | beobachten, jährliche Neubewertung |

## 3. Akzeptanz ist eine Entscheidung, kein Schweigen

Ein Risiko ohne Maßnahme ist nur dann zulässig, wenn die Akzeptanz **ausdrücklich** erfolgt:

- Das Risiko steht mit `Entscheidung = akzeptieren` im Register.
- `Verantwortlich` nennt, wer die Konsequenz trägt.
- `Prüfung` nennt, wann neu bewertet wird — eine Akzeptanz ohne Verfallsdatum ist keine.

Der Satz „bewusst nicht geändert, weil sonst bestehende Installationen nicht mehr starten"
(docs/BSI-HARDENING-2026-12.md, `secret-box.ts`) ist eine gute technische Begründung, aber
keine Risikoakzeptanz: niemand hat aufgeschrieben, wie groß das Risiko ist, wer es trägt und
wann es neu bewertet wird. Solche Sätze erhalten künftig einen Registereintrag.

## 4. Wesentliche Änderungen

Eine Änderung ist wesentlich, wenn mindestens eines zutrifft:

- Datenbankmigration, besonders mit `DROP`, `ALTER TYPE` oder `RENAME`
- neue oder geänderte Abhängigkeit, einschließlich `overrides`
- Berührung des Auslieferungspfads: Authentifizierung, Geldbeträge, `:edge`, Release-Workflow
- Änderung an einem gelenkten Dokument (QMS-18)
- Änderung an einem Sicherheits- oder Datenschutzverfahren

Nicht wesentlich und ohne Vermerk: Tippfehler, Tests, Formatierung, Fachdokumentation ohne
QMS-Bezug. Ohne diese Grenze wird das Verfahren bürokratisch und wird nicht gelebt.

## 5. Nachweis je Änderung

### 5.1 Im Pull Request

Drei Felder im PR-Template (`.github/PULL_REQUEST_TEMPLATE.md`): Migrationsart, Rückfallweg
und ob der Auslieferungspfad berührt wird. Sie sind Pflicht für wesentliche Änderungen und
werden für Dokumentation und Tests ausgelassen.

### 5.2 Vor dem Release

Ein Release-Vermerk unter `docs/releases/vX.Y.Z.md` mit:

| Feld | Inhalt |
|---|---|
| Umfang | Commits und PRs seit dem letzten Vermerk |
| Auslieferungspfad | Wird `:edge` umgehängt? Werden Images gebaut? |
| Migrationen | Anzahl, davon irreversibel, mit Namen |
| Risikobezug | Betroffene Registereinträge und ihr Restrisiko |
| Rückfallweg | Vorheriger Tag, vorheriges Image, oder „keiner möglich" mit Begründung |
| Prüfnachweis | CI-Lauf, Testzahlen aus `docs-generated/METRICS.md` |
| Freigabe | Wer, mit Datum |

Der Vermerk ist der Nachweis für 8.6 (Freigabe) und 6.3 (Änderungsplanung) in einem
Dokument. Er ist kurz zu halten: eine Seite, sonst wird er nicht geschrieben.

## 6. Prüfung des Registers

- **Halbjährlich:** alle Einträge, unabhängig vom Termin.
- **Anlassbezogen:** nach einem Sicherheitsvorfall, einem Auditbefund mit Schweregrad hoch,
  oder wenn ein Eintrag seine Schwelle überschreitet.
- **Jährlich:** im Rahmen der Managementbewertung (9.3) als Ganzes.

Ein überfälliger Prüftermin ist ein Arbeitsauftrag, kein Merge-Blocker — dieselbe Logik wie
bei der Dokumentenlenkung.
