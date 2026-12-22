# Update-Signatur und Digest-Pinning (M-23)

**Status: umgesetzt.** Der Updater zieht Bilder nur noch über den in einem
signierten Release-Asset genannten Digest. Was das schließt und was nicht,
steht unten unter „Grenzen" — bitte vor dem Betrieb lesen.

Hintergrund: Befund **A-09** aus dem ISO-9001-Readiness-Audit (Kapitel 8.5.2)
und der Eintrag `system/update.service.ts:87` in
`docs/BSI-HARDENING-2026-12.md`. Der Updater hat vorher einen **beweglichen
Tag** gezogen (`repo:1.54.0`); was dieser Tag bedeutete, entschied allein die
Registry.

## Wie es jetzt läuft

1. Der Backend-Prozess fragt den Sidecar `POST /v1/update {"version":"1.54.0"}`.
2. Der Sidecar lädt aus dem GitHub-Release `v1.54.0` zwei Dateien:
   `digests.json` und `digests.json.sig`.
3. Er prüft die Signatur über `digests.json` gegen den **im Image
   eingebetteten** Public Key (`/app/update-signing.pub`, `node:crypto`, keine
   zusätzliche Dependency).
4. Er prüft, dass `version` in der signierten Datei zur angefragten Version
   passt — sonst wäre eine gültige Signatur über eine **alte** Liste ein
   Replay.
5. Er zieht jedes Image als `repo@sha256:<index-digest>` und ersetzt die
   Container mit genau dieser Referenz.

`digests.json` sieht so aus:

```json
{
  "version": "1.54.0",
  "images": {
    "tellerklar-backend": "sha256:…",
    "tellerklar-web": "sha256:…",
    "tellerklar-updater": "sha256:…"
  }
}
```

Der Digest ist der **Index-Digest** des Multi-Arch-Manifests, nicht der einer
Plattform — sonst würde nur eine Architektur installiert. Die Engine löst ihn
selbst auf die passende Plattform auf (verifiziert: `docker manifest inspect`
und ein Pull über die Engine-API mit `fromImage=repo@sha256:…` liefern
denselben Digest zurück).

## Was geschlossen ist

- **Retagging in der Registry.** Ein überschriebenes `:1.54.0` fällt durch,
  weil nicht mehr der Tag, sondern der signierte Digest gezogen wird.
- **Gestohlenes GHCR-Token / kompromittierter Registry-Zugang.** Ohne den
  Signaturschlüssel lässt sich keine passende `digests.json` erzeugen.
- **Versehentliche Tag-Drift** (falscher Build unter richtigem Tag).
- **Replay einer alten, echt signierten Liste** auf eine andere Version.

## Grenzen — bitte nicht als „gelöst" lesen

- **Wer Schreibrecht auf dieses Repository hat, kann alles.** Er kann den
  Workflow ändern, mit demselben Schlüssel signieren und ein Release neu
  bauen. Das ist keine Lücke des Verfahrens, sondern die Definition des
  Vertrauensankers: der Anker ist das Repository, nicht die Registry. Der
  Gewinn ist, dass ein Angriff jetzt **volles Repo-Schreibrecht** braucht statt
  nur Registry-Zugang.
- **Der private Schlüssel liegt als CI-Secret `UPDATE_SIGNING_KEY`.** Wer ihn
  erbeutet, kann gültige Listen für beliebige Digests erzeugen. Rotation =
  neues Schlüsselpaar, neues `updater/update-signing.pub`, neues
  Updater-Image.
- **`UPDATE_SIGNING_PUBKEY` / `UPDATE_SIGNING_PUBKEY_PEM`** erlauben es dem
  Betreiber, den Schlüssel zur Laufzeit zu überschreiben. Das ist für Tests
  und Rotation gedacht und senkt den Anker auf „wer die Container-Umgebung
  ändern darf". In Produktion nicht setzen.
- **Release vor `1.55.0`** haben keine signierte Liste. Für sie fällt der
  Updater auf den alten Tag-Pull zurück (mit Warnung im Log). Das ist
  Absicht: sonst käme keine bestehende Installation je auf die erste
  signierte Version. Ab `UPDATE_SIGNED_FROM` (Standard `1.55.0`) ist die
  Signatur Pflicht.
- **Kein Transparency Log.** `--tlog-upload=false` hält den Signaturschritt
  offline-fähig; es gibt damit keinen öffentlichen Nachweis, *wann* welcher
  Digest signiert wurde. Wer das braucht, nimmt Keyless-cosign mit Rekor —
  dann muss aber die Fulcio-Kette im Updater geprüft werden, was bewusst nicht
  Teil dieses Schritts ist.
- **Der Downgrade-Schutz bleibt best-effort.** Nach einem Digest-Pin trägt der
  Container keine Version mehr in `Config.Image`; die Version wird deshalb aus
  `APP_VERSION` gelesen, das die Images einbacken. Fehlt sie (`:dev`), kann
  nicht verglichen werden.

## Einrichtung (einmalig, durch den Betreiber)

1. Schlüsselpaar erzeugen — **nicht** im Repository ablegen:

   ```sh
   cosign generate-key-pair          # cosign v2, erzeugt cosign.key + cosign.pub
   ```

2. `cosign.pub` nach `updater/update-signing.pub` kopieren und committen. Das
   ist der Anker; er geht als Kopie ins Image.
3. In GitHub unter *Settings → Secrets and variables → Actions*:
   - `UPDATE_SIGNING_KEY` = kompletter Inhalt von `cosign.key`
   - `UPDATE_SIGNING_KEY_PASSWORD` = Passwort, falls der Schlüssel eins hat
     (leer lassen, wenn keins gesetzt wurde)
4. Ein Release mit Tag `v*` bauen. Der Job `sign` in
   `.github/workflows/docker-publish.yml` erzeugt `digests.json`, signiert sie,
   prüft die Signatur gegen `updater/update-signing.pub` **vor** dem Upload und
   hängt beides an das Release.

Der Signaturschritt schlägt fehl, wenn `UPDATE_SIGNING_KEY` fehlt — ein
unsigniertes Release wird nicht veröffentlicht.

## Nachprüfen

```sh
# Signatur gegen den eingecheckten Anker prüfen
cosign verify-blob --key updater/update-signing.pub \
  --signature digests.json.sig --insecure-ignore-tlog=true digests.json

# Unit-Tests der Prüflogik (ohne Netz, ohne Docker)
node --test updater/*.test.mjs
```

Die Tests decken ab: gültige Signatur, manipulierte Liste, manipulierte
Signatur, fremder Schlüssel, leere Signatur, strukturell ungültiges Payload,
Digest-Format, die Signaturpflicht-Grenze, Digest-Pins in `splitImage`,
`imageRef` und die Downgrade-Prüfung über `APP_VERSION`.

## Warum `node:crypto` und nicht cosign im Sidecar

Der Updater hält den Docker-Socket und ist bewusst `node:22-alpine` **ohne
eine einzige Dependency**. Ein cosign-Binary brächte ~90 MB Go-Code plus
Netzzugang zu Fulcio/Rekor in genau den Container, der Container ersetzen
darf. cosign signiert ECDSA über SHA-256 in DER-Form; `crypto.verify('sha256',
blob, pubkey, sig)` prüft das ohne Zusatz. Verifiziert am 2026-12-22 mit
cosign v2.4.1: gültige Signatur `true`, manipulierte Daten `false`.

Die CI signiert also mit cosign, der Sidecar prüft mit Node-Bordmitteln.
