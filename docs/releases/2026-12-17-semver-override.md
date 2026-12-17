# Änderungsvermerk 2026-12-17 — semver-Override (GHSA-rfgr-cjwv-66j6)

Erster Anwendungsfall von docs/QMS-RISIKO-UND-AENDERUNGSMANAGEMENT.md, Abschnitt 5.2.

## Anlass

Der CI-Lauf 50161970493 auf `a85713a` (2026-12-17) fiel im Schritt
`Dependency audit (production)` durch. Ursache: **GHSA-rfgr-cjwv-66j6**, veröffentlicht
2026-12-15 21:16 UTC, ReDoS in der Bereichsauswertung von `node-semver`.

Damit war `master` rot und der Pflicht-Check `CI gate` blockierte jede weitere Änderung.
Betroffen waren zwei Linien:

| Linie | Version | Konsumenten |
|---|---|---|
| 7.x | `semver@7.8.5` | `@nestjs/jwt`, `passport-jwt` → `jsonwebtoken`, `next` → `sharp` |
| 6.x | `semver@6.3.1` | `next` → `styled-jsx` → `@babel/core`, `node-exports-info` |

Beide Linien liegen im Authentifizierungspfad beziehungsweise im Build-Pfad.

## Änderung

Zwei bereichsbezogene Overrides in `pnpm-workspace.yaml`:

```yaml
"semver@>=7.0.0 <7.8.6": 7.8.6
"semver@>=6.0.0 <6.3.2": 6.3.2
```

Bereichsbezogen und nicht global: ein Blanket-Pin auf 7.8.6 hätte die 6.x-Konsumenten
(`node-exports-info`) auf eine Hauptversion gehoben, die sie nie angefordert haben.

`pnpm-lock.yaml`: 24 Zeilen geändert, `semver@6.3.1` und `semver@7.8.5` ersetzt.

## Auslieferungspfad

**Berührt.** `pnpm-workspace.yaml` und `pnpm-lock.yaml` stehen in den `paths` von
`.github/workflows/docker-publish.yml`. Ein Push auf `master` baut damit die Images neu und
setzt `:edge` um — den Tag, auf den `casaos/docker-compose.yml` (Zeilen 30, 95, 120) zeigt.

Folge: Installationen, die dem CasaOS-Manifest folgen, erhalten diese Änderung ohne
eigene Entscheidung. Das ist der in R-03 beschriebene Zusammenhang und der Grund, warum
dieser Vermerk existiert.

## Migrationen

Keine.

## Prüfnachweis

| Prüfung | Ergebnis |
|---|---|
| `pnpm audit --prod --audit-level moderate` | **No known vulnerabilities found** (Exit 0) |
| Backend Unit-Tests | 989 von 1002 bestanden, 13 übersprungen, 120 von 121 Suiten |
| Web-Tests | 145 von 145 bestanden |
| `node scripts/dev/docctl.mjs check` | 19 gelenkte Dokumente, 0 Fehler |

Die Testzahlen sind gegenüber dem Stand vor der Änderung unverändert (989/1002, 145/145),
der neue Abhängigkeitsbaum verändert also kein Verhalten.

## Rückfallweg

`git revert` des Commits, danach `pnpm install --lockfile-only`. Alternativ das vorherige
Image über `:sha-<commit>` des Vorgängerstands.

**Einschränkung:** Ein Rückfall stellt den roten Audit-Zustand wieder her — der Rückfall
behebt die Ursache nicht, er verschiebt sie. Der Rückfall ist nur sinnvoll, wenn der
Override selbst ein Problem verursacht.

## Risikobezug

| Eintrag | Vorher | Nachher |
|---|---|---|
| R-06 (Sicherheitslücken werden spät geschlossen) | 12 | 6 |
| R-03 (`:edge` liefert ungeprüften master) | 16 | 16 — unverändert, dieser Commit nutzt den Pfad sogar |
| R-08 (kein eigener Versions-Tag seit v1.47.8) | 12 | 12 — unverändert |

R-03 bleibt rot und wird durch diesen Commit **nicht** besser: er ist der Beleg dafür, dass
der Pinning-Schritt im CasaOS-Manifest der nächste notwendige Schritt ist.

## Offen

- **Versionsbenennung ungeklärt.** Der letzte eigene Tag ist `v1.47.8` (2026-12-05); die Tags
  `v1.48.0` bis `v1.53.0` stammen vom Upstream und liegen nicht auf dieser Linie. Seit
  `v1.47.8` sind 142 Commits ohne eigenen Tag auf `master` gelandet. Solange kein
  kollisionsfreier Namensraum festgelegt ist, trägt dieser Vermerk ein Datum statt einer
  Version (R-08).
- `dependabot.yml` fehlt weiterhin, obwohl `dependabot-auto-merge.yml` existiert.

## Freigabe

| Feld | Wert |
|---|---|
| Freigegeben durch | CChristinidis |
| Datum | 2026-12-17 |
| Grundlage | Auftrag des Repository-Eigentümers, Kenntnis der Image-Neubildung |
