// Runs the collector's OFFLINE unit tests through ci-tests.mjs so a fault in them is caught by CI.
// The collector's *.test.mjs live in collector/src and collector/test, but ci-tests.mjs only runs
// scripts/test-<kebab>.mjs; this wrapper bridges that gap. CI-safe, offline: no network, no browser.
//
// SKIP_BROWSER — these collector tests transitively import engine.mjs -> patchright (the browser
// dependency is NOT installed in the light search-skill test job), so they run in the heavy lane,
// never here. Grep SKIP_BROWSER (or bing-local) to find this exclusion.
//
// Watched-fail: break any assertion in a listed offline test and this goes red, and the child's own
// node --test report (printed below) names the failing *.test.mjs. The drift guard below goes red if
// a new collector *.test.mjs appears unclassified, so the skip list can never silently rot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const COL = path.join(here, '..', 'collector');

const OFFLINE = [
  'src/socks-http-bridge.test.mjs',
  'src/mapsList.test.mjs',
  'src/collect-to-captures.test.mjs',
  'test/transport.test.mjs',
  'test/stage-guard.test.mjs',        // fakes only: stage-guard.mjs imports pool.mjs and browser-channel.mjs (node builtins)
  'test/us-browser-reader.test.mjs',   // parsers on saved fixtures; imports node builtins and repo files only
  'test/us-browser-reader-lanes.test.mjs',   // two parallel lanes, stub launcher: each connects to its own DevTools port
  'test/us-browser-reader-typed.test.mjs',   // read()/spike() type the query; fake CDP behind the withEdge seam, default launcher throws
  'test/google-typed-callers.test.mjs',   // the Google callers hand the reader the home page and the typed query (seams, no browser)
  'test/browse-collector.test.mjs',   // B2: typed reads reach the engine through the start page (fake CDP, seams)
  'test/net-restore-r2.test.mjs',   // NETR2: Bing Maps cp=lat~lon, overlaybfpr request, site: index request (fakes)
  'test/geofor-seed.test.mjs',   // D2/D3: local requests use the seed's own lat/lon; no coordinates = BLOCKED
  'test/own-listing.test.mjs',   // OWN-RANK: name AND a second fact or "not sure"; the town from the search (fakes, temp folder)
  'test/bing-no-patchright.test.mjs',   // BINGNODEP: no patchright = Bing local rows BLOCKED (internal only), Google rows and the run go on
  'test/wire-local-requests.test.mjs',   // NETR3: the grid by googleLocal/bingLocal (fakes), importer accepts the capture
  'test/browse-collector-2.test.mjs',   // B2B: Bing Maps, Maps, own-profile search, review sites, kept wall, index label (fake CDP)
  'test/browse-collector-4.test.mjs',   // B3: Trends, reputation, ads, directories, index, maps grid reach engines like a person (fake CDP, seams)
  'test/browse-collector-5.test.mjs',   // J4B: suggest sources read the typed captures; collect passes the business name to indexCoverage
  'test/phrases-collect.test.mjs',   // phrases reach the collector rows (fixture files)
  'test/phrases-readers-d.test.mjs',   // phrase readers on fixture sheets
  'test/browse-collector-6.test.mjs',   // SUGREQ: suggestions from the plain requests, Bing related searches typed (fake CDP, seams)
  'test/grid-url.test.mjs',   // GRIDURL: every grid point's address carries its own @lat,lng
  'test/netr1-grid-trends.test.mjs',   // NETR1: map grid at each point's own @lat,lng, Trends with geo
  'test/trends-geo-edge.test.mjs',
  'test/trends-net.test.mjs',   // TRENDS-FIX: Trends widgetdata network read, injected transport (no network)   // TRENDSGEO: Trends read by the US Edge reader at explore?geo=&q=
  'test/rv-col-f3-trends-geo.test.mjs',   // Trends geo follows the region of the run (fake page)
  'test/chrome-swap.test.mjs',   // CHROME-SWAP: Chrome launcher, start page, fresh pool profiles, signed-in refusal, clean lane (fakes, temp folders)
  'src/stage2.test.mjs',              // stage 2: plan line, stop at 0 s, one outcome line per browser job (stub browserJob)
  'test/bing-reach-channel.test.mjs',   // COLLECT-FIT: reach reads run in the installed Edge (fake readChannel/browserJob, no browser)
  'test/bing-reason.test.mjs',   // BING-REASON: every ERROR job line says why; Bing's rewrite accepted only with phrase, city and state (fakes)
  'test/collect-fit.test.mjs',   // COLLECT-FIT: keep gathered pages, fit the queue, Google never reads one exit twice inside the gap (fakes)
  'test/collect-pin.test.mjs',   // COLLECT-FIT PIN: local queries typed "City, ST"; PASS only when the page is for the typed query (synthetic rows)
  'test/exit-warm.test.mjs',   // ensureExits retries a slow first answer from the base us exit (fakes)
  'test/held-pages.test.mjs',   // GATHER-SLICE-1: a held fresh results page is not asked again (fakes, temp folders)
  'test/snapshot-captures.test.mjs',   // SNAPSHOT-CAPTURES: one finished snapshot replays into the capture files (synthetic client, temp folders)
];
const SKIP_BROWSER = [
  'src/bing-local.test.mjs',          // -> bing-local.mjs -> engine.mjs (patchright)
  'test/collect-import-closure.test.mjs', // imports collect.mjs's full closure (patchright)
];

function allCollectorTests() {
  const out = [];
  for (const dir of ['src', 'test']) {
    for (const f of fs.readdirSync(path.join(COL, dir))) {
      if (f.endsWith('.test.mjs')) out.push(dir + '/' + f);
    }
  }
  return out.sort();
}

test('every collector test is classified offline or browser (no drift)', () => {
  const classified = new Set([...OFFLINE, ...SKIP_BROWSER]);
  const unclassified = allCollectorTests().filter((f) => !classified.has(f));
  assert.deepEqual(unclassified, [], 'new collector test(s) not in OFFLINE or SKIP_BROWSER: ' + unclassified.join(', '));
});

test('collector offline units pass under node --test', () => {
  const r = spawnSync(process.execPath, ['--test', ...OFFLINE], { cwd: COL, encoding: 'utf8', timeout: 120000 });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  assert.equal(r.status, 0, 'a collector offline unit test is red (see the node --test report above)');
});

// ---- seeded mutants (CI: ci-tests.json runs this file with its mutant words; --no-mutants skips them; --mutant <name part> runs one row).
// Each row patches a temp copy of us-browser-reader.mjs (the copy holds only collector/src, collector/test and the scripts/ files it imports);
// the lanes test must go RED on it. A patch that does not apply exactly once fails the row.
const UBR = 'src/us-browser-reader.mjs';
const MUTANTS = [
  { name: 'fixed debug port', patches: [
    { file: UBR, from: "'--remote-debugging-port=0',", to: "'--remote-debugging-port=39335'," },
    { file: UBR, from: 'port = await waitFor(async () => { try { const m', to: 'port = 39335; await waitFor(async () => { try { const m' },
  ], expect: /use different ports/ },
  // stage 2 (src/stage2.mjs): each row runs src/stage2.test.mjs on the patched copy
  { name: 'stage2 never stops on the bound', src: 'src/stage2.mjs', test: 'src/stage2.test.mjs', patches: [{ file: 'src/stage2.mjs', from: 'if (boundS != null && T > boundS) {', to: 'if (false && boundS != null && T > boundS) {' }], expect: /cannot fit|not equal|0 !==|expected/i },
  { name: 'stage2 prints no outcome line', src: 'src/stage2.mjs', test: 'src/stage2.test.mjs', patches: [{ file: 'src/stage2.mjs', from: "    log('job ' + j.type", to: "    String('job ' + j.type" }], expect: /3 !== 0|0 !== 3|expected|Expected/i },
  { name: 'stage2 reads a robot wall with HTTP 200 as an error', src: 'src/stage2.mjs', test: 'src/stage2.test.mjs', patches: [{ file: 'src/stage2.mjs', from: "if (rec.result === 'BLOCK' ||", to: "if (false && rec.result === 'BLOCK' ||" }], expect: /'error' !== 'wall'/ },
  { name: 'stage2 expected time ignores the constant', src: 'src/stage2.mjs', test: 'src/stage2.test.mjs', patches: [{ file: 'src/stage2.mjs', from: 'jobs.reduce((n, j) => n + secondsFor(j, per), 0) / Math.max(1, concurrency)', to: 'jobs.length * 70 / Math.max(1, concurrency)' }], expect: /expected about|expected|Expected|!==/i },
  // COLLECTOR-STAGE2-D: a wall is read once on its own exit, names its kind and page text, and Google organic goes through the real Edge first
  { name: 'stage2 swaps a wall to another exit', src: 'src/stage2.mjs', test: 'src/stage2.test.mjs', patches: [{ file: 'src/stage2.mjs', from: '{ swapOnWall: false }', to: '{ swapOnWall: true }' }], expect: /a wall is read once|deepEqual|\+ expected/i },
  { name: 'stage2 wall line drops the page text', src: 'src/stage2.mjs', test: 'src/stage2.test.mjs', patches: [{ file: 'src/stage2.mjs', from: "' text=\"' + oneLine(r.wallText) + '\"'", to: "''" }], expect: /wall=sorry|endsWith|ok\(/i },
  { name: 'serp falls to the headless read after a reader wall', src: 'src/stage2.mjs', test: 'src/stage2.test.mjs', patches: [{ file: 'src/us-browser-fallback.mjs', from: 'if (dec) return { r: dec.r, via: dec.via, swaps: 0 };', to: "if (dec && dec.r.result === 'PASS') return { r: dec.r, via: dec.via, swaps: 0 };" }], expect: /no headless read heats|deepEqual|\+ expected/i },

  // ORPHAN-1748 (src/collect-to-captures.test.mjs): client state from "Town, ST", the index query words and host, the social folder
  ...[
    { name: 'client state: the Town, ST fallback finds no code', src: 'src/rival-reads.mjs', patches: [{ file: 'src/rival-reads.mjs', from: 'if (m) return m[1];', to: 'if (m) return null;' }], expect: /FAIL client state: no state field/ },
    { name: 'client state: a ZIP after the code is not accepted', src: 'src/rival-reads.mjs', patches: [{ file: 'src/rival-reads.mjs', from: '(?:\\s+\\d{5}(?:-\\d{4})?)?\\s*$/', to: '\\s*$/' }], expect: /FAIL client state: an address ending/ },
    { name: 'client state: the locations are not read', src: 'src/rival-reads.mjs', patches: [{ file: 'src/rival-reads.mjs', from: "...(profile && Array.isArray(profile.locations) ? profile.locations : [])", to: '...[]' }], expect: /FAIL client state: with no service area/ },
    { name: 'index query: the domain is used whole, not its first label', src: 'src/collect-to-captures.mjs', patches: [{ file: 'src/collect-to-captures.mjs', from: ".split('.')[0])", to: ")" }], expect: /FAIL index query: no name/ },
    { name: 'index query: an empty name gives no word', src: 'src/collect-to-captures.mjs', patches: [{ file: 'src/collect-to-captures.mjs', from: "return (words || 'site') + ' indexed pages';", to: "return words + ' indexed pages';" }], expect: /FAIL index query: nothing usable/ },
    { name: 'index query: punctuation stays in the words', src: 'src/collect-to-captures.mjs', patches: [{ file: 'src/collect-to-captures.mjs', from: ".replace(/[^a-z0-9]+/gi, ' ').trim();", to: ".trim();" }], expect: /FAIL index query: the name with punctuation/ },
    { name: 'index capture: the query is the domain', src: 'src/collect-to-captures.mjs', patches: [{ file: 'src/collect-to-captures.mjs', from: 'query: indexQuery(b),', to: "query: String(b.domain || ''),", }], expect: /FAIL index capture/ },
    { name: 'index capture: matchedHost keeps its upper case', src: 'src/collect-to-captures.mjs', patches: [{ file: 'src/collect-to-captures.mjs', from: ".replace(/^www\\./, '').toLowerCase(), capturedAt", to: ".replace(/^www\\./, ''), capturedAt" }], expect: /FAIL index capture/ },
    { name: 'social folder: not made when no profile was found', src: 'src/collect-to-captures.mjs', patches: [{ file: 'src/collect-to-captures.mjs', from: "fs.mkdirSync(dir, { recursive: true });   // SOCIAL-REASON", to: "// SOCIAL-REASON" }], expect: /FAIL social folder/ },
  ].map((m) => ({ ...m, test: 'src/collect-to-captures.test.mjs', also: ['src/rival-reads.mjs', 'src/sitemap-read.mjs', 'src/index-tier.mjs'] })),
];
function copyWithImports(rootFrom, rootTo, rel, seen = new Set()) {
  const abs = path.join(rootFrom, rel); if (seen.has(abs)) return; seen.add(abs);
  fs.mkdirSync(path.dirname(path.join(rootTo, rel)), { recursive: true });
  fs.copyFileSync(abs, path.join(rootTo, rel));
  if (!rel.endsWith('.mjs')) return;
  for (const m of fs.readFileSync(abs, 'utf8').matchAll(/from\s+['"](\.[^'"]+)['"]/g)) copyWithImports(rootFrom, rootTo, path.join(path.dirname(rel), m[1]), seen);
}
const ARGV = process.argv.slice(2);
if (!ARGV.includes('--no-mutants')) {
  const only = ARGV.includes('--mutant') ? ARGV[ARGV.indexOf('--mutant') + 1] : null;
  for (const mu of MUTANTS.filter((m) => !only || m.name.includes(only))) {
    test('mutant "' + mu.name + '" turns the lanes test red', () => {
      const skill = path.join(here, '..');
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'collector-mutant-'));
      try {
        const TEST = mu.test || 'test/us-browser-reader-lanes.test.mjs';
        copyWithImports(skill, tmp, 'collector/' + (mu.src || UBR));
        copyWithImports(skill, tmp, 'collector/' + TEST);
        for (const x of mu.also || []) copyWithImports(skill, tmp, 'collector/' + x);   // files the test loads with a dynamic import() are not found by the import scan
        for (const p of mu.patches) {
          const target = path.join(tmp, 'collector', p.file), s = fs.readFileSync(target, 'utf8'), n = s.split(p.from).length - 1;
          assert.equal(n, 1, 'patch target found ' + n + ' times in ' + p.file + ' (the patch did not apply)');
          fs.writeFileSync(target, s.replace(p.from, () => p.to));
        }
        const r = spawnSync(process.execPath, ['--test', TEST], { cwd: path.join(tmp, 'collector'), encoding: 'utf8', timeout: 90000, env: { ...process.env, PEWP_SCRIPTS: path.join(skill, 'scripts') + path.sep } });
        const out = (r.stdout || '') + (r.stderr || '');
        // a crash is never a catch (UNIFY m-sweep2, as test-run-home): a missing module in the copy (the import walk carries ../schemas/engine-parts.json of lib-position.mjs since d2548e63) or a kill at the time limit counts as survived
        const crash = r.status === null ? 'killed (no exit code)' : ((out.match(/ERR_MODULE_NOT_FOUND[^\n]*|Cannot find (?:module|package)[^\n]*/) || [])[0] || '');
        assert.equal(crash, '', 'CRASHED, counted as survived: mutant ' + mu.name + ': ' + crash.slice(0, 300));
        assert.notEqual(r.status, 0, 'SURVIVED: the lanes test stayed green on mutant ' + mu.name);
        assert.match(out, mu.expect, 'red, but not for the expected reason; the run said: ' + out.slice(0, 1500));
        console.log('RED (caught) ' + mu.name + ': ' + (out.match(/AssertionError[^\n]*/) || [''])[0]);
      } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 }); }
    });
  }
}
