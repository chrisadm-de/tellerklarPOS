# DSFinV-K-Export (Deutschland)

**Status: umgesetzt, nicht zertifiziert.** Der Export erzeugt das ZIP, das die
Betriebsprüfung bzw. Kassennachschau verlangt: 20 CSV-Tabellen, `index.xml`
und die GDPdU-DTD, Taxonomie-Version **2.4**.

Was der Export **nicht** liefert: den TSE-Export. Das ist eine eigene Datei
(`.tar`) vom TSE-Anbieter über das fiskaltrust.Portal und wird nicht von dieser
Software erzeugt. Für eine Prüfung braucht der Betrieb usually beides.

## Endpunkt

```
GET /api/v1/dsfinv-k/export?branchId=<id>&from=YYYY-MM-DD&to=YYYY-MM-DD[&registerId=<id>]
```

- Rechte: `accounting.manage` **und** `data.export` (der Export enthält jeden
  Beleg samt TSE-Signaturdaten — bewusst das Paket des Buchhalters, nicht ein
  einzelnes Report-Recht).
- Antwort: `application/zip`, Dateiname
  `DSFinV-K_<Z_KASSE_ID>_<von>_<bis>.zip`.
- Jeder Abruf schreibt **einen** Audit-Eintrag `dsfinv_k.exported` mit
  Benutzer, Kasse, Zeitraum und Anzahl der Abschlüsse — vor dem Streaming,
  damit auch ein abgebrochener Export protokolliert ist (GOBD).
- Der Export wird **gestreamt** und nicht zwischengespeichert: es entsteht
  keine Datei auf dem Server, die gelöscht werden müsste.

## Voraussetzungen

1. **Kasse anlegen.** `Z_KASSE_ID` — die Seriennummer, unter der die Kasse bei
   der TSE registriert ist — ist der Schlüssel jeder Zeile jeder Tabelle. Ohne
   Kasse bricht der Export mit einer klaren Meldung ab.
   ```
   GET    /api/v1/dsfinv-k/registers?branchId=…
   POST   /api/v1/dsfinv-k/registers?branchId=…   { "serial": "TK-001", "name": "Theke" }
   PUT    /api/v1/dsfinv-k/registers/:id?branchId=…
   DELETE /api/v1/dsfinv-k/registers/:id?branchId=…
   ```
   Die Seriennummer ist nach dem Anlegen **unveränderlich**: bereits
   signierte Belege verweisen auf die Kasse, eine Umbenennung würde die
   Zuordnung der Vergangenheit umschreiben. Eine Kasse mit Fiskalbelegen lässt
   sich nicht löschen (der Export muss die Zuordnung behalten können).
2. **Steuernummer der Filiale.** `cashpointclosing.csv` führt `STNR` und
   `USTID` als getrennte Pflichtfelder. `Branch.taxNumber` ist die
   Steuernummer; die USt-IdNr. kommt aus den Rechnungsdaten der Filiale.
3. **Tagesabschluss.** Der Export gruppiert nach Kassenabschluss
   (`Z_KASSE_ID` + `Z_ERSTELLUNG` + `Z_NR`). Ein Zeitraum ohne Abschluss
   liefert bewusst einen Fehler statt zwanzig leerer Dateien: ohne Abschluss
   gibt es nichts, woran die Zeilen hängen.

## Was in den Dateien steht

| Datei | Inhalt | Quelle |
|---|---|---|
| `cashpointclosing.csv` | ein Satz je Abschluss, Steuernummer, USt-IdNr., Summen | `CashClosing` + Filial-/Restaurantstammdaten |
| `location.csv`, `cashregister.csv`, `tse.csv`, `vat.csv` | Stammdaten Standort, Kasse, TSE, benutzte USt-Schlüssel | Kasse, Filiale, fiskaltrust-Einstellungen |
| `transactions.csv` | Bonkopf je Beleg: Typ, Start/Ende, Bediener, Bruttoumsatz | `FtReceipt` + `Order` |
| `transactions_vat.csv`, `lines.csv`, `lines_vat.csv` | USt je Beleg und je Position | Charge-Items des signierten Belegs |
| `datapayment.csv`, `payment.csv`, `cash_per_currency.csv` | Zahlungen je Beleg und je Abschluss | Pay-Items |
| `businesscases.csv` | Umsatz je USt-Schlüssel, Rabatt, Trinkgeld | aus den Positionen abgeleitet |
| `transactions_tse.csv` | TSE-Daten je Beleg inkl. `TSE_VORGANGSDATEN` | Signaturdaten des Belegs |
| `references.csv` | Storno → Originalbeleg | `originalReceiptId` |
| `slaves.csv`, `pa.csv`, `itemamounts.csv`, `subitems.csv`, `allocation_groups.csv` | nur Kopfzeile | — |

## Regeln, die der Export bewusst so anwendet

- **Dezimalkomma, Punkt als Tausendertrenner, UTF-8, Semikolon, CRLF.**
  Abweichende Schreibweise ist der häufigste Grund, warum ein Import beim
  Prüfer scheitert.
- **Rabatt ist ein eigener Geschäftsvorfall** (`GV_TYP = Rabatt`, negativ),
  keine stille Kürzung des Umsatzes: die TSE hat ihn als eigene Position
  signiert, und der Prüfer gleicht beides gegeneinander ab.
- **Trinkgeld** steht als `TrinkgeldAN` in den Geschäftsvorfällen und **nicht**
  in den Zahlungszeilen — sonst übersteigen die Zahlungen eines Belegs seinen
  Betrag.
- **Ein Beleg, dessen Signatur endgültig fehlschlägt**, erscheint als
  `AVBelegabbruch` mit `UMS_BRUTTO = 0` und dem Grund in `BON_NOTIZ`. Das Geld
  wurde genommen, die TSE hat nicht signiert — das muss sichtbar sein, keine
  Lücke in der Folge. Wird der Beleg später erfolgreich nachsigniert
  (`POST /v1/fiskaltrust-de/receipts/:id/requeue`), verschwindet der
  Abbruchgrund und er wird ein normaler Beleg.
- **Nicht signierte Belege** (`PENDING`, `SIGNING`) kommen nicht in den Export:
  die TSE hat sie nie gesehen, sie sind noch kein Dokument.
- **USt-Schlüssel** folgen Anlage 2 (Stand 2024-12-05). Ein Steuersatz, der
  sich nicht sicher zuordnen lässt, bricht den Export ab — lieber eine klare
  Fehlermeldung als ein falscher Steuertopf.

## Was offen bleibt

- [ ] Live-Test gegen einen echten TSE-Export und Abgleich mit einem
      DSFinV-K-Prüfwerkzeug (z. B. Import in eine Prüfsoftware der Verwaltung)
- [ ] TSE-Public-Key und -Zertifikat in `tse.csv`: diese Daten liegen bei
      fiskaltrust und werden derzeit leer gelassen statt erfunden
- [ ] `Z_NR` wird aus der Reihenfolge der Abschlüsse abgeleitet, weil
      `CashClosing` keine eigene laufende Nummer speichert. Ein nachträglich
      rückdatierter Abschluss verschiebt die Nummern der folgenden — für neue
      Installationen unkritisch, für Altdaten zu prüfen
- [x] Oberfläche: Kassen-Stammdaten werden im fiskaltrust-Tab der
      Einstellungen gepflegt — Liste, Anlegen, Bearbeiten, Löschen, leere
      Kassenliste als eigener Handlungsaufforderungs-Zustand (2026-12)
