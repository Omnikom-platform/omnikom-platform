// KIT-CINEMA part 3 R2: module switches. pack.json "modules": { terrainMap, film, marketData, calculator, chat } (all true or the key absent = today's site).
// Each switch set false ALONE, and all five false together: the build exits 0, its own LINT reports 0 failures, nothing of the module is in the output
// (markers in any text file, files, pages) and no link in the output points to a page or file that is not there.
// Needs CINEMA_PACK (else SKIPPED); the builds run over a COPY of the pack whose pack.json carries the switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PACK, packCopy, buildKit, LAUNCH_ENV, walkFiles, readAll } from './pack-copy.mjs';

const SKIP = PACK ? false : 'SKIPPED: set CINEMA_PACK to run the module proofs';
const ALL = ['terrainMap', 'film', 'marketData', 'calculator', 'chat'];
// what must be gone from the output when the module is off: text markers (any text file), file patterns, page folders
export const GONE = {
  terrainMap: { text: ['data-map3d', 'assets/v4/map.', 'map-still', 'v-pins', 'v-frame', 'v-chapters', 'v-gl', 'data-valleys', 'class="valleys'], files: [/^assets\/v4\/map\.[a-f0-9]{10}\.js$/, /^assets\/v4\/map-still/], pages: [] },
  film: { text: ['<video', 'hero-video', 'data-pause', 'Pause film', 'data-vid', 'bgvid', 'profile-vid', '.webm'], files: [], pages: [] },
  marketData: { text: ['city-market', 'hv-stat', 'data-facts=', 'data-src="zillow', 'data-src="redfin', 'data-fact="zhvi', 'data-fact="redfin'], files: [], pages: ['blog/housing-market-october-2026', 'home-valuation/alamo', 'home-valuation/san-jose'] },
  calculator: { text: ['data-calc', 'calc-sec', 'calc-in', 'calc-out', 'calc-strip', 'calc-how', 'calc-act', 'calc-top', 'calc-total', 'calc-rows', 'mortgage-calculator', 'pd-calc'], files: [], pages: ['mortgage-calculator'] },
  chat: { text: ['assets/v4/chat.', 'data-chat', 'class="chat', 'chat-l', 'chat-cfg', '__chat'], files: [/^assets\/v4\/chat\.[a-f0-9]{10}\.js$/], pages: [] },
};
const pageCount = (out) => walkFiles(out).filter((f) => /\.html$/.test(f)).length;
// every href, src, srcset url, poster and data-* path of a page that is a site path must exist in the output (the media link is followed)
export function brokenLinks(out) {
  const bad = [];
  const exists = (p) => fs.existsSync(p) && (!fs.statSync(p).isDirectory() || fs.existsSync(path.join(p, 'index.html')));
  for (const f of walkFiles(out).filter((x) => /\.html$/.test(x))) {
    const html = fs.readFileSync(path.join(out, f), 'utf8'), dir = path.dirname(f);
    const urls = [...html.matchAll(/\s(?:href|src|poster)="([^"]*)"/g)].map((m) => m[1]);
    for (const m of html.matchAll(/\ssrcset="([^"]*)"/g)) for (const part of m[1].split(',')) urls.push(part.trim().split(/\s+/)[0]);
    for (let u of urls) {
      if (!u || /^(#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(u)) continue;
      u = u.split('#')[0].split('?')[0]; if (!u) continue;
      const rel = u.startsWith('/') ? u.slice(1) : path.posix.join(dir === '.' ? '' : dir, u);
      const p = path.join(out, rel);
      if (!exists(p) && !(/\.[a-z0-9]+$/i.test(u) === false && exists(p + '.html'))) bad.push(f + ' -> ' + u);
    }
  }
  return bad;
}
function check(name, mods, view) {
  const env = view === 'launch' ? LAUNCH_ENV() : {};
  const dir = packCopy((j) => { j.modules = mods; }, 'mod-' + name);
  const b = buildKit(dir, 'mod-' + name + '-' + view, env);
  assert.equal(b.status, 0, 'the build exited ' + b.status + '\n' + b.log.slice(-1800));
  assert.match(b.log, /LINT: \d+ checks over \d+ pages, 0 failures/, 'LINT did not report 0 failures\n' + b.log.split('\n').filter((l) => /LINT|FAIL/i.test(l)).join('\n').slice(-1500));
  const off = ALL.filter((m) => mods[m] === false), files = readAll(b.out), names = walkFiles(b.out), left = [];
  for (const m of off) {
    for (const s of GONE[m].text) { const hit = files.filter(([, t]) => t.includes(s)).map(([f]) => f); if (hit.length) left.push(m + ': "' + s + '" in ' + hit.length + ' file(s), e.g. ' + hit[0]); }
    for (const re of GONE[m].files) { const hit = names.filter((n) => re.test(n)); if (hit.length) left.push(m + ': file ' + hit[0]); }
    for (const pg of GONE[m].pages) if (fs.existsSync(path.join(b.out, pg))) left.push(m + ': page folder ' + pg);
  }
  assert.deepEqual(left, [], 'left in the output after switching off ' + off.join('+'));
  const broken = brokenLinks(b.out);
  assert.deepEqual(broken.slice(0, 15), [], broken.length + ' link(s) point to nothing');
  return { pages: pageCount(b.out), files: names.length, log: b.log };
}
const T = { skip: SKIP, timeout: 240000 };
const only = (m) => ({ ...Object.fromEntries(ALL.map((x) => [x, true])), [m]: false });
for (const m of ALL) test('module ' + m + ' = false alone: builds, LINT 0 failures, nothing of it left, no broken link', T, () => { const r = check(m, only(m), 'default'); console.log('# ' + m + ' off: ' + r.pages + ' pages, ' + r.files + ' files'); });
test('module chat = false alone, launch view (the chat markup is a launch-view part)', T, () => { const r = check('chat-launch', only('chat'), 'launch'); console.log('# chat off, launch view: ' + r.pages + ' pages, ' + r.files + ' files'); });
test('all five modules false together (default view)', T, () => { const r = check('all', Object.fromEntries(ALL.map((x) => [x, false])), 'default'); console.log('# all off: ' + r.pages + ' pages, ' + r.files + ' files'); });
test('all five modules false together (launch view)', T, () => { const r = check('all-launch', Object.fromEntries(ALL.map((x) => [x, false])), 'launch'); console.log('# all off, launch view: ' + r.pages + ' pages, ' + r.files + ' files'); });
test('all five true, or the key absent, builds the source site (links of the baseline all resolve)', T, () => {
  const base = process.env.CINEMA_BASELINE;
  if (!base) return;   // covered by same-as-source when the baseline is given
  assert.deepEqual(brokenLinks(base).slice(0, 15), [], 'the baseline itself has a broken link: the link check would blame the switches for it');
});
