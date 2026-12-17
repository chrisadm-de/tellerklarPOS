# QMS-Dokumentenlenkung
<!-- qms: id=QMS-18 version=1.0 stand=2026-12-17 autor=CChristinidis freigabe=CChristinidis naechste-pruefung=2027-12-17 -->

Dieses Dokument regelt, welche Dokumente im Repository als **gelenkt** gelten, wie sie
gekennzeichnet werden und wie die Einhaltung geprüft wird. Es erfüllt die Anforderungen
aus ISO 9001:2015, 7.5.2 (Erstellen und Aktualisieren) und 7.5.3 (Lenkung dokumentierter
Information).

## 1. Warum nicht alle Dokumente gelenkt sind

Das Repository enthält über hundert Markdown-Dateien: Architektur, Modulfachkonzepte,
Changelogs, Tutorials, Auditberichte. Alle zu lenken wäre weder wirtschaftlich noch
sinnvoll — ein Changelog ist eine Historie, kein freigabepflichtiges Verfahren.

Normativ verlangt 7.5.3 die Lenkung der dokumentierten Information, die das QMS
**erforderlich** macht. Deshalb gilt:

- **Gelenkt** sind 18 Dokumente (Register: `docs/register/qms-dokumente.csv`). Sie tragen
  eine Kopfzeile mit Kennung, Version, Stand, Autor, Freigabe und nächstem Prüftermin.
- **Fachdokumentation** ist alles übrige. Sie bleibt unverändert und wird nicht geprüft.
  Sie ist ausdrücklich *nicht* als QMS-Nachweis deklariert.

Diese Grenze ist eine bewusste Entscheidung und keine Auslassung. Ein Auditor prüft die
Stichprobe der als gelenkt erklärten Dokumente; entscheidend ist, dass die Erklärung
existiert, vollständig ist und die Prüfung tatsächlich greift.

## 2. Kopfzeile

Direkt unter der H1-Überschrift, als HTML-Kommentar, damit die gerenderte Ansicht
unverändert bleibt:

```markdown
# Security policy
<!-- qms: id=QMS-01 version=1.0 stand=2026-12-15 autor=CChristinidis freigabe=CChristinidis naechste-pruefung=2027-12-15 -->
```

| Feld | Bedeutung | Format |
|---|---|---|
| `id` | Dokumentenkennung, identisch mit dem Register | `QMS-NN` |
| `version` | Erhöht sich bei inhaltlicher Änderung | `1.0`, `1.1`, `2.0` |
| `stand` | Datum der letzten inhaltlichen Änderung | `JJJJ-MM-TT` |
| `autor` | Wer die Änderung verfasst hat | Name |
| `freigabe` | Wer sie freigegeben hat | Name |
| `naechste-pruefung` | Termin der nächsten Überprüfung | `JJJJ-MM-TT` |

## 3. Prüfung

```bash
node scripts/dev/docctl.mjs check
```

Geprüft wird:

| Prüfung | Ergebnis |
|---|---|
| Datei aus dem Register fehlt | Fehler |
| Kopfzeile fehlt oder ist unvollständig | Fehler |
| Kennung im Dokument weicht vom Register ab | Fehler |
| Datum nicht im Format `JJJJ-MM-TT` | Fehler |
| Register und Dokument nennen verschiedene Prüftermine | Fehler |
| Kopfzeile vorhanden, Dokument nicht im Register | Fehler |
| Prüftermin überschritten | Warnung |
| Stand älter als 13 Monate | Warnung |

Fehler blockieren den Merge (CI-Job `Dokumentenlenkung`), Warnungen nicht: eine
überfällige Überprüfung ist ein Arbeitsauftrag, ein fehlendes Feld ist ein
Lenkungsversagen.

## 4. Umgang mit Zahlen in Dokumenten

Testzahlen, Migrationszahlen und ähnliche Messwerte werden **nicht** in Fließtext
gepflegt. Zwei handgepflegte Zahlen in zwei Dokumenten widersprechen sich früher oder
später — genau das war der Auslöser für dieses Verfahren.

- Aktuelle Messwerte: `docs-generated/METRICS.md`, erzeugt durch
  `node scripts/dev/docctl.mjs metrics`.
- **Historische** Auditberichte behalten ihre eigenen Messwerte, weil sie den Stand
  ihres Prüfdatums belegen. Sie verweisen zusätzlich auf die aktuelle Quelle.

## 5. Änderung eines gelenkten Dokuments

1. Inhalt ändern.
2. `stand` auf das heutige Datum setzen, `version` erhöhen.
3. `naechste-pruefung` auf ein Jahr nach dem neuen Stand setzen — und denselben Wert im
   Register eintragen (der Prüflauf vergleicht beide).
4. `node scripts/dev/docctl.mjs check` muss ohne Fehler durchlaufen.

## 6. Aufbewahrung und Zugriff

Die Versionierung erfolgt über Git: jede Änderung ist mit Autor, Datum und Diff
nachvollziehbar. Verbindliche Stände werden bei einem Release zusätzlich mit einem Tag
markiert. Ersetzte Fassungen bleiben über die Historie abrufbar; es gibt keine
Löschung, nur Fortschreibung.
