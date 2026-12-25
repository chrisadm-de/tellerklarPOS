# KassenSichV (Deutschland) — fiskaltrust

**Status: umgesetzt, nicht zertifiziert.** Jeder bezahlte Verkauf einer deutschen
Filiale wird über die fiskaltrust.Middleware von der TSE signiert (§146a AO).
Weder TellerKlar noch die Middleware ersetzen die Anmeldung beim Finanzamt oder
den Vertrag mit einem TSE-Anbieter — das bleibt Aufgabe des Betreibers.

## Wo die Verbindung eingestellt wird

**Einstellungen → fiskaltrust (KassenSichV)** — der Tab erscheint nur bei
Filialen mit Land **DE** und erfordert das Recht `settings.manage`.

Dort eingetragen werden:

| Feld | Bedeutung |
|---|---|
| Verbindungsart | `Cloud` (fiskaltrust PosSystem API) oder `BYODC` (Middleware im eigenen Netz) |
| Umgebung | Sandbox oder Produktion |
| Middleware-URL | `https://pos-api-sandbox.fiskaltrust.cloud` (Sandbox), `https://pos-api.fiskaltrust.cloud` (Produktion) bzw. die LAN-Adresse der BYODC-Middleware |
| CashBox-ID | GUID aus den CashBox-Details im fiskaltrust.Portal |
| Zugriffstoken | Das CashBox-Zugriffstoken aus dem Portal |
| POS-System-ID / Terminal-ID | Optional; leer = eingebaute Standardwerte |

Die Werte gelten **pro Filiale**. „Verbindung testen" ruft
`GET /v1/fiskaltrust-de/health` auf und meldet nur, ob der Host antwortet —
Authentifizierung und Belegprüfung passieren erst beim Signieren.

## Speicherung und Sicherheit

- Das Zugriffstoken wird mit **AES-256-GCM** versiegelt (`integration-hub/secret-box.ts`)
  und an den Kontext `fiskaltrust-de:<branchId>` gebunden. Eine in eine andere
  Filiale kopierte Zeile lässt sich nicht entschlüsseln.
- Der Schlüssel kommt aus `INTEGRATION_SECRET_KEY` (oder, falls nicht gesetzt,
  aus `JWT_SECRET`). **Wird der Schlüssel rotiert, sind gespeicherte Tokens nicht
  mehr lesbar** — die Filiale meldet das im Log und signiert nicht mehr, bis das
  Token in den Einstellungen neu eingetragen ist. Bewusst so: lieber kein Beleg
  als ein Beleg mit falschem Token.
- Das Token wird **nie** an den Browser zurückgegeben; die API liefert nur
  `hasAccessToken: true|false`. Ein leeres Token-Feld beim Speichern behält das
  gespeicherte Token.

## Rangfolge: Filial-Einstellung schlägt Umgebung

1. Existiert eine Zeile in `fiskaltrust_de_settings` für die Filiale, gilt sie —
   einschließlich „deaktiviert".
2. Sonst gelten die Umgebungsvariablen `FISKALTRUST_DE_*` (Altverhalten).

Damit laufen bestehende Installationen und reine BYODC-Setups unverändert
weiter; die Umgebungsvariablen sind nur noch der Fallback. `docker-compose.yml`
reicht sie durch, und `.env.example` dokumentiert sie.

## Beim Verkauf

- `recordPaidOrder` schreibt den Fiskalbeleg in **derselben Transaktion** wie
  die Bezahlung (OPEN → PAID). Scheitert das, wird die Zahlung zurückgerollt —
  ein bezahlter Verkauf existiert nie ohne Fiskalbeleg.
- Die Filiale muss `country = 'DE'` haben; das ist das Tor, das eine deutsche
  Filiale nicht mit den Annahmen eines anderen Markts fiskalisiert.
- Das `sandbox`-Flag wird pro Beleg aus der Filial-Einstellung gesetzt.

## Signieren (Hintergrundjob)

Alle 5 Minuten signiert `sendPending` ausstehende Belege. Weil Sandbox jetzt
**pro Filiale** gilt, wird jeder Beleg einzeln aufgelöst:

- Filiale deaktiviert → Beleg bleibt `PENDING` (nicht `FAILED`), damit er nach
  dem Korrigieren der Einstellung signiert werden kann.
- `sandbox` des Belegs ≠ `sandbox` der Filiale → wird übersprungen. So wird ein
  Sandbox-Beleg nie gegen eine echte TSE geschickt (und umgekehrt), auch wenn
  eine Filiale zwischen Sandbox und Produktion umgestellt wird.
- Ein Fehlschlag erhöht `retryCount`; erst bei `MAX_RETRIES` wird der Beleg
  `FAILED`. `POST /v1/fiskaltrust-de/receipts/:id/requeue` stellt ihn zurück
  (auf die eigene Restaurant-Zugehörigkeit geprüft).

## Auf dem Bon (KassenSichV-Block)

Jeder bezahlte Verkauf einer DE-Filiale druckt die TSE-Daten direkt auf den
Bon (Bon-Druck und HTML-Fallback, thermisch wie Browser):

- Der **QR-Code** reproduziert exakt das `qrCodeData`-Datenfeld, das die TSE
  signiert hat — nicht eine Neukodierung.
- Darunter zeilenweise das, was ein Prüfer liest, wenn die Kamera den QR
  nicht scannt: **TSE-ID** (Seriennummer der TSE), **Transaktion**
  (TSE-Transaktionsnummer), **Sig-Zähler** (Signaturzähler) und, wenn
  vorhanden, die Beleg-Identifikation der Middleware.
- Ein **Provisonal-Bon** (vor der Zahlung herausgegeben) trägt den Block
  nicht — es gibt nichts Signiertes, das er zeigen könnte.

Nur ein `SUBMITTED`-Verkaufsbeleg liefert die Daten; ein `FAILED`-Beleg hat
keine Signatur, und ein spanischer Browser-Druck (VERI\*FACTU) oder ein
indischer Bezahlfall (UPI) greifen sich gegenseitig nicht ins Gehege: jeder
Block ist über das Land der Filiale gesteuert, ein DE-Bon druckt daher
ausschließlich den KassenSichV-Block.

## Einrichtung in Kürze

1. Im fiskaltrust.Portal eine CashBox anlegen und ihr Zugriffstoken notieren.
2. Filiale: Land **Deutschland**, Steuersatz-Regime EU-VAT, Währung EUR;
   Artikel mit deutschen Steuersätzen (0, 5,5, 7, 10,7, 19 %).
3. Einstellungen → fiskaltrust: Verbindungsart, Umgebung, URL, CashBox-ID und
   Token eintragen, „Verbindung testen", dann aktivieren.

## Was noch offen ist

- [ ] Live-Test gegen die fiskaltrust-Sandbox mit einer echten CashBox
- [ ] Tagesabschluss (…) und B2B-Rechnung (…) gegen die Sandbox verifizieren
- [x] DSFinV-K-Export: siehe [`dsfinv-k.md`](./dsfinv-k.md) — Achtung, der
      TSE-Export (`.tar`) kommt weiterhin vom TSE-Anbieter über das
      fiskaltrust.Portal, nicht aus dieser Software
- [ ] DSFinV-K-Export gegen ein Prüfwerkzeug der Verwaltung verifizieren
