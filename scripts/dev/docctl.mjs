#!/usr/bin/env node
/**
 * docctl — Dokumentenlenkung nach ISO 9001:2015, 7.5.2 (Erstellen und Aktualisieren)
 * und 7.5.3 (Lenkung dokumentierter Information).
 *
 * Zwei Betriebsarten:
 *   node scripts/dev/docctl.mjs check     Prüft gelenkte Dokumente gegen das Register. Exit 1 bei Fehlern.
 *   node scripts/dev/docctl.mjs metrics    Erzeugt docs-generated/METRICS.md aus Testreports statt Handpflege.
 *
 * Grundsatz: Nur Dokumente, die in docs/register/qms-dokumente.csv stehen, sind "gelenkt"
 * und werden geprüft. Die übrige Fachdokumentation bleibt unangetastet — niemand pflegt
 * 100+ Dateien nach. Die Begründung dieses Zuschnitts steht in docs/QMS-DOKUMENTENLENKUNG.md.
 *
 * Kein npm-Paket, keine Abhängigkeiten: läuft mit jedem Node >= 18, auch ohne pnpm install.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';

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

const mode = process.argv[2] || 'check';
if (mode === 'check') check();
else if (mode === 'metrics') metrics();
else {
  console.error('Aufruf: node scripts/dev/docctl.mjs [check|metrics]');
  process.exit(2);
}
