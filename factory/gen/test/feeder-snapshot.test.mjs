// gather.mjs reads the client's own site snapshot: style, menu and pages (FEEDER-STYLE). Fixture: invented, run-marlow/snapshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GATHER = path.join(HERE, '..', 'feeder', 'gather.mjs');
const RUN = path.join(HERE, 'fixtures', 'run-marlow', 'pewp');
const SNAPS = path.join(HERE, 'fixtures', 'run-marlow', 'snapshots');
const NEWEST = 'snapshots/2026-01-05';
const MARK_NEW = 'SNAPSHOT-MARKER-52';
const MARK_OLD = 'OLDER-MARKER-31';
const MARK_SET = 'SETASIDE-MARKER-99';

function tmp(tag) { return fs.mkdtempSync(path.join(os.tmpdir(), 'feeder-snap-' + tag + '-')); }

function gather(args, script = GATHER) {
  const dir = tmp('out');
  const out = path.join(dir, 'digest.json');
  const r = spawnSync(process.execPath, [script, ...args, '--out', out], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
  const text = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, text, digest: text ? JSON.parse(text) : null };
}

const auto = () => gather(['--run', RUN]).digest; // no --snapshot: the newest dated folder beside the run folder

test('fonts: generic names dropped, ranked by count, the h1/h2 family first as display, each with origin and source', () => {
  const d = auto();
  const f = d.brand.fonts.filter((x) => /^snapshots\//.test(x.source));
  assert.deepEqual(f.map((x) => [x.value, x.count, x.origin]), [
    ['Fraunces', 2, 'template-stylesheet'], // display: first although Inter is used more
    ['Inter', 3, 'template-stylesheet'],
    ['Caveat', 2, 'inline'],
  ]);
  assert.equal(f[0].role, 'display');
  assert.ok(!f.some((x) => /^(serif|sans-serif|system-ui|inherit|monospace|cursive)$/i.test(x.value)), 'generic names are dropped');
  assert.match(f[0].source, /^snapshots\/2026-01-05\/pages\/home\/head\.html$/);
  assert.match(f[2].source, /^snapshots\/2026-01-05\/pages\/home\/body\.html$/);
});

test('colours: hex and rgb normalised to lower-case hex, ranked, where from the property, white and black flagged, origin kept', () => {
  const c = auto().brand.colours.filter((x) => /^snapshots\//.test(x.source));
  const by = (v, o) => c.find((x) => x.value === v && x.origin === o);
  assert.ok(c.every((x) => /^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(x.value)), 'lower-case hex only: ' + c.map((x) => x.value));
  assert.deepEqual([c[0].value, c[0].count, c[0].where, c[0].origin], ['#0f6b6e', 3, 'color', 'template-stylesheet']); // 2 hex + 1 rgb(), one more on a border
  for (let i = 1; i < c.length; i++) assert.ok(c[i - 1].count >= c[i].count, 'ranked at ' + i);
  assert.equal(by('#ffffff', 'template-stylesheet').flag, 'white');
  assert.equal(by('#ffffff', 'template-stylesheet').where, 'background');
  assert.equal(by('#000000', 'template-stylesheet').flag, 'black');
  assert.equal(by('#0000001a', 'template-stylesheet').where, 'border'); // rgba(0,0,0,.1)
  assert.equal(by('#0000001a', 'template-stylesheet').flag, undefined);
  assert.equal(by('#f6f3ee', 'template-stylesheet').where, 'background');
  assert.deepEqual([by('#2a4d3e', 'inline').count, by('#2a4d3e', 'inline').where], [2, 'background']);
  assert.equal(by('#c8553d', 'inline').where, 'other'); // an svg fill
  assert.equal(by('#c8553d', 'template-stylesheet').where, 'background');
  assert.match(by('#2a4d3e', 'inline').source, /^snapshots\/2026-01-05\/pages\/home\/body\.html$/);
});

test('menu: the first nav of the home page, a nested list as children, labels and hrefs, with source', () => {
  const m = auto().menu;
  assert.deepEqual(m.map((x) => [x.label, x.href]), [['Buy', '/buy/'], ['About', '/about/'], ['Contact', '/contact/']]);
  assert.deepEqual(m[0].children.map((x) => [x.label, x.href]), [['Alder Bay', '/buy/alder-bay/']]);
  assert.equal(m[1].children, undefined);
  assert.equal(m[0].source, 'snapshots/2026-01-05/pages/home/body.html');
  assert.equal(m[0].children[0].source, 'snapshots/2026-01-05/pages/home/body.html');
});

test('existingPages: every pages/SLUG with url, route from the slug, title, h1 and meta description, with source', () => {
  const p = auto().existingPages.filter((x) => /^snapshots\//.test(x.source));
  assert.deepEqual(p.map((x) => x.route), ['/', '/about/', '/buy/alder-bay/']);
  const h = p[0];
  assert.equal(h.url, 'https://www.marlowfinch.example/');
  assert.equal(h.title, 'Marlow Finch Homes | Alder Bay real estate');
  assert.equal(h.h1, 'Homes in Alder Bay, sold with care');
  assert.match(h.description, /^Marlow Finch Homes helps families buy and sell/);
  assert.equal(h.source, 'snapshots/2026-01-05/pages/home');
  assert.equal(p[2].slug, 'buy__alder-bay');
  assert.equal(p[2].h1, 'Homes for sale in Alder Bay');
});

test('voice samples: the home h1, the first 3 h2 and the meta description, nothing invented', () => {
  const v = auto().brand.voice;
  assert.deepEqual(v.map((x) => x.kind), ['h1', 'h2', 'h2', 'h2', 'description']);
  assert.equal(v[0].value, 'Homes in Alder Bay, sold with care');
  assert.deepEqual(v.filter((x) => x.kind === 'h2').map((x) => x.value), ['Buying your first home', 'Selling with a plan', 'Moving to Port Wren']);
  assert.ok(v.every((x) => /^snapshots\/2026-01-05\/pages\/home\/(head|body)\.html$/.test(x.source)));
});

test('photos and logo: og:image and img made absolute, with alt, width, file and where they sit; the logo is the first img in the header', () => {
  const d = auto();
  const ph = d.brand.photos.filter((x) => /^snapshots\//.test(x.source));
  assert.equal(ph[0].kind, 'og');
  assert.equal(ph[0].value, 'https://cdn.pinewood.example/img/hero-alder-bay.jpg');
  const team = ph.find((x) => /team-photo/.test(x.value));
  assert.deepEqual([team.alt, team.width, team.file, team.place, team.ownHost], ['Marlow Finch at an open house', '1200', 'team-photo-marlow.jpg', 'main', false]);
  const sun = ph.find((x) => /sunset/.test(x.value));
  assert.equal(sun.value, 'https://www.marlowfinch.example/uploads/alder-bay-sunset.jpg');
  assert.deepEqual([sun.alt, sun.place, sun.ownHost], ['', 'main', true]);
  assert.equal(ph.find((x) => /equal-housing/.test(x.value)).place, 'footer');
  assert.equal(ph.find((x) => /logo-marlow/.test(x.value)).place, 'header');
  assert.equal(ph.filter((x) => /logo-marlow/.test(x.value)).length, 1, 'one photo per address, not one per page');
  const main = ph.map((x) => x.place);
  assert.ok(main.indexOf('footer') > main.lastIndexOf('main'), 'main content first, chrome after');
  assert.deepEqual(d.brand.logo.map((x) => [x.value, x.alt, x.kind]), [['https://www.marlowfinch.example/media/logo-marlow.svg', 'Marlow Finch Homes', 'img']]);
});

test('platform: what tells the brokerage or platform template apart from the client, recorded not judged', () => {
  const pl = auto().brand.platform;
  const gen = pl.filter((x) => x.kind === 'generator');
  assert.deepEqual(gen.map((x) => x.value), ['Pinewood Sites 4.2']);
  assert.match(gen[0].source, /^snapshots\/2026-01-05\/pages\/home\/head\.html/);
  const hosts = pl.filter((x) => /-host$/.test(x.kind)).map((x) => x.kind + ':' + x.value).sort();
  assert.deepEqual(hosts, ['script-host:cdn.pinewood.example', 'script-host:widgets.brokerhub.example', 'stylesheet-host:cdn.pinewood.example', 'stylesheet-host:fonts.googleapis.com']);
  assert.ok(!pl.some((x) => /marlowfinch/.test(x.value) && /-host$/.test(x.kind)), 'the site\'s own host is not listed (www stripped)');
  const pb = pl.filter((x) => x.kind === 'powered-by').map((x) => x.value);
  assert.ok(pb.includes('Website powered by Pinewood Sites'), JSON.stringify(pb));
  assert.ok(pb.includes('Marlow Finch Homes, a Harrow & Vale Realty brokerage'), JSON.stringify(pb));
  assert.ok(pl.some((x) => x.kind === 'header' && x.value === 'Pinewood Sites' && /response\.json#headers/.test(x.source)));
  assert.ok(pl.every((x) => /^snapshots\//.test(x.source)));
});

test('only the newest dated folder is read; inputs name it once', () => {
  const r = gather(['--run', RUN]);
  assert.ok(r.text.includes(MARK_NEW), 'the newest snapshot is read');
  assert.ok(!r.text.includes(MARK_OLD), 'an older dated folder is not read');
  assert.ok(!r.text.includes(MARK_SET), 'a set-aside folder is not read');
  assert.deepEqual(r.digest.excluded, [], 'a set-aside folder is not even a candidate');
  const inp = r.digest.inputs.filter((i) => /^snapshots\//.test(i.path));
  assert.equal(inp.length, 1);
  assert.equal(inp[0].path, NEWEST);
  assert.ok(inp[0].files >= 9 && inp[0].size > 1000, JSON.stringify(inp[0]));
  assert.deepEqual(r.digest.snapshot, { path: path.join(SNAPS, '2026-01-05').split('\\').join('/'), pagesRead: 3, pagesFound: 3 }, 'the digest says which snapshot folder was read');
  const part = gather(['--run', RUN, '--exclude', '/pages/about/']);
  assert.deepEqual([part.digest.snapshot.pagesRead, part.digest.snapshot.pagesFound], [2, 3], 'a page whose files are all excluded is found, not read');
});

test('--exclude: a snapshot whose path holds the text is never opened (the next newest dated one is used)', () => {
  const r = gather(['--run', RUN, '--exclude', '2026-01-05']);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!r.text.includes(MARK_NEW), 'the excluded snapshot text is not in the digest');
  assert.ok(r.text.includes(MARK_OLD), 'the older dated folder is the newest left');
  assert.ok(r.digest.excluded.some((e) => e.path === NEWEST && e.match === '2026-01-05'), JSON.stringify(r.digest.excluded));
  assert.match(r.digest.snapshot.path, /\/snapshots\/2026-01-02$/);
  const none = gather(['--run', RUN, '--snapshot', path.join(SNAPS, '2026-01-05'), '--exclude', 'snapshots']);
  assert.equal(none.status, 0, none.stderr);
  assert.ok(!none.text.includes(MARK_NEW) && !none.text.includes(MARK_OLD));
  assert.deepEqual(none.digest.menu, []);
  assert.ok(none.digest.excluded.some((e) => e.path === NEWEST && e.match === 'snapshots'));
  assert.ok(!none.digest.inputs.some((i) => /^snapshots/.test(i.path)));
  assert.equal(none.digest.snapshot, null, 'no snapshot read: digest.snapshot is null');
});

test('mutant: with the exclude gate broken the snapshot leaks (the exclude test measures something)', () => {
  const src = fs.readFileSync(GATHER, 'utf8');
  const head = 'export function excludedBy(file, excludes) {';
  assert.ok(src.includes(head), 'the patch target exists');
  const dir = tmp('mut');
  const mutant = path.join(dir, 'gather.mjs');
  fs.writeFileSync(mutant, src.split(head).join(head + ' return null;'));
  const r = gather(['--run', RUN, '--exclude', '2026-01-05'], mutant);
  assert.ok(r.text.includes(MARK_NEW), 'the mutant reads the snapshot it must not read');
});

test('set-aside: a path with set-aside in it is never opened, named or not; only date-named folders are candidates', () => {
  const named = gather(['--run', RUN, '--snapshot', path.join(SNAPS, 'set-aside-2026-01-06')]);
  assert.equal(named.status, 0, named.stderr);
  assert.ok(!named.text.includes(MARK_SET), 'the set-aside folder is not opened');
  assert.ok(named.digest.excluded.some((e) => e.path === 'snapshots/set-aside-2026-01-06' && e.match === 'set-aside'), JSON.stringify(named.digest.excluded));
  assert.deepEqual(named.digest.existingPages.filter((p) => /^snapshots/.test(p.source)), []);
  const inSet = path.join(tmp('setdir'), 'set-aside-old', '2026-01-04'); // a dated folder inside a set-aside one
  fs.mkdirSync(path.join(inSet, 'pages', 'home'), { recursive: true });
  fs.writeFileSync(path.join(inSet, 'pages', 'home', 'head.html'), '<title>' + MARK_SET + '</title>');
  const inner = gather(['--run', RUN, '--snapshot', inSet]);
  assert.ok(!inner.text.includes(MARK_SET), 'a dated folder under a set-aside path is not opened');
  assert.ok(inner.digest.excluded.some((e) => e.match === 'set-aside'));
  const odd = tmp('odd');
  fs.mkdirSync(path.join(odd, 'misc', 'pages', 'home'), { recursive: true });
  fs.writeFileSync(path.join(odd, 'misc', 'pages', 'home', 'head.html'), '<title>NOT-DATED-77</title>');
  const nd = gather(['--run', RUN, '--snapshot', path.join(odd, 'misc')]);
  assert.ok(!nd.text.includes('NOT-DATED-77'), 'a folder not named as a date is not read');
  assert.ok(nd.digest.unreadable.some((u) => /not a dated folder/.test(u.error)), JSON.stringify(nd.digest.unreadable));
});

test('mutant: with the set-aside gate broken the folder leaks; with the date filter broken a set-aside folder becomes a candidate', () => {
  const src = fs.readFileSync(GATHER, 'utf8');
  const g1 = 'export function isSetAside(file) {';
  const g2 = 'export function isDateFolder(name) {';
  assert.ok(src.includes(g1) && src.includes(g2), 'the patch targets exist');
  const dir = tmp('mut2');
  const m1 = path.join(dir, 'gather-a.mjs');
  fs.writeFileSync(m1, src.split(g1).join(g1 + ' return false;'));
  const inSet = path.join(tmp('setdir'), 'set-aside-old', '2026-01-04');
  fs.mkdirSync(path.join(inSet, 'pages', 'home'), { recursive: true });
  fs.writeFileSync(path.join(inSet, 'pages', 'home', 'head.html'), '<title>' + MARK_SET + '</title>');
  const a = gather(['--run', RUN, '--snapshot', inSet], m1);
  assert.ok(a.text.includes(MARK_SET), 'the mutant opens the set-aside folder it must not open');
  const m2 = path.join(dir, 'gather-b.mjs');
  fs.writeFileSync(m2, src.split(g2).join(g2 + ' return true;'));
  const b = gather(['--run', RUN], m2);
  assert.ok(b.digest.excluded.some((e) => e.match === 'set-aside'), 'broken date filter: the set-aside folder becomes a candidate (the gate still refuses it)');
});

test('no snapshot: empty lists and an absent note, never a throw; a bad snapshot folder is skipped', () => {
  const parent = tmp('nosnap');
  const run = path.join(parent, 'pewp');
  fs.mkdirSync(run);
  fs.writeFileSync(path.join(run, 'business.json'), JSON.stringify({ name: 'Thin Co' }));
  const r = gather(['--run', run]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([r.digest.menu, r.digest.brand.fonts, r.digest.brand.colours, r.digest.brand.photos, r.digest.brand.logo, r.digest.brand.voice, r.digest.existingPages], [[], [], [], [], [], [], []]);
  const ns = gather(['--run', run, '--no-snapshot']).digest;
  assert.deepEqual(ns.brand, { colours: [], fonts: [], tone: [], photos: [], logo: [], voice: [], platform: [] }, 'logo, voice and platform always exist, empty when no snapshot');
  assert.equal(ns.snapshot, null);
  assert.equal(r.digest.snapshot, null);
  assert.deepEqual(r.digest.brand.platform, []);
  assert.ok(r.digest.absent.includes('snapshots'), JSON.stringify(r.digest.absent));
  const bad = path.join(parent, 'snapshots', '2026-02-01', 'pages', 'home');
  fs.mkdirSync(bad, { recursive: true });
  fs.writeFileSync(path.join(bad, 'head.html'), '<style>{{{ broken');
  fs.writeFileSync(path.join(bad, 'response.json'), '{not json');
  const r2 = gather(['--run', run]);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(r2.digest.menu, []);
  const r3 = gather(['--run', run, '--snapshot', path.join(parent, 'snapshots', '2099-01-01')]);
  assert.equal(r3.status, 0, r3.stderr);
  assert.ok(r3.digest.absent.includes('snapshots'));
  const r4 = gather(['--run', RUN, '--no-snapshot']);
  assert.deepEqual(r4.digest.menu, []);
  assert.ok(!r4.text.includes(MARK_NEW));
});

test('at most 12 other pages are sampled for style; every page is listed; the cap cuts photos and pages before phrases', () => {
  const parent = tmp('many');
  const run = path.join(parent, 'pewp');
  fs.mkdirSync(run);
  const clusters = [];
  for (let i = 0; i < 20; i++) clusters.push({ primaryQuery: 'phrase number ' + i, volume: i + 1, location: 'Alder Bay, OR' });
  fs.writeFileSync(path.join(run, 'targets.json'), JSON.stringify({ clusters }));
  for (let i = 0; i < 20; i++) {
    const d = path.join(parent, 'snapshots', '2026-03-01', 'pages', i === 0 ? 'home' : 'page-' + String(i).padStart(2, '0'));
    fs.mkdirSync(d, { recursive: true });
    const hex = '#' + (0x100000 + i * 4097).toString(16).slice(0, 6);
    fs.writeFileSync(path.join(d, 'head.html'), '<title>Page ' + i + ' ' + 'long title words '.repeat(6) + '</title>\n<style>.p' + i + '{color:' + hex + '}</style>');
    fs.writeFileSync(path.join(d, 'body.html'), '<h1>Heading ' + i + '</h1><img src="/img/p' + i + '.jpg" alt="' + 'alt '.repeat(10) + '">');
    fs.writeFileSync(path.join(d, 'response.json'), JSON.stringify({ url: 'https://x.example/' + (i === 0 ? '' : 'page-' + i + '/'), finalUrl: 'https://x.example/' + (i === 0 ? '' : 'page-' + i + '/') }));
  }
  const wide = gather(['--run', run]);
  assert.equal(wide.status, 0, wide.stderr);
  assert.equal(wide.digest.existingPages.length, 20, 'every page is listed');
  assert.equal(new Set(wide.digest.brand.colours.map((c) => c.value)).size, 13, 'the home page and 12 others give style');
  assert.equal(wide.digest.brand.photos.length, 12, 'at most 12 photos');
});

// The cut order (department head, 2026-12-13): photos down to 6, then phrases (lowest volume first, one per audience and place
// pair and at least 120 kept), then photos to 0, and only then existingPages. Menu, client facts, areas, audiences and rivals are never cut.
test('cut order: photos to 6, phrases to 120, photos to 0, and only then existing pages; menu, facts, areas, audiences, rivals never cut', () => {
  const parent = tmp('order');
  const run = path.join(parent, 'pewp');
  fs.mkdirSync(path.join(run, 'research'), { recursive: true });
  const clusters = [];
  for (let i = 0; i < 300; i++) clusters.push({ primaryQuery: 'homes for sale phrase number ' + String(i).padStart(3, '0'), volume: i + 1, location: 'Alder Bay, OR' });
  fs.writeFileSync(path.join(run, 'targets.json'), JSON.stringify({ clusters }));
  fs.writeFileSync(path.join(run, 'business.json'), JSON.stringify({ name: 'Order Co', audiences: ['First buyers', 'Sellers'], locations: [{ name: 'Alder Bay' }, { name: 'Port Wren' }] }));
  fs.writeFileSync(path.join(run, 'research', 'competitors-checked.json'), JSON.stringify({ rows: [1, 2, 3].map((i) => ({ name: 'Rival ' + i, domain: 'rival' + i + '.example', kind: 'agent', closeness: 'near' })) }));
  for (let i = 0; i < 20; i++) {
    const d = path.join(parent, 'snapshots', '2026-03-01', 'pages', i === 0 ? 'home' : 'page-' + String(i).padStart(2, '0'));
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'head.html'), '<title>Page ' + i + ' ' + 'long title words '.repeat(6) + '</title>');
    fs.writeFileSync(path.join(d, 'body.html'), (i === 0 ? '<nav><ul><li><a href="/buy/">Buy</a></li><li><a href="/sell/">Sell</a></li></ul></nav>' : '') + '<h1>Heading ' + i + '</h1><img src="/img/p' + i + '.jpg" alt="' + 'alt '.repeat(10) + '">');
    fs.writeFileSync(path.join(d, 'response.json'), JSON.stringify({ url: 'https://x.example/' + (i === 0 ? '' : 'page-' + i + '/') }));
  }
  const base = gather(['--run', run, '--cap', '100000000']).digest;
  assert.deepEqual([base.phrases.length, base.brand.photos.length, base.existingPages.length, base.menu.length, base.rivals.length, base.audiences.length], [300, 12, 20, 2, 3, 2], 'the fixture is whole');
  const full = Buffer.byteLength(JSON.stringify(base, null, 2));
  const seen = { photosOnly: 0, phrasesWithSix: 0, photosBelowSix: 0, pages: 0 };
  // one cap that lands between "phrases at 120" and "existing pages": 120 phrases and 3 photos fit, 6 photos do not
  const mid = Buffer.byteLength(JSON.stringify({ ...base, phrases: base.phrases.slice(0, 120), brand: { ...base.brand, photos: base.brand.photos.slice(0, 3) }, cut: { photos: 9, phrases: 180, capBytes: 99999 } }, null, 2));
  const caps = [0.99, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.35, 0.3, 0.25, 0.2, 0.15, 0.1, 0.05].map((f) => Math.max(500, Math.floor(full * f)));
  for (const cap of [...caps, mid]) {
    const r = gather(['--run', run, '--cap', String(cap)]);
    assert.equal(r.status, 0, r.stderr);
    const d = r.digest; const at = 'cap ' + cap + ' cut ' + JSON.stringify(d.cut);
    const np = d.phrases.length; const ph = d.brand.photos.length; const ep = d.existingPages.length;
    for (const k of ['menu', 'areas', 'audiences', 'rivals', 'client']) assert.deepEqual(d[k], base[k], k + ' is never cut: ' + at);
    assert.ok(np >= 120, 'at least 120 phrases stay: ' + np + ' ' + at);
    assert.deepEqual(d.phrases.map((p) => p.text), base.phrases.slice(0, np).map((p) => p.text), 'the lowest volume goes first: ' + at);
    if (np < 300) assert.ok(ph <= 6, 'phrases are cut only after photos are down to 6: ' + at);
    if (ph < 6) assert.equal(np, 120, 'photos go below 6 only when phrases are down to 120: ' + at);
    if (ep < 20) assert.ok(ph === 0 && np === 120, 'existing pages are cut last: ' + at);
    assert.equal(d.cut.photos ?? 0, 12 - ph, at);
    assert.equal(d.cut.phrases ?? 0, 300 - np, at);
    assert.equal(d.cut.existingPages ?? 0, 20 - ep, at);
    if (Buffer.byteLength(r.text) > cap + 1) assert.ok(ep === 0 && ph === 0 && np === 120, 'over the cap only when nothing cuttable is left: ' + at);
    if (ph > 0 && ph < 12 && np === 300) seen.photosOnly++;
    if (ph === 6 && np < 300 && np > 120) seen.phrasesWithSix++;
    if (ph < 6 && ep === 20 && np === 120) seen.photosBelowSix++;
    if (ep < 20) seen.pages++;
  }
  assert.ok(Object.values(seen).every((n) => n > 0), 'every step of the order was reached: ' + JSON.stringify(seen));
});
