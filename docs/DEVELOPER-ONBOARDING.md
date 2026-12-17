# Einarbeitung für Entwickler
<!-- qms: id=QMS-21 version=1.0 stand=2026-12-17 autor=CChristinidis freigabe=CChristinidis naechste-pruefung=2027-12-17 -->

Dieses Dokument ist der Einstiegspfad für jemanden, der an diesem Repository mitarbeitet
und es noch nicht kennt. Es ergänzt `CONTRIBUTING.md` (Regeln) und `TUTORIAL.md`
(Anwendung aus Sicht des Restaurantbetreibers).

**Der Test für dieses Dokument ist nicht, dass es existiert, sondern dass eine zweite Person
es ohne Rückfragen durchlaufen konnte.** Solange das nicht geschehen ist, bleibt K-10 im
Kompetenzregister `nicht belegt` und R-01 im Risikoregister rot.

## 1. Voraussetzungen

| Werkzeug | Version | Anmerkung |
|---|---|---|
| Node.js | 22 oder neuer | Die CI testet mit 24, die Images laufen mit 22 (siehe Hinweis unten) |
| pnpm | 11.10.0 | über `packageManager` festgelegt; `corepack enable` genügt |
| Docker | aktuell | für Postgres und den vollen Stack |
| Git | aktuell | |

> **Bekannte Abweichung (Befund S-11):** `apps/backend/Dockerfile` und `apps/web/Dockerfile`
> bauen auf `node:22-alpine`, die CI läuft auf Node 24, und `package.json` sagt `>=22`. Drei
> Aussagen, die auseinanderlaufen. Für die Einarbeitung heißt das: lokal mit Node 22 *und* 24
> testen, wenn eine Änderung die Laufzeit berührt.

## 2. Zwei Wege zum laufenden System

### Weg A — alles im Container (schnellster Einstieg)

```bash
git clone https://github.com/chrisadm-de/tellerklarPOS.git
cd tellerklarPOS
cp .env.example .env          # JWT_SECRET und POSTGRES_PASSWORD ändern, sobald es mehr als lokal ist
docker compose up -d --build
docker exec tellerklar-restaurant-backend npx ts-node prisma/seed.ts
```

Dann <http://localhost:1995> öffnen und mit `owner@demo.local` / `Password123!` anmelden.
Das Konto ist Seed-Demodaten und für nichts anderes zu verwenden.

### Weg B — Apps auf dem Host, nur die Datenbank im Container

```bash
pnpm install
docker compose up -d postgres
cp apps/backend/.env.example apps/backend/.env     # DATABASE_URL auf den lokalen Postgres zeigen
pnpm --filter @tellerklar-restaurant/types build
(cd apps/backend && pnpm exec prisma migrate dev && pnpm exec prisma db seed)
pnpm dev                                            # Backend :4001, Web :1995
```

Weg B ist der, in dem Tests und Debugger sinnvoll laufen. Wer nur die Oberfläche ansehen will,
nimmt Weg A.

## 3. Die vier Befehle, die vor jedem Push grün sein müssen

```bash
pnpm lint
pnpm typecheck
pnpm build
(cd apps/backend && pnpm exec jest)     # 989 Tests, rund 40 Sekunden
```

Die e2e-Suiten brauchen zusätzlich eine echte Datenbank:

```bash
docker compose up -d postgres
(cd apps/backend && pnpm exec jest --config ./test/jest-e2e.json --runInBand)
```

Die CI setzt für e2e alle Opt-in-Flags automatisch. Lokal ohne Flags werden Suiten
übersprungen — das ist beabsichtigt und **kein** grüner Lauf.

## 4. Was in diesem Repository anders ist als anderswo

Fünf Regeln, deren Verletzung einen Pull Request zuverlässig zurückkommen lässt. Alle stehen
mit Begründung in `CONTRIBUTING.md`; hier nur, warum sie überraschen:

1. **Geld wird serverseitig gerechnet.** Ein vom Client gelieferter Betrag ist ein Angriff,
   keine Eingabe.
2. **`set` statt `increment` auf laufenden Salden.** `increment` auf einer Float-Spalte driftet
   über viele Buchungen. Das ist ein echter Produktionsfehler, den dieses Projekt geerbt hat.
3. **Ein Zod-Schema, geteilt.** `packages/types` versorgt Backend-Pipe und Frontend-Resolver.
   Ein zweites, handgeschriebenes Schema ist ein Fehler.
4. **RBAC über Decorator.** `@Auth('permission.key')`, nie `user.role === 'owner'` in der
   Fachlogik.
5. **Echtzeit über den Gateway.** Kein `setInterval`-Polling, wo ein Socket-Ereignis gehört.

## 5. Die QMS-Pflichten, die dich als Beitragenden treffen

Drei Dinge, die seit 2026-12-17 automatisch geprüft werden:

| Pflicht | Prüfung | Was zu tun ist |
|---|---|---|
| Dokumentenlenkung | CI-Job „Dokumentenlenkung" | Wird ein gelenktes Dokument geändert: `stand` und `version` in der Kopfzeile erhöhen, Prüftermin im Register nachziehen |
| Änderungsvermerk | PR-Template, Abschnitt „Change impact" | Bei Migration, Abhängigkeit, Auslieferungspfad oder gelenktem Dokument ausfüllen; sonst `n/a` |
| Lizenz und SBOM | CI-Job „Lizenz-Gate" | Neue Abhängigkeit: Lizenz muss in der Allowlist sein (docs/QMS-KOMPETENZ-UND-LIEFERANTEN.md, Abschnitt 3.3) |

Prüfen lässt sich die Dokumentenlenkung lokal:

```bash
node scripts/dev/docctl.mjs check
```

## 6. Wo die Dinge liegen

| Frage | Datei |
|---|---|
| Was ist das Produkt, was ist der Umfang? | `PROJECT.md` |
| Warum diese Technologien? | `ARCHITECTURE.md` |
| Was ist gebaut, was nicht? | `ROADMAP.md`, `FEATURE-CHECKLIST.md` |
| Wie sieht „fertig" aus? | `DESIGN_SYSTEM.md`, `docs/ENGINEERING-CHECKLIST.md` |
| Sicherheitslage und offene Befunde | `SECURITY.md`, `docs/BSI-HARDENING-2026-12.md` |
| Datenschutz und TOMs | `docs/DSGVO-TOMS.md` |
| Risiken und ihre Bewertung | `docs/register/qms-risiken.csv` |
| Wer kann was | `docs/register/qms-kompetenzen.csv` |
| Welche Abhängigkeit ist freigegeben | `docs/register/qms-lieferanten.csv` |
| Aktuelle Testzahlen | `docs-generated/METRICS.md` (erzeugt, nicht gepflegt) |

## 7. Erste Aufgabe (Vorschlag)

Ein guter Einstieg ist kein Feature, sondern ein Befund aus dem Risikoregister, der klein und
prüfbar ist. Beispiele mit klarem Abschlusskriterium:

- **S-11:** Node-Version in Dockerfile und CI angleichen, mit Begründung im Release-Vermerk.
- **R-12:** Prüfen, ob `pause@0.0.1` (über `passport`) kürzbar ist; Ergebnis als Registereintrag.
- **R-10:** CSP-Verstöße auswerten und einen Termin für die Enforcement-Stufe festlegen.

Jede dieser Aufgaben endet mit einem Registereintrag, der sich geändert hat — nicht nur mit
einem grünen Test. Das ist die Arbeitsweise, die dieses QMS verlangt.

## 8. Wenn etwas nicht funktioniert

Zuerst `CONTRIBUTING.md` und `git log` prüfen — beide sind laut Projektkonvention
verlässlicher als Prosa in älteren Dokumenten. Wenn ein Dokument der Wirklichkeit
widerspricht: das ist ein Befund und gehört als Pull Request behoben, nicht umgangen.

Für Sicherheitsfunde gilt `SECURITY.md`: nicht als öffentliches Issue.
