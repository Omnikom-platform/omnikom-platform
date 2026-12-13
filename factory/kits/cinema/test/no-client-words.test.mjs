// R6 proof "no client in the kit": the kit's own files hold no word of the client.
// Always: a US phone number, "DRE" followed by digits, an http(s) domain that is not schema.org, w3.org, a font or a library licence.
// With CINEMA_PACK set: also every word of pack.json "clientWords" (whole word, any case; a word of one letter pair or fewer is not listed)
// and the client's internal code prefix (pack.json identity.prefix), as a part of any word, any case.
// No file is excused: there is no ledger and no exception list (the part-2 job moved every client word to the pack).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = /\.(mjs|js|css|json|md|txt|svg|html)$/i, SKIP_DIR = new Set(['test', 'node_modules', '.deps']);
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) walk(p, out); } else if (TEXT.test(e.name)) out.push(p); } return out; };
export const FILES = walk(KIT).filter((f) => !/[\\/](vendor|deps)[\\/]/.test(f));
const rel = (f) => path.relative(KIT, f).split(path.sep).join('/');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PHONE = /(?<![\d.])\(?\b\d{3}\)?[ .-]\d{3}[ .-]\d{4}\b/, DRE = /\bDRE\b[^\n\d]{0,12}\d/i, URL_RE = /https?:\/\/([a-z0-9.-]+)/gi;
const OK_HOST = /(^|\.)(schema\.org|w3\.org|fonts\.googleapis\.com|fonts\.gstatic\.com|gsap\.com|greensock\.com|github\.com|npmjs\.com|spdx\.org|opensource\.org|creativecommons\.org|unpkg\.com|leafletjs\.com|threejs\.org)$/i;
const words = (pack) => [...(pack.identity && pack.identity.prefix ? [new RegExp(esc(pack.identity.prefix), 'i')] : []), ...(pack.clientWords || []).map((w) => new RegExp('(?<![A-Za-z0-9])' + esc(w) + '(?![A-Za-z0-9])', /^[A-Z][a-z]{1,3}$/.test(w) ? '' : 'i'))];
export function scan(files, clientRes) {
  const hits = [];
  for (const f of files) {
    const lines = fs.readFileSync(f, 'utf8').split('\n'), r = rel(f);
    lines.forEach((l, i) => {
      const why = [];
      if (PHONE.test(l)) why.push('US phone');
      if (DRE.test(l)) why.push('DRE number');
      for (const m of l.matchAll(URL_RE)) if (!OK_HOST.test(m[1])) why.push('domain ' + m[1]);
      for (const re of clientRes) { const m = re.exec(l); if (m) why.push('word ' + m[0]); }
      if (why.length) hits.push(r + ':' + (i + 1) + ' ' + why.join(', ') + ' | ' + l.trim().slice(0, 90));
    });
  }
  return hits;
}
const PACK = process.env.CINEMA_PACK;
export const CLIENT_RES = PACK ? words(JSON.parse(fs.readFileSync(path.join(PACK, 'pack.json'), 'utf8'))) : [];
test('the kit holds no US phone, no DRE number and no foreign domain', () => {
  const hits = scan(FILES, []);
  assert.deepEqual(hits.slice(0, 40), [], hits.length + ' hit(s)');
});
test('the kit holds no word of pack.json "clientWords"', { skip: PACK ? false : 'SKIPPED: set CINEMA_PACK to run the client-word check' }, () => {
  const hits = scan(FILES, CLIENT_RES);
  assert.deepEqual(hits.slice(0, 40), [], hits.length + ' hit(s) in ' + new Set(hits.map((h) => h.split(':')[0])).size + ' file(s)');
});
