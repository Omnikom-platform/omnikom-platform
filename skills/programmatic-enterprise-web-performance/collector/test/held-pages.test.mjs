// held-pages.test.mjs -- GATHER-SLICE-1: a results page held in {pewp}/captures/serp (from the collector, a saved browser page or a person) with the same query,
// engine, device and place, inside the importer's age limit, is not asked again. Fakes only: invented names, temp folders, no browser, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SKILL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOW = Date.now();
const daysAgo = (n) => new Date(NOW - n * 86400000).toISOString();
const seed = (more = {}) => ({ query: 'drain repair', service: 'drain repair', city: 'Aville', state: 'TX', requested: 'Aville, TX', canonical: 'Aville,Texas,United States', device: 'mobile', language: 'en', ...more });
const job = (type, more) => { const s = seed(more); return { type, s, city: s.city }; };
const gpage = (more = {}) => ({ query: 'drain repair', engine: 'google', capturedAt: daysAgo(2), device: 'mobile', language: 'en', location: { requested: 'Aville, TX', footer: 'Aville, TX - From your device' }, organic: [{ url: 'https://held-rival.test/a', title: 'Held Rival' }], ...more });
const bpage = (more = {}) => ({ query: 'drain repair Aville, TX', engine: 'bing', capturedAt: daysAgo(2), device: 'desktop', language: 'en', location: { requested: null, footer: '' }, organic: [{ url: 'https://held-rival.test/b', title: 'Held Rival' }], ...more });
const BING_AT = { requested: 'Aville, TX', footer: 'Aville, Texas' };
const LOCAL = { name: 'Fixture Plumbing Co', domain: 'fixture.test', market: { country: 'US', language: 'en' }, locations: [{ name: 'Aville, TX', serviceArea: ['Aville', 'Bburg'] }] };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'held-'));
const gone = (d) => fs.rmSync(d, { recursive: true, force: true, maxRetries: 0 });
const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data)); };

async function judge(pages, jobs, more = {}) {
  const { splitHeld } = await import('../src/held-pages.mjs');
  const pewp = tmp(), lines = [];
  try {
    for (const [name, data] of Object.entries(pages)) put(path.join(pewp, 'captures', 'serp', name), data);
    for (const [name, data] of Object.entries(more)) put(path.join(pewp, name), data);
    const r = splitHeld(pewp, jobs, (l) => lines.push(l));
    return { asked: r.todo.length, held: r.held.size, records: r.records, log: lines.join('\n'), wrote: fs.existsSync(path.join(pewp, 'seo-run', 'held-pages.json')) };
  } finally { gone(pewp); }
}

test('H1 a held fresh page: 0 asks, on Google and on Bing (the page shows the city asked for)', async () => {
  const g = await judge({ 'a.google.json': gpage() }, [job('serp')]);
  assert.equal(g.asked, 0, g.log);
  assert.match(g.log, /1 results page\(s\) held and fresh, not asked again.*30 days.*a\.google\.json/);
  assert.equal(g.records[0].serp.organic[0].url, 'https://held-rival.test/a');
  for (const page of [bpage({ location: BING_AT }), bpage({ query: 'drain repair', location: BING_AT })]) {
    const b = await judge({ 'a.bing.json': page }, [job('bing-serp')]);
    assert.equal(b.asked, 0, b.log);
  }
  const n = await judge({ 'n.google.json': gpage({ location: { requested: 'United States', footer: '' } }) }, [job('serp', { city: '', state: '', requested: 'United States' })]);
  assert.equal(n.asked, 0, n.log);
});

test('H2 another place, another device, too old, another engine or query: asked', async () => {
  const cases = {
    'another city': gpage({ location: { requested: 'Bburg, TX', footer: 'Bburg, TX' } }),
    'same city name, another state': gpage({ location: { requested: 'Aville, OH', footer: 'Aville, OH' } }),
    'the footer shows another place': gpage({ location: { requested: 'Aville, TX', footer: 'Bburg, TX - From your device' } }),
    'the place came from the IP address': gpage({ location: { requested: 'Aville, TX', footer: 'Aville, TX - From your IP address' } }),
    'another device': gpage({ device: 'desktop' }),
    'older than 30 days': gpage({ capturedAt: daysAgo(31) }),
    'dated in the future': gpage({ capturedAt: daysAgo(-400) }),
    'another query': gpage({ query: 'drain cleaning' }),
  };
  for (const [why, page] of Object.entries(cases)) assert.equal((await judge({ 'a.google.json': page }, [job('serp')])).asked, 1, why);
  assert.equal((await judge({ 'a.bing.json': bpage() }, [job('serp')])).asked, 1, 'a Bing page is no Google page');
  assert.equal((await judge({ 'a.bing.json': bpage({ query: 'drain repair' }) }, [job('bing-serp')])).asked, 1, 'a Bing page of the bare phrase with no place');
  assert.equal((await judge({ 'a.google.json': gpage() }, [job('serp', { city: '', state: '', requested: 'United States' })])).asked, 1, 'a city page is no national page');
  assert.equal((await judge({ 'a.google.json': gpage({ capturedAt: daysAgo(29) }) }, [job('serp')])).asked, 0, '29 days is inside the limit');
});

test('H3 no date, no place, a robot page, an empty or unreadable file: not held, and named', async () => {
  const cases = {
    'nodate.google.json': [gpage({ capturedAt: undefined }), /no capture date/],
    'noplace.google.json': [gpage({ location: {} }), /no location/],
    'robot.google.json': [gpage({ robotCheck: true }), /robot check or blocked/],
    'blocked.google.json': [gpage({ blocked: 'results page not read' }), /robot check or blocked/],
    'empty.google.json': [gpage({ organic: [] }), /no results/],
    'broken.google.json': ['{ not json', /unreadable/],
  };
  for (const [name, [page, why]] of Object.entries(cases)) {
    const r = await judge({ [name]: page }, [job('serp')]);
    assert.equal(r.asked, 1, name);
    const line = r.log.split('\n').find((l) => l.includes(name));
    assert.match(line || '', why, name + ' ' + r.log);
    assert.match(line, /^not held: /);
  }
});

test('H6 a page left out of the asking is in the analysis: the importer, on the same file, keeps it as a fresh reading', async () => {
  const { run } = await import('../../scripts/research-serp-import.mjs');
  const { splitHeld } = await import('../src/held-pages.mjs');
  const national = seed({ city: '', state: '', requested: 'United States' });
  const rows = [   // [ name, file, page, type, seed, held?, more files ]
    ['google, the city shown', 'a.google.json', gpage(), 'serp', seed(), true],
    ['google, language from business.json', 'a.google.json', gpage({ language: undefined }), 'serp', seed(), true],
    ['bing, the city shown', 'a.bing.json', bpage({ location: BING_AT }), 'bing-serp', seed(), true],
    ['bing, the place only typed', 'a.bing.json', bpage(), 'bing-serp', seed(), false],
    ['bing, the place only requested', 'a.bing.json', bpage({ location: { requested: 'Aville, TX', footer: '' } }), 'bing-serp', seed(), false],
    ['a national page of a local business', 'a.google.json', gpage({ location: { requested: 'United States', footer: '', scope: 'national' } }), 'serp', national, false],
    ['read through the US exit', 'a.google.json', gpage(), 'serp', seed(), false, { 'vantage.json': { reading: 'national' } }],
    ['robot page', 'a.google.json', gpage({ robotCheck: true }), 'serp', seed(), false],
    ['no date', 'a.google.json', gpage({ capturedAt: undefined }), 'serp', seed(), false],
    ['wrong place', 'a.google.json', gpage({ location: { requested: 'Aville, TX', footer: 'Bburg, TX' } }), 'serp', seed(), false],
  ];
  const wrong = [];
  for (const [name, file, page, type, s, want, more] of rows) {
    const pewp = tmp();
    try {
      put(path.join(pewp, 'captures', 'serp', file), page); put(path.join(pewp, 'business.json'), LOCAL);
      for (const [f, d] of Object.entries(more || {})) put(path.join(pewp, f), d);
      const held = splitHeld(pewp, [{ type, s, city: s.city }]).held.size === 1;
      const doc = await run({ pewp, rdir: path.join(pewp, 'research'), business: LOCAL, market: LOCAL.market, domain: LOCAL.domain });
      const kept = doc.captures.some((c) => c.status !== 'BLOCKED' && !c.stale);
      assert.equal(kept, want, 'the importer: ' + name);
      if (held !== want) wrong.push(name);
    } finally { gone(pewp); }
  }
  assert.deepEqual(wrong, []);
});

test('H7 one phrase in two cities, both held: two left out, and no line says that a held page is not held', async () => {
  const at = (c) => gpage({ location: { requested: c + ', TX', footer: c + ', TX - From your device' } });
  const r = await judge({ 'a1.google.json': at('Aville'), 'b1.google.json': at('Bburg') }, [job('serp'), job('serp', { city: 'Bburg', requested: 'Bburg, TX' })]);
  assert.equal(r.asked, 0, r.log);
  assert.doesNotMatch(r.log, /not held:/);
});

test('H8 a held page whose file this run writes over (same phrase, another city) is asked again, not lost', async () => {
  const { writeSerpCaptures } = await import('../src/collect-to-captures.mjs');
  const { splitHeld } = await import('../src/held-pages.mjs');
  const pewp = tmp(), lines = [], A = seed(), B = seed({ city: 'Bburg', requested: 'Bburg, TX', canonical: 'Bburg,Texas,United States' });
  const write = (s) => writeSerpCaptures({ at: daysAgo(0), profile: { serviceAreas: [], _seedsOverride: [A, B] }, data: { browser: [{ type: 'serp', query: s.query, canonical: s.canonical, device: 'mobile', serp: { footer: s.requested, organic: [{ url: 'https://x.test/', title: 'x' }] } }] } }, pewp).files[0];
  try {
    const f = write(A);
    assert.equal(splitHeld(pewp, [{ type: 'serp', s: A }]).held.size, 1, 'alone it is held');
    const r = splitHeld(pewp, [{ type: 'serp', s: A }, { type: 'serp', s: B }], (l) => lines.push(l));
    assert.equal(write(B), f, 'the writer uses one file for both');
    assert.deepEqual([r.todo.length, r.held.size, r.records.length], [2, 0, 0], lines.join('; '));
    assert.match(lines.join('; '), /not held: .*written over/);
    const ja = { type: 'serp', s: A }, jb = { type: 'serp', s: B }; write(A);
    assert.equal(splitHeld(pewp, [ja], () => {}, [ja, jb]).held.size, 0, 'a job kept from an earlier run writes the file too');
  } finally { gone(pewp); }
});

test('H9 the age limit is the one of the importer, and the --max-age-days of its last run reaches the asking', async () => {
  const page = { 'a.google.json': gpage({ capturedAt: daysAgo(10) }) };
  assert.equal((await judge(page, [job('serp')])).asked, 0);
  const r = await judge(page, [job('serp')], { 'research/serp.json': { maxAgeDays: 5 } });
  assert.equal(r.asked, 1);
  assert.match(r.log, /a\.google\.json \(older than 5 days/);
  const { MAX_AGE_DAYS } = await import('../../scripts/research-serp-import.mjs');
  assert.equal(MAX_AGE_DAYS, 30);
});

test('H10 a run that asks for no results page judges none and says nothing', async () => {
  const r = await judge({ 'broken.google.json': '{ not json' }, [job('directory')]);
  assert.deepEqual([r.asked, r.held, r.log, r.wrote], [1, 0, '', false]);
});

// collect() itself, copied into a temp tree beside stubs for the network seams: the held jobs are never asked.
async function runCollect(pewp) {
  const root = tmp();
  for (const dir of ['scripts', 'collector/src', 'rules', 'schemas']) {
    if (fs.existsSync(path.join(SKILL, dir))) fs.cpSync(path.join(SKILL, dir), path.join(root, dir), { recursive: true, filter: (f) => fs.statSync(f).isDirectory() ? !f.includes('fixtures') : /\.(mjs|json)$/.test(f) });
  }
  const X = 'export';
  const stubs = {
    'net.mjs': X + " const ensureExits = async () => ({ live: ['us'], dead: [], base: { loc: 'US', ip: '192.0.2.1' } }); " + X + " const ensureBridge = async () => {}; " + X + " const stopBridge = () => {};",
    'transport.mjs': X + " const setLiveExits = () => {}; " + X + " const swapOnCatch = async (fn, e) => fn(e);",
    'snapshot.mjs': X + " const writeSnapshot = (p, snap) => { globalThis.__heldSnap = snap; return { file: 'x', hadPrevious: false }; };",
    'sources.mjs': X + " const browserJob = async (j) => { globalThis.__heldAsks.push(j.type + ' ' + j.s.query); return { type: j.type, query: j.s.query, result: 'PASS', boxHeld: true, typed: j.s.query, city: j.s.city, state: j.s.state, results: ['x'], serp: { organic: [{ url: 'https://asked-rival.test/', title: 'Aville TX' }] } }; }; " +
      X + " const prepareExit = async () => {}; " + X + " const competitorHtml = async (d) => ({ domain: d }); " + X + " const wikiEntity = async () => ({});",
    'sources-extra.mjs': ['mapsGrid', 'trends', 'social', 'reputation', 'ads', 'indexCoverage'].map((n) => X + ' const ' + n + ' = async () => ({});').join(' '),
  };
  for (const [f, text] of Object.entries(stubs)) put(path.join(root, 'collector', 'src', f), text);
  globalThis.__heldAsks = []; globalThis.__heldSnap = null;
  const was = console.error;
  console.error = () => {};   // the collector's own progress lines; the live log file holds them
  try {
    const { collect } = await import(pathToFileURL(path.join(root, 'collector', 'src', 'collect.mjs')).href);
    const profile = { id: 'fixture-co', name: 'Fixture Plumbing Co', domain: 'fixture.test', business: { name: 'Fixture Plumbing Co' }, services: ['drain repair'], ['service' + 'Areas']: [{ city: 'Aville', state: 'TX' }], competitors: [] };
    await collect(profile, { pewpDir: pewp, seedsOverride: [seed(), seed({ query: 'water heater' })], skip: 'autocomplete,maps,index,reputation,directories,trends,social,ads', minGapMs: 0, exits: ['us'] });
  } finally { console.error = was; gone(root); }
  const live = fs.readFileSync(path.join(pewp, 'seo-run', 'capture-collect.live.log'), 'utf8');
  return { asks: globalThis.__heldAsks.sort(), snap: globalThis.__heldSnap, log: live };
}

test('H4 collect() does not ask for the held pages; they still count for discovery and their files are not rewritten', async () => {
  const pewp = tmp();
  try {
    const g = path.join(pewp, 'captures', 'serp', 'drain-repair.google.json');
    put(g, gpage()); put(path.join(pewp, 'captures', 'serp', 'drain-repair.bing.json'), bpage({ location: BING_AT }));
    const { asks, snap, log } = await runCollect(pewp);
    assert.deepEqual(asks, ['bing-serp water heater', 'serp water heater'], log);
    assert.deepEqual(snap.data.browser.map((b) => b.type + ' ' + b.query).sort(), ['bing-serp water heater', 'serp water heater']);
    assert.ok(snap.data.discoveredCompetitors.includes('held-rival.test'), JSON.stringify(snap.data.discoveredCompetitors));
    assert.match(log, /2 results page\(s\) held and fresh, not asked again/);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(pewp, 'seo-run', 'held-pages.json'), 'utf8')).files.sort(), ['drain-repair.bing.json', 'drain-repair.google.json']);
  } finally { gone(pewp); }
});

test('H5 capture-collect --only serp: a run whose pages are all held reads them, it is not BLOCKED; an old held list counts for nothing', () => {
  const pewp = tmp(), home = tmp();
  try {
    put(path.join(pewp, 'business.json'), { name: 'Fixture Plumbing Co', vocabulary: ['drain repair'], locations: [{ name: 'Aville, TX', serviceArea: ['Aville'] }] });
    put(path.join(pewp, 'research', 'capture-requests.json'), { items: [] });
    put(path.join(pewp, 'captures', 'serp', 'drain-repair.google.json'), gpage());
    fs.mkdirSync(path.join(home, 'node_modules', 'patchright'), { recursive: true });
    const run = (at, file = 'drain-repair.google.json') => {
      put(path.join(home, 'src', 'collect-amrit.mjs'), "import fs from 'node:fs'; import path from 'node:path'; const d = path.join(process.argv[2], 'seo-run'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'held-pages.json'), JSON.stringify({ at: " + at + ", files: ['" + file + "'] }));");
      return spawnSync(process.execPath, [path.join(SKILL, 'scripts', 'capture-collect.mjs'), pewp, '--only', 'serp'], { encoding: 'utf8', env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: home }, timeout: 60000 });
    };
    const ok = run('new Date().toISOString()');
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /1 read, 0 blocked/);
    put(path.join(pewp, 'captures', 'serp', 'old.google.md'), 'Query: drain repair');
    assert.equal(run('new Date().toISOString()', 'old.google.md').status, 0, 'a held text page counts too');
    const old = run("'2020-01-01T00:00:00.000Z'");
    assert.equal(old.status, 3, old.stdout + old.stderr);
  } finally { gone(pewp); gone(home); }
});
