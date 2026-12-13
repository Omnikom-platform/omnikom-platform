// R6: the kit holds no client. Runs anywhere.
//  (a) with SIGNAL_PACK set: no word of that pack's pack.json "clientWords" in any text file of the kit (case-insensitive, whole words);
//  (b) always: no US phone number, no "DRE" followed by digits, no http(s) domain except schema.org, w3.org and the font licence URLs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = /\.(html|js|mjs|css|json|md|txt|svg|xml)$/i;
const ALLOWED_HOSTS = [/^(www\.)?schema\.org$/, /^(www\.)?w3\.org$/, /^(scripts\.sil\.org|openfontlicense\.org)$/, /^(www\.)?gnu\.org$/, /^github\.com$/, /^fonts\.google\.com$/, /^(www\.)?sitemaps\.org$/];

const files = [];
(function walk(d) { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory()) walk(p); else if (TEXT.test(n.name)) files.push(p); } })(KIT);
const rel = (p) => path.relative(KIT, p).split(path.sep).join('/');
const lineOf = (text, i) => text.slice(0, i).split('\n').length;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function scan(re, label) {
  const hits = [];
  for (const f of files) { const t = fs.readFileSync(f, 'utf8'); for (const m of t.matchAll(re)) hits.push(`${rel(f)}:${lineOf(t, m.index)} ${label} "${m[0]}"`); }
  return hits;
}

test('the kit has text files to scan', () => assert.ok(files.length > 20, 'found ' + files.length));

test('(a) no client word from the pack in the kit', (t) => {
  if (!process.env.SIGNAL_PACK) return t.skip('SIGNAL_PACK not set: the client word list is the pack\'s');
  const words = JSON.parse(fs.readFileSync(path.join(process.env.SIGNAL_PACK, 'pack.json'), 'utf8')).clientWords;
  assert.ok(Array.isArray(words) && words.length > 20, 'pack.json clientWords is empty');
  const re = new RegExp('(?<![A-Za-z0-9])(' + words.map(esc).join('|') + ')(?![A-Za-z0-9])', 'gi');
  const hits = scan(re, 'client word');
  assert.deepEqual(hits, [], hits.length + ' client word(s) in the kit:\n' + hits.slice(0, 40).join('\n'));
});

test('(b) no US phone number in the kit', () => {
  const hits = scan(/(?<![\d.])(\+?1[\s.-]?)?\(?[2-9]\d{2}\)?[\s.-]?[2-9]\d{2}[\s.-]\d{4}(?![\d])/g, 'phone');
  assert.deepEqual(hits, [], hits.join('\n'));
});

test('(b) no DRE licence number in the kit', () => {
  const hits = scan(/\bDRE\b[\s#:.\-]*\d/gi, 'licence');
  assert.deepEqual(hits, [], hits.join('\n'));
});

test('(b) no http(s) domain in the kit except schema.org, w3.org and the font licence URLs', () => {
  const hits = [];
  for (const f of files) { const t = fs.readFileSync(f, 'utf8'); for (const m of t.matchAll(/https?:\/\/([A-Za-z0-9.-]+)/g)) if (!ALLOWED_HOSTS.some((h) => h.test(m[1]))) hits.push(`${rel(f)}:${lineOf(t, m.index)} domain "${m[0]}"`); }
  assert.deepEqual(hits, [], hits.join('\n'));
});
