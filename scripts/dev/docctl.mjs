#!/usr/bin/env node
/**
 * docctl — Dokumentenlenkung nach ISO 9001:2015, 7.5.2 (Erstellen und Aktualisieren)
 * und 7.5.3 (Lenkung dokumentierter Information).
 *
 * Vier Betriebsarten:
 *   node scripts/dev/docctl.mjs check     Prüft gelenkte Dokumente gegen das Register. Exit 1 bei Fehlern.
 *   node scripts/dev/docctl.mjs metrics    Erzeugt docs-generated/METRICS.md aus Testreports statt Handpflege.
 *   node scripts/dev/docctl.mjs licenses   Prüft Produktionslizenzen gegen die Allowlist (8.4.2).
 *   node scripts/dev/docctl.mjs notdone    Prüft die Regeln für "## Not yet done" in CHANGELOG.md.
 *
 * Grundsatz: Nur Dokumente, die in docs/register/qms-dokumente.csv stehen, sind "gelenkt"
 * und werden geprüft. Die übrige Fachdokumentation bleibt unangetastet — niemand pflegt
 * 100+ Dateien nach. Die Begründung dieses Zuschnitts steht in docs/QMS-DOKUMENTENLENKUNG.md.
 *
 * Git-Abgleich: check() vergleicht jedes Dokument mit seinem letzten Commit. Ist der
 * Commit jünger als stand in der Kopfzeile, war die Kopfzeile bei der letzten inhaltlichen
 * Änderung nicht aktuell — das ist eine Warnung (und später ein Fehler, sobald der
 * Bestand sauber ist).
 *
 * Kein npm-Paket, keine Abhängigkeiten: läuft mit jedem Node >= 18, auch ohne pnpm install.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * Letztes Commit-Datum einer Datei (autorisches Datum, ISO) — null bei untracked.
 * Ein Einzelsuchprozess pro Datei ist bewusst gewaehlt: 21 Dokumente, kein Hot Path.
 */
function gitLastCommitDate(abs) {
  try {
    return execFileSync('git', ['log', '-1', '--format=%ad', '--date=iso-strict', '--', abs],
      { encoding: 'utf8', cwd: ROOT }).trim() || null;
  } catch { return null; }
}

const ROOT = process.env.DOCCTL_ROOT || process.cwd();
const REGISTER = join(ROOT, 'docs/register/qms-dokumente.csv');
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', 'build', 'coverage', '.git', 'audit9001', 'docs-generated', '.metrics']);

/** Felder, die eine Kopfzeile enthalten muss (7.5.2 a–d: Kennung, Version, Stand, Freigabe). */
const REQUIRED = ['id', 'version', 'stand', 'autor', 'freigabe', 'naechste-pruefung'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const REVIEW_MAX_MONTHS = 13;

// ---------------------------------------------------------------- Bestand
function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (entry.name.endsWith('.md')) out.push(p);
  }
  return out;
}

/**
 * Kopfzeile lesen. Format, direkt unter dem H1:
 *   <!-- qms: id=QMS-01 version=1.0 stand=2026-12-15 autor=... freigabe=... naechste-pruefung=2027-12-15 -->
 * HTML-Kommentar, damit die gerenderte Ansicht unverändert bleibt, ein Skript sie aber findet.
 */
function parseHeader(text) {
  const head = text.split('\n').slice(0, 25).join('\n');
  const m = head.match(/<!--\s*qms:([^>]*?)-->/s);
  if (!m) return null;
  const out = {};
  for (const part of m[1].split(/\s+(?=[a-z-]+=)/)) {
    const [k, ...rest] = part.trim().split('=');
    if (!k) continue;
    out[k.trim()] = rest.join('=').trim();
  }
  return out;
}

/** CSV mit Kopfzeile lesen; Spalten werden über den Namen gefunden, nicht über die Position. */
function readRegister() {
  const lines = readFileSync(REGISTER, 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'));
  const header = lines.shift().split(',').map((s) => s.trim().toLowerCase());
  const col = (name) => {
    const i = header.indexOf(name);
    if (i < 0) {
      console.error(`FEHLER im Register: Spalte "${name}" fehlt. Vorhanden: ${header.join(', ')}`);
      process.exit(2);
    }
    return i;
  };
  const idx = {
    id: col('kennung'), path: col('pfad'), title: col('titel'),
    owner: col('verantwortlich'), next: col('nächste prüfung'),
  };
  return lines.map((line) => {
    const c = line.split(',').map((s) => s.trim());
    return { id: c[idx.id], path: c[idx.path], title: c[idx.title], owner: c[idx.owner], next: c[idx.next] };
  });
}

// ---------------------------------------------------------------- check
function check() {
  if (!existsSync(REGISTER)) {
    console.error(`FEHLT: ${relative(ROOT, REGISTER)} — ohne Register gibt es keine Lenkung.`);
    process.exit(2);
  }
  const docs = readRegister();
  const today = Date.now();
  let errors = 0;
  let warnings = 0;

  console.log(`${'Kennung'.padEnd(8)} ${'Stand'.padEnd(11)} ${'Prüfung'.padEnd(11)} Datei`);
  console.log('-'.repeat(80));

  for (const doc of docs) {
    const abs = join(ROOT, doc.path);
    const fail = (msg) => { console.error(`FEHLER ${doc.id}: ${msg}`); errors++; };

    if (!existsSync(abs)) { fail(`Datei fehlt: ${doc.path}`); continue; }

    const h = parseHeader(readFileSync(abs, 'utf8'));
    if (!h) { fail(`keine <!-- qms: ... --> Kopfzeile in ${doc.path}`); continue; }

    const missing = REQUIRED.filter((f) => !h[f]);
    if (missing.length) { fail(`Felder fehlen: ${missing.join(', ')}`); continue; }

    if (h.id !== doc.id) fail(`Kennung im Dokument ist "${h.id}", im Register "${doc.id}"`);
    if (!ISO_DATE.test(h.stand)) fail(`Stand nicht JJJJ-MM-TT: ${h.stand}`);
    if (!ISO_DATE.test(h['naechste-pruefung'])) fail(`Nächste Prüfung nicht JJJJ-MM-TT: ${h['naechste-pruefung']}`);

    // Register und Dokument dürfen sich nicht widersprechen — sonst ist die Lenkung wertlos.
    if (doc.next !== h['naechste-pruefung']) {
      fail(`Register (${doc.next}) und Dokument (${h['naechste-pruefung']}) widersprechen sich`);
    }

    if (Number.isNaN(Date.parse(h.stand))) fail(`Stand unlesbar: ${h.stand}`);
    else {
      const ageDays = (today - Date.parse(h.stand)) / 86400000;
      const ageMonths = ageDays / 30.44;
      if (ageMonths > REVIEW_MAX_MONTHS) {
        console.warn(`WARNUNG ${doc.id}: Stand ${h.stand} ist ${Math.round(ageMonths)} Monate alt (Grenze ${REVIEW_MAX_MONTHS}).`);
        warnings++;
      }
    }

    if (Date.parse(h['naechste-pruefung']) < today) {
      console.warn(`WARNUNG ${doc.id}: Prüfung überfällig seit ${h['naechste-pruefung']}.`);
      warnings++;
    }

    // Git als zweite Sicht: ist die Datei seit dem behaupteten Stand committet worden,
    // wurde der Inhalt veraendert, ohne stand/version nachzuziehen. Warnung, kein Fehler,
    // bis geklaert ist, wie viele Dokumente betroffen sind — dann scharfschalten.
    const commitIso = gitLastCommitDate(abs);
    if (commitIso && Number.isNaN(Date.parse(h.stand)) === false) {
      const commitTime = Date.parse(commitIso);
      const standTime = Date.parse(h.stand);
      if (!Number.isNaN(commitTime) && !Number.isNaN(standTime)) {
        const driftDays = Math.round((commitTime - standTime) / 86400000);
        // Toleranz 1 Tag: stand ist ein Datum ohne Uhrzeit, der Commit kann am selben
        // Tag später fallen. Alles darueber ist echten Drifts und wird gemeldet.
        if (driftDays > 1) {
          console.warn(`WARNUNG ${doc.id}: Inhalt zuletzt committet ${commitIso.slice(0, 10)}, aber stand=${h.stand} (${driftDays} Tage Drift) — Kopfzeile wurde bei der letzten Änderung nicht nachgezogen.`);
          warnings++;
        }
      }
    }

    console.log(`${doc.id.padEnd(8)} ${h.stand.padEnd(11)} ${h['naechste-pruefung'].padEnd(11)} ${doc.path}`);
  }

  // Ein Dokument mit Kopfzeile, das nicht im Register steht, ist nicht gelenkt — und
  // damit auch nicht geprüft. Das ist ein Lenkungsfehler und keine Formalie.
  const registered = new Set(docs.map((d) => join(ROOT, d.path)));
  for (const file of walk(ROOT)) {
    if (registered.has(file)) continue;
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    if (parseHeader(text)) {
      console.error(`FEHLER: ${relative(ROOT, file)} hat eine qms-Kopfzeile, steht aber nicht im Register.`);
      errors++;
    }
  }

  console.log('-'.repeat(80));
  console.log(`${docs.length} gelenkte Dokumente · ${errors} Fehler · ${warnings} Warnungen`);
  if (errors) {
    console.error('Dokumentenlenkung nach ISO 9001 7.5.2/7.5.3 verletzt — siehe docs/QMS-DOKUMENTENLENKUNG.md.');
    process.exit(1);
  }
}

// ---------------------------------------------------------------- metrics
/**
 * Kennzahlen aus Testreports erzeugen. Der Sinn: Testzahlen werden gemessen, nicht
 * geschrieben. Zwei von Hand gepflegte Zahlen in zwei Dokumenten widersprechen sich
 * sonst früher oder später — genau das war der Auslöser für dieses Werkzeug.
 */
const REPORTS = [
  { label: 'Backend Unit', env: 'DOCCTL_JEST_UNIT', fallback: '.metrics/jest-unit.json' },
  { label: 'Backend e2e', env: 'DOCCTL_JEST_E2E', fallback: '.metrics/jest-e2e.json' },
  { label: 'Web', env: 'DOCCTL_WEB', fallback: '.metrics/web-tests.json' },
];

function metrics() {
  const dir = join(ROOT, 'docs-generated');
  mkdirSync(dir, { recursive: true });

  const lines = [
    '# Gemessene Qualitätskennzahlen',
    '',
    '> **Automatisch erzeugt — nicht von Hand bearbeiten.** Jede Änderung wird beim nächsten Lauf überschrieben.',
    '> Quelle: `node scripts/dev/docctl.mjs metrics`, gespeist aus den Testreports. Erzeugt in CI bei jedem Push.',
    '',
    'Dokumente, die Testzahlen nennen, verweisen hierher statt eine eigene Zahl zu pflegen:',
    'eine Quelle, keine Widersprüche (ISO 9001 7.5.3, 9.1.1).',
    '',
    `Erzeugt: ${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC · Commit: \`${process.env.GIT_COMMIT || 'unbekannt'}\``,
    '',
    '| Messgröße | Wert |',
    '|---|---|',
  ];

  let measured = 0;
  for (const r of REPORTS) {
    const file = process.env[r.env] || join(ROOT, r.fallback);
    if (!existsSync(file)) {
      lines.push(`| ${r.label} | nicht gemessen (kein Report) |`);
      continue;
    }
    try {
      const j = JSON.parse(readFileSync(file, 'utf8'));
      if (typeof j.numTotalTests === 'number') {
        lines.push(`| ${r.label} – Tests bestanden | ${j.numPassedTests} von ${j.numTotalTests} |`);
        lines.push(`| ${r.label} – Tests fehlgeschlagen / übersprungen | ${j.numFailedTests} / ${j.numPendingTests} |`);
        lines.push(`| ${r.label} – Suiten bestanden | ${j.numPassedTestSuites} von ${j.numTotalTestSuites} |`);
      } else if (typeof j.tests === 'number') {
        lines.push(`| ${r.label} – Tests bestanden | ${j.pass ?? '?'} von ${j.tests} |`);
      } else {
        lines.push(`| ${r.label} | Report ohne bekannte Form |`);
        continue;
      }
      measured++;
    } catch {
      lines.push(`| ${r.label} | Report unlesbar |`);
    }
  }

  const all = walk(ROOT);
  const governed = all.filter((f) => {
    try { return parseHeader(readFileSync(f, 'utf8')) !== null; } catch { return false; }
  });

  lines.push(`| Markdown-Dateien gesamt | ${all.length} |`);
  lines.push(`| davon gelenkt (Kopfzeile + Register) | ${governed.length} |`);

  const mig = join(ROOT, 'apps/backend/prisma/migrations');
  lines.push(`| Datenbankmigrationen | ${existsSync(mig) ? readdirSync(mig).filter((d) => !d.startsWith('.')).length : 'n/a'} |`);

  const out = join(dir, 'METRICS.md');
  writeFileSync(out, lines.join('\n') + '\n', 'utf8');
  console.log(lines.join('\n'));
  console.log(`\nGeschrieben: ${relative(ROOT, out)} (${measured} von ${REPORTS.length} Reports gelesen)`);
}

// ---------------------------------------------------------------- licenses
/**
 * Lizenz-Gate fuer Produktionsabhaengigkeiten (ISO 9001 8.4.2).
 *
 * Ohne Allowlist ist die Lizenzpruefung ein Bericht, den niemand liest. Mit Allowlist
 * ist sie eine Regel: eine neue Abhaengigkeit mit unbekannter oder unzulaessiger Lizenz
 * blockiert den Merge, und die Ausnahme muss bewusst ins Register geschrieben werden.
 *
 * Die Allowlist steht in docs/QMS-KOMPETENZ-UND-LIEFERANTEN.md, Abschnitt 3.3.
 */
const LICENSE_ALLOW = new Set([
  'MIT', 'MIT-0', 'Apache-2.0', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause',
  'BlueOak-1.0.0', '0BSD', 'Zlib', 'Python-2.0', 'PostgreSQL',
]);

// Ausnahmen mit Begruendung. Jede Zeile entspricht einem Registereintrag — keine
// stillen Ausnahmen: wer hier etwas ergaenzt, schreibt den Grund daneben.
const LICENSE_EXCEPTIONS = [
  { name: '@img/sharp-libvips-linux-x64', reason: 'LGPL-3.0-Binary, unveraendert mitgeliefert (S-08)' },
  { name: 'caniuse-lite', reason: 'CC-BY-4.0 Build-Daten, nicht ausgeliefert' },
  { name: 'json-schema', reason: '(AFL-2.1 OR BSD-3-Clause) — ueber BSD-Option zulaessig' },
  { name: 'node-forge', reason: '(BSD-3-Clause OR GPL-2.0) — ueber BSD-Option zulaessig' },
  { name: 'jszip', reason: '(MIT OR GPL-3.0-or-later) — ueber MIT-Option zulaessig' },
  { name: 'pako', reason: '(MIT AND Zlib) — beide permissiv' },
  { name: 'victory-vendor', reason: '(MIT AND ISC) — beide permissiv' },
  { name: 'argparse', reason: 'Python-2.0 — permissiv, keine Copyleft-Pflicht' },
  // Offener Befund, nicht erledigt: pause hat kein license-Feld, seit 2012 zwei Releases,
  // kommt ueber passport in den Auth-Pfad. Als Ausnahme gefuehrt, damit der Gate nicht
  // dauerhaft rot steht — aber sichtbar in jedem Lauf und mit Risiko R-12 verknuepft.
  { name: 'pause', reason: 'Unknown — offener Befund R-12, Entscheidung bis 2027-03-17' },
];

function licenses() {
  const raw = execFileSync('pnpm', ['licenses', 'list', '--prod', '--json'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
  });
  const data = JSON.parse(raw);
  const exceptions = new Map(LICENSE_EXCEPTIONS.map((e) => [e.name, e.reason]));

  let checked = 0;
  const violations = [];

  for (const [license, items] of Object.entries(data)) {
    const allowed = LICENSE_ALLOW.has(license);
    // Dual-Lizenzen ("A OR B") sind zulaessig, wenn eine Seite permissiv ist.
    const dual = license.includes(' OR ') && license.replace(/[()]/g, '').split(' OR ')
      .some((part) => LICENSE_ALLOW.has(part.trim()));

    for (const item of items) {
      const versions = item.versions || ['?'];
      for (const version of versions) {
        checked++;
        if (allowed || dual) continue;
        if (exceptions.has(item.name)) continue;
        violations.push({ name: item.name, version, license });
      }
    }
  }

  console.log(`${checked} Produktionspakete geprueft · ${LICENSE_ALLOW.size} Lizenzen erlaubt · ${exceptions.size} begruendete Ausnahmen`);

  if (violations.length) {
    console.error('\nNicht freigegebene Lizenzen:');
    for (const v of violations) {
      console.error(`  ${v.name}@${v.version} — ${v.license}`);
    }
    console.error('\nEntweder ersetzen, oder mit Begruendung in LICENSE_EXCEPTIONS und im Lieferantenregister (docs/register/qms-lieferanten.csv) aufnehmen.');
    process.exit(1);
  }

  if (exceptions.size) {
    console.log('Begruendete Ausnahmen:');
    for (const [name, reason] of exceptions) console.log(`  ${name}: ${reason}`);
  }
  console.log('Lizenz-Gate: bestanden');
}

// ---------------------------------------------------------------- notdone
/**
 * Regeln fuer "## Not yet done" in CHANGELOG.md.
 *
 * Bewusst nur PRUEFEN, nie schreiben. Der Abschnitt ist Prosa mit Begruendung
 * ("warum offen", "wo es weitergeht"); ein Skript, das Bullets umformuliert,
 * loescht genau die Information, die den Eintrag wertvoll macht. Geprueft wird,
 * was mechanisch entscheidbar ist — der Rest bleibt Handarbeit.
 *
 * Warum der Abschnitt kein Gate-Fehler werden darf, obwohl er geprueft wird:
 * ein offener Punkt ist ein Zustand, kein Verstoss. Fehler sind nur die Faelle,
 * in denen der Abschnitt sich selbst widerspricht (fehlender Beleg, tote
 * Commit-Referenz, nicht letzter Abschnitt).
 */
const CHANGELOG = join(ROOT, 'CHANGELOG.md');
const DONE_MARK = /\b(Done|Superseded|Completed|Behoben|Erledigt)\b/i;
const COMMIT_TOKEN = /^[0-9a-f]{7,40}$/;
const FILE_TOKEN = /^[\w@./-]+\.(ts|tsx|js|mjs|cjs|json|md|csv|ya?ml|png|jpe?g|svg|css|html|sh|ps1)$/;

/** Alle versionierten Pfade, einmalig — ein `git ls-files` statt einer Suche pro Token. */
function trackedFiles() {
  try {
    return execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
      .split('\n').filter(Boolean);
  } catch { return null; }
}

function commitExists(sha) {
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch { return false; }
}

function notdone() {
  if (!existsSync(CHANGELOG)) {
    console.error('FEHLT: CHANGELOG.md');
    process.exit(2);
  }
  const lines = readFileSync(CHANGELOG, 'utf8').split('\n');
  const start = lines.findIndex((l) => /^##\s+Not yet done\s*$/.test(l));
  if (start < 0) {
    console.error('FEHLER: Abschnitt "## Not yet done" fehlt in CHANGELOG.md.');
    process.exit(1);
  }

  // Muss der letzte Abschnitt sein: alles dahinter liest sich als Nachtrag zu
  // einer Liste, die eigentlich offen ist.
  const later = lines.slice(start + 1).filter((l) => /^##\s+/.test(l));
  if (later.length) {
    console.error(`FEHLER: "## Not yet done" ist nicht der letzte Abschnitt — danach folgt "${later[0].trim()}".`);
    process.exit(1);
  }

  // "- " am Zeilenanfang startet einen Punkt; eingerueckte Zeilen gehoeren dazu.
  const items = [];
  for (const line of lines.slice(start + 1)) {
    if (/^- /.test(line)) items.push([line]);
    else if (items.length && line.trim()) items[items.length - 1].push(line);
  }

  if (!items.length) {
    console.error('FEHLER: "## Not yet done" enthaelt keine Eintraege.');
    process.exit(1);
  }

  const files = trackedFiles();
  let errors = 0;
  let warnings = 0;

  for (const [i, itemLines] of items.entries()) {
    const text = itemLines.join('\n');
    const head = text.replace(/^-\s*/, '').replace(/\s+/g, ' ').slice(0, 64);
    const label = `Eintrag ${i + 1} (${head}…)`;
    const tokens = [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const done = DONE_MARK.test(text);

    // Eine Behauptung ohne Datei und ohne Commit ist eine Meinung, kein Befund.
    if (!tokens.length) {
      console.warn(`WARNUNG ${label}: nennt weder Datei noch Commit.`);
      warnings++;
    }

    for (const sha of tokens.filter((t) => COMMIT_TOKEN.test(t))) {
      if (!commitExists(sha)) {
        console.error(`FEHLER ${label}: Commit \`${sha}\` existiert nicht.`);
        errors++;
      }
    }

    // Dateipfade nur bei offenen Punkten pruefen. Ein abgeschlossener Punkt
    // nennt oft Pfade, die es so nicht mehr gibt (umbenannt, ersetzt) — das ist
    // Historie, kein Mangel.
    if (files && !done) {
      for (const t of tokens) {
        if (COMMIT_TOKEN.test(t) || !FILE_TOKEN.test(t)) continue;
        const base = t.split('/').pop();
        const found = files.some((f) => f === t || f.endsWith('/' + t) || f.split('/').pop() === base);
        if (!found) {
          console.warn(`WARNUNG ${label}: Datei \`${t}\` nicht im Baum gefunden.`);
          warnings++;
        }
      }
    }

    // Durchstreichen ohne Beleg ist kein Abschluss — Datum oder Commit muss dran.
    if (text.includes('~~') && !done) {
      console.warn(`WARNUNG ${label}: durchgestrichen, aber ohne "Done/Superseded" und Beleg.`);
      warnings++;
    }
  }

  console.log(`${items.length} offene Punkte · ${errors} Fehler · ${warnings} Warnungen`);
  if (errors) {
    console.error('"## Not yet done" verletzt die Regeln — siehe docs/ENGINEERING-CHECKLIST.md, Abschnitt Changelog.');
    process.exit(1);
  }
}

const mode = process.argv[2] || 'check';
if (mode === 'check') check();
else if (mode === 'metrics') metrics();
else if (mode === 'licenses') licenses();
else if (mode === 'notdone') notdone();
else {
  console.error('Aufruf: node scripts/dev/docctl.mjs [check|metrics|licenses|notdone]');
  process.exit(2);
}
