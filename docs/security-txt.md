# security.txt — Betrieb und Erneuerung

Die Datei `apps/web/public/.well-known/security.txt` ist die maschinenlesbare
Schwachstellen-Kontaktstelle nach RFC 9116. Sie wird als statische Datei vom
Next.js-Standalone-Server ausgeliefert (verifiziert 2026-12-26: HTTP 200,
`text/plain`, exakte Bytes) und vom CSP-Proxy nicht angefasst, weil dessen
Matcher `*.txt` ausnimmt.

## Warum die Datei ein Ablaufdatum hat

RFC 9116 verlangt `Expires`, und der Wert darf höchstens ein Jahr in der
Zukunft liegen. Das ist Absicht: eine Kontaktstelle, die seit Jahren niemand
angefasst hat, ist meistens tot. Scanner und Sicherheitsforscher prüfen das
Feld — eine abgelaufene Datei wird ignoriert.

**Das Ablaufdatum ist damit eine wiederkehrende Aufgabe, keine Einmaligkeit.**
Läuft es ab, verliert das Produkt seine Kontaktstelle, ohne dass irgendetwas
rot wird. Deshalb steht die Erneuerung im Risikoregister.

## Erneuern

1. `Expires` auf ein neues Datum setzen, höchstens ein Jahr voraus.
2. Prüfen, dass die Adresse noch existiert (siehe unten) — ein Datum zu
   verlängern, während die Mailbox weg ist, macht es schlimmer als ablaufen
   zu lassen.
3. Neu bauen und gegen den laufenden Container prüfen:

   ```sh
   curl -sS -D- http://localhost:1995/.well-known/security.txt
   ```

   Erwartet: `200`, `Content-Type: text/plain`, der `Contact:`-Wert.

## Die Adresse muss erreichbar sein, nicht nur existieren

`contact` zeigt auf `security@chriscybercheck.de`. Dass die Domain MX-Records
hat (Zoho), beweist **nicht**, dass diese Mailbox oder ein Alias existiert.
Vor dem ersten Commit und bei jeder Erneuerung gilt:

- Eine Testmail von einem **externen** Konto schicken und den Eingang
  bestätigen. Ein Versand von derselben Domain aus beweist nichts, weil
  Zoho intern anders zustellt.
- Alternativ im Zoho-Admin nachsehen, ob `security@` als Alias oder
  Gruppenadresse angelegt ist und wer sie empfängt.

Eine veröffentlichte, tote Adresse ist schlechter als keine Datei: sie
leitet Melder aktiv fehl, und der Melder schließt daraus, dass niemand
zuständig ist.

## Feldreferenz

| Feld | Wert hier | Bedeutung |
|---|---|---|
| `Contact` | `mailto:security@chriscybercheck.de` | Rollenadresse, nicht personengebunden — überlebt einen Personenwechsel. |
| `Expires` | jährlich zu erneuern | Pflichtfeld, maximal ein Jahr. |
| `Preferred-Languages` | `de, en` | Sprache der Antwort. |
| `Policy` | Link auf `SECURITY.md` | Das Verfahren: Fristen, Disclosure-Fenster, CRA-Meldeweg. |

Bewusst **nicht** gesetzt: `Encryption` (es existiert noch kein PGP-Key für
die Adresse — ein Verweis auf einen nicht existierenden Key ist irreführend)
und `Canonical` (die Instanz läuft self-hosted unter wechselnden Hostnamen;
ein Canonical müsste auf die Projekt-Domain zeigen, die es noch nicht gibt).
