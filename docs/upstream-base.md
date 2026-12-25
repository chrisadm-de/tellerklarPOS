# Upstream-Basis und Versionslinie

Stand: 2026-12-25

Diese Datei beantwortet die Frage, die eine Versionsnummer allein nicht
beantwortet: **Auf welchem Upstream-Stand steht dieser Fork, und was bedeutet
seine eigene Versionsnummer?**

## Die Tatsache, die die Nummer nicht ausdrückt

Der Merge-Base von `master` und `upstream/master` ist **`v1.47.8`**
(`d15d6766`, Release 2026-12-05). Alle Upstream-Tags danach — `v1.48.0` bis
`v1.58.3` — sind **keine Vorfahren** von `master`. Nachprüfbar mit:

```sh
git merge-base master upstream/master | xargs git describe --tags
git merge-base --is-ancestor v1.52.0 master && echo ja || echo nein
```

Der Fork hat seit diesem Punkt 175 eigene Commits gemacht (deutsche
Fiskalisierung, DSFinV-K-Export, XRechnung, QMS) und dabei Sicherheits- und
Funktionsfixes aus der Upstream-Linie 1.48–1.58 nicht übernommen. Bekannte
offene Punkte: Menü-Throttle (`c269f53`), Login-Timing-Angleichung
(`35b4d00b`), AI-Payload-Validierung (`5e8245a8`), Next.js-Update auf 16.5.3
(hier: 16.4.5).

**Konsequenz:** Eine Versionsnummer dieses Forks sagt etwas über den Fork, nicht
über den Upstream-Produktstand. Wer 1.55.0 liest und „Upstream 1.55.0" erwartet,
bekommt weniger und anderes.

## Entscheidung: eigene Major-Linie ab 2.0.0

Der Fork führt seine Versionsnummer ab jetzt auf einer eigenen Linie und
veröffentlicht **keine** Nummern mehr, die mit Upstream-Tags kollidieren.

Begründung, konkret:

- **Semantik stimmt.** 2.0.0 sagt „eigene Linie", nicht „Upstream 1.55.0 plus
  Patches". Die Upstream-Basis steht hier, nicht in der Nummer.
- **Bedienwerkzeuge bleiben unverändert gültig.** `VERSION_RE` (`^\d+\.\d+\.\d+$`)
  in `updater/server.js`, `isPinned()`, der Downgrade-Schutz und die
  Debian-Versionssortierung akzeptieren und sortieren `2.0.0` ohne Sonderfall.
- **Kein Namensraum-Konflikt mehr.** `v1.48.0`–`v1.55.0` gehören Upstream; ein
  eigener Tag gleichen Namens auf einem anderen Commit macht
  `git fetch upstream --tags` kaputt („would clobber existing tag") und lässt
  `git clone --branch v1.52.0` Upstream-Code statt Fork-Code ausliefern.

Verworfen: `1.47.8-de.N` (wäre ehrlicher über die Basis, sortiert aber unter
1.55.0 — apt bräuchte `--allow-downgrades`, der Updater verweigerte den Weg ohne
`UPDATER_ALLOW_DOWNGRADE`, und `VERSION_RE` müsste gelockert werden).

## Zustand der Verbraucher (Consumer)

| Ort | Wert | Anmerkung |
|---|---|---|
| `package.json`, `apps/backend`, `apps/web`, `packages/types` | `2.0.0` | gesetzt am 2026-12-25 |
| `package-lock.json` | `2.0.0` | zwei Stellen (root + `packages[""]`) |
| `casaos/docker-compose.yml` | `x-casaos.version: 2.0.0`, `update_at: 2026-12-25` | Images noch `:edge`, siehe unten |
| `mobile/package.json`, `android/app/build.gradle` | `1.47.7` | **bewusst unverändert** — das ist die Android-App-Version im Play-Store-Track, keine Server-Version |
| `updater/testdata/digests.json` | `1.54.0` | **bewusst unverändert** — die Datei ist mit `update-signing.pub` signiert; eine geänderte Version macht die Signatur ungültig und den Test kaputt |
| `CITATION.cff` | kein `version`-Feld | beschreibt das Upstream-Projekt; Ergänzung wäre ein eigener Schritt |
| `README.md` „Upstream release notes" | beginnt bei 1.47.8 | Upstream-Historie, keine Fork-Versionsaussage — bleibt |

## CasaOS-Images: noch `:edge`, und warum

`casaos/docker-compose.yml` pinnt die drei Images weiterhin auf `:edge`.
Gepinnte Tags existieren in der GHCR-Namespace (`1.53.0`, `1.54.0`, `1.55.0`
für backend, web und updater), aber der jüngste davon ist **älter als master**.
Ein Pin auf `:2.0.0` vor dem ersten 2.0.0-Publish würde jede Installation über
die rohe Manifest-URL mit `manifest unknown` abbrechen.

Reihenfolge für den Umstieg:

1. `master` mit `2.0.0` mergen (setzt `:edge` auf den 2.0.0-Code).
2. `git tag v2.0.0 && git push origin v2.0.0` → `docker-publish.yml` baut
   `:2.0.0` und `:latest`, `sign`-Job legt `digests.json`/`.sig` ans Release.
3. Prüfen, dass `ghcr.io/chrisadm-de/tellerklar-{backend,web,updater}:2.0.0`
   existiert (anonymer Pull-Token, `tags/list`).
4. Erst dann die drei `image:`-Zeilen im CasaOS-Manifest auf `:2.0.0` stellen.
5. `.deb` per `workflow_dispatch` mit `version: 2.0.0` bauen — **nachdem**
   docker-publish grün ist, sonst scheitert der Install-Test an
   `manifest unknown`.

Schritt 5 ist die einzige Reihenfolge, die noch zählt: eine Dispatch-Version
pinnt genau diese Images. Ein Push auf `master`, der `packaging/deb/**`
berührt, baut dagegen seit 2026-12-25 ein **Snapshot-Paket**
`<package.json-Version>~edge.<sha>` mit `:edge`-Images (`deb.yml`) — es kann
also grün werden, ohne dass ein Release existiert, und `~edge` sortiert unter
der Release-Version, die es ablöst. Ein `master`-Push verschiebt weiterhin nur
`:edge`/`:sha-<commit>`, nie `:latest`; veröffentlicht wird nur per Dispatch mit
Version.

## CasaOS „Update now": behobener Fehler

`UPDATER_URL` im CasaOS-Manifest zeigte auf
`http://tellerklar-restaurant-pos-updater:8080`. Weder der Service-Key
(`updater`), noch `container_name` (`tellerklar-updater`), noch `hostname`
heißen so, und das Manifest setzt keine Netzwerk-`aliases` — der Name war allein
durch die Compose-Vorgabe `<projektname>-<service>` entstanden. Der Rebrand
`55d78bba` (2026-12-06) hat die URL von `nodedr-restaurant-pos-updater` auf
`tellerklar-restaurant-pos-updater` umbenannt, die Container aber auf
`tellerklar-updater`. Ergebnis: „Update now" schlug auf jeder CasaOS-Installation
mit einem DNS-Fehler fehl.

Behoben am 2026-12-25: `UPDATER_URL: "http://updater:8080"` — derselbe
Service-Name, den `docker-compose.yml` (Repo-Wurzel) und
`packaging/deb/docker-compose.yml` bereits benutzen.

Zweiter, dadurch sichtbarer Punkt: Der Updater verweigert Updates von
ungepinnten Tags (`isPinned('edge') === false` → „Refusing to convert … unpinned
tag") ohne `UPDATER_ALLOW_UNPINNED=true`. Solange CasaOS auf `:edge` läuft, ist
der Knopf also **korrekt verdrahtet, aber funktionslos** — er arbeitet erst,
sobald das Manifest auf einen `x.y.z`-Tag gepinnt ist. Das ist der sachliche
Grund, den Umstieg oben zügig zu machen; es ist kein zweiter Fehler.

## Offene Schritte (brauchen eine Freigabe des Eigentümers)

- **Tag-Namensraum aufräumen.** `origin` trägt `v1.48.0`, `v1.48.1`,
  `v1.49.0`–`v1.52.0` mit **Upstream-Objekten**, die nicht in `master` sind.
  Diese Tags lokal und remote zu löschen ist nicht rückholbar und deshalb
  ausdrücklich zurückgestellt; die Objekte bleiben über `upstream` erreichbar.
- **Upstream-Linie nachziehen** (Weg B): 443 Upstream-Commits bis `v1.58.3`
  gegen 175 Fork-Commits, 151 Konfliktdateien in einer Trockenrechnung
  (`git merge-tree`). Eigenes Vorhaben, nicht Teil dieser Änderung.
- **`CITATION.cff`** um eine `version`/`date-released`-Angabe für den Fork
  ergänzen, falls Zitationen des Forks gewünscht sind.
