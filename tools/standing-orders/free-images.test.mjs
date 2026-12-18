// S13 "Only free-to-use images are pulled." (head-of-operations/STANDING-ORDERS.md, owner order 2026-12-12 17:13), enforced by CI.
// Three rules, all read from the tracked files (git ls-files), nothing runs outward:
//   1 download: a non-test source file that names a paid stock host, or a URL of an image or map tile on a host that is not on the free list, fails
//   2 credit:   a tracked image file has a CREDITS.md line naming it, a CREDIT.md in its folder or above, or sits in a folder of our own renders
//   3 attribution: a file that fetches OpenStreetMap or Esri tiles carries the attribution text, and a page that draws basemap tiles prints it
// Run: node tools/standing-orders/free-images.test.mjs   (the runner of tools/standing-orders runs it too)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const FREE_HOSTS = ['unsplash.com', 'pexels.com', 'pixabay.com', 'wikimedia.org', 'openstreetmap.org', 'omnikom.io', 'omnikom.ai'];
const PAID_HOSTS = ['shutterstock.com', 'istockphoto.com', 'gettyimages.com', 'adobestock.com', 'stock.adobe.com', 'depositphotos.com', '123rf.com', 'alamy.com', 'dreamstime.com'];
// Folders whose images are our own renders (HEAD 2026-12-12 18:46, scan.md C.1).
const OWN_RENDER = ['brand/', 'docs/blueprint/', 'docs/listings/', 'sites/test-demo-a/media/', 'tools/site-sign/assets/'];
const ownRender = (p) => OWN_RENDER.some((d) => p.startsWith(d)) || /^tools\/audit\/fixtures\/(.+\/)?leaf\.svg$/.test(p);
// A hit that is not ours to edit or not free for all uses: file, host, owner, reason. A stale row fails (i6).
const ALLOW = [
  { file: 'tools/design-engine/basemap.mjs', host: 'arcgisonline.com', owner: 'TOOLS', reason: 'attribution and terms, not free for all uses' },
  { file: 'skills/programmatic-enterprise-web-performance/assets/client-copy/omnikom-logo-full.png', owner: 'AUDIT', reason: 'a copy of our own logo (brand/pdf-kit/README.md:13), not ours to edit' },
];

const hostIn = (h, list) => list.some((d) => h === d || h.endsWith('.' + d));
const isTestPath = (p) => /(^|\/)(tests?|fixtures?|archive|planning|node_modules)\//.test(p) || /(^|\/)test([-.][-.\w]*)?\.(mjs|js)$/.test(p) || /\.test\.(mjs|js)$/.test(p);
const isCode = (p) => /\.(mjs|js|ts|py|sh|ps1)$/.test(p) && !isTestPath(p);
const isScanned = (p) => /\.(mjs|js|ts|py|sh|ps1|html|css|json|ya?ml)$/.test(p) && !isTestPath(p);
const PAID_RE = new RegExp('(?<![a-z0-9.-])((?:[a-z0-9-]+\\.)*(?:' + PAID_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|') + '))(?![a-z0-9-])', 'gi');
const isPage = (p) => /\.(html|mjs|js)$/.test(p) && !isTestPath(p);
const isImage = (p) => /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?)$/i.test(p);
const lineOf = (text, i) => text.slice(0, i).split('\n').length;
const read = (root, p) => { try { return fs.readFileSync(path.join(root, p), 'utf8'); } catch { return null; } };
const allowFor = (file, host) => ALLOW.find((a) => a.file === file && (!a.host || hostIn(host, [a.host])));

// rule 1: returns { fails, allowed }
function checkDownloads(root, files) {
  const fails = [], allowed = [];
  for (const p of files.filter(isScanned)) {
    const text = read(root, p); if (text === null) continue;
    // a paid host anywhere (a URL, or a host held in a constant without its scheme)
    for (const m of text.matchAll(PAID_RE)) {
      const host = m[1].toLowerCase(), a = allowFor(p, host);
      if (a) allowed.push({ file: p, host, owner: a.owner, reason: a.reason }); else fails.push(p + ':' + lineOf(text, m.index) + ': paid stock host ' + host + ' (S13)');
    }
    if (!isCode(p)) continue;
    for (const m of text.matchAll(/https?:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(\/[^\s"'`)<>]*)?/gi)) {
      const host = m[1].toLowerCase(), rest = m[2] || '';
      if (/(\.test|\.invalid|\.example)$|^example\.(com|org|net)$/.test(host)) continue;
      if (hostIn(host, PAID_HOSTS)) continue; // counted above
      const imageUrl = /\.(png|jpe?g|gif|webp|avif|svg)(\?|$)/i.test(rest) || /\/tile\//.test(rest);
      if (!imageUrl || hostIn(host, FREE_HOSTS)) continue;
      const a = allowFor(p, host);
      const msg = p + ':' + lineOf(text, m.index) + ': ' + 'image URL on a host not on the free list: ' + host + ' (S13)';
      if (a) allowed.push({ file: p, host, owner: a.owner, reason: a.reason }); else fails.push(msg);
    }
  }
  return { fails, allowed };
}

// rule 2
function checkCredits(root, files) {
  const fails = [], allowed = [];
  for (const p of files.filter(isImage)) {
    const a = allowFor(p); if (a) { allowed.push({ file: p, owner: a.owner, reason: a.reason }); continue; }
    if (ownRender(p)) continue;
    const base = path.posix.basename(p), named = new RegExp('(^|[^\\w.-])' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-]|\\.\\w)');
    let credited = false;
    for (let dir = path.posix.dirname(p); ; dir = path.posix.dirname(dir)) {
      const at = (f) => read(root, dir === '.' ? f : dir + '/' + f);
      if (at('CREDIT.md') !== null) credited = true;
      const cs = at('CREDITS.md'); if (cs !== null && named.test(cs)) credited = true;
      if (dir === '.') break;
    }
    if (!credited) fails.push(p + ': image file with no CREDITS.md line naming it, no CREDIT.md above it, and not in a folder of our own renders (S13)');
  }
  return { fails, allowed };
}

// rule 3
function checkAttribution(root, files) {
  const fails = [];
  for (const p of files.filter(isPage)) {
    const text = read(root, p); if (text === null) continue;
    const osm = /tile\.openstreetmap\.org/.test(text), esri = /arcgisonline\.com/.test(text);
    if (osm || esri) {
      if (!/\battribution\b/i.test(text)) fails.push(p + ': fetches map tiles and has no attribution text (S13)');
      else if (osm && !/OpenStreetMap contributors/.test(text)) fails.push(p + ': fetches OpenStreetMap tiles and its attribution does not say "OpenStreetMap contributors" (S13)');
      else if (esri && !/Esri/.test(text.replace(/arcgisonline\.com/g, ''))) fails.push(p + ': fetches Esri tiles and its attribution does not say "Esri" (S13)');
    } else if (/basemap/i.test(text) && /\.tiles\b/.test(text) && !/\.attribution\b/.test(text)) {
      fails.push(p + ': draws basemap tiles and never prints the basemap attribution (S13)');
    }
  }
  return { fails };
}

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'free-images-'));
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); return rel; };

test('i1 a downloader from a paid stock-photo host fails, naming file, line and host', () => {
  const r = tmp(), f = put(r, 'tools/x/get.mjs', "const r = await fetch('https://www.shutterstock.com/image-photo/a-123.jpg');\n");
  const { fails } = checkDownloads(r, [f]);
  assert.equal(fails.length, 1, fails.join('\n'));
  assert.match(fails[0], /^tools\/x\/get\.mjs:1: paid stock host www\.shutterstock\.com/);
});

test('i2 a downloader from unsplash passes; an image on a host off the list fails', () => {
  const r = tmp(), ok = put(r, 'tools/x/get.mjs', "await fetch('https://images.unsplash.com/photo-1.jpg');\n");
  assert.deepEqual(checkDownloads(r, [ok]).fails, []);
  const bad = put(r, 'tools/x/get2.mjs', "await fetch('https://cdn.some-photo-site.net/p/1.png');\n");
  const { fails } = checkDownloads(r, [bad]);
  assert.equal(fails.length, 1, fails.join('\n'));
  assert.match(fails[0], /not on the free list: cdn\.some-photo-site\.net/);
});

test('i3 an image file with no credit fails; a CREDITS.md line, a CREDIT.md or an own-render folder passes', () => {
  const r = tmp(), bare = put(r, 'assets/a/pic.jpg', 'x');
  const { fails } = checkCredits(r, [bare]);
  assert.equal(fails.length, 1, fails.join('\n'));
  assert.match(fails[0], /^assets\/a\/pic\.jpg: image file with no CREDITS\.md line/);
  put(r, 'assets/CREDITS.md', '- pic.jpg: someone, Unsplash License\n');
  assert.deepEqual(checkCredits(r, [bare]).fails, []);
  const other = put(r, 'assets/a/other.jpg', 'x');
  assert.equal(checkCredits(r, [other]).fails.length, 1, 'a CREDITS.md that does not name the file does not credit it');
  const whole = put(r, 'lib/CREDIT.md', 'by X, CC BY 4.0\n'), deep = put(r, 'lib/refs/p.webp', 'x');
  assert.deepEqual(checkCredits(r, [whole, deep]).fails, []);
  assert.deepEqual(checkCredits(r, [put(r, 'brand/logo.png', 'x')]).fails, []);
});

test('i5 tiles need the attribution: a fetcher or a page without it fails, with it passes', () => {
  const r = tmp();
  const f1 = put(r, 'tools/m/a.mjs', "const U = (z, x, y) => `https://tile.openstreetmap.org/$z}/$x}/$y}.png`;\n");
  const f2 = put(r, 'tools/m/b.mjs', "const U = `https://server.arcgisonline.com/x/tile/1/2/3`; const attribution = 'Maps';\n");
  const f3 = put(r, 'tools/m/page.html', '<script>const m = await load("basemap.json"); m.tiles.forEach(draw)</script>\n');
  const bad = checkAttribution(r, [f1, f2, f3]).fails;
  assert.equal(bad.length, 3, bad.join('\n'));
  assert.match(bad[0], /tools\/m\/a\.mjs: fetches map tiles and has no attribution/);
  assert.match(bad[1], /tools\/m\/b\.mjs: fetches Esri tiles and its attribution does not say "Esri"/);
  assert.match(bad[2], /tools\/m\/page\.html: draws basemap tiles and never prints/);
  const g1 = put(r, 'tools/m/c.mjs', "const URL = `https://tile.openstreetmap.org/1/2/3.png`; const attribution = '© OpenStreetMap contributors';\n");
  const g2 = put(r, 'tools/m/page2.html', '<script>const m = await load("basemap.json"); el.textContent = m.attribution; m.tiles.forEach(draw)</script>\n');
  assert.deepEqual(checkAttribution(r, [g1, g2]).fails, []);
});

test('i7 a paid stock host held in a constant without its scheme fails (the API-client form)', () => {
  const r = tmp(), f = put(r, 'tools/x/api.mjs', "const HOST = 'api.shutterstock.com';\nconst res = await fetch(`https://${HOST}/v2/images/search?query=porch`);\n");
  const { fails } = checkDownloads(r, [f]);
  assert.equal(fails.length, 1, fails.join('\n'));
  assert.match(fails[0], /^tools\/x\/api\.mjs:1: paid stock host api\.shutterstock\.com/);
  const page = put(r, 'sites/x/index.html', '<img src="https://www.istockphoto.com/photos/porch.jpg">\n');
  assert.equal(checkDownloads(r, [page]).fails.length, 1, 'a page that hotlinks a paid stock image fails');
});

test('i8 the audit-fixtures render exception covers the generated leaf.svg only, not any image dropped there', () => {
  const r = tmp();
  assert.deepEqual(checkCredits(r, [put(r, 'tools/audit/fixtures/site-a/img/leaf.svg', 'x')]).fails, []);
  const photo = put(r, 'tools/audit/fixtures/site-a/img/hero.jpg', 'x');
  assert.equal(checkCredits(r, [photo]).fails.length, 1, 'an uncredited photo under tools/audit/fixtures passed');
});

test('i9 a downloader whose name only starts with "test" is still checked', () => {
  const r = tmp(), f = put(r, 'tools/x/testimonial-photos.mjs', "await fetch('https://www.gettyimages.com/photos/a.jpg');\n");
  assert.equal(checkDownloads(r, [f]).fails.length, 1, 'testimonial-photos.mjs was skipped as a test file');
});

test('i10 a CREDITS.md line credits the named file only, not a file whose name is a tail of it', () => {
  const r = tmp(), f = put(r, 'assets/a.png', 'x');
  put(r, 'assets/CREDITS.md', '- data.png: someone, Unsplash License.\n');
  assert.equal(checkCredits(r, [f]).fails.length, 1, 'a.png was credited by the data.png line');
  put(r, 'assets/CREDITS.md', '- data.png: someone. a.png: someone else, Pexels License.\n');
  assert.deepEqual(checkCredits(r, [f]).fails, []);
});

function realTree() {
  const root = spawnSync('git', ['-C', here, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', timeout: 30000 }).stdout.trim();
  const files = spawnSync('git', ['-C', root, 'ls-files'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60000 }).stdout.split('\n').filter(Boolean);
  return { root, files };
}

test('i4 the real tree passes all three rules; each allowlist row names its owner', () => {
  const { root, files } = realTree();
  assert.ok(files.length > 1000, 'git ls-files gave ' + files.length);
  const d = checkDownloads(root, files), c = checkCredits(root, files), a = checkAttribution(root, files);
  const all = [...d.fails, ...c.fails, ...a.fails];
  assert.deepEqual(all, [], all.join('\n'));
  for (const row of ALLOW) assert.ok(row.owner && row.reason, 'allowlist row without owner or reason: ' + row.file);
});

test('i6 every allowlist row still matches a real hit (a stale row fails)', () => {
  const { root, files } = realTree();
  const hits = [...checkDownloads(root, files).allowed, ...checkCredits(root, files).allowed];
  for (const row of ALLOW) assert.ok(hits.some((h) => h.file === row.file && (!row.host || hostIn(h.host, [row.host]))), 'stale allowlist row: ' + row.file);
});
