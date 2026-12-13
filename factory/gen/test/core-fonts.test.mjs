// CORE-FONTS: the built site loads its own font files (no outside font request). Run: node --test factory/gen/test/core-fonts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const GEN = join(HERE, '..');
const PLAN = join(GEN, 'plan', 'fixtures', 'marlow-finch.json');
const VALIDATOR = join(GEN, 'plan', 'validate.mjs');
const FONTS = join(HERE, 'fixtures', 'fonts-marlow');
const MEDIA = join(HERE, 'fixtures', 'media-marlow');
const FONTS_LIB = pathToFileURL(join(GEN, 'core', 'lib', 'fonts.mjs')).href;
const TOOL = pathToFileURL(join(GEN, 'tools', 'get-fonts.mjs')).href;

const tmp = (n) => mkdtempSync(join(tmpdir(), 'cfonts-' + n + '-'));
const work = tmp('main');
const node = (args) => spawnSync(process.execPath, args, { encoding: 'utf8', timeout: 180000 });
const make = (name, extra = []) => {
  const dir = join(work, name);
  const r = node([join(GEN, 'make-generator.mjs'), '--plan', PLAN, '--out', dir, '--validator', VALIDATOR, '--media', MEDIA, ...extra]);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return dir;
};
const build = (gen, name, live = false) => {
  const out = join(work, name + '-out');
  const r = node([join(gen, 'build.mjs'), '--out', out, ...(live ? ['--live'] : [])]);
  return { r, out, text: r.stdout + r.stderr };
};
const read = (...p) => readFileSync(join(...p), 'utf8');
const buildJson = (out) => JSON.parse(read(out, '_factory', 'build.json'));

// ---- 1. make-generator --fonts ------------------------------------------------------------------------------------
const genA = make('gen-a', ['--fonts', FONTS]);
test('make-generator --fonts copies the folder to client/fonts (rows and files)', () => {
  assert.ok(existsSync(join(genA, 'client', 'fonts', 'fonts.json')));
  assert.deepEqual(readFileSync(join(genA, 'client', 'fonts', 'inter-700.woff2')), readFileSync(join(FONTS, 'inter-700.woff2')));
});
test('make-generator without --fonts makes no client/fonts', () => {
  assert.ok(!existsSync(join(make('gen-nofonts'), 'client', 'fonts')));
});

// ---- 2. the build: files, @font-face, preload ---------------------------------------------------------------------
const A = build(genA, 'a');
test('draft build with fonts: exit 0, the font files are in the site under assets/fonts/', () => {
  assert.equal(A.r.status, 0, A.text);
  for (const f of ['fraunces-400.woff2', 'inter-400.woff2', 'inter-700.woff2']) {
    assert.deepEqual(readFileSync(join(A.out, 'assets', 'fonts', f)), readFileSync(join(FONTS, f)), f);
  }
  assert.ok(!existsSync(join(A.out, 'assets', 'fonts', 'CREDITS.md')), 'only the files named in fonts.json ship');
});
test('the stylesheet the home page loads holds one @font-face per row, font-display swap, before any rule that uses a font', () => {
  const home = read(A.out, 'index.html');
  const sheets = [...home.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(sheets.length >= 2, sheets.join());
  const css = sheets.map((s) => read(A.out, s.slice(1))).join('\n');
  const faces = css.match(/@font-face\s*\{[^}]*\}/g) || [];
  assert.equal(faces.length, 3, faces.join('\n'));
  assert.match(faces[0], /font-family:\s*"Fraunces"/);
  assert.match(faces[1], /font-family:\s*"Inter"[^}]*font-weight:\s*400/);
  assert.match(faces[2], /font-weight:\s*700/);
  for (const f of faces) {
    assert.match(f, /font-display:\s*swap/);
    assert.match(f, /font-style:\s*normal/);
    assert.match(f, /src:\s*url\("\/assets\/fonts\/[a-z0-9-]+\.woff2"\)\s*format\("woff2"\)/);
  }
  assert.ok(css.lastIndexOf('@font-face') < css.indexOf('font-family: var(--font'), 'every @font-face comes before the first rule that uses a face');
  assert.ok(css.lastIndexOf('@font-face') < css.indexOf(':root'), 'and before the tokens');
});
test('every page head preloads the first heading face and the first body face, once each', () => {
  for (const f of ['index.html', 'about/index.html', '404.html']) {
    const t = read(A.out, f);
    const pre = t.match(/<link rel="preload"[^>]*>/g) || [];
    assert.deepEqual(pre, [
      '<link rel="preload" href="/assets/fonts/fraunces-400.woff2" as="font" type="font/woff2" crossorigin>',
      '<link rel="preload" href="/assets/fonts/inter-400.woff2" as="font" type="font/woff2" crossorigin>',
    ], f);
    assert.ok(t.indexOf('rel="preload"') < t.indexOf('rel="stylesheet"'), f + ': preload before the stylesheet');
  }
});
test('build.json lists fontsMissing as an empty list when every named face has a row', () => {
  assert.deepEqual(buildJson(A.out).fontsMissing, []);
});
test('a build with no client/fonts: no preload link, no @font-face, no assets/fonts, and both faces are listed missing', () => {
  const B = build(make('gen-b'), 'b');
  assert.equal(B.r.status, 0, B.text);
  assert.ok(!/rel="preload"/.test(read(B.out, 'index.html')));
  assert.ok(!/@font-face/.test(read(B.out, 'assets', 'tokens.css')));
  assert.ok(!existsSync(join(B.out, 'assets', 'fonts')));
  assert.deepEqual(buildJson(B.out).fontsMissing, ['Fraunces', 'Inter']);
});

// ---- 3. G-FONT ----------------------------------------------------------------------------------------------------
test('G-FONT: a named face with no row is listed in fontsMissing; a draft goes on, a live build stops', () => {
  const fonts = join(work, 'fonts-no-inter'); mkdirSync(fonts);
  const rows = JSON.parse(read(FONTS, 'fonts.json')).filter((x) => x.family === 'Fraunces');
  writeFileSync(join(fonts, 'fonts.json'), JSON.stringify(rows));
  cpSync(join(FONTS, 'fraunces-400.woff2'), join(fonts, 'fraunces-400.woff2'));
  const gen = make('gen-c', ['--fonts', fonts]);
  const d = build(gen, 'c-draft');
  assert.equal(d.r.status, 0, d.text);
  assert.deepEqual(buildJson(d.out).fontsMissing, ['Inter']);
  assert.equal((read(d.out, 'index.html').match(/rel="preload"/g) || []).length, 1, 'only the face that has a file is preloaded');
  const l = build(gen, 'c-live', true);
  assert.equal(l.r.status, 1, l.text);
  assert.match(l.r.stderr, /G-FONT[^\n]*Inter/);
  assert.ok(!existsSync(join(l.out, 'index.html')), 'a stopped build leaves nothing');
});
test('G-FONT: a live build whose faces all have rows does not stop on G-FONT', () => {
  const l = build(genA, 'a-live', true);
  assert.ok(!/G-FONT/.test(l.text), l.text);
});
test('G-FONT: a row whose file is not in the folder stops the build, draft too', () => {
  const fonts = join(work, 'fonts-nofile'); mkdirSync(fonts);
  writeFileSync(join(fonts, 'fonts.json'), JSON.stringify([{ family: 'Fraunces', weight: '400', style: 'normal', file: 'gone.woff2', licence: 'x', source: 'x' }]));
  const d = build(make('gen-d', ['--fonts', fonts]), 'd');
  assert.equal(d.r.status, 1, d.text);
  assert.match(d.r.stderr, /G-FONT[^\n]*gone\.woff2/);
});
test('G-FONT: a row file name with a path in it stops the build', async () => {
  const { readFonts } = await import(FONTS_LIB);
  const dir = join(work, 'client-path'); mkdirSync(join(dir, 'fonts'), { recursive: true });
  writeFileSync(join(dir, 'fonts', 'fonts.json'), JSON.stringify([{ family: 'A', weight: '400', style: 'normal', file: '../x.woff2', licence: 'x', source: 'x' }]));
  assert.throws(() => readFonts(dir), (e) => e.gate === 'G-FONT' && /\.\.\/x\.woff2/.test(e.message));
});
test('unit: tokens name a face; generic and system families are never missing; case does not matter', async () => {
  const { missingFonts, stackFaces } = await import(FONTS_LIB);
  const css = (d, t) => ':root {\n  --font-display: ' + d + ';\n  --font-text: ' + t + ';\n}\n';
  const row = (family) => ({ family, weight: '400', style: 'normal', file: 'a.woff2' });
  assert.deepEqual(stackFaces(css('"Fraunces", serif', 'Inter, sans-serif')), { heading: 'Fraunces', body: 'Inter' });
  assert.deepEqual(missingFonts(css('serif', 'system-ui'), []), []);
  for (const g of ['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong', 'inherit']) {
    assert.deepEqual(missingFonts(css(g, g), []), [], g);
  }
  assert.deepEqual(missingFonts(css('"Fraunces", Georgia, serif', 'inter'), [row('Fraunces'), row('INTER')]), []);
  assert.deepEqual(missingFonts(css('"Open Sans"', 'Lato'), [row('Lato')]), ['Open Sans']);
  assert.deepEqual(missingFonts(css('Lato', 'Lato'), []), ['Lato'], 'one name twice is listed once');
});

// ---- 4. G-OUTFONT -------------------------------------------------------------------------------------------------
test('G-OUTFONT unit: outside font and stylesheet hosts are found, the site\'s own files are not', async () => {
  const { findOutsideFonts } = await import(FONTS_LIB);
  const bad = {
    'a.html': '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lato">',
    'b.html': '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
    'c.css': '@import url("https://cdn.example/fonts.css");',
    'd.css': '@font-face { font-family: X; src: url(//cdn.example/x.woff2) format("woff2"); }',
    'e.html': '<link href="https://use.typekit.net/abc.css" rel="stylesheet">',
    'f.html': "<link rel='stylesheet' href='//cdn.example/site.css'>",
    'g.js': 'fetch("https://fonts.bunny.net/css?family=lato")',
    'h.html': '<link rel="preload" as="font" href="https://cdn.example/x.woff2" crossorigin>',
  };
  for (const [name, text] of Object.entries(bad)) {
    const p = findOutsideFonts([{ name, text }]);
    assert.equal(p.length, 1, name + ': ' + JSON.stringify(p));
    assert.equal(p[0].gate, 'G-OUTFONT');
    assert.ok(p[0].msg.includes(name), p[0].msg);
  }
  const good = [
    { name: 'a.html', text: '<link rel="stylesheet" href="/assets/site.css"><link rel="preload" href="/assets/fonts/a.woff2" as="font" type="font/woff2" crossorigin><a href="https://omnikom.io/" target="_blank">x</a>' },
    { name: 'b.css', text: '@font-face { font-family: "A"; src: url("/assets/fonts/a.woff2") format("woff2"); } .x { background: url(/assets/a.png); }' },
  ];
  assert.deepEqual(findOutsideFonts(good), []);
});
const withStyle = (name, css) => { const g = make(name, ['--fonts', FONTS]); writeFileSync(join(g, 'client', 'style.css'), css); return g; };
test('G-OUTFONT: a client stylesheet that imports Google Fonts stops a draft build and a live build', () => {
  const g = withStyle('gen-e', '@import url("https://fonts.googleapis.com/css2?family=Lato:wght@400");\nbody { color: red; }\n');
  for (const live of [false, true]) {
    const b = build(g, 'e' + live, live);
    assert.equal(b.r.status, 1, b.text);
    assert.match(b.r.stderr, /G-OUTFONT[^\n]*client\.css/, b.text);
    assert.ok(!existsSync(join(b.out, 'index.html')));
  }
});
test('G-OUTFONT: the clean example build holds no outside font host in any file', () => {
  for (const f of ['index.html', 'assets/site.css', 'assets/tokens.css', 'assets/site.js']) assert.ok(!/fonts\.(googleapis|gstatic)\.com/.test(read(A.out, f)), f);
});

// ---- 5. get-fonts -------------------------------------------------------------------------------------------------
const CSS2 = (fam, ids) => ['latin-ext', 'latin'].map((sub) => Object.entries(ids).map(([w, id]) =>
  '/* ' + sub + ' */\n@font-face {\n  font-family: \'' + fam + '\';\n  font-style: normal;\n  font-weight: ' + w + ';\n  font-display: swap;\n  src: url(https://fonts.gstatic.com/s/x/v1/' + sub + '-' + id + '.woff2) format(\'woff2\');\n  unicode-range: U+0000-00FF;\n}\n').join('')).join('');
function standIn(over = {}) {
  const calls = [], sleeps = [];
  const http = {
    async text(url, headers) {
      calls.push({ kind: 'css', url, headers });
      if (over.status) return { status: over.status, body: '' };
      const fam = /family=([^:&]+)/.exec(url)[1].replace(/\+/g, ' ');
      return { status: 200, body: CSS2(fam, fam === 'Lato' ? { 400: 'L4', 700: 'L7' } : { 400: 'O4' }) };
    },
    async bytes(url, headers) { calls.push({ kind: 'file', url, headers }); return { status: 200, body: Buffer.from('wOF2 ' + url) }; },
  };
  return { http, calls, sleeps, sleep: async (ms) => { sleeps.push(ms); } };
}
test('get-fonts: one css2 request per family, 2 s apart, a desktop browser agent with no name or contact, latin files only', async () => {
  const { getFonts } = await import(TOOL);
  const s = standIn(); const out = tmp('gf');
  const rows = await getFonts({ families: 'Lato:400,700;Other Face:400', out, http: s.http, sleep: s.sleep });
  const css = s.calls.filter((c) => c.kind === 'css');
  assert.equal(css.length, 2);
  assert.equal(css[0].url, 'https://fonts.googleapis.com/css2?family=Lato:wght@400;700&display=swap');
  assert.equal(css[1].url, 'https://fonts.googleapis.com/css2?family=Other+Face:wght@400&display=swap');
  assert.deepEqual(s.sleeps, [2000]);
  const ua = css[0].headers['User-Agent'];
  assert.match(ua, /^Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64\) AppleWebKit\/537\.36 \(KHTML, like Gecko\) Chrome\/\d+\.0\.0\.0 Safari\/537\.36$/);
  assert.ok(!/@|omnikom|http|mailto/i.test(ua), ua);
  assert.deepEqual(s.calls.filter((c) => c.kind === 'file').map((c) => c.url.split('/').pop()), ['latin-L4.woff2', 'latin-L7.woff2', 'latin-O4.woff2']);
  assert.deepEqual(rows.map((r) => [r.family, r.weight, r.style, r.file]), [['Lato', '400', 'normal', 'lato-400.woff2'], ['Lato', '700', 'normal', 'lato-700.woff2'], ['Other Face', '400', 'normal', 'other-face-400.woff2']]);
  const saved = JSON.parse(read(out, 'fonts.json'));
  assert.deepEqual(saved, rows);
  for (const r of saved) {
    assert.equal(r.licence, 'see source');
    assert.match(r.source, /^https:\/\/fonts\.googleapis\.com\/css2\?family=/);
    assert.match(readFileSync(join(out, r.file), 'latin1'), /^wOF2 https:\/\/fonts\.gstatic\.com\//);
  }
});
test('get-fonts: a 429 or a 403 stops it at once, writes no fonts.json and asks for nothing more', async () => {
  const { getFonts } = await import(TOOL);
  for (const status of [429, 403]) {
    const s = standIn({ status }); const out = tmp('gf' + status);
    await assert.rejects(getFonts({ families: 'Lato:400;Other:400', out, http: s.http, sleep: s.sleep }), new RegExp('stopped: HTTP ' + status));
    assert.equal(s.calls.length, 1, 'no second request after a ' + status);
    assert.ok(!existsSync(join(out, 'fonts.json')));
  }
});
test('get-fonts: a family with no latin block is an error, a bad --families string is refused', async () => {
  const { getFonts, parseFamilies } = await import(TOOL);
  const s = standIn(); s.http.text = async () => ({ status: 200, body: '/* cyrillic */\n@font-face { font-family: \'Z\'; font-weight: 400; src: url(https://fonts.gstatic.com/z.woff2) format(\'woff2\'); }' });
  await assert.rejects(getFonts({ families: 'Z:400', out: tmp('gfz'), http: s.http, sleep: s.sleep }), /no latin/);
  assert.deepEqual(parseFamilies('Lato:400,700;Open Sans'), [{ name: 'Lato', weights: ['400', '700'] }, { name: 'Open Sans', weights: ['400'] }]);
  for (const bad of ['', ':400', 'Lato:abc', 'Lato:400;;']) assert.throws(() => parseFamilies(bad), /families/, JSON.stringify(bad));
});

// ---- reviewer additions (CORE-FONTS review, 2026-12-13) ----------------------------------------------------------
const withFile = (name, rel, edit) => { const g = make(name, ['--fonts', FONTS]); const f = join(g, 'client', ...rel); writeFileSync(f, edit(readFileSync(f, 'utf8'))); return g; };
test('G-OUTFONT: a words body that names an outside font host stops a draft build', () => {
  const g = withFile('gen-w', ['words', 'about.md'], (t) => t + '\nThe face comes from https://fonts.googleapis.com/css2?family=Lato today.\n');
  const b = build(g, 'w');
  assert.equal(b.r.status, 1, b.text);
  assert.match(b.r.stderr, /G-OUTFONT[^\n]*about\/index\.html[^\n]*fonts\.googleapis\.com/, b.text);
  assert.ok(!existsSync(join(b.out, 'about', 'index.html')));
});
test('G-OUTFONT: a tokens file that imports an outside font or stylesheet stops a draft build and a live build', () => {
  for (const [i, line] of ['@import url("https://fonts.googleapis.com/css2?family=Lato");', '@import url("//cdn.example.net/faces.css");'].entries()) {
    const g = withFile('gen-t' + i, ['tokens.css'], (t) => line + '\n' + t);
    for (const live of [false, true]) {
      const b = build(g, 't' + i + live, live);
      assert.equal(b.r.status, 1, b.text);
      assert.match(b.r.stderr, /G-OUTFONT[^\n]*assets\/tokens\.css/, b.text);
      assert.ok(!existsSync(join(b.out, 'index.html')));
    }
  }
});
test('a page in a sub-folder (/buy/alder-bay/) reaches the same font files: preload and @font-face src resolve to files in the site', () => {
  const t = read(A.out, 'buy', 'alder-bay', 'index.html');
  const page = 'http://site.test/buy/alder-bay/';
  const pre = [...t.matchAll(/<link rel="preload" href="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(pre.length, 2, t.slice(0, 800));
  for (const h of pre) assert.ok(existsSync(join(A.out, ...new URL(h, page).pathname.split('/').filter(Boolean))), h);
  const sheet = [...t.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => new URL(m[1], page).pathname).find((p) => /tokens\.css$/.test(p));
  assert.ok(sheet, 'the page loads tokens.css');
  const srcs = [...read(A.out, ...sheet.split('/').filter(Boolean)).matchAll(/src:\s*url\("([^"]+)"\)/g)].map((m) => m[1]);
  assert.equal(srcs.length, 3);
  for (const s of srcs) assert.ok(existsSync(join(A.out, ...new URL(s, 'http://site.test' + sheet).pathname.split('/').filter(Boolean))), s);
});
