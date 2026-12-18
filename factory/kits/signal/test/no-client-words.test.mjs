// R6: the kit holds no client. Runs anywhere.
//  (a) with SIGNAL_PACK set: no word of that pack's pack.json "clientWords" in any text file of the kit (case-insensitive, whole words);
//  (b) always: no US phone number, no "DRE" followed by digits, no http(s) domain except schema.org, w3.org and the font licence URLs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { textFiles, wordRe, scan as scanKit, rel as relTo, lineOf } from '../lib/client-scan.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALLOWED_HOSTS = [/^(www\.)?schema\.org$/, /^(www\.)?w3\.org$/, /^(scripts\.sil\.org|openfontlicense\.org)$/, /^(www\.)?gnu\.org$/, /^github\.com$/, /^fonts\.google\.com$/, /^(www\.)?sitemaps\.org$/, /^([a-z]+\.)?example\.(com|org|net)$/];   // example.* is reserved for sample text (RFC 2606): the plain pack's origin

const files = textFiles(KIT);   // the scan and its one exemption list are lib/client-scan.mjs, shared with factory/looks/test/cinema-look.test.mjs R5
const rel = (p) => relTo(KIT, p);

function scan(re, label) {
  const hits = [];
  for (const f of files) { const t = fs.readFileSync(f, 'utf8'); for (const m of t.matchAll(re)) hits.push(`${rel(f)}:${lineOf(t, m.index)} ${label} "${m[0]}"`); }
  return hits;
}

test('the kit has text files to scan', () => assert.ok(files.length > 20, 'found ' + files.length));

// the plain pack lives in the kit, so every check below reads it too: no client word, no real phone, no real domain
test('the scan reaches the plain pack (packs/plain)', () => {
  const plain = files.map(rel).filter((f) => f.startsWith('packs/plain/'));
  for (const must of ['packs/plain/pack.json', 'packs/plain/rows.json', 'packs/plain/contract.json', 'packs/plain/fragments/areas-map.html']) assert.ok(plain.includes(must), must + ' is not scanned');
});

test('(a) no client word from the pack in the kit', (t) => {
  if (!process.env.SIGNAL_PACK) return t.skip('SIGNAL_PACK not set: the client word list is the pack\'s');
  const words = JSON.parse(fs.readFileSync(path.join(process.env.SIGNAL_PACK, 'pack.json'), 'utf8')).clientWords;
  assert.ok(Array.isArray(words) && words.length > 20, 'pack.json clientWords is empty');
  const hits = scanKit(KIT, wordRe(words));   // the same scan as cinema-look R5 (lib/client-scan.mjs)
  assert.deepEqual(hits, [], hits.length + ' client word(s) in the kit:\n' + hits.slice(0, 40).join('\n'));
});

test('(b) no US phone number in the kit', () => {
  // 555-0100 to 555-0199 are the numbers reserved for fiction: the plain pack uses them
  const hits = scan(/(?<![\d.])(\+?1[\s.-]?)?\(?[2-9]\d{2}\)?[\s.-]?[2-9]\d{2}[\s.-]\d{4}(?![\d])/g, 'phone').filter((h) => !/"[^"]*555[\s.-]01\d\d"$/.test(h));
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
