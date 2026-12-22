#!/usr/bin/env node
// OmniFrame capture-collect: fills {pewp}/captures/* with the antidetect collector, from the US exit at the client's
// proper location (Maps viewport + Bing, US-exit IP). Thin in-repo adapter: the collector itself lives at
// OMNIFRAME_COLLECTOR_HOME, else the in-repo collector/ beside scripts/ (S1 move). Public data only. On a robot check it
// hard-reloads up to three times, then ticks the checkbox at most twice; an image grid is never solved: that page is
// recorded as a robot check and the run goes on. Routes fail-closed through the US tunnels.
//
//   node scripts/capture-collect.mjs <pewpDir> [tiers=A,B] [seedLimit=0] [mapsMax=200] [exits=us,us2,us3,us4,us5]
//   node scripts/capture-collect.mjs <pewpDir> --maps-only [mapsMax] [exits]   (the local-grid step: just the Maps grid)
//   node scripts/capture-collect.mjs <pewpDir> --directories-only              (the citations step: directories, curl-only)
//   node scripts/capture-collect.mjs <pewpDir> --only <family> [--target <n>]   (the collect-<family> steps: ONE contract row of
//       client-board-contract.json, sized from its floor; --target overrides the amount in the family's unit. The families and
//       their lanes are collector/src/families.mjs; this form always runs the in-repo collector. A business with no city (national,
//       whole states only): --only maps is BLOCKED and --only reviews reads no city directory, as the flag forms refuse.)
//
// Exit codes: 0 ok · 2 bad usage · 3 collector home/entry missing (pipeline marks BLOCKED) · else child's code.
// With --only: 3 also when the family read nothing (blocked rows stay written), last line "BLOCKED: <what> | unblocks: <what>".
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { barePlace, isCityPlace, isLocalBusiness, knownPlaces } from './research-lib.mjs';
import { FAMILIES } from '../collector/src/families.mjs';
import { unread } from '../collector/src/reading.mjs';import { halvesOf, recordHalves } from './lib-halves.mjs';

const a = process.argv.slice(2);
const pewp = a[0];
if (!pewp) { console.error('usage: capture-collect <pewpDir> [tiers] [seedLimit] [mapsMax] [exits]'); process.exit(2); }
const ALL_EXITS = 'us,us2,us3,us4,us5';
const tiers = a[1] || 'A,B', seedLimit = a[2] || '0', mapsMax = a[3] || '200', exits = a[4] || ALL_EXITS;
const only = a[1] === '--only' ? a[2] || '' : null;
const runName = only !== null ? null : a[1] === '--maps-only' ? 'maps-only' : a[1] === '--directories-only' ? 'directories-only' : String(a[1] || '').startsWith('--') ? null : 'all';
if (runName) { const t0 = Date.now(); process.on('exit', (code) => recordTime(runName, t0, code, false)); }   // the full run and the two flag forms: one silent entry each
const skill = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const timeoutMs = +(process.env.OMNIFRAME_COLLECT_TIMEOUT_MS || 9000000); // 150 min = queueTimeoutMs() of collector/src/stage2.mjs: 40 Google phrases on one exit at 180 s each, plus 25% (collector/test/collect-fit.test.mjs T1 pins the two equal; no import here: test-gather-filter copies a fixed file list). The run keeps its PASS rows, so a kill loses only the job in hand
const usage = (m) => { console.error(m); process.exit(2); };
if (only !== null) {
  if (!Object.hasOwn(FAMILIES, only)) usage('not a collector family: ' + (only || '(none named)') + (only === 'ai' ? ' (own steps)' : '') + '; families: ' + Object.keys(FAMILIES).join(', '));
  const rest = a.slice(3);
  if (rest.length && !(rest.length === 2 && rest[0] === '--target' && /^[1-9]\d*$/.test(rest[1]))) usage('usage: capture-collect <pewpDir> --only <family> [--target <whole number above 0>]');
  if (rest.length && FAMILIES[only].fixed) usage('collect ' + only + ': --target is not honoured here: it always asks ' + FAMILIES[only].fixed + '; run it without --target');
  process.exit(runFamily(FAMILIES[only], rest.length ? +rest[1] : null));
}

const mapsOnly = a[1] === '--maps-only';   // the 'local'-station step: run just the grid after local-grid-plan
// the business position (position.json, switches.json) decides each half of this step: the grid (part maps) and the own listing (part listing).
// A half that does not run writes "not applicable: <rule>"; a half the manager turned ON over a rule whose fact is missing writes BLOCKED with the question.
let halfBlocked = null;
if (mapsOnly) {
  let h;
  try { h = halvesOf(path.resolve(pewp), ['maps', 'listing']); } catch (e) { console.error(e.message); process.exit(2); }
  recordHalves(path.resolve(pewp), h);
  for (const n of h.notes) console.log('NOTE: ' + n);
  for (const [id, x] of Object.entries(h.halves)) if (x.line) console.log((id === 'maps' ? 'maps grid' : 'own listing') + ': ' + x.line);
  for (const f of h.findings) console.log('FINDING: ' + f);
  const block = Object.values(h.halves).find((x) => x.blocked);
  if (block) halfBlocked = block.blocked;
  if (!h.halves.maps.on || h.halves.maps.blocked) {
    const stop = h.halves.maps.blocked || halfBlocked;   // the grid's own question first, else the own listing's: a blocked half is never a silent exit 0
    if (stop) console.log('BLOCKED: ' + stop + ' | unblocks: the manager gives that fact');
    process.exit(stop ? 3 : 0);
  }
}
const dirOnly = a[1] === '--directories-only';   // the 'local'-station citations step after approve-business (curl-only, no patchright)
const bizPath = [path.join(path.resolve(pewp), 'approved', 'business.json'), path.join(path.resolve(pewp), 'business.json')].find(p => fs.existsSync(p));
const biz = (mapsOnly || dirOnly) && bizPath ? JSON.parse(fs.readFileSync(bizPath, 'utf8')) : null;   // the full run's facts are collect-amrit's to check
if (biz) {
  if (!isLocalBusiness(biz)) {
    process.exit(blockedLine('national business or whole states only (no city in business.json): ' + (mapsOnly ? 'the maps grid' : 'the city directory read') + ' does not apply', 'a real city in business.json locations, if the business has one'));
  }
}
const HOME = process.env.OMNIFRAME_COLLECTOR_HOME || path.join(skill, 'collector');
const entry = path.join(HOME, 'src', mapsOnly ? 'collect-maps.mjs' : dirOnly ? 'collect-directories.mjs' : 'collect-amrit.mjs');
if (!fs.existsSync(entry)) process.exit(blockedLine('collector entry not found: ' + entry, 'set OMNIFRAME_COLLECTOR_HOME to a collector folder, or restore skills/programmatic-enterprise-web-performance/collector/src'));
if (!dirOnly && !fs.existsSync(path.join(HOME, 'node_modules', 'patchright'))) process.exit(blockedLine('collector dependencies not installed at ' + HOME + ' (no node_modules/patchright)', 'npm ci in that folder (it installs what package-lock.json pins) through the heavy lock'));

// the full run asks the index half too: off (or not applicable) hands the collector a skip, so no index lane starts; ON over a missing fact runs it and ends BLOCKED
let skipLane = null, profileHere = false;
if (!mapsOnly && !dirOnly) {
  let hi;
  try { hi = halvesOf(path.resolve(pewp), ['index', 'maps', 'listing']); } catch (e) { console.error(e.message); process.exit(2); }
  recordHalves(path.resolve(pewp), hi);
  if (hi.halves.index.line) console.log('NOTE index: ' + hi.halves.index.line);
  if (hi.halves.listing.line) console.log('NOTE listing: ' + hi.halves.listing.line);
  profileHere = hi.halves.listing.on && !hi.halves.listing.blocked && !hi.halves.maps.on;   // a business that is not local reads its own profile here; a local one keeps its read in capture-maps
  if (hi.halves.index.blocked || hi.halves.listing.blocked) halfBlocked = hi.halves.index.blocked || hi.halves.listing.blocked;
  else if (!hi.halves.index.on) skipLane = 'index';
}

let childArgs;
if (dirOnly) {
  childArgs = directoryArgs(entry, biz);
} else {
  childArgs = mapsOnly ? [entry, path.resolve(pewp), a[2] || '200', a[3] || ALL_EXITS] : [entry, path.resolve(pewp), tiers, seedLimit, mapsMax, exits];
}
const r = spawnSync(process.execPath, childArgs, { cwd: HOME, stdio: 'inherit', timeout: timeoutMs, env: collectorEnv(skipLane ? { OMNIFRAME_COLLECT_SKIP: skipLane } : {}) });
const rp = profileHere && r.status === 0 ? spawnSync(process.execPath, [path.join(HOME, 'src', 'collect-profile.mjs'), path.resolve(pewp)], { cwd: HOME, stdio: 'inherit', timeout: timeoutMs }) : null;
if (rp && rp.status !== 0) process.exit(typeof rp.status === 'number' ? rp.status : 1);
if (halfBlocked && r.status === 0) { console.log('BLOCKED: ' + halfBlocked + ' | unblocks: the manager gives that fact'); process.exit(3); }
process.exit(typeof r.status === 'number' ? r.status : 1);

// the collector's data pool (its raw snapshots) belongs to the run it reads for (the folder that holds {pewp}), not to the collector's own folder (CLIENT-DATA-STORE 3fcb80d5, collector/src/snapshot.mjs poolDir)
function collectorEnv(more) { return { ...process.env, DATA_POOL: path.join(path.dirname(path.resolve(pewp)), 'datapool'), ...more }; }
function directoryArgs(entry, biz) {
  // resolve the directory list from the repo ruleset + the client's industry (single source of truth)
  if (!biz) { process.exit(blockedLine('business.json not found under ' + pewp + ' (approved/ or root)', 'run approve-business')); }
  const name = biz.name;
  // the business's own first city: its first location when that names one, else any city it serves
  const cities = knownPlaces(biz).filter(isCityPlace), first = barePlace(biz.locations?.[0]?.name).split(',')[0].trim().toLowerCase();
  const city = (cities.find(p => p.city.toLowerCase() === first) || cities[0]).label;
  const industry = String(biz.industry || '').toLowerCase();
  const rulesFile = path.join(skill, 'rules', 'citation-sources.json');
  const cs = JSON.parse(fs.readFileSync(rulesFile, 'utf8'));
  const subKey = Object.keys(cs).filter(k => k.startsWith('US:') && k !== 'US:aggregators')
    .find(k => { const s = k.slice(3); return industry && (industry.includes(s) || s.includes(industry)); });   // no industry: the general list only, never the first industry's
  const raw = [...(cs['US'] || []), ...(subKey ? cs[subKey] : [])];
  const domains = raw.map(d => String(d).split(' ')[0]);   // "google.com (Google Business Profile)" -> "google.com"
  if (!name) { console.error('business.json has no name; cannot read citations'); process.exit(2); }
  return [entry, path.resolve(pewp), name, city, JSON.stringify(domains)];
}

// ---------------------------------------------------------------- --only: one contract family, to the contract's amount
function readJson(f) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } }
// the approved business, else the draft one; null = neither file, or not JSON
function businessOf(root) { return readJson(path.join(root, 'approved', 'business.json')) || readJson(path.join(root, 'business.json')); }
// what the floors are sized from: the approved services, the service-area cities (else the planned grid's), the readable socials
function sizingProfile(root) {
  const biz = businessOf(root) || {};
  let cities = [...new Set((biz.locations || []).flatMap((l) => l.serviceArea || []))];
  if (!cities.length) cities = [...new Set((readJson(path.join(root, 'captures', 'local', 'grid', 'requests.json'))?.requests || []).map((q) => q.city))];
  const social = (biz.existing?.socials || []).filter((u) => !/linkedin|facebook/i.test(u));   // collect.mjs skips both: no public data logged out
  return { services: biz.vocabulary || [], cities, social };
}
// every capture file of the family -> its modification time, so only the rows of THIS run are judged
function captureFiles(fam, root) {
  const out = new Map();
  for (const c of fam.captures) {
    const p = path.join(root, c);
    let names = [p];
    if (!c.endsWith('.json')) { try { names = fs.readdirSync(p).filter((n) => n.endsWith('.json') && (!c.endsWith('/grid') || n.includes('__'))).map((n) => path.join(p, n)); } catch { names = []; } }
    for (const f of names) { try { out.set(f, fs.statSync(f).mtimeMs); } catch { /* not written */ } }
  }
  return out;
}
function blockedLine(what, unblocks) { console.log('BLOCKED: ' + what.replace(/[\r\n|]+/g, ' ').slice(0, 220) + ' | unblocks: ' + unblocks); return 3; }
// the seconds of one collector family (or "all"), merged into {pewp}/seo-run/collect-times.json; a broken file is replaced
function recordTime(name, t0, exit, say = true) {
  const seconds = Math.round((Date.now() - t0) / 1000);
  if (say) console.log('collect ' + name + ': ' + seconds + ' s');   // the full run ("all") stays silent: its BLOCKED line must stay the last one
  try {
    const file = path.join(path.resolve(pewp), 'seo-run', 'collect-times.json');
    const old = readJson(file), all = old && typeof old === 'object' && !Array.isArray(old) ? old : {};
    all[name] = { seconds, endedAt: new Date().toISOString(), exit };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(all, null, 2) + '\n');
  } catch (e) { console.error('collect-times.json not written: ' + e.message); }
}
function runFamily(fam, wanted) {
  // the BLOCKED / PARTIAL line stays the last stdout line (the run log reads it): hold it until the time line is out
  const t0 = Date.now(), log = console.log, held = [];
  console.log = (...m) => (/^(BLOCKED|PARTIAL): /.test(String(m[0])) ? held.push(m) : log(...m));
  let code;
  try { code = runFamilyRun(fam, wanted); } finally { console.log = log; }
  recordTime(fam.row, t0, code);
  for (const m of held) log(...m);
  return code;
}
function runFamilyRun(fam, wanted) {
  const envHome = process.env.OMNIFRAME_COLLECTOR_HOME, home = envHome && fs.existsSync(path.join(envHome, 'src')) ? envHome : path.join(skill, 'collector'), root = path.resolve(pewp), again = 'run collect-' + fam.row + ' again';
  // NATIONAL-MODE, as the flag forms: a business with no city (national, whole states only) has no maps grid and no city directory read
  const business = businessOf(root), noCity = !!business && !isLocalBusiness(business);
  if (noCity && fam.row === 'maps') return blockedLine('national business or whole states only (no city in business.json): the maps grid does not apply', 'a real city in business.json locations, if the business has one');
  let dirOff = false;
  if (fam.row === 'reviews') {   // the directories half: a PositionError is not caught, the run stops and nothing is guessed
    const h = halvesOf(root, ['directories']);
    recordHalves(root, h);
    const d = h.halves.directories;
    if (d.line) console.log('NOTE reviews: city directories: ' + d.line);
    dirOff = !d.on;
  }
  const names = fam.entries.filter((e) => !((noCity || dirOff) && e === 'collect-directories.mjs'));
  if (noCity && fam.entries.includes('collect-directories.mjs')) console.log('NOTE ' + fam.row + ': national business or whole states only (no city in business.json): the city directory read does not apply');
  const entries = names.map((e) => path.join(home, 'src', e));
  const missing = entries.find((e) => !fs.existsSync(e));
  if (missing) return blockedLine(fam.row + ': collector entry not found: ' + missing, 'restore the in-repo collector, then ' + again);
  if (fam.entries.some((e) => e !== 'collect-directories.mjs') && !fs.existsSync(path.join(home, 'node_modules', 'patchright'))) return blockedLine(fam.row + ': collector deps not installed at ' + home, 'npm ci in that folder (it installs what package-lock.json pins) through the heavy lock, then ' + again);
  // what each collector entry cannot start without under {pewp} (any one file of a group); the entry itself would die on it with exit 1, which a run reads as a failure
  const NEEDS = { 'collect-amrit.mjs': [['business.json'], ['research/capture-requests.json']], 'collect-maps.mjs': [['captures/local/grid/requests.json']], 'collect-directories.mjs': [['approved/business.json', 'business.json']] };
  const gone = fam.entries.flatMap((e) => NEEDS[e]).filter((any) => !any.some((f) => readJson(path.join(root, f)))).map((any) => any.join(' or '));
  if (gone.length) return blockedLine(fam.row + ': missing input (absent or not JSON) under ' + path.basename(root) + ': ' + [...new Set(gone)].join(', '), 'run the steps that write it, then ' + again);
  const profile = sizingProfile(root);
  const amount = wanted ?? fam.floor(profile);
  const cap = { seedLimit: 0, mapsMax: 200, ...fam.target(amount) };
  console.log('collect ' + fam.row + ': asking ' + (fam.fixed || (amount || 'all') + ' ' + fam.unit + (wanted ? ' (--target)' : ' (contract floor)')) + '; lanes ' + fam.lanes.join(', '));
  if (fam.gap) console.log('NOTE ' + fam.row + ': ' + fam.gap);
  if (fam.row === 'maps') {   // mapsGrid takes requests.json in file order, so a cap can leave planned cities unread: say which
    const reqs = readJson(path.join(root, 'captures', 'local', 'grid', 'requests.json'))?.requests || [];
    const all = new Set(reqs.map((q) => q.city)), read = new Set(reqs.slice(0, cap.mapsMax).map((q) => q.city));
    if (read.size < all.size) console.log('NOTE maps: ' + cap.mapsMax + ' of ' + reqs.length + ' planned captures, in plan order, reach ' + read.size + ' of ' + all.size + ' planned cities');
  }
  const before = captureFiles(fam, root), started = Date.now();
  let failed = 0, blockedChild = null;
  for (const [i, entry] of entries.entries()) {
    const name = names[i];
    const args = name === 'collect-directories.mjs' ? directoryArgs(entry, business)
      : name === 'collect-maps.mjs' ? [entry, root, String(cap.mapsMax), ALL_EXITS]
      : [entry, root, 'A,B', String(cap.seedLimit), String(cap.mapsMax), ALL_EXITS];
    const c = spawnSync(process.execPath, args, { cwd: home, stdio: 'inherit', timeout: timeoutMs, env: collectorEnv({ OMNIFRAME_COLLECT_ONLY: fam.row }) });
    if (c.status === 3) blockedChild = name;
    else if (c.status !== 0) failed = typeof c.status === 'number' ? c.status : 1;
  }
  let read = 0; const why = [];
  const after = captureFiles(fam, root), held = readJson(path.join(root, 'seo-run', 'held-pages.json'));
  if (held && Date.parse(held.at) >= started) read += held.files.filter((n) => { const f = path.join(root, 'captures', 'serp', n); return before.get(f) === after.get(f); }).length;   // GATHER-SLICE-1: held and fresh, not asked again = read
  for (const [f, at] of after) {
    if (before.get(f) === at) continue;
    const data = readJson(f);
    for (const row of Array.isArray(data) ? data : [data]) {
      const tried = row?.blockedTries?.at(-1);   // this run's try beside an earlier reading: not read now
      const w = tried?.triedAt >= started ? tried.blocked : unread(row); if (w) why.push(w); else read++;
    }
  }
  console.log('collect ' + fam.row + ': ' + read + ' read, ' + why.length + ' blocked');
  if (failed) return failed;   // a crashed or timed-out collector is a failure, never dressed as a block
  if (blockedChild) return blockedLine(fam.row + ': ' + blockedChild + ' stopped blocked (its reason is above); ' + read + ' rows read', 'fix the reason above, then ' + again);
  if (!read) return blockedLine(fam.row + ': ' + (why.length ? 'no row read, ' + why.length + ' blocked: ' + [...new Set(why)].join('; ') : 'the collector wrote no row'), 'check the US exits and the log above, then ' + again);
  if (why.length) console.log('PARTIAL: ' + fam.row + ': ' + read + ' read, ' + why.length + ' blocked or not read: ' + [...new Set(why)].join('; ').replace(/[\r\n|]+/g, ' ').slice(0, 220) + '; ' + again + ' to continue');
  return 0;
}
