# Kompetenz und externe Anbieter
<!-- qms: id=QMS-20 version=1.0 stand=2026-12-17 autor=CChristinidis freigabe=CChristinidis naechste-pruefung=2027-12-17 -->

Dieses Dokument regelt Kompetenz (ISO 9001:2015, 7.2) und die Steuerung extern
bereitgestellter Prozesse, Produkte und Dienstleistungen (8.4).

## 1. Warum zwei Register und nicht eines

7.2 fragt nach Menschen, 8.4 nach Zulieferern. Die Nachweise sind grundverschieden:
Kompetenz belegt man über Taten und Ergebnisse, einen Lieferanten über Kriterien und
Bewertung. Ein gemeinsames Dokument würde beides verwässern.

Gemeinsam ist nur die Logik: **prüfen, festhalten, warum es akzeptabel ist, und wann neu
geprüft wird.** Genau das fehlte in beiden Fällen — geprüft wurde bereits.

## 2. Kompetenz (7.2)

### 2.1 Was als Nachweis gilt

Die Norm verlangt keine Zertifikate. Sie verlangt, dass Kompetenz bestimmt, sichergestellt
und belegt wird. In diesem Projekt gilt daher:

| Nachweisart | Warum sie zählt |
|---|---|
| Laufende Testsuite mit dokumentiertem Ergebnis | zeigt, dass die Tätigkeit beherrscht wird |
| Review-Historie mit fachlicher Auseinandersetzung | zeigt Urteilsvermögen, nicht nur Ausführung |
| Fachdokument mit Begründung und verworfenen Alternativen | zeigt Verständnis der Materie |
| Auditbericht mit Befund und Verifikation | zeigt methodisches Vorgehen |
| Externe Gegenzahlung (Steuerberater, Datenschutzprüfung) | zeigt, wo die eigene Sicht endet |

Ein Seminar-Zertifikat ist ausdrücklich **kein** bevorzugter Nachweis: es belegt Teilnahme,
nicht Können. Wo es einen Nachweis gibt, der das Können zeigt, wird dieser vorgezogen.

### 2.2 Register

`docs/register/qms-kompetenzen.csv`, eine Zeile je Tätigkeit.

| Spalte | Bedeutung |
|---|---|
| `Benoetigte Kompetenz` | Werkzeuge und Fachgebiete |
| `Nachweisart` | wodurch die Kompetenz belegt wird |
| `Vorhandener Nachweis` | die konkrete Fundstelle mit Zahl |
| `Ist-Stand` | `belegt`, `belegt mit Einschränkung`, `im Aufbau`, `nicht belegt` |
| `Luecke` | was fehlt, in einem Satz |
| `Massnahme` | was die Lücke schließt |

Ein Eintrag mit `nicht belegt` ist kein Versäumnis, sondern eine ehrliche Bestandsaufnahme.
Er wird nur dann zum Problem, wenn er ohne Maßnahme und Termin stehen bleibt.

### 2.3 Einarbeitung

Der Nachweis für 7.2 ist erst vollständig, wenn eine zweite Person die Tätigkeit ausüben
kann. Solange das nicht belegt ist, bleibt R-01 im Risikoregister rot.

`docs/DEVELOPER-ONBOARDING.md` ist der Weg dorthin: von der Installation über den ersten
grünen Testlauf bis zur ersten reviewten Änderung. Der Test ist nicht das Dokument, sondern
dass jemand es ohne Rückfragen durchlaufen konnte.

### 2.4 Grenze bei Solo-Betrieb

Bei einer handelnden Person ist 7.2 für die eigene Kompetenz erfüllbar, für die Vertretung
nicht. Ein Auditor akzeptiert das, wenn es **benannt** ist — Registereintrag K-10 und
Risiko R-01 sind diese Benennung. Verschweigen wäre die eigentliche Abweichung.

## 3. Externe Anbieter (8.4)

### 3.1 Größenordnung und warum gestuft wird

Gemessen am 2026-12-17 mit `pnpm licenses list --prod --json`: **538 Paket-Versionen im
Produktionsbaum**, 1225 insgesamt inklusive Entwicklungsabhängigkeiten.

8.4.1 verlangt Kriterien für Auswahl, Bewertung und Überwachung — keine Einzelakte je Paket.
Eine einheitlich angewandte Policy ist ein zulässiges Kriterium. Deshalb drei Klassen:

| Klasse | Umfang | Behandlung |
|---|---|---|
| **A** | 14 Einträge (Rahmen, Auth, Datenbank, Laufzeit, Registry, Upstream) | Steckbrief, jährliche Bewertung, benannter Verantwortlicher |
| **B** | die übrigen Produktionspakete | Lizenz-Allowlist, Audit-Gate, SBOM, Dependabot |
| **C** | rund 687 Entwicklungsabhängigkeiten | Audit; keine Lizenzprüfung im Auslieferungsumfang |

Ein Paket steigt in Klasse A, wenn es den Authentifizierungspfad, Geldbeträge, die
Datenhaltung, die Laufzeitumgebung oder die Auslieferung berührt.

### 3.2 Bewertungskriterien für Klasse A

| Kriterium | Frage |
|---|---|
| Wartungszustand | Gibt es Releases im letzten Jahr? Mehr als eine Maintainer-Person? |
| Sicherheitshistorie | Offene Advisories? Wie schnell wurde zuletzt gepatcht? |
| Lizenz | Mit AGPL-3.0 vereinbar? Copyleft im Auslieferungspfad? |
| Ersetzbarkeit | Wie groß wäre der Aufwand, das Paket zu tauschen? |
| Kritikalität | Was bricht, wenn es ausfällt oder kompromittiert wird? |

Bewertung: `freigegeben`, `freigegeben mit Auflage`, `freigegeben mit Befund`,
`nicht freigegeben`. Eine Auflage ohne Termin ist keine Auflage.

### 3.3 Lizenz-Allowlist

Zulässig ohne Rückfrage: **MIT, MIT-0, Apache-2.0, ISC, BSD-2-Clause, BSD-3-Clause,
BlueOak-1.0.0, 0BSD, Zlib, PostgreSQL**.

Rückfrage erforderlich: LGPL, MPL, EPL, CC-BY, „Unknown", alles mit GPL/AGPL im
Auslieferungspfad. Die Rückfrage ist eine Zeile im Lieferantenregister mit Begründung,
kein Anwaltsgutachten.

**Stand 2026-12-17** (gemessen mit `pnpm licenses list --prod --json`, 538 Paket-Versionen,
17 verschiedene Lizenzangaben):

| Lizenz | Anzahl | Behandlung |
|---|---|---|
| MIT | 410 | zulässig |
| Apache-2.0 | 62 | zulässig |
| ISC | 36 | zulässig |
| BSD-3-Clause / BSD-2-Clause | 9 / 4 | zulässig |
| BlueOak-1.0.0 | 6 | zulässig |
| MIT-0, 0BSD, (MIT AND Zlib), (MIT AND ISC) | je 1 | zulässig |
| (AFL-2.1 OR BSD-3-Clause) — `json-schema` | 1 | zulässig über die BSD-Option |
| (BSD-3-Clause OR GPL-2.0) — `node-forge` | 1 | zulässig über die BSD-Option |
| (MIT OR GPL-3.0-or-later) — `jszip` | 1 | zulässig über die MIT-Option |
| CC-BY-4.0 — `caniuse-lite` | 1 | zulässig: Build-Daten, nicht ausgeliefert |
| Python-2.0 — `argparse` | 1 | zulässig: permissiv, keine Copyleft-Pflicht |
| LGPL-3.0-or-later — `@img/sharp-libvips-linux-x64` | 1 | freigegeben mit Begründung: unverändert mitgeliefertes Binary, kein Linking-Konflikt mit AGPL |
| **Unknown — `pause@0.0.1`** | 1 | **offen: R-12** |

Dual-Lizenzen („A OR B") werden über die permissivere Option bewertet; das ist zulässig und
muss nicht verhandelt werden. Die drei „OR GPL"-Fälle sind damit unkritisch.

### 3.4 Automatik statt Fleißarbeit

| Mechanismus | Wirkung |
|---|---|
| `pnpm audit --prod --audit-level moderate` in CI | blockiert bekannte Schwachstellen |
| Lizenz-Gate in CI | blockiert Lizenzen außerhalb der Allowlist |
| SBOM je Release (`pnpm sbom --sbom-format cyclonedx --prod`) | beantwortet „was ist in dieser Version" ohne Lockfile-Lektüre |
| `dependabot.yml` | Advisories kommen als PR, nicht als Überraschung |

Ohne diese vier verkommt das Register zur Liste, die niemand liest.

### 3.5 Der Upstream ist ein Lieferant

`Raktim94/nodedr-restaurant-pos` ist die Herkunft dieses Forks und damit ein Lieferant im
Sinne von 8.4. Der Rückstand ist ein Überwachungsergebnis und gehört mit Zahl ins Register
(S-13). Am 2026-12-17: **211 Commits**.

## 4. Prüfung

Beide Register werden jährlich vollständig geprüft, Klasse-A-Lieferanten zusätzlich bei
jedem Hauptversionswechsel oder Advisory. Ein überfälliger Termin ist ein Arbeitsauftrag,
kein Merge-Blocker — dieselbe Logik wie bei der Dokumentenlenkung (QMS-18).

## 5. Verhältnis zu anderen Verfahren

| Verfahren | Überschneidung |
|---|---|
| QMS-18 Dokumentenlenkung | beide Register sind selbst gelenkte Dokumente |
| QMS-19 Risiko- und Änderungsmanagement | Lieferantenbefunde werden zu Risiken (R-06, R-12); Änderungen an Klasse-A-Paketen brauchen einen Release-Vermerk |
| 9.2 Internes Audit | prüft, ob dieses Verfahren gelebt wird |
| 9.3 Managementbewertung | bewertet die Ergebnisse aus beiden Registern |
