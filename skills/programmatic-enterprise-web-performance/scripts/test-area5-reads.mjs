// AREA5-READS: faults found by reading capture-collect.mjs, rivals-check.mjs, live-target.mjs, psi.mjs line by line. Fake pages and temp folders only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmpDir = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'area5-' + n + '-'));
const put = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); };

test('rivals-check: two rivals on one evidence page are each judged against their own name (a page that shows one rival does not show the other)', async () => {
  const { checkRivals } = await import(pathToFileURL(path.join(here, 'rivals-check.mjs')).href);
  const pewp = tmpDir('riv'), rdir = path.join(pewp, 'research');
  const row = (name, domain) => ({ name, domain, handle: null, platform: 'web', kind: 'agency', evidenceUrl: 'http://pages.test/best-list', closeness: 4, note: 'listed' });
  put(path.join(rdir, 'competitors-candidates.json'), { by: 'claude', model: 'm', playbook: 'rivals.md', at: '2026-01-01T00:00:00Z', rows: [row('Rival One Plumbing', 'rival-one.test'), row('Rival Two Drains', 'rival-two.test')] });
  let asked = 0;
  const fetchFn = async () => { asked++; return new Response('<h1>Rival One Plumbing</h1>', { status: 200 }); };
  const business = { name: 'Harbor Lane Plumbing', domain: 'harborlane.test', offer: 'drain repair', serviceArea: ['Marlow, OR'], rankTracking: { locations: ['Marlow, OR'] } };
  await checkRivals({ pewp, rdir, domain: business.domain, business }, { timeoutMs: 1500, fetchFn });
  const prop = JSON.parse(fs.readFileSync(path.join(rdir, 'competitors-proposed.json'), 'utf8'));
  const st = Object.fromEntries(prop.rows.map((x) => [x.name, x.state]));
  assert.equal(st['Rival One Plumbing'], 'shown');
  assert.equal(st['Rival Two Drains'], undefined, 'a name-missing row is not proposed');
  assert.ok(prop.dropped.some((d) => d.name === 'Rival Two Drains' && /name-missing/.test(d.why)), JSON.stringify(prop.dropped));
  assert.equal(asked, 1, 'one GET per page');
});

test('live-target: the newest snapshot of a day is the highest number, 10 after 9 (not "-10" before "-2")', async () => {
  const { latestComplete } = await import(pathToFileURL(path.join(here, 'live-target.mjs')).href);
  const snaps = tmpDir('snap');
  for (const d of ['2026-01-01', '2026-01-01-2', '2026-01-01-9', '2026-01-01-10']) put(path.join(snaps, d, '_site.json'), { finishedAt: '2026-01-01T10:00:00Z', pages: [{ url: 'x' }] });
  assert.ok(latestComplete(snaps).dir.endsWith('2026-01-01-10'), latestComplete(snaps).dir);
});

test('capture-collect --directories-only: a business with no industry gets the general list only, never the first industry list', () => {
  const pewp = tmpDir('dir'), home = tmpDir('home');
  put(path.join(pewp, 'business.json'), { name: 'Harbor Lane Plumbing', industry: '', locations: [{ name: 'Marlow, OR', serviceArea: ['Marlow, OR'] }] });
  put(path.join(home, 'src', 'collect-directories.mjs'), "import fs from 'node:fs'; fs.writeFileSync(process.argv[2] + '/argv.json', JSON.stringify(process.argv.slice(2)));");
  const r = spawnSync(process.execPath, [path.join(here, 'capture-collect.mjs'), pewp, '--directories-only'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: home } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const domains = JSON.parse(JSON.parse(fs.readFileSync(path.join(pewp, 'argv.json'), 'utf8'))[3]);
  const cs = JSON.parse(fs.readFileSync(path.join(here, '..', 'rules', 'citation-sources.json'), 'utf8'));
  const general = (cs['US'] || []).map((d) => String(d).split(' ')[0]);
  assert.deepEqual(domains, general);
});

test('capture-collect --maps-only: maps off and the own-listing half blocked prints the BLOCKED line and exits 3 (not 0)', () => {
  const pewp = tmpDir('half'), home = tmpDir('home2');
  const place = { id: 'p1', kind: 'served', city: 'Mockton', state: 'NV', address: null, profile: 'none' };
  put(path.join(pewp, 'position.json'), { position: { site: 'https://fake-law.test/', reach: 'several-states', places: [place] }, answers: [] });
  put(path.join(pewp, 'switches.json'), [{ part: 'listing', mode: 'on', reason: 'found a profile', by_staff: '11111111-1111-4111-8111-111111111111', at: '2026-12-04T10:00:00Z' }]);
  put(path.join(home, 'src', 'collect-maps.mjs'), 'process.exit(0);');
  const r = spawnSync(process.execPath, [path.join(here, 'capture-collect.mjs'), pewp, '--maps-only'], { encoding: 'utf8', timeout: 20000, env: { ...process.env, OMNIFRAME_COLLECTOR_HOME: home } });
  assert.match(r.stdout, /^BLOCKED: needs position\.place.*\| unblocks: /m, r.stdout + r.stderr);
  assert.equal(r.status, 3);
});

// psi: a partial run never overwrites a fuller file of the same day
const readersOfPsi = ['board.mjs', 'lib-board.mjs', 'report-live.mjs', 'lib-phrase-map.mjs', 'client-copy-data.mjs'];
test('psi: a run with fewer pages than the day file keeps the fuller file and writes the partial one beside it; every later reader reads the fuller', async () => {
  const http = await import('node:http');
  const answer = (u, s) => ({ lighthouseResult: { lighthouseVersion: '12.0.0', categories: { performance: { score: 0.9 } }, audits: { 'largest-contentful-paint': { numericValue: 2000, score: 0.9 } } } });
  const srv = http.createServer((req, res) => { const q = new URL(req.url, 'http://x').searchParams; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(answer(q.get('url'), q.get('strategy')))); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const cwd = tmpDir('psi'), pewp = path.join(cwd, 'site-checks', 'example-psi-test.test', '.pewp'), day = path.join(pewp, 'psi', '2026-10-26.json');
    const fuller = { generatedAt: '2026-10-26T08:00:00Z', pages: ['/', '/a', '/b'].flatMap((p) => ['mobile', 'desktop'].map((strategy) => ({ url: 'https://example-psi-test.test' + p, strategy, performance: 77, lcpMs: 1 }))), failures: [] };
    put(day, fuller);
    const before = fs.readFileSync(day, 'utf8');
    const r = await new Promise((resolve) => {   // async: the fake server lives in this process
      const c = spawn(process.execPath, [path.join(here, 'psi.mjs'), 'https://example-psi-test.test/', '--cwd', cwd, '--today', '2026-10-26', '--gap-ms', '0', '--runs', '1'], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PSI_API_KEY: 'area5-test-key', PSI_API_BASE: 'http://127.0.0.1:' + srv.address().port + '/v5', NODE_OPTIONS: '' } });
      let stdout = '', stderr = ''; c.stdout.on('data', (d) => (stdout += d)); c.stderr.on('data', (d) => (stderr += d));
      const t = setTimeout(() => c.kill(), 60000); c.on('close', (status) => { clearTimeout(t); resolve({ status, stdout, stderr }); });
    });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(fs.readFileSync(day, 'utf8'), before, 'the fuller file is unchanged');
    const part = path.join(pewp, 'psi', '2026-10-26.partial.json');
    assert.equal(JSON.parse(fs.readFileSync(part, 'utf8')).pages.length, 2);
    // the readers: each psi reader's date pattern takes the fuller file and not the partial one
    const names = ['2026-10-26.json', '2026-10-26.partial.json'];
    for (const f of readersOfPsi) {
      const src = fs.readFileSync(path.join(here, f), 'utf8');
      const res = [...src.matchAll(/\/(\^\\d\{4\}-\\d\{2\}-\\d\{2\}\\\.json\$)\//g)].map((m) => new RegExp(m[1]));
      assert.ok(res.length, f + ' has a psi date pattern');
      for (const re of res) assert.deepEqual(names.filter((n) => re.test(n)), ['2026-10-26.json'], f + ' ' + re);
    }
  } finally { srv.close(); }
});

test('rivals-check: an owner-named row with no site (domain null) does not crash, says no site found with its reason, and is not asked for evidence; marketplaces are carried and never counted as rivals', async () => {
  const { checkRivals } = await import(pathToFileURL(path.join(here, 'rivals-check.mjs')).href);
  const pewp = tmpDir('own'), rdir = path.join(pewp, 'research');
  const owner = { name: 'Corner Bakery Group', ownerNamed: true, site: null, domain: null, handle: null, platform: 'web', kind: 'other', evidenceUrl: null, closeness: 5, siteReason: 'no site found for this name in public data', note: 'named by the owner' };
  const real = { name: 'Rival One Plumbing', domain: 'rival-one.test', handle: null, platform: 'web', kind: 'agency', evidenceUrl: 'http://pages.test/one', closeness: 4, note: 'listed' };
  put(path.join(rdir, 'competitors-candidates.json'), { by: 'claude', model: 'm', playbook: 'rivals.md', at: '2026-01-01T00:00:00Z', rows: [owner, real], marketplaces: [{ name: 'Big Portal', domain: 'bigportal.test', evidenceUrl: null, why: 'a portal' }] });
  const business = { name: 'Harbor Lane Plumbing', domain: 'harborlane.test', offer: 'drain repair', serviceArea: ['Marlow, OR'], rankTracking: { locations: ['Marlow, OR'] } };
  const c = await checkRivals({ pewp, rdir, domain: business.domain, business }, { timeoutMs: 1500, fetchFn: async () => new Response('<h1>Rival One Plumbing</h1>', { status: 200 }) });
  const checked = JSON.parse(fs.readFileSync(path.join(rdir, 'competitors-checked.json'), 'utf8'));
  const o = checked.rows.find((x) => x.name === 'Corner Bakery Group');
  assert.match(o.note, /no site found for this name in public data/, o.note);
  assert.equal(o.evidenceUrl, null);
  assert.deepEqual(checked.marketplaces.map((m) => m.domain), ['bigportal.test'], 'marketplaces ride along');
  const prop = JSON.parse(fs.readFileSync(path.join(rdir, 'competitors-proposed.json'), 'utf8'));
  assert.ok(!prop.rows.some((x) => x.name === 'Big Portal'), 'a marketplace is never a rival row');
  assert.equal(Object.values(c.counts).reduce((a, b) => a + b, 0), prop.rows.length);
  assert.ok(!prop.needsEvidence.some((x) => /Corner Bakery/.test(x)), 'an owner-named rival needs no evidence page: ' + JSON.stringify(prop.needsEvidence));
});
