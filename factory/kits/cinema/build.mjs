// the site v4 design sample: one command rebuilds everything.
//   node factory/kits/cinema/build.mjs            pages + bundles (+ film, terrain and map stills when missing)
//   node factory/kits/cinema/build.mjs --stills   also re-capture the 3D map stills (after changing the map)
// Steps (OmniSkipX coming-soon engineering, DESIGN.md 7):
//   1. pinned libraries into .deps (git-ignored), installed on first run
//   2. hero film (film.mjs, ffmpeg) and terrain (terrain.mjs) when their outputs are missing
//   3. esbuild: src/app.js -> assets/v4/app.js (gsap + ScrollTrigger + SplitText + Lenis + site code, one IIFE file),
//      src/map.js -> assets/v4/map.js (three.js + the relief map; Home and the Neighborhoods hub, fetched by app.js only
//      when the valleys section comes within 1.5 screens, never on phones or static pages: speed fix 3, 2026-10-19),
//      src/style.css -> assets/v4/site.css. IIFE, not ESM: the pages also work opened from disk (file://).
//   4. every page from data.json + media.json (her content, extracted by extract.mjs / media.mjs in v3)
//   5. map stills (stills.mjs) when missing, then the pages once more so the still's city pins are placed
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { slim } from './slim.mjs';
import { INDEXABLE, ORIGIN, urlOf, HERE, SITE, D, M, V, LEAFLET, FONT, VER, PHONE, TEL, PHONE_LD, EMAIL, HOURS, addressLine, agentLine, brokerLine, licenceLine, licBoth, esc, ph, TBC, lc, FROM_SITE, page, written, pic, src, frame, crumbs, crumbLd, consent, status, money, stCls, listingCard, quoteSlider, statsBand, awardsStrip, ctaBand, agentCard, photoHero, plainHead, CITY, VALLEYS, shownValleys, valleyStyle, chapterViews, valleyIndex, numWord, Cap, nCities, nValleys, valleySay, regionSay, VALLEY_OF, POST_CITY, heroKey, heroAlt, cityPicKey, cityPicAlt, ARROW, AI_ALTERED, LEAD, DISCLOSE, leadKey, REG, nb, listingFacts, keyOf, ROUTES, faq, LAUNCH, LAUNCH_CFG, SHOWN, FACT, BOOKING, ROBOT, PH_LEFT, NOINDEX, noneBar, honeypot, formAttr, curly, photoCreditsPage } from './lib.mjs';
import { hubDesc } from './places.mjs';
import { makeCrops } from './crops.mjs';
import { reachSay } from './places.mjs';
import { MAKE, FORCE, noteMissing, needMedia, onLateStop } from './media-io.mjs';
import { SRC, STATIC, BUILD_DATA, OUT_DIR, prepareOut, syncStatic } from './out.mjs';
import { PACK_DIR, META_DIR, DEPS_DIR, TEXT, PFX, PACK, T, ID, DATA, escRe, need, LOOKSPEC } from './pack.mjs';
import { wearSheet, fontsOf } from './look.mjs';
import { MOD, OFF, stripModules, cssDrop, keyframesDrop } from './modules.mjs';
// the phone map's names are packed here, once per build, from the measured poses (proof/fixtures/map-pack-b3.json: the
// panel, the still's pose and each name's size at 320, 360 and 390 px). valleys() prints the result into the page; app.js reads it and packs nothing.
// The result is kept in .deps by the hash of its inputs (26 s to pack), so the same inputs give the same bytes.
import fsP from 'node:fs'; import { createHash as shaP } from 'node:crypto'; import { packAll } from './map-pack.mjs'; import { CITY as CITY_P } from './places.mjs';
let PACK_ = null;
const mapPack = () => { if (PACK_) return PACK_;
  const at = (f) => fsP.readFileSync(f.startsWith('./proof/') ? path.join(PACK_DIR, f) : new URL(f, import.meta.url), 'utf8'), poses = at('./proof/fixtures/map-pack-b3.json'), d = JSON.parse(poses), want = Object.keys(CITY_P).sort().join();
  for (const w of Object.keys(d)) if (d[w].cities.map((c) => c.city).sort().join() !== want) throw new Error('map pack: the measured poses at ' + w + ' px do not hold her cities as places.mjs lists them (measure again: proof/fixtures/map-pack-b3.json)');
  const key = shaP('sha256').update([poses, at('./map-pack.mjs'), at('./map-pack-pins.mjs'), at('./src/fit.js'), JSON.stringify(CITY_P)].join('\0')).digest('hex').slice(0, 16), file = path.join(META_DIR, 'map-pack-' + key + '.json');
  if (fsP.existsSync(file)) return (PACK_ = JSON.parse(fsP.readFileSync(file, 'utf8')));
  PACK_ = packAll(d); fsP.mkdirSync(META_DIR, { recursive: true }); fsP.writeFileSync(file, JSON.stringify(PACK_)); return PACK_; };   // the build writes only into OUT_DIR (= SITE)
import { lintSite } from './lint.mjs';
import { ledgerBody, syncModified, bylineHtml, hubUrls, restOfPosts, mainMarkdown } from './seo-core.mjs';   // 
import { CITY_PHOTO, reliefCities, creditLine } from './city-photos.mjs';
import { OPEN_PHOTO } from './open-photos.mjs';
import { mapCredit, creditRows } from './map-sources.mjs';   // the map's open data, named on the map and in CREDITS.md
import { walkParts } from './walk-block.mjs';
const OSM_WALK = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'data', 'osm-walk.json'), 'utf8'));   // counts read by osm-walk.mjs, never at build time
import { tileSpan } from './layout-count.mjs';
import { seoFile, md, sections, citySections, inline, hvShared, facts, sourceLine, cityAnswer, cityQA, dataStamp, factHtml, withMarket } from './seo-pages.mjs';
// go-live 2026-11-12: a launch build (only through launch.mjs) is indexable and names the real host, never the preview
if (LAUNCH && (!INDEXABLE || ORIGIN !== `https://${LAUNCH_CFG.host}`)) throw new Error(`launch build: SITE_INDEX must be 1 and SITE_ORIGIN https://${LAUNCH_CFG.host} (got ${ORIGIN}, index ${INDEXABLE}); run _build/launch.mjs`);
if (LAUNCH || process.env.CINEMA_EMPTY) console.log(`${LAUNCH ? 'LAUNCH' : 'PREVIEW'} build for ${ORIGIN}; lists shown: ${Object.entries(SHOWN).map(([k, v]) => `${k} ${v ? 'yes' : 'EMPTY'}`).join(', ')}`);

// a child process with a time limit; a timeout, a missing program or a non-zero exit stops the build with an error that
// names the step (never a silent pass). On the time limit the WHOLE process tree is killed (taskkill /T: a spawnSync
// timeout kills only the node child, and its ffmpeg or Chromium would run on), and every file written since the step
// began in the folders listed in `clean` is removed, because the killed child never got to remove its half-written file.
// killTree returns the PIDs it ended: on Windows every line taskkill /T prints names one ("... PID 1234 (child process of
// PID 5678) ..."; the first PID on the line is the one ended), plus the root. Windows releases a killed process's open file
// handles only when the process is fully gone, and taskkill returns before that: deleting at once can fail with EPERM
// (seen 2026-10-23: "COULD NOT REMOVE, still held open: partial.ts (EPERM)", 1 run in 2). So the caller waits for these
// PIDs to leave the process list (bounded, waitGone) and retries each delete with a short backoff (rmRetry).
const killTree = (pid) => {
  if (process.platform === 'win32') {
    const r = spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', timeout: 30000, windowsHide: true });
    const ids = new Set([pid]);
    for (const line of String(r.stdout || '').split(/\r?\n/)) { const m = line.match(/PID (\d+)/); if (m) ids.add(+m[1]); }
    ids.delete(process.pid);
    return [...ids];
  }
  try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ } }
  return [pid];
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// the PIDs of `pids` still running (Windows: one tasklist call; an unreadable list counts them all as running, so the wait stays bounded)
const aliveOf = (pids) => {
  if (!pids.length) return [];
  if (process.platform !== 'win32') return pids.filter((p) => { try { process.kill(p, 0); return true; } catch { return false; } });
  const r = spawnSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 10000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  if (r.status !== 0 || !r.stdout) return pids;
  const live = new Set(r.stdout.split(/\r?\n/).map((l) => +((l.split('","')[1] || '').replace(/"/g, ''))).filter(Boolean));
  return pids.filter((p) => live.has(p));
};
const waitGone = async (pids, ms = 10000) => { const stop = Date.now() + ms; let left = aliveOf(pids); while (left.length && Date.now() < stop) { await sleep(150); left = aliveOf(left); } return left; };
// delete one file; a held file (EPERM / EBUSY / EACCES) is retried after 100, 200, 400, 800 and 1600 ms; returns the last error or null
const rmRetry = async (f, tries = 6) => { for (let i = 0, d = 100; ; i++, d *= 2) { try { fs.rmSync(f, { force: true }); return null; } catch (e) { if (i >= tries - 1 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) return e; await sleep(d); } } };
const writtenSince = (dirs, t0) => dirs.flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []).filter((e) => e.isFile() && fs.statSync(path.join(d, e.name)).mtimeMs >= t0 - 1000).map((e) => path.join(d, e.name)));
const run = (cmd, args, opts, ms, what, clean = []) => new Promise((resolve, reject) => {
  const t0 = Date.now(); let timedOut = false, done = false, killed = [];
  const child = spawn(cmd, args, { stdio: 'inherit', ...opts, detached: process.platform !== 'win32' });
  const timer = setTimeout(() => { timedOut = true; killed = killTree(child.pid); }, ms);
  const end = (err) => { if (done) return; done = true; clearTimeout(timer); err ? reject(err) : resolve(); };
  child.on('error', (e) => end(new Error(`${what}: ${e.code === 'ENOENT' ? `${cmd} not found` : e.message}`, { cause: e })));
  child.on('exit', async (code, signal) => {
    if (timedOut) {
      const still = await waitGone(killed), gone = [], stuck = [];
      for (const f of writtenSince(clean, t0)) { const e = await rmRetry(f); if (e) stuck.push(`${path.basename(f)} (${e.code})`); else gone.push(path.basename(f)); }
      return end(new Error(`${what}: stopped at its ${ms / 1000} s time limit (process tree killed${still.length ? `; STILL IN THE PROCESS LIST after 10 s: PID ${still.join(', ')}` : ''}${gone.length ? `; removed what it wrote: ${gone.join(', ')}` : ''}${stuck.length ? `; COULD NOT REMOVE, still held open: ${stuck.join(', ')}` : ''})`));
    }
    end(code === 0 ? null : new Error(`${what}: failed (exit ${code ?? signal})`));
  });
});
const toolMissing = (f) => { throw new Error(`the pack lacks the output of _build/${f}: make it with the pack tools (the kit holds no tools that fetch or draw client data)`); };
const node = (f, ms, { args = [], clean = [] } = {}) => run(process.execPath, [path.join(HERE, f), ...args], {}, ms, `_build/${f}`, clean);

// `node build.mjs --selftest-timeout`: proves the time limit on a fixture child that starts a long ffmpeg writing a
// file: after the limit nothing of the tree is left running and no partial file is left. Builds nothing.
if (process.argv.includes('--selftest-timeout')) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), PFX + '-timeout-')), out = path.join(dir, 'out'), pidFile = path.join(dir, 'ffmpeg.pid'), part = path.join(out, 'partial.ts');
  fs.mkdirSync(out);
  const fixture = `const c=require('child_process').spawn('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=size=1280x720:rate=30','-t','3600','-c:v','libx264','-preset','medium','-f','mpegts',process.argv[1]],{stdio:'ignore'});require('fs').writeFileSync(process.argv[2],String(c.pid));c.on('exit',(k)=>process.exit(k??1));`;
  let seen = 0; const peek = setTimeout(() => { seen = fs.existsSync(part) ? fs.statSync(part).size : -1; }, 5000);
  const err = await run(process.execPath, ['-e', fixture, part, pidFile], {}, 6000, 'fixture child', [out]).then(() => null, (e) => e);
  clearTimeout(peek);
  const pid = +fs.readFileSync(pidFile, 'utf8'); let alive = true; try { process.kill(pid, 0); } catch { alive = false; }
  const left = fs.readdirSync(out);
  console.log(`partial file at 5 s: ${seen} bytes; run: ${err ? err.message : 'no error'}; ffmpeg ${pid} ${alive ? 'STILL RUNNING' : 'gone'}; files left: ${left.length ? left.join(', ') : 'none'}`);
  const ok = err && /time limit/.test(err.message) && seen > 0 && !alive && !left.length;
  if (alive) killTree(pid);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { console.log(`fixture folder ${dir} not removed (${e.code})`); }
  console.log(ok ? 'TIMEOUT SELFTEST: PASS' : 'TIMEOUT SELFTEST: FAIL');
  process.exit(ok ? 0 : 1);
}

// the output folder is made, its site-media linked and static copied in before anything is built
prepareOut();
console.log(`building into ${OUT_DIR}`);

// the sitemap ledger (see the IDX-004 block below) is read before any page is written: an unreadable ledger stops the build
// instead of re-dating every page (a missing one starts a new ledger)
const LEDGER = path.join(META_DIR, 'lastmod.json');
fs.mkdirSync(META_DIR, { recursive: true });
if (!fs.existsSync(LEDGER) && fs.existsSync(path.join(PACK_DIR, 'lastmod.json'))) fs.copyFileSync(path.join(PACK_DIR, 'lastmod.json'), LEDGER);   // the pack's ledger starts a meta folder
let ledger = {};
try { ledger = JSON.parse(fs.readFileSync(LEDGER, 'utf8').replace(/^\uFEFF/, '')); }
catch (e) { if (e.code !== 'ENOENT') throw new Error(`_build/lastmod.json is unreadable (${e.message.split('\n')[0]}): restore it from the pack before building, or every page's <lastmod> would be re-dated`); }

// ---------- 1. pinned libraries ----------
// the five libraries AND every package they pull in come from the committed lock deps/package-lock.json
// (made by npm install --package-lock-only --ignore-scripts on these five versions). npm ci installs it into the git-ignored
// .deps: it refuses a lock out of step with deps/package.json and checks each tarball's integrity; install scripts stay
// off. .deps/.lock-sha256 holds the sha256 of the lock it was installed from: a changed lock reinstalls even when the five
// top versions are already there. To change a version: edit deps/package.json, rerun that npm command in deps/, check the
// new lock against ~/.claude/reference/supply-chain-2026-10.md, then edit PINNED.
const DEPS = DEPS_DIR;
const LOCK_DIR = path.join(HERE, 'deps');
const PINNED = { three: '0.165.0', gsap: '3.13.0', lenis: '1.1.13', esbuild: '0.25.12', 'd3-contour': '4.0.2' };
const installed = n => { try { return JSON.parse(fs.readFileSync(path.join(DEPS, 'node_modules', n, 'package.json'), 'utf8')).version; } catch { return null; } };
const LOCK_SHA = createHash('sha256').update(fs.readFileSync(path.join(LOCK_DIR, 'package-lock.json'))).digest('hex');
const STAMP = path.join(DEPS, '.lock-sha256');
const stamp = () => { try { return fs.readFileSync(STAMP, 'utf8').trim(); } catch { return null; } };
if (stamp() !== LOCK_SHA || Object.entries(PINNED).some(([n, v]) => installed(n) !== v)) {
  fs.mkdirSync(DEPS, { recursive: true });
  fs.rmSync(STAMP, { force: true });
  for (const f of ['package.json', 'package-lock.json']) fs.copyFileSync(path.join(LOCK_DIR, f), path.join(DEPS, f));
  console.log(`installing _build/deps/package-lock.json (sha256 ${LOCK_SHA.slice(0, 12)}) into _build/.deps by npm ci`);
  // npm through node itself: no shell, and npm.cmd cannot be spawned directly on Windows
  try { await run(process.execPath, [path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: DEPS }, 600000, 'npm ci into _build/.deps'); }
  catch (e) { throw new Error(`npm ci refused the committed lock _build/deps/package-lock.json (${e.message}); npm's reason is printed above`); }
  const off = Object.entries(PINNED).filter(([n, v]) => installed(n) !== v).map(([n, v]) => `${n}@${v} (found ${installed(n)})`);
  if (off.length) throw new Error(`npm ci finished but _build/.deps does not hold ${off.join(', ')}: PINNED and _build/deps/package-lock.json disagree`);
  fs.writeFileSync(STAMP, LOCK_SHA + '\n');
}

// ---------- 2. film and terrain ----------
const HERO = path.join(SRC, 'assets', 'site-media', 'hero');
// the film is made only in a media-gen run (CINEMA_MEDIA_MAKE=1); a build records a missing hero file and stops
// with exit 1 at needMedia() below, before any page is written
const HERO_FILES = ['wide.webm', 'wide.mp4', 'wide-720.mp4', 'tall.webm', 'tall.mp4', 'phone.webm', 'phone.mp4', 'wide.jpg', 'tall.jpg', 'band.webm', 'band.mp4', 'band.jpg'].map(f => path.join(HERO, `hero-${f}`));
if (!MOD('film')) { /* film off: no film file is needed */ }
else if (!MAKE()) HERO_FILES.forEach(noteMissing);
else if (FORCE() || !HERO_FILES.every(f => fs.existsSync(f))) toolMissing('film.mjs');
if (MOD('terrainMap') && (!fs.existsSync(path.join(PACK_DIR, 'src', 'terrain-data.js')) || !fs.existsSync(path.join(STATIC, 'assets', 'v4', 'contours.svg')))) toolMissing('terrain.mjs');

// clean crops of marked listing photos (crops.mjs, ffmpeg) when missing
makeCrops();

// ---------- 3. bundles ----------
const { build } = createRequire(path.join(DEPS, 'package.json'))('esbuild');
const OUT = path.join(SITE, 'assets', 'v4'); fs.mkdirSync(OUT, { recursive: true });
// __REVIEW__ (C48 C53): the review-only query hooks of the sources (?capture=, ?fail=valleys, ?capture= in map.js) exist in the preview build
// only; the launch build defines it false and esbuild drops them, so no review switch ships in the live bundle.
// the client scripts read their text (__TEXT__.<key>) and the internal code prefix ($$pfx, in names, strings and ids) from the pack: a build-time placeholder,
// replaced in the source text before it is parsed (a define leaves the bundle's minified names different: measured)
const flatText = (o, p = '') => Object.entries(o).flatMap(([k, v]) => typeof v === 'string' ? [[p + k, v]] : flatText(v, p + k + '.'));
const CLIENT_TEXT = new Map(flatText(TEXT.client || {}));
const dataAt = (k) => k.split('.').reduce((o, p) => { if (o === undefined || !(p in Object(o))) throw new Error('cinema kit: the pack lacks data.' + k); return o[p]; }, PACK.data || {});
const fillClient = (s) => stripModules(s).split('[data-chat-cfg]').join(MOD('chat') ? '[data-chat-cfg]' : '[data-site-cfg]').split('$$pfx').join(PFX).replace(/__DATA__\.([A-Za-z0-9_.]+[A-Za-z0-9_])/g, (m, k) => JSON.stringify(dataAt(k))).replace(/__TEXT__\.([A-Za-z0-9_.]+)/g, (m, k) => {
  if (!CLIENT_TEXT.has(k)) throw new Error('cinema kit: the pack lacks text.client.' + k);
  return JSON.stringify(CLIENT_TEXT.get(k));
});
const SRC_JS = new RegExp('^' + path.join(HERE, 'src').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[\\\\/][^\\\\/]+\\.js$');
const common = { bundle: true, format: 'iife', target: 'es2019', minify: true, legalComments: 'none', define: { __REVIEW__: LAUNCH ? 'false' : 'true' }, plugins: [{ name: 'pack-text', setup(b) { b.onLoad({ filter: /\.js$/ }, (a) => (SRC_JS.test(a.path) ? { contents: fillClient(fs.readFileSync(a.path, 'utf8')), loader: 'js', resolveDir: path.dirname(a.path) } : null)); } }, { name: 'pack-terrain', setup(b) { b.onResolve({ filter: /(^|\/)terrain-data\.js$/ }, () => ({ path: path.join(PACK_DIR, 'src', 'terrain-data.js') })); } }], nodePaths: [path.join(DEPS, 'node_modules')], logLevel: 'warning' };
// C41 C52 C55: esbuild writes the plain app.js / map.js / chat.js / site.css into a scratch folder; only the content-hashed copies
// are put into assets/v4, so the deploy holds no unhashed duplicate that an immutable rule could never cover.
const RAW = fs.mkdtempSync(path.join(META_DIR, 'bundles-'));
for (const f of ['app.js', 'map.js', 'chat.js', 'site.css']) fs.rmSync(path.join(OUT, f), { force: true });   // plain copies an older build left behind
// C54 (head 2026-11-26): the site script links in GSAP and Lenis, and legalComments 'none' drops their headers, so it opens with
// each library's licence notice, read from the pinned install's package.json (the full texts ship in assets/licences/)
const pkgOf = n => JSON.parse(fs.readFileSync(path.join(DEPS, 'node_modules', n, 'package.json'), 'utf8'));
const LIBNOTE = (g => '/*! GSAP ' + g.version + ' (gsap, ScrollTrigger, SplitText), ' + g.homepage + ' | (c) GreenSock, Inc. | ' + g.license + ' | assets/licences/gsap-licence.txt */')(pkgOf('gsap')) + '\n'
  + (l => '/*! Lenis ' + l.version + ', ' + l.homepage + ' | (c) darkroom.engineering | ' + l.license + ' licence | assets/licences/lenis-licence.txt */')(pkgOf('lenis'));
await build({ ...common, banner: { js: LIBNOTE }, entryPoints: [path.join(HERE, 'src', 'app.js')], outfile: path.join(RAW, 'app.js') });
if (MOD('terrainMap')) await build({ ...common, entryPoints: [path.join(HERE, 'src', 'map.js')], outfile: path.join(RAW, 'map.js') });
if (MOD('chat')) await build({ ...common, entryPoints: [path.join(HERE, 'src', 'chat.js')], outfile: path.join(RAW, 'chat.js') });   // the booking chat, loaded on its first open
// round 1 D03: every :hover selector is moved into @media (hover: hover) and (pointer: fine), so a tap on a phone never
// leaves a zoomed photo, a fill or a moved line behind; the :focus-visible half of each rule stays outside. The source
// keeps hover and focus side by side for readability; this pass splits them at build time.
function gateHover(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const parse = (str) => {
    const nodes = []; let pos = 0;
    while (pos < str.length) {
      const open = str.indexOf('{', pos); if (open < 0) break;
      const prelude = str.slice(pos, open).trim();
      let depth = 1, j = open + 1; while (depth && j < str.length) { if (str[j] === '{') depth++; else if (str[j] === '}') depth--; j++; }
      const body = str.slice(open + 1, j - 1);
      nodes.push(/^@(media|supports)\b/.test(prelude) ? { at: prelude, kids: parse(body) } : { sel: prelude, body });
      pos = j;
    }
    return nodes;
  };
  const split = (s) => { const out = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(' || ch === '[') d++; else if (ch === ')' || ch === ']') d--; if (ch === ',' && !d) { out.push(cur.trim()); cur = ''; } else cur += ch; } out.push(cur.trim()); return out; };
  const emit = (nodes) => nodes.map((n) => {
    if (n.kids) return `${n.at}{${emit(n.kids)}}`;
    if (n.sel.startsWith('@')) return keyframesDrop(n.sel) ? '' : `${n.sel}{${n.body}}`;
    const kept = cssDrop(n.sel); if (!kept) return '';
    const parts = split(kept), hov = parts.filter((p) => p.includes(':hover')), rest = parts.filter((p) => !p.includes(':hover'));
    return (rest.length ? `${rest.join(',')}{${n.body}}` : '') + (hov.length ? `@media (hover: hover) and (pointer: fine){${hov.join(',')}{${n.body}}}` : '');
  }).join('\n');
  return emit(parse(css));
}
const SHEET_SRC = fs.readFileSync(path.join(HERE, 'src', 'style.css'), 'utf8');   // a recipe: the sheet's tokens and literals read the look (look.mjs wearSheet)
await build({ stdin: { contents: gateHover((LOOKSPEC ? wearSheet(SHEET_SRC, LOOKSPEC.recipe) : SHEET_SRC).split('__PFX__').join(PFX)), resolveDir: path.join(HERE, 'src'), loader: 'css', sourcefile: 'style.css' }, bundle: true, minify: true, outfile: path.join(RAW, 'site.css'), logLevel: 'warning', external: ['*.svg', '*.jpg', '*.png', '*.woff2'] });
// PRF-008: everything the pages load from /assets gets a content hash in its file name (app.<hash>.js, site.<hash>.css,
// map.<hash>.js, fonts.<hash>.css, archivo-latin.<hash>.woff2), so the host can serve it `immutable`. esbuild's plain
// app.js / map.js / site.css stay as the build outputs; the pages link the hashed copies. The font sources live in
// fonts (assets/fonts holds only hashed files); fonts.css is rewritten to point at the hashed font files first.
const FONTS_SRC = path.join(PACK_DIR, 'fonts'), FONTS_OUT = path.join(SITE, 'assets', 'fonts');
const HASHED = /\.[a-f0-9]{10}\.(js|css|woff2)$/;
const emitHashed = (dir, name, buf) => {
  const ext = path.extname(name), n = `${path.basename(name, ext)}.${createHash('sha256').update(buf).digest('hex').slice(0, 10)}${ext}`;
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, n), buf); return n;
};
for (const dir of [OUT, FONTS_OUT]) for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (HASHED.test(f)) fs.rmSync(path.join(dir, f));
let fontsCss = fs.readFileSync(path.join(FONTS_SRC, 'fonts.css'), 'utf8');
const PACK_FONTS_CSS = fontsCss;
for (const f of fs.readdirSync(FONTS_SRC).filter(f => f.endsWith('.woff2'))) {
  if (!fontsCss.includes(`"${f}"`)) throw new Error(`fonts.css does not name ${f}`);
  const n = emitHashed(FONTS_OUT, f, fs.readFileSync(path.join(FONTS_SRC, f)));
  // the rules end up in assets/v4/site.css, so each url() points from there to assets/fonts/ (a bare name 404s: assets/v4/<font>)
  fontsCss = fontsCss.split(`"${f}"`).join(`"../fonts/${n}"`);
  if (f === 'belleza-latin.woff2') FONT.head = 'assets/fonts/' + n;   // M338: the heading font, preloaded (first screen)
}
if ([...fontsCss.matchAll(/url\("([^"]+\.woff2)"\)/g)].some(m => !HASHED.test(m[1]))) throw new Error('fonts.css still names an unhashed font file');
// every font url() must resolve from site.css's own folder (assets/v4) to a file the build just wrote
for (const [, u] of fontsCss.matchAll(/url\("([^"]+)"\)/g)) if (!fs.existsSync(path.resolve(OUT, u))) throw new Error(`site.css font url("${u}") does not resolve from assets/v4 to a file`);
// PRF-006: the @font-face rules are part of site.css (a render-blocking <link> the preload scanner sees), not a second stylesheet
// that the page would discover only after the first one: HTML, then site.css, then the font files.
fs.appendFileSync(path.join(RAW, 'site.css'), fontsCss.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, ''));
// a recipe's own families (factory/looks/fonts) that the pack's fonts.css does not hold: hashed like the pack's, their @font-face rules in the same sheet, their licence texts beside them
if (LOOKSPEC) {
  const RF = fontsOf(LOOKSPEC.recipe, PACK_FONTS_CSS);
  let rcss = RF.css;
  for (const f of RF.files) rcss = rcss.split('/assets/fonts/' + f.to).join('../fonts/' + emitHashed(FONTS_OUT, f.to, fs.readFileSync(f.from)));
  if (rcss) fs.appendFileSync(path.join(RAW, 'site.css'), rcss);
  if (RF.licences.length) fs.writeFileSync(path.join(FONTS_OUT, 'LICENSES.md'), RF.licences.map((l) => '### ' + l.family + '\n\n' + l.text.trim()).join('\n\n') + '\n');
}
VER.v = createHash('sha256').update(fs.readFileSync(path.join(RAW, 'app.js'))).update(MOD('terrainMap') ? fs.readFileSync(path.join(RAW, 'map.js')) : '').update(MOD('chat') ? fs.readFileSync(path.join(RAW, 'chat.js')) : '').update(fs.readFileSync(path.join(RAW, 'site.css'))).digest('hex').slice(0, 10);
for (const [k, n] of [['app', 'app.js'], ['map', 'map.js'], ['chat', 'chat.js'], ['css', 'site.css']].filter(([k]) => (k !== 'chat' || MOD('chat')) && (k !== 'map' || MOD('terrainMap')))) V[k] = 'assets/v4/' + emitHashed(OUT, n, fs.readFileSync(path.join(RAW, n)));
fs.rmSync(RAW, { recursive: true, force: true });
// The map library (Leaflet), served from the site itself since 2026-11-14: it came from cdnjs.cloudflare.com, a third party
// on every city page and a style sheet from another host ahead of the first paint. The files in vendor are the ones
// cdnjs serves for this version, byte for byte (vendor/leaflet-1.9.4/SOURCE.md: addresses and hashes); a file whose sha256
// is not the recorded one stops the build. lib.mjs LEAFLET is the folder the pages load it from.
let THIRD_PARTY = '';
{
  const from = path.join(HERE, 'vendor', 'leaflet-1.9.4'), to = path.join(SITE, LEAFLET);
  const want = { 'leaflet.min.css': 'b570abbda963c60b4de4b4ff4b26f9326f53fb2ccf1461fdf0955ca094fb2539', 'leaflet.min.js': '5c9aecfc30e4564519dbdcddcc53a418227dcc7568e619e9762ddcec7609ed47', 'LICENSE.txt': '53e8dc25862014e4324741ca18fbe3611e11d42ef69f59f86ea8c5389647d4cb' };
  fs.mkdirSync(to, { recursive: true });
  for (const f of fs.readdirSync(to)) if (!(f in want)) fs.rmSync(path.join(to, f), { recursive: true });   // the folder holds these three files only (a renamed one left its old name behind)
  for (const [f, h] of Object.entries(want)) {
    const b = fs.readFileSync(path.join(from, f)), got = createHash('sha256').update(b).digest('hex');
    if (got !== h) throw new Error(`vendor/leaflet-1.9.4/${f}: sha256 ${got} is not the recorded ${h}`);
    fs.writeFileSync(path.join(to, f), b);
  }
  // the declaration the signer reads (third-party.json in the site's root; the head of operations, 2026-11-14): one entry
  // for each css and js file of the library, so that the signer ships them as they are and puts no notice of ours on
  // someone else's code. The address each file was taken from and its sha256 are read from SOURCE.md's table; a hash
  // there that is not the one above stops the build.
  const rows = [...fs.readFileSync(path.join(from, 'SOURCE.md'), 'utf8').matchAll(/^\|\s*`([^`]+)`\s*\|\s*\d+\s*\|\s*(https:\/\/\S+)\s*\|\s*`([0-9a-f]{64})`\s*\|/gm)].map(m => ({ file: m[1], source: m[2], sha256: m[3] }));
  const files = ['leaflet.min.js', 'leaflet.min.css'].map(f => {
    const row = rows.find(x => x.file === f);
    if (!row) throw new Error(`vendor/leaflet-1.9.4/SOURCE.md: no row for ${f}`);
    if (row.sha256 !== want[f]) throw new Error(`vendor/leaflet-1.9.4/SOURCE.md: the sha256 of ${f} (${row.sha256}) is not the recorded ${want[f]}`);
    return { path: `${LEAFLET}/${f}`, sha256: row.sha256, licence: `${LEAFLET}/LICENSE.txt`, name: 'Leaflet', version: '1.9.4', source: row.source };
  });
  // C54: GSAP and Lenis are linked into the site script (assets/v4/app.<hash>.js, one file with the site's own code; esbuild strips
  // the libraries' header comments), so the register names them here, with the licence each package declares in its package.json
  // (read from .deps, the pinned install) and a licence text in assets/licences/.
  const pkg = n => JSON.parse(fs.readFileSync(path.join(DEPS, 'node_modules', n, 'package.json'), 'utf8'));
  const gsap = pkg('gsap'), lenis = pkg('lenis'), LIC = path.join(SITE, 'assets', 'licences');
  fs.mkdirSync(LIC, { recursive: true });
  fs.writeFileSync(path.join(LIC, 'gsap-licence.txt'), `GSAP ${gsap.version} (gsap, ScrollTrigger, SplitText), ${gsap.homepage}\nLicence declared in its package.json: ${gsap.license}\n`);
  fs.writeFileSync(path.join(LIC, 'lenis-licence.txt'), fs.readFileSync(path.join(DEPS, 'node_modules', 'lenis', 'LICENSE'), 'utf8').replace(/\r\n/g, '\n'));
  const appSha = createHash('sha256').update(fs.readFileSync(path.join(SITE, V.app))).digest('hex');
  // C54 (master sign-site ecb12822, head 2026-11-26): one entry for the site script with `includes` naming the libraries linked
  // into it; the signer stamps it like our own code and checks each licence file ships
  const scriptNote = 'assets/licences/site-script.txt';
  fs.writeFileSync(path.join(SITE, scriptNote), `The site script ${V.app} is built by Omnikom for this site. It links in:\nGSAP ${gsap.version} (gsap, ScrollTrigger, SplitText), ${gsap.homepage}: assets/licences/gsap-licence.txt\nLenis ${lenis.version}, ${lenis.homepage}: assets/licences/lenis-licence.txt\n`);
  files.push({ path: V.app, sha256: appSha, licence: scriptNote, name: PFX.toUpperCase() + ' site script', version: appSha.slice(0, 10), source: 'built by Omnikom',
    includes: [{ name: 'GSAP', version: gsap.version, licence: 'assets/licences/gsap-licence.txt', source: gsap.homepage }, { name: 'Lenis', version: lenis.version, licence: 'assets/licences/lenis-licence.txt', source: lenis.homepage }] });
  THIRD_PARTY = JSON.stringify({ files }, null, 1) + '\n';   // written by pages(), after it has cleared the site's root
}
// v3's design layer is replaced: its stylesheet and script are no longer used
for (const f of ['site.css', 'site.js']) fs.rmSync(path.join(SITE, 'assets', f), { force: true });

// ---------- 4. pages ----------
const STILLS = path.join(PACK_DIR, 'map-stills.json');
const PHOTO_LOG = [];
// B (F26): outside pages(), so the sitemap (written after the last pages() run) reads it
const POST_ISO = {};   // B (F26), C17: the sitemap date (W3C datetime) of an article = its dateModified; filled by the blog loops
// C17 (IDX-003, AEO-006, AEO-012): an article's date of change is the date its OWN text last changed, never the build clock and never
// the post date alone. Each post fingerprints its article inputs (headline, dek, body; not the header, footer or aside), and the
// ledger (lastmod.json, owned by the preview build) keeps { art, artDate } per post. Same fingerprint = the kept date; a new
// one = the preview build's time (a launch build only reads the ledger, so a ledger older than the text is reported, not hidden).
const ART = {}, ART_STALE = new Set();
const FEED = [];   // C16: every post's { file, title, desc, pub } for the journal feed (filled by the blog loops)
const BUILD_NOW = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
function artStamp(file, parts, published) {
  const hash = createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);
  const w3c = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/, led = ledger[file];
  let date;
  if (led?.art === hash && w3c.test(led.artDate || '')) date = led.artDate;
  else if (LAUNCH) { ART_STALE.add(file); date = w3c.test(led?.date || '') ? led.date : `${published}T00:00:00Z`; }
  else date = BUILD_NOW;
  if (date.slice(0, 10) < published) date = `${published}T00:00:00Z`;
  ART[file] = { hash, date };
  return date;
}
function pages() {
written.length = 0; REG.reset(); FEED.length = 0;
// Dot folders (.checks: site check results) are never output, so the clean step keeps them.
const cleanPages = () => { for (const e of fs.readdirSync(SITE)) { if (e.startsWith('.') || ['assets', '_build', '_shots', 'CREDITS.md', 'render.json'].includes(e)) continue; fs.rmSync(path.join(SITE, e), { recursive: true, force: true }); } };
cleanPages(); onLateStop(cleanPages);   // a phone crop found missing while a page renders stops the build and takes the pages written so far away
fs.writeFileSync(path.join(SITE, 'third-party.json'), THIRD_PARTY);   // the signer's declaration of the map library (made above)
const PINS = MOD('terrainMap') && fs.existsSync(STILLS) ? JSON.parse(fs.readFileSync(STILLS, 'utf8')) : null;

const L = D.listings.slice().sort((a, b) => (a.status === 'Sold') - (b.status === 'Sold') || (new Date(b.dateSold || '2100-01-01') - new Date(a.dateSold || '2100-01-01')));
const active = L.filter(l => l.status !== 'Sold');
// go-live 3b: the words of the empty states (no listing, no article); facts only, no claim and no number
// clean-up 2026-11-14: the line ended "and she will send you homes that fit", a promise in her name that nobody of hers gave
// the second sentence stands on its own line (.nb-l), so a phone never breaks it inside a phrase (the head, 2026-11-14)
const noHomes = (more = '') => `${T("identity.noHomes.s01")}<span class="nb-l">Tell her what you are looking for.${more ? ` ${more}` : ''}</span>`;
// clean-up 2026-11-14 (head's ruling 3): while no home is shown, no heading or link says or implies that homes are shown
const HOMES_EB = L.length ? 'Portfolio' : 'Properties';
// clean-up 2026-11-14 (head's ruling 2): the home page's reviews band shows the short quotes; with none, the band is left out
const HOME_QUOTES = D.testimonials.filter(t => t.text.length <= 340);
const NO_POSTS = T("identity.NO_POSTS.s01");
// DEF-05 binds even for her own text: no foreclosure wording. Two sentences in her posts are trimmed.
const scrub = h => h.replace(/not a fixer, a foreclosure, or a home/g, 'not a fixer or a home').replace(/your home can be at risk of foreclosure/g, 'your home can be at risk')
  // C12: the writer's brief leaked into reader copy ("the research provided / above"); say what the sentence means instead
  .replace(/Based on market data in the research,/g, 'Based on Redfin market data,')
  .replace(/According to the research provided:/g, 'Where these communities stand:')
  .replace(/ based on the research provided\./g, '.')
  .replace(/itinerary from the research above,/g, 'itinerary from the places above,');
// round 2b D21: an article with no photo of its own subject (her site gives it a generic house or kitchen) gets the
// typographic card and hero instead of an unrelated house: the library, wine country, a city hybrid, a city newer builds
// and a city weekends posts, and the a city "nearby city" post whose kitchen repeats the a city one. Her images only.
const TYPO = new RegExp(DATA.build.typo);
// B (2026-11-25, F10, F21, F38, F36): the titles T1 rewrote for search (whole in 60 characters, naming the search),
// the small words of a headline in lower case (her titles came in Title Case: "Living In a city As A..."), the five
// descriptions that were cut with "…" rewritten whole, and a standfirst that is not the meta description word for word: the
// description without its sales sentences ("See what's open", "Get guidance today"); a description that is all statement
// or all sales line gives no standfirst (the byline stands alone).
const POST_FIX = DATA.build.postFix;
const postFix = slug => POST_FIX[Object.keys(POST_FIX).find(k => slug.startsWith(k) || slug.includes(k))] || {};
const SMALL_W = /^(?:a|an|and|as|at|but|by|for|in|into|of|on|or|the|to|with|vs)$/i;
const fixTitle = t => t.split(/(:\s+)/).map((part, i) => i % 2 ? part : part.split(' ').map((w, k, all) => k > 0 && SMALL_W.test(w) && !(/^the$/i.test(w) && all[k + 1] === 'Village') ? w.toLowerCase() : w).join(' ')).join('');
const CTA_S = /^(?:See|Learn|Compare|Explore|Discover|Plan|Review|Then|Get|Talk|Start|Read|Find|Here[’']s what)\b/;
const dekOf = d => { const parts = String(d).split(/(?<=[.!?])\s+(?=[A-Z])/).filter(s => !CTA_S.test(s)).map(s => s.replace(/\s*(?:—|;)\s*(?:see|explore|learn|compare)\b[^.]*\./i, '.')); const k = parts.join(' ').trim(); return k && k !== d ? k : ''; };
const POSTS = D.blog.map(b => { const fx = postFix(b.slug); return { ...b, title: fixTitle(fx.title || b.title), body: scrub(b.body), description: scrub(fx.description || b.description), city: POST_CITY(b.slug), typo: TYPO.test(b.slug) || !!b.typo }; });
for (const p of POSTS) { if (p.title.length > 60) throw new Error(`blog/${p.slug}: title is ${p.title.length} characters, over 60 (F10)`); if (p.description.length > 158) throw new Error(`blog/${p.slug}: description is ${p.description.length} characters, over 158 (F38: write it whole, never cut)`); }
// the city photo appears inside one article per city only (round 2b D21: the same lake no longer leads four posts)
const FIG_POST = {}; for (const p of POSTS) if (p.city && !FIG_POST[p.city]) FIG_POST[p.city] = p.slug;
// round 2b D20: Keep reading. Posts sorted by city (then the site's order) form a ring; each post shows its two
// neighbours, so no post links to itself, neighbours share a city where they can, and every card appears exactly twice.
const RING = POSTS.slice().sort((a, b) => (a.city || 'zz').localeCompare(b.city || 'zz') || POSTS.indexOf(a) - POSTS.indexOf(b));
const relOf = b => { const i = RING.indexOf(b), n = RING.length; return [RING[(i + 1) % n], RING[(i - 1 + n) % n]]; };
// round 2b D09: her articles' tables, read from the backup by tables.mjs (tables.json); the flattened text the extract
// left in the body is replaced by a real table (desktop) that phones set as stacked label / value cards
// (tables.mjs runs before the first pages() pass, when tables.json is missing: see "const tiles = pages()")
const TABLES = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'tables.json'), 'utf8'));
// round 1 D07g: the bio opens with "Meet the agent!", which repeats the "Meet the agent" heading above it
const BIO0 = D.bio[0].replace(new RegExp('^Meet ' + escRe(ID.person.first) + '!\\s*'), '');
// round 1 D18: Home's journal shows the latest post and two posts whose own photos fit the story (Hacienda Crossings,
// Ruby Hill); no photo is used twice on the page
const HOME_POSTS = [POSTS.find(p => !p.typo), ...['hacienda-crossings', 'ruby-hill'].map(k => POSTS.find(p => p.slug.includes(k))).filter(Boolean)].concat(POSTS.filter(p => !p.typo)).filter((p, i, a) => p && a.indexOf(p) === i).slice(0, 3);
// a title never breaks just before an em dash ("Restaurants—What's Open?"): a word joiner binds the dash to the word before
const tie = s => esc(s).replace(/(\S)—/g, '$1⁠—');
const agentLd = { '@context': 'https://schema.org', '@type': 'RealEstateAgent', name: T("identity.agentLd.name"), telephone: PHONE_LD, email: EMAIL, areaServed: Object.values(CITY).map(c => ({ '@type': 'City', name: `${c.name}, CA` })) };
// Leaflet maps (city and property pages) use locally stored OpenStreetMap tiles at one fixed zoom per map.
const TILESET = new Set();
const lon2x = (lng, z) => (lng + 180) / 360 * 2 ** z;
const lat2y = (lat, z) => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
const REGION = { c: [37.85, -121.62], z: 9, w: 1400, h: 900 };
const mapAttr = (o, v) => {
  const cx = lon2x(v.c[1], v.z) * 256, cy = lat2y(v.c[0], v.z) * 256;
  const t = { z: v.z, x0: Math.floor((cx - v.w / 2) / 256), x1: Math.floor((cx + v.w / 2) / 256), y0: Math.floor((cy - v.h / 2) / 256), y1: Math.floor((cy + v.h / 2) / 256) };
  for (let x = t.x0; x <= t.x1; x++) for (let y = t.y0; y <= t.y1; y++) TILESET.add(`${t.z}/${x}/${y}`);
  return esc(JSON.stringify({ ...o, center: v.c, zoom: v.z, tiles: t, drag: v.drag !== false }));
};
const listingPoints = (r, ls) => ls.filter(l => l.lat).map(l => ({ lat: l.lat, lng: l.lng, label: l.street, sub: `${l.status}, ${l.price}`, href: `${r}properties/${l.slug}/`, kind: 'home' }));
const short = (s, n = 160) => { s = String(s || ''); return s.length > n ? s.slice(0, s.lastIndexOf(' ', n)) + '…' : s; };
const firstPara = html => (html.match(/<p>([\s\S]*?)<\/p>/) || [])[1]?.replace(/<[^>]+>/g, '') || '';
// T02 (clean-up 2026-11-14): a quoted paragraph ends at the end of a sentence, never inside one. Whole sentences are kept
// while they fit in n characters; the first sentence is always kept whole. A sentence ends at . ! or ? followed by a space
// and a capital letter or an opening quote, so "$647,880" and "3.5" do not end one. NOT an end (the review of 2026-11-14):
// a mark inside a closing quote (the speaker's name follows: a city's lead stood as a bare quotation with nobody
// saying it), an initial ("U.S. Census", "T.J. Maxx") and the usual short forms ("St.", "Dr.", "Ave.").
const SENT_END = /(?<=(?<!\b[A-Z]|\b(?:St|Dr|Mr|Mrs|Ms|Ave|Blvd|Rd|No|vs|Inc|Jr|Sr|Mt|Ft))[.!?])\s+(?=[A-Z“"‘])/;
const wholeSentences = (t, n = 240) => { const parts = String(t || '').split(SENT_END); let out = ''; for (const p of parts) { if (out && (out + ' ' + p).length > n) break; out = out ? out + ' ' + p : p; } return out; };
// T01 (clean-up 2026-11-14): where each of her cities falls on another city's phone still (tiles.mjs: zoom 11, 780 x 620 px,
// the city itself in the middle), in % of the picture; a city outside the frame, or too near its edge for a name, is left out
// C (F83): the map's line says where the city sits: its valley and the towns named on its map
const mapLine = s => { const c = CITY[s], nx = stillMarks(s).filter(m => m.x !== s).map(m => m.name), inV = c.v === T("identity.c.s01") ? T("identity.c.s02") : 'the ' + c.v; return `${c.name} sits in ${inV}${nx.length ? `, next to ${nx.length > 1 ? nx.slice(0, -1).join(', ') + ' and ' + nx[nx.length - 1] : nx[0]}` : ''}.`; };
const stillMarks = s => { const z = 11, w = 780, h = 620, [lat0, lng0] = CITY[s].ll, X0 = Math.round(lon2x(lng0, z) * 256 - w / 2), Y0 = Math.round(lat2y(lat0, z) * 256 - h / 2);
  return Object.entries(CITY).map(([x, o]) => ({ x, name: o.name, px: lon2x(o.ll[1], z) * 256 - X0, py: lat2y(o.ll[0], z) * 256 - Y0 })).filter(m => m.px > 30 && m.px < w - 30 && m.py > 24 && m.py < h - 24).map(m => ({ ...m, left: +(m.px / w * 100).toFixed(2), top: +(m.py / h * 100).toFixed(2) })); };
// eyebrow items never wrap alone (v4.1 brief 9): each item is its own nowrap span; the dot hides when they stack
const isoDate = s => { const m = /^(\w+) (\d{1,2}), (\d{4})$/.exec(String(s).trim()); const i = m ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(m[1]) : -1; return i < 0 ? '' : `${m[3]}-${String(i + 1).padStart(2, '0')}-${m[2].padStart(2, '0')}`; };
const meta = (date, city) => `${isoDate(date) ? `<time datetime="${isoDate(date)}">${esc(date)}</time>` : `<span>${esc(date)}</span>`}${city ? `<span class="dot" aria-hidden="true">·</span><span>${city}</span>` : ''}`;
// a typographic card (round 2b D21): night ground, the contour motif and the article's place in Bodoni, no unrelated photo
const typoArt = b => `<div class="pcard-img typo" aria-hidden="true"><span class="ty-v">${b.city ? CITY[b.city].v : T("identity.typoArt.v")}</span><span class="ty-c">${b.city ? CITY[b.city].name : 'Journal'}</span></div>`;
// a typographic post has no photo of its own: a guide post's card, and the card of any typographic post in a lead place of the journal (data-pos 0), shows the still of the city it names (so the journal runs newest first and every lead card is still a photo, F63)
const cardKey = (b, lead, heroOf = '') => ((b.guide || lead) && b.city && b.city !== heroOf ? ['n/', 'r/'].map(k => k + b.city).find(k => M[k]) || '' : '');
const postCard = (r, b, { sizes = '(max-width: 599px) 104px, (max-width: 1100px) 50vw, 33vw', big = false, lead = false, heroOf = '' } = {}) => `<article class="pcard${big ? ' big' : ''}" data-city="${b.city || 'other'}"><a href="${r}blog/${b.slug}/">${b.typo && !cardKey(b, lead, heroOf) ? typoArt(b) : `<div class="pcard-img">${pic(r, (b.typo && cardKey(b, lead, heroOf)) || `b/${b.slug}`, '', { sizes, max: 1600 })}</div>`}<div class="pcard-body"><p class="eyebrow">${meta(b.date, b.city && CITY[b.city].name)}</p><h3>${tie(b.title)}</h3>${big ? `<p>${esc(short(b.description, 190))}</p>` : ''}<span class="tlink">Read the article ${ARROW}</span></div></a></article>`;
const CIRC_PREV = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M11 3L5 9l6 6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>';
const CIRC_NEXT = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M7 3l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>';
const rail = (items, id, label) => `<div class="rail" data-rail id="${id}"><div class="rail-track" data-track tabindex="0" role="region" aria-label="${label}">${items.join('')}</div><div class="rail-ctrl"><div class="rail-bar" aria-hidden="true"><i data-bar></i></div><button class="circ" type="button" data-prev aria-label="Scroll back">${CIRC_PREV}</button><button class="circ" type="button" data-next aria-label="Scroll forward">${CIRC_NEXT}</button></div></div>`;
// round 2b D07: a city's and a city's city photos used to be the fronts of homes she sold there, which are those
// homes' own heroes; each listing has only one exterior frame, so these two city pages open on a dark relief of the land
// around the city (her valleys' elevation, tiles.mjs) instead of repeating a property hero
const RELIEF_HERO = new Set(reliefCities());
for (const s of RELIEF_HERO) M[`r/${s}`] = { w: 1920, h: 1080, src: { 1280: `assets/site-media/city-stills/${s}-hero-1280.jpg`, 1920: `assets/site-media/city-stills/${s}-hero.jpg` } };
// C01 (TPL-004): the relief heroes get their WebP copies too, so their closing band is a <picture> like every other city's
slim(M);
// every media file a maker needed and found missing stops the build here, before any page is written
needMedia();
const cityHeroKey = s => RELIEF_HERO.has(s) ? `r/${s}` : heroKey(s);
const cityHeroAlt = s => RELIEF_HERO.has(s) ? `Relief of the land around ${CITY[s].name}, drawn from elevation data, with the city marked` : heroAlt(s);
// VE-W1 2026-11-28: a city no longer borrows the a city article card (its title then stood on 3 city pages: a city, a city,
// a city); the a city text links the article in its own words
const CITY_NOTE = Object.fromEntries(Object.entries(DATA.build.cityNote).map(([k, [a, b]]) => [k, [a, new RegExp(b)]]));
const homesIn = s => L.filter(l => l.city === CITY[s].name).length;
// C19, C43: ONE list of every journal post, newest first: her articles and the rewritten posts at old addresses (seo-pages/posts/).
// The hub cards, every count and the feed read it, so the claims, the cards and the sitemap agree.
const GUIDE_POSTS = (fs.existsSync(path.join(PACK_DIR, 'seo-pages', 'posts')) ? fs.readdirSync(path.join(PACK_DIR, 'seo-pages', 'posts')).filter(x => x.endsWith('.md')).sort() : []).flatMap(n => {
  const f = seoFile(`posts/${n}`), url = (f.fm.url || '').replace(/^\/+|\/+$/g, '');
  if (!/^blog\/[a-z0-9-]+$/.test(url)) return [];
  const m = /(20\d\d)-(\d\d)-(\d\d)/.exec(f.fm.updated || '') || /(20\d\d)-(\d\d)-(\d\d)/.exec(f.fm.status || '');
  if (!m) return [];
  const mon = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m[2] - 1];
  return [{ slug: url.slice(5), title: f.h1 || f.fm.h1 || f.fm.title, date: `${mon} ${+m[3]}, ${m[1]}`, description: f.fm.meta, city: f.fm.city && CITY[f.fm.city] ? f.fm.city : '', typo: true, guide: true }];
});
const ALLP = POSTS.concat(GUIDE_POSTS).map((p, i) => ({ p, i, iso: isoDate(p.date) })).sort((a, b) => (a.iso < b.iso ? 1 : a.iso > b.iso ? -1 : a.i - b.i)).map(x => x.p);
const postsIn = s => ALLP.filter(p => p.city === s).length;
// ONE market post a month on all eleven cities (seo-pages/market/, written by market-post.mjs). Each is drawn from
// its own month's snapshot in data/market-months/, so an old post never moves with a newer market.json.
const MARKET = (MOD('marketData') && fs.existsSync(path.join(PACK_DIR, 'seo-pages', 'market')) ? fs.readdirSync(path.join(PACK_DIR, 'seo-pages', 'market')).filter(x => x.endsWith('.md')).sort() : []).map(x => {
  const n = `market/${x}`, ym = (/^data:\s*(\d{4}-\d\d)\s*$/m.exec(fs.readFileSync(path.join(PACK_DIR, 'seo-pages', n), 'utf8')) || [])[1], sp = path.join(PACK_DIR, 'data', 'market-months', `${ym}.json`);
  if (!ym || !fs.existsSync(sp)) throw new Error(`seo-pages/${n}: no data month, or no snapshot data/market-months/${ym}.json`);
  const snap = JSON.parse(fs.readFileSync(sp, 'utf8').replace(/^\uFEFF/, ''));
  return { n, ym, snap, f: withMarket(snap, () => seoFile(n)) };
}).sort((a, b) => (a.ym < b.ym ? 1 : -1));
const MARKET_NEW = MARKET[0] ? MARKET[0].f : null;   // the newest month
// (defined here, before the home page is built: it says 'All N articles')
const POSTS_DIR_HUB = path.join(PACK_DIR, 'seo-pages', 'posts');
// the count the journal says (hub description, hero label, the home page's link) is the number of posts the hub lists:
// its cards plus the blog pages its Guides chips link to (seo-core.mjs hubUrls), so the market post is counted too
const HUB_COUNT = hubUrls(ALLP, (fs.existsSync(POSTS_DIR_HUB) ? fs.readdirSync(POSTS_DIR_HUB).filter(x => x.endsWith('.md')).sort().map(n => seoFile(`posts/${n}`).fm.url) : []).concat(MARKET_NEW ? [MARKET_NEW.fm.url] : [])).length;
const marketHref = r => (MARKET_NEW ? `${r}${MARKET_NEW.fm.url.replace(/^\/+|\/+$/g, '')}/` : '');

// ---- v5 (owner 2026-10-18): the mortgage calculator is one component, a full working section on Home and on Buy (no
// route of its own). Results update as you type (app.js calc); phones: price, down payment, rate and term up front, the
// tax, insurance and HOA lines folded under "Tax, insurance and HOA" (open from 600 px), the monthly figure in a sticky
// strip above the tab bar until the full result is on screen. Example rates only; nothing is sent.
// default figures printed in the markup (same formula as app.js calc(), same defaults as the inputs below), so raw HTML never reads "$0"
const CALC0 = (() => {
  const price = 1000000, down = 20, rate = 6.5 / 1200, n = 30 * 12, tax = 1.2, ins = 1800, hoa = 0;
  const loan = price * (1 - down / 100), pi = loan * rate / (1 - Math.pow(1 + rate, -n)), t = price * tax / 1200, i = ins / 12;
  const f = v => '$' + Math.round(v).toLocaleString('en-US');
  return { total: f(pi + t + i + hoa), pi: f(pi), tax: f(t), ins: f(i), hoa: hoa ? f(hoa) : 'None', loan: f(loan), downAmt: f(price - loan), interest: f(Math.max(0, pi * n - loan)) };
})();
// C: h1 (F47) makes the calculator the page's head (crumbs, eyebrow, H1, one lede); act (F13) puts the next step in the
// result panel; a mortgage-insurance row (F51); a share link for the estimate (F52); a hint when the rate is over 20% (F50)
const calcBlock = (r, o) => (MOD('calculator') ? calcBlockOn(r, o) : '');
const calcBlockOn = (r, { id = 'calc', eb = 'Mortgage calculator', h = 'What would it cost a month?', p = 'Estimate a monthly payment: principal and interest, property tax, insurance and HOA dues. The numbers update as you type.', cls = 'band-stone', foot = '', h1 = false, crumbsHtml = '', act = '' } = {}) => `<section class="sec calc-sec ${cls}${h1 ? ' calc-top' : ''}" id="${id}" aria-labelledby="${h1 ? 'h1' : id + '-h'}">
  <div class="wrap">
    <div class="sec-head"><div>${crumbsHtml}<p class="eyebrow">${eb}</p>${h1 ? `<h1 id="h1" class="calc-h1" data-r="hero">${h}</h1>` : `<h2 id="${id}-h" data-r="lines">${h}</h2>`}</div><p>${p}</p></div>
    <div class="calc" data-calc>
      <form class="form calc-in" aria-label="Loan details">
        <div class="field"><label for="c-price">Home price</label><span class="affix" data-pre="$"><input id="c-price" name="price" inputmode="numeric" value="1,000,000" data-money></span></div>
        <div class="grid2 g2-keep"><div class="field"><label for="c-down">Down payment</label><span class="affix" data-post="%"><input id="c-down" name="down" inputmode="decimal" value="20"></span></div><div class="field"><label for="c-rate">Interest rate <span class="opt">(example)</span></label><span class="affix" data-post="%"><input id="c-rate" name="rate" inputmode="decimal" value="6.5" aria-describedby="c-rate-hint"></span></div></div>
        <p class="calc-hint" id="c-rate-hint" data-rate-hint hidden>Rates above 20% are not used: the estimate uses 20%.</p>
        <div class="field"><label for="c-term">Loan term</label><select id="c-term" name="term"><option value="30">30-year fixed</option><option value="25">25-year fixed</option><option value="20">20-year fixed</option><option value="15">15-year fixed</option><option value="10">10-year fixed</option></select></div>
        <details class="calc-more" open data-wide-open><summary>Tax, insurance and HOA</summary>
          <div class="calc-more-in"><div class="field"><label for="c-tax">Property tax a year <span class="opt">(example)</span></label><span class="affix" data-post="%"><input id="c-tax" name="tax" inputmode="decimal" value="1.2"></span></div><div class="field"><label for="c-ins">Insurance a year <span class="opt">(example)</span></label><span class="affix" data-pre="$"><input id="c-ins" name="ins" inputmode="numeric" value="1,800" data-money></span></div><div class="field"><label for="c-hoa">HOA dues a month</label><span class="affix" data-pre="$"><input id="c-hoa" name="hoa" inputmode="numeric" value="0" data-money></span></div></div>
        </details>
        <div class="calc-foot"><p class="calc-note">Rates, tax and insurance shown are examples, not a quote. Your lender and county set the real figures.</p><button class="linkbtn" type="button" data-calc-share>Copy link to this estimate</button><button class="linkbtn" type="reset" data-calc-reset>Reset</button></div>
      </form>
      <p class="calc-strip" aria-hidden="true"><span>Estimated monthly payment</span><b data-out="total">${CALC0.total}</b></p>
      <div class="calc-out" aria-live="polite">
        <p class="eyebrow on-dark">Estimated monthly payment</p>
        <p class="calc-total" data-out="total">${CALC0.total}</p>
        <div class="donut" data-donut aria-hidden="true"></div>
        <dl class="calc-rows">
          <div><dt><i class="sw s1"></i>Principal and interest</dt><dd data-out="pi">${CALC0.pi}</dd></div>
          <div><dt><i class="sw s2"></i>Property tax</dt><dd data-out="tax">${CALC0.tax}</dd></div>
          <div><dt><i class="sw s3"></i>Homeowner’s insurance</dt><dd data-out="ins">${CALC0.ins}</dd></div>
          <div><dt><i class="sw s4"></i>HOA dues</dt><dd data-out="hoa">${CALC0.hoa}</dd></div>
          <div data-pmi hidden><dt><i class="sw s5"></i>Mortgage insurance <span class="opt">(example)</span></dt><dd data-out="pmi">$0</dd></div>
        </dl>
        <dl class="calc-sum"><div><dt>Loan amount</dt><dd data-out="loan">${CALC0.loan}</dd></div><div><dt>Down payment</dt><dd data-out="downAmt">${CALC0.downAmt}</dd></div><div><dt>Total interest over the loan</dt><dd data-out="interest">${CALC0.interest}</dd></div></dl>${act}
      </div>
    </div>${foot}
  </div>
</section>`;

// ---- round 1 D13: one flagship property band on Home, the highest-priced active listing in data.json (today
// listings[] "250 San Antonio Ct", price "$1,498,000"; a price tie goes to "For Sale" before "Coming Soon").
// No estimate and no cash offer beside it; one outline link; the page keeps its one closing band.
const FEAT = active.slice().sort((a, b) => money(b.price) - money(a.price) || (a.status === 'Coming Soon') - (b.status === 'Coming Soon'))[0];
const featured = r => {
  const l = FEAT; if (!l) return '';
  const facts = [`${l.beds} bd`, `${l.baths} ba`, (l.living || '').replace(' Sq.Ft.', ' sq ft'), l.yearBuilt && `Built ${l.yearBuilt}`].filter(Boolean);
  return `<section class="feat" aria-labelledby="feat-h">
  <div class="feat-media">${frame(r, leadKey(l), `Front of ${l.street}, ${l.city}`, { sizes: '100vw', max: 2400, par: '0.08' })}</div>
  <div class="feat-in"><div class="wrap">
    <p class="eyebrow on-dark"><span>Featured home</span><span class="dot" aria-hidden="true">·</span><span>${esc(l.status)}</span><span class="dot" aria-hidden="true">·</span><span>${esc(l.city)}, CA</span></p>
    <p class="feat-price" data-r="up">${esc(l.price)}</p>
    <h2 id="feat-h" class="feat-h">${esc(l.street)}</h2>
    <p class="feat-facts">${facts.map(esc).join('<span aria-hidden="true"> · </span>')}</p>
    <a class="btn btn-ghost-light" href="${r}properties/${l.slug}/">View property ${ARROW}</a>
  </div></div>
</section>`;
};

// ---- round 1 D06: phones get no Leaflet map (no grey tiles, attribution flags or clipped pins). Properties: her cities
// as chips with a listing count, grouped by valley, each opening its guide. A property: a static address card.
const cityChips = r => {
  const by = {}; L.forEach(l => { by[l.city] = (by[l.city] || 0) + 1; });
  const groups = shownValleys().map(({ name: v }, i) => { const cs = Object.entries(CITY).filter(([, c]) => c.v === v && by[c.name]); return cs.length ? `<div class="pchips-g"><p class="eyebrow"><span class="eb-n">0${i + 1}</span>${v}</p><ul class="chips">${cs.map(([s, c]) => `<li><a href="${r}neighborhoods/${s}/">${c.name}<b>${by[c.name]}</b></a></li>`).join('')}</ul></div>` : ''; }).join('');
  const other = Object.keys(by).filter(n => !Object.values(CITY).some(c => c.name === n)).sort();
  return `<div class="map-alt pchips">${groups}${other.length ? `<p class="pchips-more">Also in ${other.map(n => `${esc(n)} (${by[n]})`).join(', ')}.</p>` : ''}</div>`;
};
const citySlug = name => Object.keys(CITY).find(s => CITY[s].name === name);
const addrCard = (r, l) => { const s = citySlug(l.city); return `<div class="map-alt addr-card"><p class="eyebrow">Address</p><p class="addr-1">${esc(l.street)}</p><p class="addr-2">${esc(l.city)}, CA ${esc(l.zip)}</p>${s ? `<a class="tlink" href="${r}neighborhoods/${s}/">The ${esc(l.city)} guide ${ARROW}</a>` : ''}</div>`; };

// ---- the three-valleys relief map (DESIGN 5): 3D where the device can draw it, a designed still otherwise ----
const ANCHOR = DATA.build.anchor;   // v5.2: a city, a city and a city left of their lights, the rest right, no leader (measured in the 3D at 1024 px: below, above or with a leader they met a city's, a city's and a city's names)
const PRI = [T("identity.PRI.s01"), T("identity.PRI.s02"), T("identity.PRI.s03"), T("identity.PRI.s04"), T("identity.PRI.s05"), T("identity.PRI.s06"), T("identity.PRI.s07"), T("identity.PRI.s08"), T("identity.PRI.s09"), T("identity.PRI.s10"), T("identity.PRI.s11")];
// a city not in PRI takes the next places after it, in list order (never -1, never shared)
const priOf = s => { const i = PRI.indexOf(s); return i >= 0 ? i : PRI.length + Object.keys(CITY).filter(x => !PRI.includes(x)).indexOf(s); };
const valleys = (r, o) => (MOD('terrainMap') ? valleysOn(r, o) : '');
const valleysOn = (r, { hub = false } = {}) => {
  // labels near the right edge of the still sit on the left of their light (flip), so none is cut by the screen edge
  // round 1 D10: each label has its own side (a city left, a city right with a short leader, a city below, a city
  // above, a city right); a collision pass (app.js for the still, map.js for the 3D) hides the lower-priority label of
  // any overlapping pair and shows it again on hover or focus. data-pri: lower number wins.
  // data-ch = the chapter of the city's valley (the li.v-ch with the same data-ch); app.js and map.js light and frame by it. The v-N class is the
  // valley's STYLE key (places.mjs), which is not the chapter's number since the a valley was inserted before the a valley.
  const pin = (s, c) => { const p = PINS?.pins?.[s]; const a = ANCHOR[s] || 'r'; return `<a class="v-pin v-${valleyStyle(c.v)} a-${a}" href="${r}neighborhoods/${s}/" data-city="${s}" data-a="${a}" data-pri="${priOf(s)}" data-ch="${chapterViews().findIndex(x => x.name === c.v)}" data-ll="${c.ll.join(',')}"${p ? ` data-u="${p.wide[0]}" data-v="${p.wide[1]}"` : ''}><i aria-hidden="true" data-deco></i><span>${c.name}</span></a>`; };
  const homes = L.filter(l => l.lat).map(l => `${l.lat.toFixed(4)},${l.lng.toFixed(4)}`).join(';');
  // the summits, rivers and the Delta named on the still too (stills.mjs keeps where each sits; app.js places them)
  const snames = (PINS?.names?.wide || []).map(([n, k, u, v]) => `<span class="v-name v-name-${k} v-sname" data-u="${u}" data-v="${v}">${n}</span>`).join('');
  // inset (HEAD 2026-12-11 11:17): on a phone's overview the a valley cities stand too close for their names, so the panel shows that
  // valley again, magnified, in a band at its foot (style.css .v-inset; app.js places the picture and the valley's pins in it). The band links to the valley's chapter
  // (the id stands on the chapter's first line: the li keeps its exact form for map-pins and map-chapters; app.js scrolls every #link).
  // a second band of the same make for the a valley (style.css shows it under 390 px only, where its names had no place on the square map)
  // a valley has a band at each width step where the build-time pack (mapPack) has a city of it off the square map; the bands stand in her
  // order of valleys. b<step>-<n>: the band is shown at that step, n bands from the panel's foot; nb<step>-<n> on the section: n bands at that step (style.css)
  const PK = PINS ? mapPack() : null, STEPS = PK ? Object.keys(PK) : [];
  const INSETS = !PK ? [] : chapterViews().map((x, ch) => ({ name: x.name, id: x.name.toLowerCase().replace(/\s+/g, '-'), ch })).filter((b) => STEPS.some((w) => PK[w].bands.some((x) => x.v === b.name)));
  const bandAt = (b) => STEPS.map((w) => { const i = PK[w].bands.findIndex((x) => x.v === b.name); return i < 0 ? '' : ` b${w}-${PK[w].bands.length - 1 - i}`; }).join('');
  const inset = INSETS.map((b, n) => `<a class="v-inset${bandAt(b)}" href="#${b.id}" data-ch="${b.ch}">${n ? '' : `<img src="${r}assets/v4/map-still-wide-1600.jpg" width="${PINS.wide.w}" height="${PINS.wide.h}" alt="" loading="lazy" draggable="false">`}<span class="v-inset-cap">${b.name}</span></a>`).join('');
  // the pack result for app.js: step~names on the map/band/band, a band = chapter,scale,dx,dy:names, a name = city=side,dx,dy,strip shift[,1 with a line]
  const ent = (o) => Object.entries(o).map(([c, p]) => `${c}=${p.a},${p.nx},${p.ny},${p.hv}${p.sg ? ',1' : ''}`).join(';');
  const packAttr = STEPS.map((w) => `${w}~${ent(PK[w].map)}` + PK[w].bands.map((b) => `/${chapterViews().findIndex(x => x.name === b.v)},${b.pose.s},${b.pose.dx},${b.pose.dy}:${ent(b.at)}`).join('')).join('|');
  const nbCls = STEPS.map((w) => ` nb${w}-${PK[w].bands.length}`).join('');
  const ch = shownValleys().map(({ name: v, nearbyHomes }, i) => { const cs = Object.entries(CITY).filter(([, c]) => c.v === v); const h = cs.reduce((a, [s]) => a + homesIn(s), 0) + (nearbyHomes ? L.filter(l => !Object.values(CITY).some(c => c.name === l.city) && VALLEY_OF(l.city) === v).length : 0); const p = cs.reduce((a, [s]) => a + postsIn(s), 0);
    return `<li class="v-ch" data-ch="${i}"><p class="eyebrow on-dark"${INSETS.some((b) => b.ch === i) ? ` id="${INSETS.find((b) => b.ch === i).id}"` : ''}><span class="eb-n">0${i + 1}</span>${v}</p><h3>${cs.map(([s, c], j) => { const a = `<a href="${r}neighborhoods/${s}/">${c.name}</a>`; return j < cs.length - 1 ? `<span class="nw">${a}<span aria-hidden="true">&nbsp;·</span></span> ` : a; }).join('')}</h3><p class="v-facts">${h ? `${T("identity.a.s01", h)}` : ''}${h && p ? ' <span aria-hidden="true">·</span> ' : ''}${p ? `${p} local article${p > 1 ? 's' : ''}` : ''}</p></li>`; }).join('');
  const Hn = hub ? 'h1' : 'h2';
  // v5.2 (BRIEF-v5.2): one sticky stage; the words in their own column, the map in its own panel (never under the words);
  // the still and the 3D share one framing rule (src/fit.js); phones: one still framed on all eleven cities, then the chips
  return `<section class="valleys${hub ? ' is-hub' : ''}${inset ? ' has-inset' + nbCls : ''}" id="valleys" data-valleys data-views="${esc(JSON.stringify(chapterViews()))}" data-homes="${homes}" aria-labelledby="valleys-h">
  <div class="v-stage">
    <div class="v-copy">
      <div class="v-intro">${hub ? crumbs(r, [['Home', ''], ['Neighborhoods']], 'on-dark') : ''}<p class="eyebrow on-dark"><span>${Cap(numWord(nValleys()))} valleys</span><span class="dot" aria-hidden="true">·</span><span>${numWord(nCities())} communities</span></p><${Hn} id="valleys-h" class="v-h">${hub ? `Neighborhoods <span class="h1-sub">${regionSay()}</span>` : T("identity.Hn.tpl")}</${Hn}>${(t => `<p class="v-lede${lc(t)}">${t}</p>`)(hub ? `${T("identity.Hn.s01", Cap(valleySay()), L.length ? ', her homes there' : '')}` : `${T("identity.Hn.s02", valleySay())}`)}<p class="v-hint" aria-hidden="true"><span></span>Scroll to fly the valleys</p></div>
      ${hub ? `<h2 class="sr-only">The ${numWord(nValleys())} valleys</h2>` : ''}<ol class="v-chapters">${ch}</ol>
    </div>
    <div class="v-panel">
      <div class="v-frame"${PINS ? ` data-w="${PINS.wide.w}" data-h="${PINS.wide.h}"` : ''}>${PINS ? `${T("identity.Hn.s03", r, r, r, PINS.wide.w, PINS.wide.w, PINS.wide.h, numWord(nCities()), hub ? ' fetchpriority="high"' : ' loading="lazy"')}` : ''}</div>
      <canvas class="v-gl" aria-hidden="true"></canvas>
      <div class="v-pins"${PK ? ` data-pack="${packAttr}"` : ''}>${Object.entries(CITY).map(([s, c]) => pin(s, c)).join('')}${snames}</div>${inset}
    </div>
    ${mapCredit()}
  </div>
</section>`;
};

// =====================================================================
// HOME
// =====================================================================
const heroFilm = r => `<section class="hero" aria-labelledby="h1" data-hero data-pin>
  <div class="hero-media">
    <picture class="hero-poster"><source media="(max-width: 599px) and (orientation: portrait)" type="image/webp" srcset="${r}assets/site-media/phone/hero/hero-tall.webp"><source media="(max-aspect-ratio: 4/5)" type="image/webp" srcset="${r}assets/site-media/hero/hero-tall.webp"><source media="(max-aspect-ratio: 4/5)" srcset="${r}assets/site-media/hero/hero-tall.jpg"><source type="image/webp" srcset="${r}assets/site-media/hero/hero-wide.webp"><img src="${r}assets/site-media/hero/hero-wide.jpg" width="1920" height="1080" alt="" fetchpriority="high" data-h></picture>
${MOD('film') ? `    <video class="hero-video" muted loop playsinline preload="none" data-wide="${r}assets/site-media/hero/hero-wide" data-mid="${r}assets/site-media/hero/hero-wide-720" data-tall="${r}assets/site-media/hero/hero-tall" data-phone="${r}assets/site-media/hero/hero-phone" aria-hidden="true"></video>` : ''}
  </div>
  <div class="hero-shade" aria-hidden="true"></div>
  <div class="hero-fade"><div class="hero-in">
    <p class="eyebrow on-dark hero-eb"><span class="eb-rule" aria-hidden="true"></span>${T("home.heroFilm.s01")}</p>
    <h1 id="h1" class="hero-name"><span class="hn">${T("home.heroFilm.s02")}</span> <span class="hn">${T("home.heroFilm.s03")}</span> <span class="h1-sub">${T("home.heroFilm.s04")}</span></h1>
    <p class="hero-line">Strategic guidance <em>from</em>${T("home.heroFilm.s05")}<em>to</em>${T("home.heroFilm.s06")}</p>
    <div class="hero-cta"><a class="btn btn-paper" href="${ROUTES.buy}">Buy ${ARROW}</a><a class="btn btn-ghost-light" href="${ROUTES.sell}">Sell ${ARROW}</a></div>
  </div></div>
  <div class="hero-foot">
${MOD('film') ? `    <p class="hero-film">Filmed over her valleys <span aria-hidden="true">·</span>${T("home.heroFilm.s07")}</p>` : ''}
    <a class="hero-scroll" href="#purpose"><span>Scroll</span><b aria-hidden="true"><i></i></b></a>
${MOD('film') ? `    <button class="hero-pause" type="button" data-pause aria-pressed="false"><span class="hp-ico" aria-hidden="true"><i></i><i></i></span><span class="hp-t">Pause film</span></button>` : ''}
  </div>
</section>`;

page({
  file: 'index.html', over: true, leaflet: false, map3d: MOD('terrainMap'), bodyClass: 'home',
  title: T("home.heroFilm.title"),   // A (FIXES.md line 11, decision 4)
  desc: T("home.heroFilm.desc"),
  ld: [agentLd],
  main: r => `
${heroFilm(r)}

<section class="purpose" id="purpose" aria-labelledby="purpose-h">
  <div class="wrap">
    <p class="eyebrow center">${T("home.heroFilm.s12")}</p>
    <h2 id="purpose-h" class="statement" data-r="lines">Buying, selling, and planning <em>with</em> purpose</h2>
    <p class="purpose-lede${lc(D.intro)}" data-r="up">${esc(D.intro)}</p>
    <div class="paths">
      <div class="path path-a">${M['m/office'] ? frame(r, 'm/office', 'A bright home office with a marble-and-wood desk and tall windows', { sizes: '(max-width: 900px) 100vw, 46vw', max: 1600, par: '0.08', attrs: 'fetchpriority="low"' }) : ''}<a class="path-cover" href="${L.length ? 'properties/' : ROUTES.buy}" tabindex="-1" aria-hidden="true" aria-label="Find the right home"></a><span class="path-body"><span class="eyebrow"><span class="eb-n">01</span>Buy</span><span class="path-t">Find the right home</span><span class="path-d">The ten steps from research to keys, ${MOD('calculator') ? 'a payment calculator, ' : ''}and guides to every community.</span><span class="path-links">${L.length ? `<a class="tlink" href="properties/">Browse her homes ${ARROW}</a><a class="tlink tl-2" href="${ROUTES.buy}">The buyer’s guide ${ARROW}</a>` : `<a class="tlink" href="${ROUTES.buy}">The buyer’s guide ${ARROW}</a><a class="tlink tl-2" href="neighborhoods/">Neighborhood guides ${ARROW}</a>`}</span></span></div>
      <a class="path path-b" href="${ROUTES.value}">${M['m/aerialPool'] ? frame(r, 'm/aerialPool', 'Aerial view of a tile-roofed home with a pool among green hills', { sizes: '(max-width: 900px) 100vw, 40vw', max: 1600, attrs: 'fetchpriority="low"' }) : ''}<span class="path-body"><span class="eyebrow"><span class="eb-n">02</span>Sell</span><span class="path-t">Know what it’s worth</span><span class="path-d">Start with a market analysis of your home, then follow the eight-step seller’s plan.</span><span class="tlink">Value my home ${ARROW}</span></span></a>
      <a class="path path-c" href="contact-us/">${frame(r, 'm/portraitBrick', T("home.heroFilm.s08"), { sizes: '(max-width: 900px) 100vw, 40vw', max: 1200, attrs: 'fetchpriority="low"' })}<span class="path-body"><span class="eyebrow"><span class="eb-n">03</span>Plan</span><span class="path-t">Talk it through</span><span class="path-d">Call or send a note. ${HOURS}.</span><span class="tlink">${T("home.heroFilm.s13", ARROW)}</span></span></a>
    </div>
  </div>
</section>

${D.stats.length ? `<section class="band-night proof" aria-labelledby="team-h" data-pin>
  <div class="wrap">
    <div class="proof-head"><p class="eyebrow on-dark">The team</p><h2 id="team-h" data-r="lines">A team built on strategy, trust and results</h2></div>
    ${statsBand()}
  </div>
</section>` : '<!-- go-live 3b: no figure cleared for the site, so the figures band is left out -->'}

<section class="meet" aria-labelledby="meet-h" data-sheet>
  <div class="wrap meet-grid">
    <div class="meet-img">${frame(r, 'm/agentBg', T("home.heroFilm.s09"), { sizes: '(max-width: 900px) 100vw, 60vw', max: 1600, par: '0.1', attrs: 'fetchpriority="low"' })}</div>
    <div class="meet-copy">
      <p class="eyebrow">Founder &amp; CEO</p>
      <h2 id="meet-h" class="meet-h" data-r="lines">${T("home.heroFilm.s14")}</h2>
      ${T("home.heroFilm.s15")}<p class="meet-lede" data-r="up">${esc(BIO0)}</p>
      <p data-r="up">${esc(D.bio[1])}</p></div>
      <div class="actions" data-r="up"><a class="btn btn-ink" href="${ROUTES.about}">${T("home.heroFilm.s16", ARROW)}</a><a class="tlink" href="${TEL}">Call ${PHONE}</a></div>
    </div>
  </div>
</section>

${featured(r)}

${L.length ? `<section class="homes" aria-labelledby="homes-h">
  <div class="wrap homes-head"><div><p class="eyebrow">Portfolio</p><h2 id="homes-h" data-r="lines">Homes marketed with strategy</h2></div><p class="homes-p" data-r="up">${T("home.heroFilm.s11")}<a class="tlink" href="properties/">All ${L.length} properties ${ARROW}</a></p></div>
  ${rail(L.filter(l => l !== FEAT).slice(0, 12).map(l => listingCard(r, l, { sizes: '(max-width: 700px) 82vw, 30vw', attrs: false })), 'homes', T("home.heroFilm.s10"))}
</section>` : ''}

${valleys(r)}

${HOME_QUOTES.length ? `<section class="band-night words" aria-labelledby="tq-h" data-pin>
  <div class="wrap words-in">
    <div class="words-side"><p class="eyebrow on-dark">In their words</p><h2 id="tq-h" data-r="lines">What clients and agents say</h2><a class="tlink on-dark" href="${ROUTES.reviews}">All testimonials ${ARROW}</a></div>
    ${quoteSlider(r, HOME_QUOTES)}
  </div>
</section>` : '<!-- clean-up 2026-11-14: no review cleared for the site, so the reviews band is left out -->'}

<section class="value${M['m/valueBand'] ? '' : ' no-pic'}" aria-labelledby="vb-h" data-pin>
  ${M['m/valueBand'] ? `<div class="value-media" data-par="0.16">${pic(r, 'm/valueBand', 'A large tile-roofed home on landscaped grounds with green hills behind')}</div>` : ''}
  <div class="wrap"><div class="value-card" data-r="up"><p class="eyebrow">Home valuation</p><h2 id="vb-h">Understand your home’s true value</h2><ul class="value-points"><li>Comparative market analysis</li><li>Recent nearby sales</li><li>A clear price strategy</li></ul><p>${T("home.heroFilm.s17")}</p><a class="btn btn-ink" href="${ROUTES.value}">Get my home valuation ${ARROW}</a></div></div>
</section>

${D.awards.length ? `<section class="accolades" aria-labelledby="awards-h">
  <div class="wrap"><p class="eyebrow center">Accolades &amp; credentials</p><h2 id="awards-h" class="vh">Accolades and credentials</h2></div>${awardsStrip(r)}
</section>` : '<!-- go-live 3b: no credential cleared for the site, so the credentials strip is left out -->'}

<section class="journal" aria-labelledby="blog-h" data-sheet>
  <div class="wrap">
${HOME_POSTS.length ? `    <div class="journal-head"><div><p class="eyebrow">Journal</p><h2 id="blog-h" data-r="lines">Smart moves start with smart information</h2></div><a class="tlink" href="blog/">All ${HUB_COUNT} articles ${ARROW}</a></div>
    <div class="jgrid">${postCard(r, HOME_POSTS[0], { sizes: '(max-width: 900px) 100vw, 58vw', big: true })}<div class="jside">${HOME_POSTS.slice(1, 3).map(b => postCard(r, b, { sizes: '(max-width: 900px) 100vw, 40vw' })).join('')}</div></div>` : `    <div class="journal-head"><div><p class="eyebrow">Journal</p><h2 id="blog-h" data-r="lines">Smart moves start with smart information</h2></div></div>
    ${noneBar({ eb: 'No articles yet', p: NO_POSTS, href: 'contact-us/', act: T("home.heroFilm.act") })}`}
  </div>
</section>

<section class="cta-band film" aria-labelledby="cta-h">
  <div class="cta-media"><picture class="pic"><source type="image/webp" srcset="${r}assets/site-media/hero/hero-band.webp"><img src="${r}assets/site-media/hero/hero-band.jpg" width="1280" height="540" alt="" loading="lazy"></picture>${MOD('film') ? `<video class="bgvid" muted loop playsinline preload="none" data-src="${r}assets/site-media/hero/hero-band" aria-hidden="true"></video>` : ''}</div>
  <div class="cta-in"><p class="eyebrow on-dark">Next step</p><h2 id="cta-h" data-r="lines">Let’s build your next chapter together</h2><p class="cta-p" data-r="up">${T("home.heroFilm.s18")}</p><div class="actions center" data-r="up"><a class="btn btn-paper" href="contact-us/">${T("home.heroFilm.s19", ARROW)}</a></div></div>
</section>

${/* M338 (owner 2026-11-28): the mortgage calculator is the home page's last section, after the Next step band and before the footer; Buy and the calculator page keep theirs */ ''}${calcBlock(r, { foot: `<p class="calc-link"><a class="tlink" href="${ROUTES.buy}">The buyer’s guide ${ARROW}</a></p>` })}
`,
});

// =====================================================================
// PROPERTIES (listings with filters)
// =====================================================================
const cities = [...new Set(L.map(l => l.city))].sort();
// properties hero (round 2 D09): a frame of her own drone film (frames.mjs 'props'), never a listing photo
const sold = L.filter(l => l.status === 'Sold');
// go-live 3b: no listing at all -> the page says so and offers the next step (no filters, no map, noindex, not in the
// sitemap); only sales -> the lede says nothing is for sale right now and the empty group is left out
// A (decision 2, 2026-11-25): with no listing shown (launch.json show.listings off) the properties page is not built;
// its old addresses go to /buy/ or the city's guide (the _redirects section below)
const propsLede = !L.length ? 'No homes are listed on this site right now.' : !active.length ? `No home is for sale on this site right now; ${sold.length} recent sales.` : !sold.length ? `${active.length} homes for sale or coming soon.` : `${active.length} homes for sale or coming soon, and ${sold.length} recent sales.`;
if (L.length) page({
  file: 'properties/index.html', sec: 'properties/', over: true, noindex: !L.length,
  title: L.length ? T("properties.propsLede.s01") : T("properties.propsLede.str"),
  desc: L.length ? `${T("properties.propsLede.s02")}` : T("properties.propsLede.tpl"),
  ld: [crumbLd([['Home'], ['Properties']])],
  main: r => `
${photoHero(r, { key: 'film/props', alt: T("properties.propsLede.alt"), pos: '50% 60%', short: !L.length, crumbsHtml: crumbs(r, [['Home', ''], ['Properties']], 'on-dark'), eb: L.length ? 'Portfolio' : 'Buy', h1: 'Properties', lede: propsLede })}
${!L.length ? `<section class="sec-tight props">
  <div class="wrap">${noneBar({ eb: 'No homes listed right now', p: noHomes('You can also ask her what similar homes near you have sold for.'), href: '../contact-us/', act: T("properties.propsLede.act") })}</div>
</section>` : `<section class="sec-tight props">
  <div class="wrap">
    <div class="soon-bar" data-r="up"><div><p class="eyebrow">Looking for something specific?</p><p>${T("properties.propsLede.s03")}</p></div><a class="btn btn-ink" href="../contact-us/">${T("properties.propsLede.s04", ARROW)}</a></div>
    <details class="fdrawer" open data-fdrawer><summary class="fd-sum"><span>Filter and sort</span><svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.3"/></svg></summary>
    <form class="filters" data-filters aria-label="Filter properties">
      <div class="field"><label for="f-status">Status</label><select id="f-status" name="status"><option value="">All</option><option value="sale">For sale</option><option value="soon">Coming soon</option><option value="sold">Sold</option></select></div>
      <div class="field"><label for="f-city">City</label><select id="f-city" name="city"><option value="">All cities</option>${cities.map(c => `<option>${esc(c)}</option>`).join('')}</select></div>
      <div class="field"><label for="f-price">Price</label><select id="f-price" name="price"><option value="">Any price</option><option value="0-700000">Under $700K</option><option value="700000-1000000">$700K to $1M</option><option value="1000000-99999999">Over $1M</option></select></div>
      <div class="field"><label for="f-beds">Beds</label><select id="f-beds" name="beds"><option value="">Any</option><option value="2">2+</option><option value="3">3+</option><option value="4">4+</option><option value="5">5+</option></select></div>
      <div class="field"><label for="f-sort">Sort</label><select id="f-sort" name="sort"><option value="">Newest first</option><option value="price-desc">Price, high to low</option><option value="price-asc">Price, low to high</option></select></div>
      <p class="fcount" data-fcount aria-live="polite">Showing ${L.length} of ${L.length}</p>
    </form>
    </details>
    <div data-pager data-size="9">
${active.length ? `      <div class="lgroup" data-group><div class="lgroup-head"><h2 class="lgroup-h">Active and coming soon</h2><p class="lgroup-n">${active.length} homes</p></div>
      <div class="lgrid listings cat" data-results data-r="stagger">${active.map((l, i) => listingCard(r, l, { cls: i === 0 ? 'lead' : '', sizes: '(max-width: 599px) 50vw, 50vw' })).join('')}</div></div>` : ''}
${sold.length ? `      <div class="lgroup" data-group><div class="lgroup-head"><h2 class="lgroup-h">Recent sales</h2><p class="lgroup-n">${sold.length} homes</p></div>
      <div class="lgrid listings sales" data-results data-r="stagger">${sold.map(l => listingCard(r, l)).join('')}</div></div>` : ''}
      <p class="more" hidden data-more-wrap><button class="btn btn-line" type="button" data-more>Show more homes</button><span class="more-n" data-more-n></span></p>
    </div>
    <p class="empty" data-empty hidden>No homes match those filters. <button class="linkbtn" type="button" data-reset>Clear the filters</button></p>
  </div>
</section>
<section class="sec band-stone" aria-labelledby="pmap-h">
  <div class="wrap"><div class="sec-head"><div><p class="eyebrow">Map</p><h2 id="pmap-h" data-r="lines">Where these homes are</h2></div><p><span class="d-only">Every listing on this page, on one map. Select a pin for the address and a link.</span><span class="p-only">Her listings and sales by city. Each city opens its guide.</span></p></div>
  ${cityChips(r)}
  ${T("properties.propsLede.s05", mapAttr({ points: listingPoints(r, L) }, REGION), r)}</div></div>
</section>`}
${ctaBand(r, { h: ('Find your next home <em>with</em>' + T("properties.propsLede.h")), p: T("properties.propsLede.p") })}
`,
  leaflet: L.length > 0,
});

// =====================================================================
// PROPERTY DETAIL PAGES
// =====================================================================
// round 2 D11: her description, formatting only (no new words): a doubled block is shown once, "* " runs become a list,
// runs of three or more all-caps words are set in sentence case (words she writes in title case elsewhere in the same
// description keep their capitals), and the "Buyers to verify" HOA note becomes one footnote line.
const ACRO = new Set(['BR', 'BA', 'HOA', 'SPA', 'BART', 'VTA', 'HVAC', 'ADU', 'MLS', 'CA', 'II', 'III']);
function fmtDesc(raw) {
  let s = String(raw || '').trim();
  const head = s.slice(0, 40), k = s.indexOf(head, 40);
  if (head.length >= 20 && k > 0 && s.slice(k).replace(/\.$/, '').trim() === s.slice(0, k).replace(/\.$/, '').trim()) s = s.slice(0, k).trim();
  const proper = new Set((s.match(/\b[A-Z][a-z]+\b/g) || []));
  s = s.replace(/(?:\b[A-Z][A-Z'&-]+\b[.,!?:]*\s+){2,}\b[A-Z][A-Z'&-]+\b[.,!?:]*/g, (run) => {
    const words = run.split(/\s+/), letters = words.filter((w) => /[A-Z]{3,}/.test(w));
    if (words.length < 3 || letters.length < 2 || words.every((w) => ACRO.has(w.replace(/[^A-Z]/g, '')))) return run;
    let start = true;
    return words.map((w) => { const bare = w.replace(/[^A-Za-z']/g, ''); const t = bare[0] + bare.slice(1).toLowerCase(); let out = ACRO.has(bare) ? w : (start || proper.has(t)) ? w.replace(bare, t) : w.toLowerCase(); start = /[.!?]$/.test(w); return out; }).join(' ');
  });
  let foot = '';
  s = s.replace(/\s*\((Buyers? to verify[^)]*)\)\.?/i, (m, a) => { foot = a.replace(/\.$/, '') + '.'; return ''; });
  const items = s.split(/\s*\*\s+/).map((x) => x.trim().replace(/,$/, '')).filter(Boolean);
  const body = items.length >= 4 ? `<ul class="pd-list">${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : `<p class="pd-desc">${esc(s)}</p>`;
  return body + (foot ? `<p class="pd-foot">${esc(foot)}</p>` : '');
}
const DROP_AI = new Set([T("property.DROP_AI.s01")]);
PHOTO_LOG.length = 0;
for (const l of L) {
  const n = Math.min(l.photos.length, 30); const all = [...Array(n).keys()].map(i => `l/${l.slug}/${String(i).padStart(2, '0')}`).filter(k => M[k]);
  // the clean lead frame first (v4.1 brief 7); a cropped lead replaces its source, another frame moves to the front
  // (the AI-altered frame moves to the end of the gallery, so the mosaic never leads with it)
  const lk = leadKey(l), cropped = LEAD[l.slug] && !all.includes(lk), rest = all.filter(k => k !== lk && !(cropped && k === all[0]));
  // round 2b D08 (brief item 7): 4070 Duggan shows no AI-altered frame anywhere (strip, hero or lightbox); its disclosure
  // stays as a text caption under the photo
  const dropAI = DROP_AI.has(l.slug);
  const keys0 = LEAD[l.slug] ? [lk, ...rest.filter(k => !AI_ALTERED.has(k)), ...(dropAI ? [] : rest.filter(k => AI_ALTERED.has(k)))] : all;
  // round 2 D10: an AI-altered frame sits in the gallery's third tile (shown on phones too), with its caption under it
  const alt0 = keys0.find(k => AI_ALTERED.has(k)), keys = alt0 && keys0.length > 4 ? (x => (x.splice(3, 0, alt0), x))(keys0.filter(k => k !== alt0)) : keys0;
  const sold = l.status === 'Sold'; const st = stCls(l);
  const sims = L.filter(x => x !== l).map(x => ({ x, d: (VALLEY_OF(x.city) === VALLEY_OF(l.city) ? 0 : 1e9) + Math.abs(money(x.price) - money(l.price)) })).sort((a, b) => a.d - b.d).slice(0, 3).map(o => o.x);
  // one list of facts (2-listings 19): "The facts" is the summary; Property details keeps only what it adds (Exterior)
  const groups0 = l.amenities.filter(g => !/^(Finance|Interior|Area & Lot)$/.test(g.group) && g.rows.length);
  // round 2 D11: a Property details block of one or two rows is not a block: its rows join The facts
  const fewRows = groups0.reduce((a, g) => a + g.rows.length, 0) < 3, groups = fewRows ? [] : groups0;
  const photosJson = keys.map((k, i) => ({ src: src('../../', k, 1600), alt: `${l.street}, photo ${i + 1} of ${keys.length}${AI_ALTERED.has(k) ? ' (AI-altered image, as labelled on the listing)' : ''}`, note: AI_ALTERED.has(k) ? 'AI-altered image · original available' : '' }));
  const facts = [['Beds', l.beds], ['Baths', l.baths], ['Living area', (l.living || '').replace('Sq.Ft.', 'sq ft')], ['Lot', (l.lot || '').replace('Sq.Ft.', 'sq ft')], ['Year built', l.yearBuilt], ['Type', (l.amenities.flatMap(g => g.rows).find(([k]) => /^(Property )?Type$/i.test(k)) || [])[1]], ['MLS ID', l.mls]].filter(f => f[1]);
  if (fewRows) groups0.flatMap(g => g.rows).forEach(([k, v]) => { if (v && !facts.some(f => f[0].toLowerCase() === String(k).toLowerCase())) facts.push([k, v]); });
  const capOf = k => AI_ALTERED.has(k) ? 'AI-altered image <span aria-hidden="true">·</span> original available' : (LEAD[l.slug] && k === LEAD[l.slug] && /c$/.test(k)) ? DISCLOSE[l.slug] : '';
  // the one sidebar slot (D12): the showing form for an active home, the valuation card for a sold one; both carry the agent
  const meRow = `<div class="side-me">${pic('../../', 'm/headshot', T("property.meRow.s01"), { sizes: '64px', max: 700 })}<div><p class="agent-name">${T("property.meRow.s02")}</p><p class="agent-lines"><a href="${TEL}">${PHONE}</a></p></div></div>`;
  const soldBox = `<div class="side-box">${meRow}<h2>Selling a home like this?</h2><p>${T("property.soldBox.s01", l.dateSold ? `on ${esc(l.dateSold)}` : '', esc(l.price))}</p><a class="btn btn-paper btn-block" href="../../${ROUTES.value}">Get my home valuation ${ARROW}</a></div>`;
  const lead = keys[0];
  const heroCap = dropAI ? 'AI-altered image <span aria-hidden="true">·</span> original available' : capOf(lead);
  // round 2b D07: the closing band shows one of this listing's own photos that the page does not already show
  const bandKey = keys.length > 6 ? keys[keys.length - 1] : null;
  const priceBar = [keys.length > 1 ? `<button class="btn btn-paper" type="button" data-open="0">View ${keys.length} photos ${ARROW}</button>` : '', sold ? `<a class="btn btn-ghost-light" href="../../${ROUTES.value}">Get a valuation like this</a>` : ''].filter(Boolean).join('');
  PHOTO_LOG.push(`${l.slug.slice(0, 34).padEnd(34)} ${String(keys.length).padStart(2)} photos  ${keys.length > 3 ? 'mosaic' : keys.length > 1 ? 'band' : 'single-photo layout'}`);
  page({
    file: `properties/${l.slug}/index.html`, sec: 'properties/', leaflet: !!l.lat, over: true, bodyClass: 'pd',
    title: (t => t.length > 60 ? `${l.street}, ${l.city}, CA` : t)(`${T("property.priceBar.s01", l.street, l.city)}`),
    desc: `${T("property.priceBar.s02", l.status, l.street, l.city, l.beds, l.baths, (l.living || '').replace('Sq.Ft.', 'sq ft'), l.price)}`.slice(0, 160),
    ld: [crumbLd([['Home'], ['Properties'], [l.street]])],
    main: r => `
<section data-pin class="pd-hero split" aria-labelledby="h1">
  <button class="pd-hero-media" type="button" data-open="0" aria-label="Open photo 1 of ${keys.length}">${pic(r, lead, LEAD[l.slug] ? `Front of ${l.street}` : (l.cardAlt || `Front of ${l.street}`), { eager: true, max: 2400, attrs: 'data-h' })}${heroCap ? `<span class="pd-cap">${heroCap}</span>` : ''}</button>
  <div class="pd-hero-in wrap">
    ${crumbs(r, [['Home', ''], ['Properties', 'properties/'], [esc(l.street)]], 'on-dark')}
    <p class="eyebrow on-dark"><span class="tag tag-${st}">${esc(l.status)}</span><span>${l.dateSold ? `Sold ${esc(l.dateSold)}` : `${esc(l.city)}, California`}</span></p>
    <p class="pd-price pd-price-m" aria-hidden="true">${esc(l.price)}</p>
    <h1 id="h1" class="pd-h" data-r="hero">${esc(l.street)}</h1>
    <p class="pd-sub" data-r="up">${esc(l.city)}, CA ${esc(l.zip)}</p>
  </div>
  <div class="pd-bar"><div class="wrap pd-bar-in"><p class="pd-price">${esc(l.price)}${sold ? ' <span>sold price</span>' : ''}</p><dl class="pd-facts">${facts.slice(0, 4).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>${priceBar ? `<div class="pd-bar-act">${priceBar}</div>` : ''}</div></div>
</section>
<script type="application/json" data-photos>${JSON.stringify(photosJson).replace(/</g, '\\u003c')}</script>
${keys.length > 3 ? `<section class="pd-mosaic" aria-label="Photos">
  <div class="wrap mosaic${keys.length < 6 ? ' few' : ''}">${keys.slice(1, 6).map((k, i) => `<button class="mimg m${i}" type="button" data-open="${i + 1}" aria-label="Open photo ${i + 2} of ${keys.length}"><span class="frame" data-r="img">${pic(r, k, '', { sizes: i === 0 ? '(max-width: 900px) 100vw, 50vw' : '(max-width: 900px) 50vw, 25vw', max: 1600 })}</span>${capOf(k) ? `<span class="m-cap">${capOf(k)}</span>` : ''}</button>`).join('')}</div>
  ${keys.length > 6 ? `<p class="wrap mosaic-more"><button class="tlink" type="button" data-open="0">View all ${keys.length} photos ${ARROW}</button></p>` : ''}
</section>` : keys.length > 1 ? `<section class="pd-mosaic" aria-label="Photos">
  <div class="wrap band-${keys.length - 1}">${keys.slice(1).map((k, i) => `<figure class="bimg"><button class="mimg" type="button" data-open="${i + 1}" aria-label="Open photo ${i + 2} of ${keys.length}"><span class="frame" data-r="img">${pic(r, k, '', { sizes: '(max-width: 599px) 100vw, 50vw', max: 1600 })}</span></button>${capOf(k) ? `<figcaption class="b-cap">${capOf(k)}</figcaption>` : ''}</figure>`).join('')}</div>
</section>` : `<section class="pd-single" aria-label="Photo detail">
  <div class="wrap"><button class="pd-detail" type="button" data-open="0" aria-label="Open the photo of ${esc(l.street)}"><span class="frame" data-r="img">${pic(r, lead, '', { sizes: '100vw', max: 2400, attrs: 'data-crop' })}</span></button></div>
</section>`}
<section class="sec-tight">
  <div class="wrap pd-grid">
    <div class="pd-main">
      <p class="eyebrow">About this home</p>
      <div class="pd-about" data-clamp="Read more" data-r="up">${fmtDesc(l.description)}</div>
      ${l.agentQuote ? `<blockquote class="pd-quote" data-r="up"><p>“${esc(l.agentQuote)}”</p><footer>${T("property.priceBar.s03")}</footer></blockquote>` : ''}
      <h2 class="h-sub">The facts</h2>
      <dl class="facts-table">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      ${groups.length ? `<details class="pd-more" open data-wide-open><summary><h2 class="h-sub">Property details</h2></summary><div class="amen">${groups.map(g => `<div class="amen-g"><h3>${esc(g.group)}</h3><dl>${g.rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></div>`).join('')}</div></details>` : ''}
      ${l.lat ? `<h2 class="h-sub">Location</h2><div class="loc">${addrCard(r, l)}<div class="map" data-map="${mapAttr({ points: [{ lat: l.lat, lng: l.lng, label: l.street, sub: `${l.city}, CA`, kind: 'home' }] }, { c: [l.lat, l.lng], z: 13, w: 1100, h: 480, drag: false })}" data-tiles="${r}assets/site-media/relief/" role="region" aria-label="Map showing ${esc(l.street)}"></div></div><p class="map-note">${esc(l.location)}</p>` : ''}
      ${!sold && MOD('calculator') ? `<p class="pd-calc">Estimate a monthly payment for this home: <a class="tlink" href="${r}${ROUTES.calc}?price=${money(l.price)}#calc">open the mortgage calculator ${ARROW}</a></p>` : ''}
    </div>
    ${T("property.priceBar.s06")}
      <div class="pd-sticky">
      ${sold ? soldBox : `
      <form class="form side-form" ${formAttr('showing')}${LAUNCH ? ` data-listing="${esc(l.street)}, ${esc(l.city)}" data-listing-url="/properties/${l.slug}/"` : ''} aria-labelledby="sf-h" novalidate>
        ${meRow}
        <h2 id="sf-h">Request a showing</h2>
        <div class="field"><span class="lab" id="sf-type">Tour type</span><div class="radios" role="radiogroup" aria-labelledby="sf-type"><label><input type="radio" name="type" value="in-person" checked> In person</label><label><input type="radio" name="type" value="video"> Video call</label></div></div>
        <div class="grid2"><div class="field"><label for="sf-day">Preferred day</label><select id="sf-day" name="day"><option>As soon as possible</option><option>This week</option><option>This weekend</option><option>Next week</option></select></div>
        <div class="field"><label for="sf-time">Time of day</label><select id="sf-time" name="time"><option>Morning</option><option>Afternoon</option><option>Evening</option></select></div></div>
        <div class="field"><label for="sf-name">Name</label><input id="sf-name" name="name" autocomplete="name"></div>
        <div class="field"><label for="sf-email">Email</label><input id="sf-email" name="email" type="email" autocomplete="email"></div>
        <div class="field"><label for="sf-phone">Phone</label><input id="sf-phone" name="phone" type="tel" autocomplete="tel"></div>
        ${consent(r)}${honeypot()}
        <button class="btn btn-ink btn-block" type="button" data-send>Request a showing ${ARROW}</button>
        ${status()}
      </form>`}
      </div>
    </aside>
  </div>
</section>
${sims.length ? `<section class="sec band-stone" aria-labelledby="sim-h" data-sheet>
  <div class="wrap"><div class="sec-head"><div><p class="eyebrow">Nearby</p><h2 id="sim-h" data-r="lines">Similar homes</h2></div><p>${T("property.priceBar.s04")}<a class="tlink" href="${r}properties/">All properties ${ARROW}</a></p></div>
  <div class="lgrid" data-r="stagger">${sims.map(x => listingCard(r, x, { attrs: false })).join('')}</div></div>
</section>` : '<!-- go-live 3b: the only listing on the site, so no similar homes -->'}
<dialog class="lightbox" data-lightbox aria-label="Photo gallery for ${esc(l.street)}">
  <div class="lb-top"><span data-lb-count></span><button class="circ light" type="button" data-lb-close aria-label="Close gallery"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 4l10 10M14 4L4 14" fill="none" stroke="currentColor" stroke-width="1.4"/></svg></button></div>
  <figure class="lb-fig"><span class="lb-slot" data-lb-slot></span><figcaption class="sr-only" data-lb-cap></figcaption><p class="lb-note" data-lb-note hidden></p></figure>
  <button class="circ light lb-prev" type="button" data-lb-prev aria-label="Previous photo">${CIRC_PREV}</button>
  <button class="circ light lb-next" type="button" data-lb-next aria-label="Next photo">${CIRC_NEXT}</button>
</dialog>
${sold ? ctaBand(r, { h: 'Looking for a home like this one?', p: T("property.priceBar.p"), key: bandKey, eb: 'Next step' }) : ctaBand(r, { h: 'Ready to see this home?', p: `${T("property.priceBar.s05", esc(l.street))}`, key: bandKey, eb: 'Next step', primary: `<a class="btn btn-paper" href="#sf-h">Book a showing ${ARROW}</a>` })}
`,
  });
}

// =====================================================================
// NEIGHBORHOODS HUB + 11 CITY PAGES
// =====================================================================
page({
  file: 'neighborhoods/index.html', sec: 'neighborhoods/', over: true, map3d: MOD('terrainMap'), bodyClass: 'hub',
  // the regions join the title only while it fits the 60-character limit (lib.mjs page())
  title: ((t) => (t.length <= 60 ? t : `Neighborhood Guides: ${nCities()} Cities`))(`Neighborhood Guides: ${nCities()} Cities, ${regionSay('&')}`),
  desc: hubDesc({ n: nCities(), first: Object.values(CITY)[0].name, last: Object.values(CITY).at(-1).name, says: VALLEYS.map(v => v.say) }),   // C (F123)
  // SE-105 (C18): the share image is a photo the page shows in <main> (the first tile, as its srcset names it), not a file the page never uses
  ogImage: (m => m.src[Math.max(...Object.keys(m.src).map(Number).filter(w => w <= 1600))])(M[cityPicKey(Object.keys(CITY).find(s => CITY[s].v === VALLEYS[0].name))]),
  ld: [crumbLd([['Home'], ['Neighborhoods']])],
  main: r => `
${valleys(r, { hub: true })}
${shownValleys().map(({ name: v }, i) => { const cs = Object.entries(CITY).filter(([, c]) => c.v === v); return `<section class="vgroup${i % 2 ? ' band-stone' : ''}" id="valley-${i + 1}" aria-labelledby="v${i}">
  <div class="wrap">
    <div class="vgroup-head"><p class="vnum" aria-hidden="true">0${i + 1}</p><div><p class="eyebrow">${cs.length} communities</p><h2 id="v${i}" data-r="lines">${v}</h2></div></div>
    <div class="ntiles n${cs.length} v${valleyStyle(v)}">${cs.map(([s, c], k) => { const n = D.neighborhoods.find(x => x.slug === s); const posts = postsIn(s); const homes = homesIn(s); return `<a class="ntile${k === 0 ? ' lead' : ''}${tileSpan(cs.length, k) ? ' s' + tileSpan(cs.length, k) : ''}" href="${s}/"><span class="frame" data-r="img">${pic(r, cityPicKey(s), cityPicAlt(s), { sizes: k === 0 ? '(max-width: 599px) 100vw, (max-width: 900px) 100vw, 58vw' : '(max-width: 599px) 50vw, (max-width: 900px) 100vw, 40vw', max: 1600 })}</span><span class="ntile-body"><span class="ntile-t">${c.name}</span><span class="ntile-d">${posts || homes ? `<span class="nd-more">${[posts && `${posts} article${posts > 1 ? 's' : ''}`, homes && `${homes} home${homes > 1 ? 's' : ''}`].filter(Boolean).join(' <span aria-hidden="true">·</span> ')}</span>` : ''}</span><span class="tlink on-dark">Open the guide ${ARROW}</span></span></a>`; }).join('')}</div>
  </div>
</section>`; }).join('')}
${ctaBand(r, { h: 'Not sure which valley fits?', p: `${T("hub.homes.s01", numWord(nValleys()))}` })}
`,
});

// a city page's h1, "Real estate agent in <City>, CA": a small line over the city's name, the state smaller beside it. The
// last word of the name never parts from ", CA"; --u is that unbreakable part's length in letters, which fits the name to a
// phone's width (style.css .h1-city)
// the enquiry band (2026-11-14; build e: one function for a city page and for an article): label, heading, sentence, her
// phone and e-mail, then the card with the same visible fields; `hidden` holds the answers the flow sends (data-answer)
const askBand = (r, o) => `<section class="${o.cls}" id="ask" aria-labelledby="ask-h">
  <div class="wrap form-wrap">
    <div class="form-side">${o.eb === '' ? '' : '<p class="eyebrow">Write or call</p>'}<h2 id="ask-h" data-r="lines" style="--u:${o.u}">${o.head}</h2><p class="lede" data-r="up">${o.lede}</p>
      <ul class="contact-lines"><li><span class="k">Call or text</span><a class="v" href="${TEL}">${PHONE}</a></li><li><span class="k">Email</span><a class="v" href="mailto:${EMAIL}">${EMAIL}</a></li></ul></div>
    <form class="form card-form" ${formAttr(o.flow)} aria-labelledby="ask-h" novalidate>
      ${o.hidden}
      <p class="form-need">Name and an email or phone number are needed.</p>
      <div class="grid2"><div class="field"><label for="${o.p}-name">Full name</label><input id="${o.p}-name" name="name" autocomplete="name" required aria-required="true"></div><div class="field"><label for="${o.p}-email">Email</label><input id="${o.p}-email" name="email" type="email" autocomplete="email"></div></div>
      <div class="grid2"><div class="field"><label for="${o.p}-phone">Phone</label><input id="${o.p}-phone" name="phone" type="tel" autocomplete="tel"></div><div class="field"><label for="${o.p}-int">I’m interested in</label><select id="${o.p}-int" name="interest"><option value="" disabled selected>Choose one</option><option>Selling and buying</option><option>Selling</option><option>Buying</option><option>Renting</option><option>Other</option></select></div></div>
      <div class="field"><label for="${o.p}-msg">Message</label><textarea id="${o.p}-msg" name="message"></textarea></div>
      ${consent(r)}${honeypot()}
      <button class="btn btn-ink" type="button" data-send>Send message ${ARROW}</button>
      ${status()}
    </form>
  </div>
</section>`;
// the city x intent pages exist only where seo-pages/<intent>/<city>.md exists
// (the writers own those files); hubs and city pages link only to pages that exist. MetroList: "Search homes in <City>" goes
// to her own MetroList site (stage-1 the site.md row 146; its search pages answer
// 403 to a script, refute-A A2, so only the root is checked and the link sits below the site's own form).
const INTENTS = ['sell', 'buy'];
// the exact list of city x intent pages held noindex until their own words pass G1 (job J7)
const HELD_NOINDEX = new Set(JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'data', 'areas-2026-12', 'held-noindex.json'), 'utf8')).pages);
const hasSeo = f => fs.existsSync(path.join(PACK_DIR, 'seo-pages', f));
const INTENT_OK = Object.fromEntries(INTENTS.map(i => [i, Object.keys(CITY).filter(s => hasSeo(`${i}/${s}.md`))]));
const HV_OK = s => MOD('marketData') && hasSeo(`home-value/${s}.md`);
const ML_ROOT = 'https://' + need('hosts.mls') + '/';
const mlUrl = name => `${ML_ROOT}search/For_Sale/${encodeURIComponent(name).replace(/%20/g, '+')}_3_CA`;
const mlLink = (name, cls = 'tlink') => `<a class="${cls}" href="${esc(mlUrl(name))}" rel="noopener">Search homes in ${esc(name)}${cls === 'tlink' ? ' ' + ARROW : ''}</a>`;
const intentChips = (r, intent) => INTENT_OK[intent].length ? `<section class="sec-tight hv-cities intent-cities" aria-labelledby="ic-${intent}-h"><div class="wrap"><p class="eyebrow">By city</p><h2 id="ic-${intent}-h">${intent === 'sell' ? 'Selling' : 'Buying'} a home, city by city</h2><ul class="chips">${INTENT_OK[intent].map(s => `<li><a href="${r}${intent}/${s}/">${CITY[s].name}</a></li>`).join('')}</ul></div></section>` : '';
// the market chip shows only on a city the post covers ({{fact:<city>@...}} in its body), and its words
// carry that city's own rank in the post's own month snapshot by typical home value, so no two cities share the chip's sentence
const ORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const marketChip = (r, s, c) => {
  if (!MARKET_NEW) return '';
  const body = fs.readFileSync(path.join(PACK_DIR, 'seo-pages', MARKET[0].n), 'utf8'), snap = MARKET[0].snap.cities || MARKET[0].snap;
  const covered = [...new Set([...body.matchAll(/\{\{fact:([a-z-]+)@/g)].map(m => m[1]))];
  if (!covered.includes(s)) return '';
  const rank = covered.filter(x => snap[x] && snap[x].zhvi != null).sort((a, b) => snap[b].zhvi - snap[a].zhvi).indexOf(s);
  if (rank < 0 || !ORD[rank]) throw new Error(`market chip: ${s} has no typical home value in ${MARKET[0].n}'s snapshot`);
  const month = (MARKET_NEW.fm.h1 || MARKET_NEW.fm.title).replace(/^.*?,\s*/, '');
  return `<li><a href="${marketHref(r)}">${esc(c.name)} is ${ORD[rank]} of ${covered.length === 11 ? 'eleven' : covered.length} in home value: ${esc(month)} market</a></li>`;
};
const cityNext = (r, s, c) => { const a = [...(INTENT_OK.sell.includes(s) ? [[`sell/${s}/`, 'Selling']] : []), ...(INTENT_OK.buy.includes(s) ? [[`buy/${s}/`, 'Buying']] : []), ...(HV_OK(s) ? [[`home-valuation/${s}/`, 'Values']] : [])];
  // merge: links only (a nav, no heading or note), so the G1 ratchet of the thin city pages holds; the MetroList link says where it goes
  return `<nav class="sec-tight hv-cities city-next" aria-label="More on ${esc(c.name)}"><div class="wrap"><ul class="chips">${a.map(([h, t]) => `<li><a href="${r}${h}">${t}</a></li>`).join('')}${marketChip(r, s, c)}<li>${T("hub.a.s01", esc(mlUrl(c.name)), esc(c.name))}Listings</a></li></ul></div></nav>`; };
const mlBand = () => `<section class="sec-tight hv-cities ml-search" aria-labelledby="ml-h"><div class="wrap"><p class="eyebrow">Homes for sale</p><h2 id="ml-h">${T("hub.mlBand.s01")}</h2><ul class="chips">${Object.values(CITY).map(c => `<li>${mlLink(c.name, '')}</li>`).join('')}</ul></div></section>`;
const cityH1 = name => { const w = name.split(' '), last = w.pop(); return `<span class="h1-lead">Real estate agent in</span> <span class="h1-city" style="--u:${last.length + 2.4}">${w.length ? esc(w.join(' ')) + ' ' : ''}<span class="h1-nw">${esc(last)}, <span class="h1-st">CA</span></span></span>`; };
for (const [s, c] of Object.entries(CITY)) {
  const n = D.neighborhoods.find(x => x.slug === s); const cs = n.census;
  // round 2b D22: a city with no article of its own borrows only her own words that name it (a city and a city are
  // discussed in her a city market post); a city has none, so its page is laid out without the narrative (gap logged)
  const note = CITY_NOTE[s] && POSTS.find(p => p.slug.startsWith(CITY_NOTE[s][0]));
  const posts = ALLP.filter(p => p.city === s).concat(note && !ALLP.some(p => p.city === s) ? [note] : []);   // her guides at old addresses are listed under their city too
  const here = L.filter(l => l.city === c.name);
  const near = here.length >= 3 ? here : here.concat(L.filter(l => l.city !== c.name && VALLEY_OF(l.city) === c.v)).slice(0, 3);
  // B (F29): no "Living in" lead picked by machine from an article (on a city it was a fragment of a a city post);
  // the city's own text waits on the agent's facts (decision 10)
  const walk = walkParts({ name: c.name, entry: OSM_WALK.cities?.[s], meta: OSM_WALK.meta, esc });   // our own OpenStreetMap walkability line (data/osm-walk.json); no entry = no line (walk-block.mjs)
  // the other cities of the same valley (22 cities in one list put the same 21 names on every city page: frame share over 0.20)
  const others = Object.entries(CITY).filter(([x, o]) => x !== s && o.v === CITY[s].v);
  const vi = shownValleys().findIndex(x => x.name === c.v) + 1;
  // the page's meta, hero line and opening section from seo-pages/realtor/<city>.md
  const seo = seoFile(`realtor/${s}.md`);
  // the city's market figures from data/market.json, an answer block first (40-60 words), then the grid
  // L5 (head 14:59): one question per city from its own data (cityQA), its own words; no shared fact grid (its labels repeat in
  // every city); the FAQPage carries the same question and the answer's visible text
  // VE-W1 2026-11-28: the city's own sections (one <section> per "## " head of seo-pages/realtor/<city>.md), each with the source
  // line of its own figures; the market table (#market) replaces the one-question answer (cityQA), whose sentences stood on 3 to
  // 10 city pages; every page-frame sentence that stood on 3+ city pages now comes from the city's front matter
  for (const k of ['ask_lede', 'map_line']) if (!seo.fm[k]) throw new Error(`seo-pages/realtor/${s}.md: no ${k}`);
  const own = (r, shown = new Set()) => citySections(seo.body, r, shown, `seo-pages/realtor/${s}.md`);
  const mused = new Set(), mrow = (k, p) => { const v = factHtml(s, p, mused); return v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : ''; };
  const mrows = [mrow('Typical home value', 'zhvi'), mrow('Typical rent a month', 'extra.typicalRent'), mrow('Homes sold in 3 months', 'redfin.homesSold'), mrow('Median sale price', 'redfin.medianSale'), mrow('Median days to sell', 'redfin.medianDaysOnMarket'), mrow('Sale price to list price', 'redfin.saleToListPct')].join('');
  // round 2b D07d: the closing band comes from the shared pool (page()), which never repeats the page's hero; a city's
  // palm-hotel photo is not in the pool, so no city band shows it
  page({
    file: `neighborhoods/${s}/index.html`, sec: `neighborhoods/${s}/`, over: true, leaflet: true, bodyClass: 'city',
    // 2026-11-14 (the search check): the page answers the search the research found, "real estate agent in <City>, CA":
    // the title and the h1 are built on it (never "Realtor": her facts do not say she is one), and an enquiry form sits
    // directly under the hero (flow "city", the city sent with it), the hero's first button going to it
    title: `${T("hub.mrows.s01", c.name)}`,   // A (FIXES.md line 30)
    desc: seo.fm.meta,
    ld: [crumbLd([['Home'], ['Neighborhoods'], [c.name]]), { '@context': 'https://schema.org', '@type': 'City', name: `${c.name}, CA`, geo: { '@type': 'GeoCoordinates', latitude: c.ll[0], longitude: c.ll[1] } }],
    main: r => `
${photoHero(r, { key: cityHeroKey(s), alt: cityHeroAlt(s), pos: CITY_PHOTO[s]?.pos || '', crumbsHtml: crumbs(r, [['Home', ''], ['Neighborhoods', 'neighborhoods/'], [c.name]], 'on-dark'), eb: `<span class="eb-n">0${vi}</span>${c.v}`, h1: cityH1(c.name), lede: curly(inline(seo.lede, r)), ledeSeal: 'cityLede', extra: `${creditLine(CITY_PHOTO[s])}<p class="src-note phero-src byline">${bylineHtml(true)}</p><p class="phero-act"><a class="btn btn-paper" href="#ask">Ask about ${c.name} ${ARROW}</a>${here.length ? `<a class="btn btn-ghost-light" href="#hh-h">${c.name} homes</a>` : ''}</p>` })}
${askBand(r, { flow: 'city', p: 'ca', cls: 'sec band-stone city-ask', u: Math.max(12, c.name.length + 6), head: `${T("hub.mrows.s02")}<span class="ask-nw">about ${c.name}</span>`, eb: '', lede: esc(seo.fm.ask_lede), hidden: `<input type="hidden" name="city" value="${esc(c.name)}" data-answer>` })}
${own(r)}
${T("hub.mrows.s05", esc(c.name))}
${cityNext(r, s, c)}
${MOD('marketData') ? `<section class="sec city-market" id="market" aria-labelledby="gl-h">
  <div class="wrap city-grid solo">
    <aside class="glance" aria-labelledby="gl-h">
      ${FROM_SITE}
      <h2 id="gl-h">${c.name} in numbers</h2>
      <dl>${mrows}</dl>
      ${walk.glanceLine}
      ${walk.glanceSrc}
      ${sourceLine(mused, r, { short: true })}
      <p class="cmp-line"><a class="tlink on-dark" href="${r}relocating/">Compare the ${numWord(nCities())} cities ${ARROW}</a></p>
    </aside>
  </div>
</section>` : ''}
${near.length ? `<section class="sec band-stone" aria-labelledby="hh-h">
  <div class="wrap"><div class="sec-head"><div><h2 id="hh-h" data-r="lines">${here.length ? `${T("hub.mrows.s03", c.name)}` : `${T("hub.mrows.tpl")}`}</h2></div></div>
  <div class="lgrid n${near.length}" data-r="stagger">${near.map(l => listingCard(r, l, { attrs: false, sizes: '(max-width: 599px) 80vw, (max-width: 1100px) 50vw, 33vw' })).join('')}</div></div>
</section>` : ''}
${posts.length ? `<section class="sec" aria-labelledby="pp-h"><div class="wrap"><div class="sec-head"><div><h2 id="pp-h" data-r="lines">${T("hub.mrows.s04", c.name)}</h2></div>${posts.length > 3 ? `<p data-seal="cityPosts"><a class="tlink" href="${r}blog/?city=${s}">All ${posts.length} ${c.name} articles ${ARROW}</a></p>` : posts.some(p => p.city !== s) ? `<p data-seal="cityPosts">From her ${CITY[posts.find(p => p.city !== s).city].name} market article, which covers ${c.name}.</p>` : ''}</div><div class="pgrid${Math.min(posts.length, 3) === 1 ? ' one' : ''}">${posts.slice(0, 3).map(b => postCard(r, b, { heroOf: s })).join('')}</div>${restOfPosts(posts, 3).length ? `<ul class="chips">${restOfPosts(posts, 3).map(b => `<li><a href="${r}blog/${b.slug}/">${esc(b.title)}</a></li>`).join('')}</ul>` : ''}</div></section>` : ''}
<section class="sec band-night city-map" aria-labelledby="cm-h" data-pin>
  <div class="wrap"><div class="sec-head"><div><h2 id="cm-h" data-r="lines">Where ${c.name} is</h2></div><p data-seal="cityMap">${esc(seo.fm.map_line)}</p></div>
  <figure class="map-alt city-still"><div class="cs-pic"><img src="${r}assets/site-media/city-stills/${s}.png" width="780" height="620" alt="Relief map around ${c.name}, with ${c.name} marked${stillMarks(s).length > 1 ? ` and ${stillMarks(s).filter(m => m.x !== s).map(m => m.name).join(', ')} named` : ''}" loading="lazy">${stillMarks(s).map(m => `<span class="cs-m${m.x === s ? ' is-here' : ''}${m.left > 62 ? ' is-left' : ''}" style="left:${m.left}%;top:${m.top}%" aria-hidden="true" data-n="${esc(m.name)}">${m.x === s ? '' : '<i></i>'}</span>`).join('')}</div></figure>
  <div class="city-card" data-seal="cityCard"><p class="eyebrow on-dark cc-v"><span class="eb-n">0${vi}</span>${c.v}</p><p class="cc-name">${c.name}</p><p class="cc-sub">${c.name}, California</p></div>
  <div class="map map-city" data-map="${mapAttr({ points: [{ lat: c.ll[0], lng: c.ll[1], label: c.name, sub: c.v, kind: 'city' }, ...stillMarks(s).filter(m => m.x !== s).map(m => ({ lat: CITY[m.x].ll[0], lng: CITY[m.x].ll[1], label: m.name, sub: CITY[m.x].v, kind: 'city', href: `${r}neighborhoods/${m.x}/` })), ...listingPoints(r, near)] }, { c: c.ll, z: 11, w: 1560, h: 660 })}" data-tiles="${r}assets/site-media/relief/" role="region" aria-label="Map of ${c.name}"${near.length ? ` data-key="${esc(c.name)}"` : ''}></div>
  <div class="others"><h2 class="vh">Other neighborhoods</h2><ul class="chips">${others.map(([x, o]) => `<li><a href="${r}neighborhoods/${x}/">${o.name}</a></li>`).join('')}</ul></div></div>
</section>
${ctaBand(r, { h: `Thinking about ${c.name}?`, p: '', eb: '' })}
`,
  });
}

// =====================================================================
// v5 (owner 2026-10-18): BUY, SELL and ABOUT hold what nine pages used to. Removed routes and where their sections went:
//   mortgage-calculator/   -> Home (#calc) and Buy (#calc, after step 2 "Decide on Your Budget"), one component
//                             (owner 2026-10-23: also a page of its own again, mortgage-calculator/, see below)
//   buyers-guide/          -> Buy (buy/)
//   sellers-guide/         -> Sell (sell/, #guide)
//   home-valuation/        -> Sell #value (the three-step request) (owner 2026-10-23: a page of its own again,
//                             home-valuation/, with the request and "The basics"; Sell keeps the request and links to it)
//   cash-offer/            -> Sell #cash (after the guide, never beside the valuation)
//   the agent's own page -> About (about/)
//   team/                  -> About #team (her approach)
//   testimonials/          -> About #reviews (every quote, one slider)
// =====================================================================
// DEF-05 (no foreclosure wording) binds for her own text too: one sentence of her "what is a home valuation" (round 1 D07a)
const VA = { ...D.valuation, what: D.valuation.what.replace(/\s*If the borrower defaults[^.]*\./, '') };
// the home value request (DEF-04: a request the agent answers by hand, never an automated figure); nothing is sent
// more: a link under the ticks (Sell: to the home valuation page; the valuation page: to its basics below the form)
// B (P2-H#5, F33): "#value" (the phone bar's Home value key, the heroes' buttons) lands on the form itself, not on
// the section's heading; a page may give the block its own eyebrow, heading and lede (P2-Q2#5)
const valueSection = (r, { more = '', city = '', eb = 'Free, no obligation', h = 'What’s your property worth?', lede = T("valuation.valueSection.s01") } = {}) => `<section class="sec value-req" aria-labelledby="value-h">
  <div class="wrap form-wrap">
    <div class="form-side">
      <p class="eyebrow">${eb}</p>
      <h2 id="value-h" data-r="lines">${h}</h2>
      <p class="lede long" data-r="up">${lede}</p>
      <ul class="ticks"><li>No instant automated guess</li><li>No obligation to list</li><li>Prefer to talk? Call <a href="${TEL}">${PHONE}</a></li></ul>${more ? `\n      <p class="value-more">${more}</p>` : ''}
    </div>
    <form class="form card-form" id="value" ${formAttr('home-value')} data-steps aria-labelledby="value-h" novalidate>
      <ol class="stepper" aria-hidden="true"><li class="on">Address</li><li>Home</li><li>You</li></ol>
      <fieldset data-step="1"><legend>Where is the home?</legend>
        <div class="field"><label for="v-addr">Street address</label><input id="v-addr" name="address" autocomplete="street-address" required aria-required="true"></div>
        <div class="grid2"><div class="field"><label for="v-unit">Unit <span class="opt">(optional)</span></label><input id="v-unit" name="unit" autocomplete="address-line2"></div><div class="field"><label for="v-city">City</label><input id="v-city" name="city" autocomplete="address-level2" required aria-required="true"${city ? ` value="${esc(city)}"` : ''}></div></div>
        <div class="actions"><button class="btn btn-ink" type="button" data-next>Next: about the home ${ARROW}</button></div></fieldset>
      <fieldset data-step="2"><legend>About the home</legend>
        <div class="grid2"><div class="field"><label for="v-beds">Bedrooms <span class="opt">(optional)</span></label><select id="v-beds" name="beds"><option value="">Choose</option><option>1</option><option>2</option><option>3</option><option>4</option><option>5+</option></select></div><div class="field"><label for="v-baths">Bathrooms <span class="opt">(optional)</span></label><select id="v-baths" name="baths"><option value="">Choose</option><option>1</option><option>2</option><option>3</option><option>4+</option></select></div></div>
        <div class="field"><label for="v-sqft">Living area, sq ft <span class="opt">(optional)</span></label><input id="v-sqft" name="sqft" inputmode="numeric"></div>
        <div class="field"><span class="lab" id="v-when">When might you sell? <span class="opt">(optional)</span></span><div class="radios rows" role="radiogroup" aria-labelledby="v-when"><label><input type="radio" name="when" value="3"> Within 3 months</label><label><input type="radio" name="when" value="12"> 3 to 12 months</label><label><input type="radio" name="when" value="0"> Just planning</label></div></div>
        <div class="actions"><button class="btn btn-ink" type="button" data-next>Next: your details ${ARROW}</button><button class="btn btn-line" type="button" data-back>Back</button></div></fieldset>
      <fieldset data-step="3"><legend>${T("valuation.valueSection.s02")}</legend>
        <p class="form-need">Name and an email or phone number are needed.</p>
        <div class="field"><label for="v-name">Name</label><input id="v-name" name="name" autocomplete="name" required aria-required="true"></div>
        <div class="grid2"><div class="field"><label for="v-email">Email</label><input id="v-email" name="email" type="email" autocomplete="email"></div><div class="field"><label for="v-phone">Phone</label><input id="v-phone" name="phone" type="tel" autocomplete="tel"></div></div>
        ${consent(r)}${honeypot()}
        <div class="actions"><button class="btn btn-ink" type="button" data-send>Request my valuation ${ARROW}</button><button class="btn btn-line" type="button" data-back>Back</button></div>
        </fieldset>${status()}
    </form>
    ${agentCard(r, { compact: true })}
  </div>
</section>`;
// her valuation page's questions as one folding list beside her valuation photo, then the four situations (her words)
const basicsSection = (r, { foot = '' } = {}) => `<section class="sec band-stone basics" id="basics" aria-labelledby="what-h">
  <div class="wrap split top${M['g/value-0'] ? '' : ' one'}">
    <div class="split-copy"><div class="ph-head"><p class="eyebrow">The basics</p><h2 id="what-h" data-r="lines">How a valuation works</h2></div>
      <p class="basics-lede${lc(VA.worth[0])}">${esc(VA.worth[0])}</p>
      ${faq([['What is a home valuation?', `<p>${esc(VA.what)}</p>`], ['How is the valuation of my home calculated?', `<p>${esc(VA.how)}</p>`], ['How accurate is an online home valuation?', `<p>${esc(VA.accurate)}</p>`], ['Comparative market analysis', `<p>${esc(VA.cma)}</p>`], ['Appraisal', `<p>${esc(VA.appraisal)}</p>`]])}
    </div>
    ${M['g/value-0'] ? `<div class="split-media">${frame(r, 'g/value-0', D.valuationImages[0]?.alt || '', { sizes: '(max-width: 900px) 100vw, 45vw', max: 1600, par: '0.08' })}</div>` : ''}
  </div>
  <div class="wrap reasons"><div class="sec-head"><div><p class="eyebrow">When it matters</p><h3 class="reasons-h">Why a valuation matters</h3></div></div>
  <div class="cols4 two rsn-list">${VA.reasons.map((x, i) => `<details class="rsn" open data-wide-open><summary><span class="duo-n">0${i + 1}</span><h3>${esc(x.h)}</h3></summary><p>${esc(x.p)}</p></details>`).join('')}</div>${foot}</div>
</section>`;
// the cash offer (her cash-offer copy): after the guide, away from the valuation (no cash offer beside an estimate)
// round 2b D27: its three ticks are lines from her own cash-offer copy and her phone number; no figure, no estimate (C46: no HTML comment ships)
const cashSection = r => `<section class="sec band-night cash" id="cash" aria-labelledby="cash-h">
  <div class="wrap form-wrap">
    <div class="form-side">
      <p class="eyebrow on-dark">Another way to sell</p>
      <h2 id="cash-h" data-r="lines">Cash offer</h2>
      <p class="lede${lc(D.cashOffer.lead)}">${esc(D.cashOffer.lead)}</p>
      <p>${T("valuation.cashSection.s01")}</p>
      <ul class="ticks co-ticks"><li>Fast, dependable solutions throughout the Bay Area</li><li>Fixer-uppers in any condition, purchased with cash</li><li>Prefer to talk? Call <a href="${TEL}">${PHONE}</a></li></ul>
    </div>
    <form class="form card-form" ${formAttr('cash-offer')} aria-label="Ask for a cash offer" novalidate>
      <p class="form-need">Name, the home’s address and an email or phone number are needed.</p>
      <div class="field"><label for="co-name">Full name</label><input id="co-name" name="name" autocomplete="name" required aria-required="true"></div>
      <div class="field"><label for="co-addr">Property address</label><input id="co-addr" name="address" autocomplete="street-address" required aria-required="true"></div>
      <div class="grid2"><div class="field"><label for="co-phone">Phone</label><input id="co-phone" name="phone" type="tel" autocomplete="tel"></div><div class="field"><label for="co-email">Email</label><input id="co-email" name="email" type="email" autocomplete="email"></div></div>
      ${consent(r)}${honeypot()}
      <button class="btn btn-ink" type="button" data-send>Ask for my cash offer ${ARROW}</button>
      ${status()}
    </form>
  </div>
</section>`;

// =====================================================================
// BUY AND SELL: the guides, with the sections that belong to them (v5)
// =====================================================================
// round 2 D22: no "Step n" eyebrow (the outline numeral and the index carry the number); one inline next step after the
// step named in nextAt; the seller's hero leads with the valuation
// round 2b D19: the guides get a pace. Some steps are full-bleed photo bands (100vh, her photo, the step's words at the
// foot on the left, pinned by stackify() while the next step slides over); the others hold one 52ch measure beside a
// 180 px outline numeral, with her photo in a fixed right column when the step has one. A compact numbered rail stays on
// the left edge (desktop) and only its colour changes for the step on screen. The last step is the page's closing band.
// bands: step -> photo index; pics: step -> photo index for the right column (her guide photos, g/<prefix>-<n>)
// v5: before (sections after the hero), after (step -> a section placed after that step), tail (after the last step);
// an href starting with "#" stays on the page
function guidePage({ file, sec, title, desc, g, imgPrefix, h1, crumb, eb, heroKey: hk, heroPos = '', heroAlt: ha = '', cta, heroAct = null, nextAt = null, bands = {}, pics = {}, before = () => '', after = {}, tail = () => '', ld = [], lede = '' }) {
  const steps = g.steps.filter(s => !s.last); const last = g.steps.find(s => s.last);
  const sq = t => esc(t).replace(/'/g, '’');   // curly apostrophes in step titles (5-guides 23)
  const nn = i => String(i + 1).padStart(2, '0');
  const go = (r, h) => h.startsWith('#') ? h : r + h;
  const next = (r, i) => nextAt && nextAt[0] === i + 1 ? `<p class="gnext"><a class="tlink" href="${go(r, nextAt[2])}">${nextAt[1]} ${ARROW}</a></p>` : '';
  const step = (r, s, i) => {
    // a step whose picture was dropped is the plain step (no band, no empty picture box)
    const has = k => !!M[`${imgPrefix}-${k}`], b = has(bands[i + 1]) ? bands[i + 1] : undefined, p = has(pics[i + 1]) ? pics[i + 1] : undefined;
    if (b !== undefined) return `<section class="gband" id="step-${i + 1}" aria-labelledby="gs-${i + 1}" data-pin>
  <div class="gband-media">${pic(r, `${imgPrefix}-${b}`, g.images[b]?.alt || '', { sizes: '100vw', max: 1600 })}</div>
  <div class="gband-in wrap"><p class="gnum" aria-hidden="true">${nn(i)}</p><h2 id="gs-${i + 1}" data-r="lines">${sq(s.h)}</h2><p class="gbody" data-r="up">${esc(s.p)}</p>${next(r, i)}</div>
</section>`;
    return `<section class="gstep${p !== undefined ? ' has-img' : ''}" id="step-${i + 1}" aria-labelledby="gs-${i + 1}">
  <div class="wrap gstep-in"><p class="gnum big" aria-hidden="true">${nn(i)}</p><div class="gcopy"><h2 id="gs-${i + 1}" data-r="lines">${sq(s.h)}</h2><p class="gbody" data-r="up">${esc(s.p)}</p>${next(r, i)}</div>${p !== undefined ? frame(r, `${imgPrefix}-${p}`, g.images[p]?.alt || '', { sizes: '(max-width: 899px) 100vw, 34vw', max: 1600, fcls: 'gpic' }) : ''}</div>
</section>`;
  };
  page({
    file, sec, over: true, title, desc, ld: [crumbLd([['Home'], [crumb]]), { '@context': 'https://schema.org', '@type': 'HowTo', name: g.heading.replace(/^A /, ''), step: steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.h, text: s.p })) }, ...ld],
    main: r => `
${photoHero(r, { key: hk, alt: ha || g.images[0]?.alt || '', pos: heroPos, crumbsHtml: crumbs(r, [['Home', ''], [crumb]], 'on-dark'), eb, h1, lede: lede || esc(g.intro), extra: `<p class="phero-act">${heroAct || `<a class="btn btn-paper" href="#guide">Start the guide ${ARROW}</a>`}</p>` })}
${before(r)}
<section class="sec-tight guide-index" id="guide" aria-labelledby="gi-h">
  <div class="wrap"><div class="sec-head"><div><p class="eyebrow">${sq(g.heading.replace(/^A /, ''))}</p><h2 id="gi-h" data-r="lines">The ${steps.length} steps, in order</h2></div></div>
  <nav class="guide-nav" aria-label="Steps"><ol>${steps.map((s, i) => `<li><a href="#step-${i + 1}"><span>${nn(i)}</span><em>${sq(s.h)}</em></a></li>`).join('')}</ol></nav></div>
</section>
<nav class="grail" aria-label="Step rail" data-grail><ol>${steps.map((s, i) => `<li><a href="#step-${i + 1}" title="${sq(s.h)}"><span>${nn(i)}</span></a></li>`).join('')}</ol></nav>
${steps.map((s, i) => step(r, s, i) + (after[i + 1] ? '\n' + after[i + 1](r) : '')).join('\n')}
${tail(r)}
${last ? ctaBand(r, { eb: 'The last step', h: sq(last.h.replace(/\s*!+$/, '')),   /* DSN-006: no exclamation mark in a heading */ p: esc(last.p), primary: `<a class="btn btn-paper" href="${go(r, cta[1])}">${cta[0]} ${ARROW}</a>` }) : ''}
`,
  });
}
// one sentence in her buyer's guide (step 4) says buyer agents "cost you nothing"; since 2024 buyers agree their agent's pay in writing, so that clause is dropped here.
D.buyersGuide.steps = D.buyersGuide.steps.map(s => /Choose a Real Estate Agent/.test(s.h) ? { ...s, p: s.p.replace(/Technically yes, but why would you when it costs you nothing for agents like us to take much of the stress off your shoulders\?/, 'Technically yes, but an agent takes much of the stress off your shoulders.') } : s);
// 2026-11-14 (the search check): the buyer's form, directly under the hero as the valuation request is on Sell (flow
// "buyer": area, budget and timing go with the lead as answers; nothing is promised in return). The hero's first button
// and the two "Talk to the agent" links of the guide go to it; the calculator's link moved from the hero to its side.
// links to the guides from /sell/ and /buy/ (PLAN.md), the footer's labels for them
const HV_CITIES = Object.keys(CITY).filter(HV_OK).sort();   // every city that has seo-pages/home-value/<slug>.md (J3 final: was a typed list of the first 11)
const GUIDE_H = { 'how-much-does-a-real-estate-agent-cost/': 'How much does a real estate agent cost in California?', 'sell-your-house-without-an-agent/': 'How to sell your house without an agent in California', 'first-time-home-buyer/': 'First-time home buyer guide', 'relocating/': T("guides.GUIDE_H.str") };
const moreGuides = (r, eb, list) => `<section class="sec-tight more-guides" aria-label="Guides ${eb.toLowerCase()}"><div class="wrap"><div class="prose"><p class="eyebrow">Guides ${eb.toLowerCase()}</p><ul>${list.map(u => `<li><a href="${r}${u}">${GUIDE_H[u]}</a></li>`).join('')}</ul></div></div></section>`;
const BUDGETS = ['Under $500,000', '$500,000 to $750,000', '$750,000 to $1,000,000', '$1,000,000 to $1,500,000', '$1,500,000 to $2,000,000', 'Over $2,000,000', 'Not sure yet'];
// B (P2-G2#6): /relocating/ asks where the visitor is moving from, and the form takes it (an answer, as area is)
const buyerSection = (r, { chips = '<li><a href="#guide">Buyer’s guide</a></li>' + (MOD('calculator') ? '<li><a href="#calc">Mortgage calculator</a></li>' : ''), from = false } = {}) => `<section class="sec band-stone buyer-ask" id="looking" aria-labelledby="look-h">
  <div class="wrap form-wrap">
    <div class="form-side"><p class="eyebrow">Buyers</p><h2 id="look-h" data-r="lines">${T("guides.buyerSection.s01")}</h2><p class="lede" data-r="up">Where you want to live, your budget and when you plan to move are enough to start.</p>
      <p class="eyebrow next-h">Or start here</p><ul class="chips">${chips}</ul></div>
    <form class="form card-form" ${formAttr('buyer')} aria-labelledby="look-h" novalidate>
      <input type="hidden" name="interest" value="Buying">
      <div class="grid2"><div class="field"><label for="b-name">Full name</label><input id="b-name" name="name" autocomplete="name"></div><div class="field"><label for="b-email">Email</label><input id="b-email" name="email" type="email" autocomplete="email"></div></div>
      <div class="grid2"><div class="field"><label for="b-phone">Phone</label><input id="b-phone" name="phone" type="tel" autocomplete="tel"></div><div class="field"><label for="b-area">Where are you looking?</label><select id="b-area" name="area" data-answer><option value="" disabled selected>Choose one</option>${Object.values(CITY).map(c => `<option>${esc(c.name)}</option>`).join('')}<option>Not sure yet</option></select></div></div>${from ? '\n      <div class="field"><label for="b-from">Where are you moving from?</label><input id="b-from" name="from" autocomplete="address-level2" data-answer></div>' : ''}
      <div class="grid2"><div class="field"><label for="b-budget">Budget</label><select id="b-budget" name="budget" data-answer><option value="" disabled selected>Choose one</option>${BUDGETS.map(b => `<option>${esc(b)}</option>`).join('')}</select></div><div class="field"><label for="b-timing">When do you plan to buy?</label><select id="b-timing" name="timing" data-answer><option value="" disabled selected>Choose one</option><option value="within-3-months">Within 3 months</option><option value="3-to-12-months">3 to 12 months</option><option value="just-planning">Just planning</option></select></div></div>
      <div class="field"><label for="b-msg">Message</label><textarea id="b-msg" name="message"></textarea></div>
      ${consent(r)}${honeypot()}
      <button class="btn btn-ink" type="button" data-send>Send message ${ARROW}</button>
      ${status()}
    </form>
  </div>
</section>`;
guidePage({ file: 'buy/index.html', sec: ROUTES.buy, title: T("guides.buyerSection.title"), desc: T("guides.buyerSection.desc"), g: D.buyersGuide, imgPrefix: 'g/buy', h1: T("guides.buyerSection.h1"), crumb: 'Buy', eb: 'Buy', heroKey: 'film/buy', heroPos: '35% 55%', heroAlt: T("guides.buyerSection.heroAlt"), cta: [T("guides.buyerSection.s02"), '#looking'], nextAt: [4, T("guides.buyerSection.s03"), '#looking'], heroAct: `<a class="btn btn-paper" href="#looking">${T("guides.buyerSection.s04", ARROW)}</a><a class="btn btn-ghost-light" href="#guide">Read the buyer’s guide</a>`, bands: { 1: 0, 4: 4, 7: 6, 10: 9 }, pics: { 2: 2, 3: 3, 5: 7, 6: 8, 8: 1 },
  lede: T("guides.buyerSection.lede"),   // C (F43)
  before: r => buyerSection(r), tail: r => intentChips(r, 'buy') + mlBand() + citiesBand(r, { eb: T("guides.buyerSection.eb"), head: 'Find your city' }) + moreGuides(r, 'For buyers', ['how-much-does-a-real-estate-agent-cost/', 'first-time-home-buyer/', 'relocating/']),
  after: { 2: r => calcBlock(r, { eb: 'Step 2, in numbers', p: 'Decide the monthly payment you are comfortable with before a lender sets the ceiling, including costs like HOA dues that renters often overlook. The numbers update as you type.', foot: `<p class="calc-link">${L.length ? `<a class="tlink" href="${r}properties/">Browse homes in your budget ${ARROW}</a>` : ''}<a class="tlink" href="${r}${ROUTES.calc}">The mortgage calculator page ${ARROW}</a></p>` }) } });
guidePage({ file: 'sell/index.html', sec: ROUTES.sell, title: T("guides.buyerSection.title_2"), desc: T("guides.buyerSection.desc_2"), g: D.sellersGuide, imgPrefix: 'g/sell', h1: T("guides.buyerSection.h1_2"), crumb: 'Sell', eb: 'Sell', heroKey: M['g/sell-4'] ? 'g/sell-4' : 'film/cash', heroPos: '50% 55%', heroAlt: 'Aerial view of a residential neighborhood with streets and tiled roofs', cta: ['Get my home valuation', '#value'], heroAct: `<a class="btn btn-paper" href="#value">Get my home valuation ${ARROW}</a><a class="btn btn-ghost-light" href="#guide">Read the seller’s guide</a>`, nextAt: [2, 'Get my home valuation', '#value'], bands: { 1: 0, 4: 6, 7: 3 }, pics: { 2: 2, 3: 1, 5: 5, 6: 7 },
  // owner 2026-10-23: the request form stays here (the seller's first step); "The basics" live on the home valuation page
  // only (one home for that copy, no second copy of it on Sell), and Sell links there
  before: r => valueSection(r, { more: `<a class="tlink" href="${r}${ROUTES.value}">How a home valuation works ${ARROW}</a>` }), tail: r => cashSection(r) + intentChips(r, 'sell') + hvChips(r) + citiesBand(r, { eb: T("guides.buyerSection.eb_2"), head: 'The city guides' }) + moreGuides(r, 'For sellers', ['how-much-does-a-real-estate-agent-cost/', 'sell-your-house-without-an-agent/']) });   // B (P2-H#6): the ten home-value pages

// =====================================================================
// HOME VALUATION and MORTGAGE CALCULATOR: pages of their own again (owner decision 2026-10-23, decisions log). Her live
// /home-valuation and /mortgage-calculator rank for the home-value searches and the calculator is the research's first
// linkable asset, so they keep their addresses (no redirect). Same components as Sell (#value) and Buy (#calc).
// Copy: her own pages in the backup (pages/home-valuation, pages/mortgage-calculator, 2026-10-17), set in the site's voice.
// =====================================================================
page({
  file: 'home-valuation/index.html', sec: ROUTES.value, over: true,
  title: T("mortgage.buyerSection.title"),
  desc: T("mortgage.buyerSection.desc"),
  main: r => `
${photoHero(r, { key: 'film/value', alt: T("mortgage.buyerSection.alt"), pos: '50% 50%', crumbsHtml: crumbs(r, [['Home', ''], ['Sell', ROUTES.sell], ['Home valuation']], 'on-dark'), eb: 'Sell', h1: T("mortgage.buyerSection.h1"), short: true, lede: T("mortgage.buyerSection.lede"), extra: `<p class="phero-act"><a class="btn btn-paper" href="#value">Get my home valuation ${ARROW}</a><a class="btn btn-ghost-light" href="#basics">How a valuation works</a></p>` })}
${valueSection(r, { more: `<a class="tlink" href="#basics">How a home valuation works ${ARROW}</a>` })}
${basicsSection(r, { foot: `<p class="calc-link"><a class="tlink" href="${r}${ROUTES.sguide}">The seller’s guide, step by step ${ARROW}</a></p>` })}
<section class="sec-tight hv-cities" aria-labelledby="hvc-h"><div class="wrap"><p class="eyebrow">By city</p><h2 id="hvc-h">Home values by city</h2><ul class="chips">${HV_CITIES.map(s => `<li><a href="${r}home-valuation/${s}/">${CITY[s].name}</a></li>`).join('')}</ul></div></section>
${ctaBand(r, { eb: 'Prefer to talk?', h: 'Talk through your home’s value', p: T("mortgage.buyerSection.p"), primary: `<a class="btn btn-paper" href="${TEL}">Call ${PHONE} ${ARROW}</a>` })}
`,
});

// =====================================================================
// the 14 new search pages of seo-pages/PLAN.md, their text from seo-pages/. Each has one
// canonical (page()), one lead form, its sources and read dates, and a typographic head: the D07 guard keeps every hero
// photo to one page, and no 14 unused wide photos of hers are left (the head's ruling is asked in the report).
// =====================================================================
const seoHead = (r, f, trail, eb, o = {}) => plainHead(r, { crumbsHtml: crumbs(r, trail), eb, h1: o.city ? esc(f.h1 || f.fm.h1).split(o.city).join(o.city.replace(/ /g, '&nbsp;')) : esc(f.h1 || f.fm.h1), lede: o.lede || curly(inline(f.lede, r)), ledeSeal: o.seal || '', extra: (o.city ? `<p class="ihead-meta byline">${bylineHtml(o.byDate !== false)}</p>` : '') + (o.extra || '') });   // the visible byline of every city page (a home-value page shows its own data date, so its byline has none)
const prose = (html, cls = 'sec', seal = '') => `<section class="${cls}"><div class="wrap"><div class="prose"${seal ? ` data-seal="${seal}"` : ''}>${html}</div></div></section>`;
// B: the date a page's figures were read or its text last changed ("status: written YYYY-MM-DD", "updated: ...")
const ymd = (f, k) => { const m = /(20\d\d-\d\d-\d\d)/.exec(f.fm[k] || ''); return m ? m[1] : ''; };
const longDate = d => { const [y, m, dd] = d.split('-'); return `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m - 1]} ${+dd}, ${y}`; };
// B (P2-H#1, H#2): the glance list read into figures (Zillow: every home; Redfin: the homes that sold), set as a grid,
// and the answer first: the hero's first sentence gives the city's typical value and median sale
const hvStats = (body, where) => { const out = { Zillow: [], Redfin: [] }; let src = 'Zillow';
  for (const it of body.split('\n').filter(l => l.startsWith('- ')).map(l => l.slice(2))) { if (/\(Redfin\)/.test(it)) src = 'Redfin';
    for (const part of it.replace(/\s*\((?:Zillow|Redfin)\)/, '').split(/\.\s+(?=Change in five years:)/)) {
      const m = /^([^:]+):\s*(?:\*\*([^*]+)\*\*|(\$[\d,]+))\s*(.*)$/.exec(part); if (!m) throw new Error(`${where}: a figure line not read: ${part}`);
      out[src].push({ k: m[1], v: m[2] || m[3], n: m[4].replace(/^[,.]\s*/, '').replace(/\.$/, '') }); } }
  return out; };
const hvGrid = st => `<div class="hv-stats" data-seal="cityFacts">${[['Zillow', 'Zillow: every home, sold or not'], ['Redfin', 'Redfin: the homes that sold']].filter(([k]) => st[k].length).map(([k, h]) => `<div class="hv-group"><p class="eyebrow">${h}</p><div class="hv-grid">${st[k].map(x => `<div class="hv-stat"><p class="hv-k">${curly(esc(x.k))}</p><p class="hv-v">${esc(x.v)}</p>${x.n ? `<p class="hv-n">${curly(esc(x.n))}</p>` : ''}</div>`).join('')}</div></div>`).join('')}</div>`;
// B (P2-H#6): every home-value page links the other nine, and /sell/ links all ten
// C (F18): the 11 city guides by valley, for /buy/, /sell/, /about/ and /blog/ (a declaration, as hvChips)
function citiesBand(r, { id = 'cb-h', eb = T("intent.citiesBand.s01"), head = `The ${numWord(nCities())} cities, by valley`, extra = '' } = {}) { return `<section class="sec-tight cities-band" aria-labelledby="${id}"><div class="wrap"><p class="eyebrow">${eb}</p><h2 id="${id}">${head}</h2><div class="cb-row">${shownValleys().map(({ name: v }) => `<div class="cb-v"><p class="cb-vh">${v}</p><ul class="chips">${Object.entries(CITY).filter(([, c]) => c.v === v).map(([s, c]) => `<li><a href="${r}neighborhoods/${s}/">${c.name}</a></li>`).join('')}</ul></div>`).join('')}</div>${extra}</div></section>`; }
function hvChips(r, except = '', id = 'hvc-h', eb = 'By city', head = 'Home values by city') { return `<section class="sec-tight hv-cities" aria-labelledby="${id}"><div class="wrap"><p class="eyebrow">${eb}</p><h2 id="${id}">${head}</h2><ul class="chips">${HV_CITIES.filter(s => s !== except).map(s => `<li><a href="${r}home-valuation/${s}/">${CITY[s].name}</a></li>`).join('')}</ul></div></section>`; }   // a declaration: /sell/ is built above this line
// merge (2026-11-25): a home-value page rewritten to the new-group bar (question H2s, fact tokens; L3 writers)
// has no glance list: its figures come from data/market.json as a fact grid, as on the sell and buy pages
function hvNew(s, f, c) {
  const g = facts(s, 'value', 'cityFacts'), a = cityAnswer(s, c.name), used = new Set([...f.used, ...g.used, ...a.used]), read0 = ymd(f, 'status');
  if (!read0) throw new Error(`seo-pages/home-value/${s}.md: no read date`);
  page({
    file: `home-valuation/${s}/index.html`, noindex: HELD_NOINDEX.has(`home-valuation/${s}/`), sec: ROUTES.value, title: f.fm.title, wholeTitle: true, desc: f.fm.meta, bodyClass: 'seo-page', dates: true, band: cityPicKey(s),
    ld: [{ '@type': 'WebPage', datePublished: read0, dateModified: read0 }],
    main: r => `
${seoHead(r, f, [['Home', ''], ['Sell', ROUTES.sell], ['Home valuation', ROUTES.value], [c.name]], 'Home value', { city: c.name, byDate: false, seal: 'cityLede', lede: `${a.html} ${curly(inline(f.lede, r))}`, extra: `<p class="ihead-meta"><span data-fact="date.updated" data-value="${read0}"><time datetime="${read0}">Updated ${longDate(read0)}</time></span> <span aria-hidden="true">·</span> figures from Zillow and Redfin</p><p class="ihead-act"><a class="btn btn-ink" href="#value">Get my home valuation ${ARROW}</a></p>` })}
<section class="sec"><div class="wrap"><h2 class="hv-h">${c.name} home values in numbers</h2>${g.html}</div></section>
${prose(md(f.body, r) + hvShared(c.name, r) + sourceLine(used, r), 'sec', 'cityProse')}
${valueSection(r, { city: c.name, eb: 'Free home valuation', h: `What is your ${nb(c.name)} home worth?`, more: `<a class="tlink" href="${r}${ROUTES.value}#basics">How a home valuation works ${ARROW}</a>` })}
${hvChips(r, s, 'hvn-h', 'Nearby', 'Home values in the other cities')}
`,
  });
}
for (const s of HV_CITIES) {
  const f = seoFile(`home-value/${s}.md`), c = CITY[s], [, glance, read, more] = sections(f.body);
  if (!more || !/at a glance/.test(glance?.h || '') || !/numbers say/.test(read?.h || '') || !/^More on/.test(more.h)) { hvNew(s, f, c); continue; }
  if (!more || !/at a glance/.test(glance.h) || !/numbers say/.test(read.h) || !/^More on/.test(more.h)) throw new Error(`seo-pages/home-value/${s}.md: not the frame of _shared.md`);
  const st = hvStats(glance.body, `seo-pages/home-value/${s}.md`), read0 = ymd(f, 'status');
  const zt = st.Zillow.find(x => /^Typical home value/.test(x.k)), rm = st.Redfin.find(x => /^Median sale price/.test(x.k)), rs = st.Redfin.find(x => /^Homes sold/.test(x.k));
  if (!zt || !rm || !rs || !read0) throw new Error(`seo-pages/home-value/${s}.md: no typical value, median sale, sales period or read date`);
  const answer = `${c.name}’s typical home value is ${zt.v} (Zillow, ${zt.k.replace(/^Typical home value,\s*/, '')}), and the median sale price from ${rs.k.replace(/^Homes sold,\s*/, '')} was ${rm.v} (Redfin).`;
  page({
    file: `home-valuation/${s}/index.html`, noindex: HELD_NOINDEX.has(`home-valuation/${s}/`), sec: ROUTES.value, title: f.fm.title, wholeTitle: true, desc: f.fm.meta, bodyClass: 'seo-page', dates: true, band: cityPicKey(s),
    ld: [{ '@type': 'WebPage', datePublished: read0, dateModified: read0 }],
    main: r => `
${seoHead(r, f, [['Home', ''], ['Sell', ROUTES.sell], ['Home valuation', ROUTES.value], [c.name]], 'Home value', { city: c.name, byDate: false, seal: 'cityLede', lede: `${esc(answer)} ${curly(inline(f.lede, r))}`, extra: `<p class="ihead-meta"><span data-fact="date.updated" data-value="${read0}"><time datetime="${read0}">Updated ${longDate(read0)}</time></span> <span aria-hidden="true">·</span> figures from Zillow and Redfin</p><p class="ihead-act"><a class="btn btn-ink" href="#value">Get my home valuation ${ARROW}</a></p>` })}
<section class="sec"><div class="wrap"><h2 class="hv-h">${curly(esc(glance.h))}</h2>${hvGrid(st)}</div></section>
${prose(md(read.body, r) + md(more.body, r) + hvShared(c.name, r) + sourceLine(new Set(['zillow', 'redfin', ...f.used]), r), 'sec', 'cityProse')}
${valueSection(r, { city: c.name, eb: 'Free home valuation', h: `What is your ${nb(c.name)} home worth?`, more: `<a class="tlink" href="${r}${ROUTES.value}#basics">How a home valuation works ${ARROW}</a>` })}
${hvChips(r, s, 'hvn-h', 'Nearby', 'Home values in the other cities')}
`,
  });
}
// the city x intent pages, sell and buy, one per
// seo-pages/<intent>/<city>.md that exists (an absent file is no page). Each links up to its hub and across to its city page;
// its figures are data facts from data/market.json (seoFile draws the file's tokens, facts() the grid), with their source line.
for (const intent of INTENTS) for (const s of Object.keys(CITY)) {
  const f = seoFile(`${intent}/${s}.md`, { optional: true });
  if (!f) continue;
  const c = CITY[s], g = facts(s, intent, 'cityFacts'), used = new Set([...f.used, ...g.used]);
  const hub = intent === 'sell' ? ROUTES.sell : ROUTES.buy, Hub = intent === 'sell' ? 'Sell' : 'Buy', doing = intent === 'sell' ? 'selling' : 'buying';
  page({
    file: `${intent}/${s}/index.html`, noindex: HELD_NOINDEX.has(`${intent}/${s}/`), sec: hub, keyTo: intent === 'sell' && HV_OK(s) ? `home-valuation/${s}/` : '', title: f.fm.title, desc: f.fm.meta, bodyClass: 'seo-page', dates: true, band: cityPicKey(s),
    // no Service node (head decision 11:39, refute-B C11): no node names the brand as a provider
    main: r => `
${seoHead(r, f, [['Home', ''], [Hub, hub], [c.name]], Hub, { city: c.name, seal: 'cityLede' })}
<section class="sec"><div class="wrap"><h2 class="hv-h">${c.name} in numbers</h2>${g.html}</div></section>
${prose(md(f.body, r) + sourceLine(used, r), 'sec', 'cityProse')}
${askBand(r, { flow: 'city', p: intent === 'sell' ? 'sl' : 'by', cls: 'sec band-stone city-ask', u: Math.max(12, c.name.length + 6), head: `${T("intent.hub.s01")}<span class="ask-nw">about ${c.name}</span>`, lede: `${T("intent.hub.s02", intent, c.name)}`, hidden: `<input type="hidden" name="city" value="${esc(c.name)}" data-answer>` })}
<section class="sec-tight hv-cities intent-up" aria-labelledby="iu-h"><div class="wrap"><p class="eyebrow">More</p><h2 id="iu-h">${c.name} and the ${doing} guide</h2><ul class="chips"><li><a href="${r}neighborhoods/${s}/">${T("intent.hub.s03", c.name)}</a></li>${HV_OK(s) ? `<li><a href="${r}home-valuation/${s}/">Home values in ${c.name}</a></li>` : ''}<li><a href="${r}${hub}">The ${intent === 'sell' ? 'seller' : 'buyer'}’s guide</a></li>${intent === 'buy' ? `<li>${mlLink(c.name, '')}</li>` : ''}</ul></div></section>
`,
  });
}
// an old post that becomes a same-topic page at its SAME old address. One file per
// page, seo-pages/posts/<slug>.md, front matter url: <the exact old path> (and city: <slug> for its fact tokens). It is
// written at <path>/index.html (as the articles are), so it is in the sitemap and _redirects gives it no rule (served()).
const POSTS_DIR = path.join(PACK_DIR, 'seo-pages', 'posts');
for (const n of (fs.existsSync(POSTS_DIR) ? fs.readdirSync(POSTS_DIR).filter(x => x.endsWith('.md')).sort().map(x => `posts/${x}`) : []).concat(MARKET.map(m => m.n))) {
  const mp = MARKET.find(m => m.n === n), f = mp ? mp.f : seoFile(n), url = f.fm.url || '';
  const srcOf = r => (mp ? withMarket(mp.snap, () => sourceLine(f.used, r)) : sourceLine(f.used, r));
  if (!/^\/[a-z0-9][a-z0-9-]*(\/[a-z0-9][a-z0-9-]*)*\/?$/.test(url)) throw new Error(`seo-pages/${n}: url "${url}" is not a site path`);
  const file = `${url.replace(/^\/+|\/+$/g, '')}/index.html`;
  if (written.includes(file)) throw new Error(`seo-pages/${n}: ${url} is already a page of this build`);
  const cs = f.fm.city && CITY[f.fm.city] ? f.fm.city : '', c = cs ? CITY[cs] : null, d = ymd(f, 'updated') || ymd(f, 'status'), head = f.h1 || f.fm.h1 || f.fm.title;
  if (!d) throw new Error(`seo-pages/${n}: no date (front matter "status: written YYYY-MM-DD" or "updated: YYYY-MM-DD")`);
  // the article frame of the rewritten posts (launch-check F5, F26): body with links to her pages, BlogPosting. Head 12:49: the agent did
  // not write these, so the author is the site's own Organization node (with its url) and the byline names the brokerage, never her
  // (C14, head ruling 2026-11-25: until the agent confirms she wrote them)
  const next = `<p class="art-next">${c ? `More on ${c.name}: <a href="{{R}}neighborhoods/${cs}/">${T("intent.next.s01", c.name)}</a>${HV_OK(cs) ? ` and <a href="{{R}}home-valuation/${cs}/">home values in ${c.name}</a>` : ` and <a href="{{R}}sell/">the seller’s guide</a>`}.` : `Read <a href="{{R}}buy/">the buyer’s guide</a> and <a href="{{R}}sell/">the seller’s guide</a>.`}</p>`;
  // C17: the sitemap date of a post is its dateModified (the date its own text last changed, from the ledger; never before the post date)
  const modIso = artStamp(file, [head, f.lede || '', md(f.body, ''), srcOf(''), next], d), mod = modIso.slice(0, 10);
  // C18 (SE-105, head 2026-11-26): the share picture is shown in <main> as a figure (alt, width and height), as the 31 articles do
  const ogKey = cs ? (M[`r/${cs}`] ? `r/${cs}` : M[`n/${cs}`] ? `n/${cs}` : '') : '';
  const ogFig = r => ogKey ? `<figure class="art-fig">${frame(r, ogKey, ogKey.startsWith('r/') ? heroAlt(cs) : (D.neighborhoods.find(x => x.slug === cs)?.hero?.alt) || '', { sizes: '(max-width: 999px) 100vw, 60vw', max: 99999 })}<figcaption>${T("intent.ogFig.s01", c.name)}</figcaption></figure>` : '';
  const withFig = (h, r) => { const i = h.indexOf('</p>'); return i < 0 ? ogFig(r) + h : h.slice(0, i + 4) + ogFig(r) + h.slice(i + 4); };
  if (file.startsWith('blog/')) { POST_ISO[file] = modIso; FEED.push({ file, title: head, desc: f.fm.meta, pub: d }); }   // F26
  page({
    file, sec: 'blog/', title: f.fm.title, desc: f.fm.meta, bodyClass: 'article', wholeTitle: true,
    // C28, C42: a topic photo of the post's city, 1200 px or wider, is the share image (as the 31 articles do); the first body image is the 700 px headshot
    ogImage: ogKey ? (m => m.src[1920] || m.src[1600] || '')(M[ogKey]) : '',
    ld: [{ '@context': 'https://schema.org', '@type': 'BlogPosting', headline: head, datePublished: d, dateModified: mod, author: { '@type': 'Organization', '@id': `${ORIGIN}/#organization`, name: T("intent.i.name"), url: `${ORIGIN}/` }, publisher: { '@type': 'Organization', name: T("intent.i.name_2") } }],
    main: r => `
<article>
  <header class="art-hero typo"><span class="art-contour" aria-hidden="true"></span>
    <div class="art-hero-in wrap">${crumbs(r, [['Home', ''], ['Journal', 'blog/'], [curly(esc(head))]], 'on-dark')}<p class="eyebrow on-dark">${c ? `<a href="${r}neighborhoods/${cs}/">${c.name}</a>` : 'Journal'}</p><h1 id="h1" class="art-h" data-r="hero">${esc(head)}</h1></div>
  </header>
  <div class="wrap art-head">${f.lede ? `<p class="art-dek${lc(f.lede)}">${curly(inline(f.lede, r))}</p>` : ''}<p class="art-meta">By <a href="${r}">${T("intent.i.s03")}</a> <span aria-hidden="true">·</span> <time datetime="${d}">${longDate(d)}</time>${mod > d ? ` <span aria-hidden="true">·</span> <time datetime="${mod}">Updated ${longDate(mod)}</time>` : ''}</p>${artToc(md(f.body, r))}</div>
  <div class="wrap art-grid">
    <div class="prose art-body">${withFig(md(f.body, r), r) + srcOf(r) + next.replace(/\{\{R\}\}/g, r)}</div>
    <aside class="art-side"><div class="pd-sticky">${agentCard(r, { compact: true })}<a class="btn btn-ink btn-block" href="${r}contact-us/">${T("intent.i.s04", ARROW)}</a>${c ? `<a class="btn btn-line btn-block" href="${r}neighborhoods/${cs}/">${c.name} guide</a>` : ''}</div></aside>
  </div>
</article>
${askForm(r, head, c ? { head: `${T("intent.i.s01")}<span class="ask-nw">about ${c.name}</span>`, lede: `${T("intent.i.s02", c.name)}`, u: Math.max(12, c.name.length + 6) } : {})}
`,
  });
}
// B: the four guides. Under the H1: the author and the date (and Article data), the page's own action, and "On this
// page" (P2-Q1#6, Q2#2, Q2#6, G1#1, G1#2, G1#4, G2#7, G2#8); on the laptop the text keeps a reading measure and the right
// column holds the list, the agent and the action while the text runs (P2-Q1#8, Q1#9, Q2#9, G1#10, G2#10)
const SEO_PAGES = [
  { file: 'how-much-does-a-real-estate-agent-cost/index.html', src: 'questions/realtor-cost.md', sec: '', trail: [['Home', ''], ['Agent cost']], act: [T("intent.SEO_PAGES.s01"), '#ask'], form: r => askForm(r, 'How much does a real estate agent cost in California?', { head: (T("intent.SEO_PAGES.head") + '<span class="ask-nw">her fee</span>'), lede: T("intent.SEO_PAGES.lede"), u: 12 }) },
  { file: 'sell-your-house-without-an-agent/index.html', src: 'questions/sell-without-agent.md', sec: ROUTES.sell, trail: [['Home', ''], ['Sell', ROUTES.sell], ['Without an agent']], act: ['Get a price for your home', '#value'], form: r => valueSection(r, { eb: 'Step 1, done for you', h: 'Get your price right before you list', lede: T("intent.SEO_PAGES.lede_2"), more: `<a class="tlink" href="${r}${ROUTES.value}">How a home valuation works ${ARROW}</a>` }) },
  { file: 'first-time-home-buyer/index.html', src: 'guides/first-time-buyer.md', sec: ROUTES.buy, trail: [['Home', ''], ['Buy', ROUTES.buy], ['First-time buyers']], act: [T("intent.SEO_PAGES.s02"), '#looking'], form: r => buyerSection(r, { chips: `<li><a href="${r}buy/#guide">Buyer’s guide</a></li>${MOD('calculator') ? `<li><a href="${r}${ROUTES.calc}">Mortgage calculator</a></li>` : ''}` }) },
  { file: 'relocating/index.html', src: 'guides/relocating.md', sec: ROUTES.buy, trail: [['Home', ''], ['Buy', ROUTES.buy], ['Relocating']], act: [T("intent.SEO_PAGES.s03"), '#looking'], form: r => buyerSection(r, { from: true, chips: `<li><a href="${r}neighborhoods/">The ${numWord(nCities())} cities</a></li>${MARKET_NEW ? `<li><a href="${marketHref(r)}">${esc(MARKET_NEW.fm.h1 || MARKET_NEW.fm.title)}</a></li>` : ''}${MOD('calculator') ? `<li><a href="${r}${ROUTES.calc}">Mortgage calculator</a></li>` : ''}` }) },
];
// the article flow's enquiry band (as on her articles), the page's question sent with the lead as its answer
function askForm(r, topic, o = {}) { return askBand(r, { flow: 'article', p: 'ar', cls: 'sec band-stone city-ask', u: o.u || 13, head: o.head || (T("intent.askForm.s01") + '<span class="ask-nw">a message</span>'), lede: o.lede || T("intent.askForm.s02"), hidden: `<input type="hidden" name="article" value="${esc(topic)}" data-answer>` }); }
for (const p of SEO_PAGES) {
  const f = seoFile(p.src), cut = f.body.search(/^## Sources$/m);
  if (cut < 0) throw new Error(`seo-pages/${p.src}: no "## Sources"`);
  const pub = ymd(f, 'status'), upd = ymd(f, 'updated') || pub;
  if (!pub) throw new Error(`seo-pages/${p.src}: no "status: written YYYY-MM-DD"`);
  const heads = [...md(f.body.slice(0, cut), '').matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)].map(([, id, h]) => [id, h.replace(/<[^>]+>/g, '')]);
  const list = cls => `<nav class="${cls}" aria-label="On this page">${cls === 'otp' ? '<details><summary>On this page</summary>' : '<p class="eyebrow">On this page</p>'}<ol>${heads.map(([id, h]) => `<li><a href="#${id}">${h}</a></li>`).join('')}</ol>${cls === 'otp' ? '</details>' : ''}</nav>`;
  page({
    file: p.file, sec: p.sec, title: f.fm.title, wholeTitle: true, desc: f.fm.meta, bodyClass: 'seo-page',
    ld: [{ '@type': 'Article', headline: f.h1 || f.fm.h1, datePublished: pub, dateModified: upd, author: { '@type': 'Organization', '@id': `${ORIGIN}/#organization`, name: T("intent.list.name"), url: `${ORIGIN}/` } }],   // F5 (head 2026-11-26): no source shows she wrote them
    main: r => `
${seoHead(r, f, p.trail, 'Guide', { extra: `<p class="ihead-meta">By <a href="${r}">${T("intent.list.s01")}</a> <span aria-hidden="true">·</span> <time datetime="${upd}">Updated ${longDate(upd)}</time></p><p class="ihead-act"><a class="btn btn-ink" href="${p.act[1]}">${p.act[0]} ${ARROW}</a></p>${list('otp')}` })}
<section class="sec"><div class="wrap seo-split"><div class="prose">${md(f.body.slice(0, cut), r)}</div><aside class="seo-aside d-only"><div class="pd-sticky">${list('otp-side')}<p class="seo-who"><span class="agent-name">${T("intent.list.s02")}</span>${T("intent.list.s03")}<br><a href="${TEL}">${PHONE}</a></p><a class="btn btn-ink btn-block" href="${p.act[1]}">${p.act[0]} ${ARROW}</a></div></aside></div></section>
${p.form(r)}
${prose(md(f.body.slice(cut), r), 'sec-tight seo-sources')}
`,
  });
}

// her buyer's guide steps on budget and prequalifying (her words), shortened to their opening sentences with a link to the
// full step on Buy, so the guide's text is not repeated in full on a second page
const firstSentences = (s, n = 2) => (String(s).match(/[^.!?]+[.!?]+(\s|$)/g) || [s]).slice(0, n).join('').trim();
const BUDGET_STEPS = [2, 3].map(n => ({ n, ...D.buyersGuide.steps[n - 1] }));
if (MOD('calculator')) page({
  file: 'mortgage-calculator/index.html', sec: ROUTES.calc,
  title: T("intent.BUDGET_STEPS.title"),
  desc: 'Estimate a monthly mortgage payment for a California home: principal and interest, property tax, insurance and HOA dues. The numbers update as you type.',
  // C30 (SE-101): no WebApplication node here: Google's Software App result needs offers and a rating or review, and this page has
  // neither to state. The page is described by its WebPage and BreadcrumbList nodes.
  main: r => `
${calcBlock(r, { h1: true, crumbsHtml: crumbs(r, [['Home', ''], ['Buy', ROUTES.buy], ['Mortgage calculator']]), eb: 'Buy', h: 'California mortgage calculator', p: 'Estimate your mortgage payment: principal and interest, taxes, insurance and HOA dues. It updates as you type; nothing you enter is sent.', act: `<p class="calc-act"><a class="btn btn-paper" href="${r}contact-us/">${T("intent.BUDGET_STEPS.s01", ARROW)}</a>${LAUNCH && MOD('chat') ? `<button type="button" class="btn btn-ghost-light" data-chat-open data-chat-src="${r}${V.chat}" aria-haspopup="dialog">Plan a call</button>` : ''}</p>`, foot: `<p class="calc-link">${L.length ? `<a class="tlink" href="${r}properties/">Browse homes in your budget ${ARROW}</a>` : ''}<a class="tlink" href="${r}${ROUTES.buy}">The buyer’s guide ${ARROW}</a></p>` })}
<section class="sec-tight calc-how" aria-labelledby="how-h">
  <div class="wrap"><div class="prose"><p class="eyebrow">The method</p><h2 id="how-h">How the estimate works</h2>
    <p>The loan is the home price less your down payment. Principal and interest is the standard fixed-rate payment on that loan, over the term you choose, at the rate you enter.</p>
    <p>Property tax is the price times the yearly rate you enter, divided by twelve. Insurance is the yearly amount divided by twelve, and HOA dues are added as you enter them.</p>
    <p>With less than 20% down, lenders usually add mortgage insurance. The estimate shows it at an example 0.5% of the loan a year; your lender quotes the real figure.</p>
    <p>${T("intent.BUDGET_STEPS.s02")}</p></div></div>
</section>
<section class="sec" aria-labelledby="budget-h">
  <div class="wrap"><div class="sec-head"><div><p class="eyebrow">Before you talk to a lender</p><h2 id="budget-h" data-r="lines">Set the budget first</h2></div></div>
  <div class="duo helps" data-r="stagger">${BUDGET_STEPS.map(s => `<div><p class="duo-n">${String(s.n).padStart(2, '0')}</p><h3>${esc(s.h)}</h3><p>${esc(firstSentences(s.p))}</p><p><a class="tlink" href="${r}${ROUTES.buy}#step-${s.n}">Read step ${s.n} of the buyer’s guide ${ARROW}</a></p></div>`).join('')}</div></div>
</section>
`,
});

// =====================================================================
// ABOUT: her story and film, the team (#team), every testimonial (#reviews), her credentials (v5)
// =====================================================================
page({
  file: 'about/index.html', sec: ROUTES.about, bodyClass: 'profile',
  title: T("about.BUDGET_STEPS.title"),
  // the search snippet names only what the page shows: no review, no "what clients say"; no credentials strip, no "her credentials"
  desc: `${T("about.BUDGET_STEPS.s01", (a => a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0])(['her story', 'her approach', ...(D.testimonials.length ? ['what clients say'] : []), ...(D.awards.length ? ['her credentials'] : [])]), numWord(nValleys()))}`,
  ld: [crumbLd([['Home'], ['About']]), { '@context': 'https://schema.org', '@type': 'Person', name: T("about.BUDGET_STEPS.name"), jobTitle: 'Real Estate Advisor', worksFor: { '@type': 'Organization', name: T("about.BUDGET_STEPS.name_2") }, telephone: PHONE_LD, email: EMAIL, sameAs: [need('social.instagram'), need('social.facebook')] }],
  main: r => `
<section class="profile-top" aria-labelledby="h1">
  <div class="profile-img">${frame(r, 'm/agentBg', T("about.BUDGET_STEPS.s04"), { sizes: '(max-width: 900px) 100vw, 50vw', eager: true, max: 1600, attrs: 'data-h' })}</div>
  <div class="profile-copy">
    ${crumbs(r, [['Home', ''], ['About']])}
    <p class="eyebrow">${T("about.BUDGET_STEPS.s12")}</p>
    <h1 id="h1" class="profile-h" data-r="hero"><span class="hn">${T("about.BUDGET_STEPS.s13")}</span> <span class="hn">${T("about.BUDGET_STEPS.s14")}</span> <span class="h1-sub">${T("about.BUDGET_STEPS.s15")}</span></h1>
    <p class="role" data-r="up">Real Estate Advisor. Over twenty years of financial expertise, applied to buying and selling homes across ${numWord(nValleys())} valleys.</p>
    <ul class="contact-lines" data-r="up"><li><span class="k">Phone</span><a class="v" href="${TEL}">${PHONE}</a></li><li><span class="k">Email</span><a class="v" href="mailto:${EMAIL}">${EMAIL}</a></li></ul>
    <div class="actions pair" data-r="up"><a class="btn btn-ink" href="${r}contact-us/">${T("about.BUDGET_STEPS.s16", ARROW)}</a><a class="btn btn-line" href="${r}${ROUTES.value}">Get a home valuation</a></div>
    <p class="about-jump"><a href="#approach">Her approach</a>${D.testimonials.length ? '<span aria-hidden="true">·</span><a href="#reviews">Testimonials</a>' : ''}${D.awards.length ? '<span aria-hidden="true">·</span><a href="#credentials">Credentials</a>' : ''}</p>
  </div>
</section>
<section class="sec band-stone" aria-labelledby="know-h">
  <div class="wrap split rev story">
    <div class="split-copy prose"><p class="eyebrow">Her story</p><h2 id="know-h" data-r="lines">Get to know me</h2>${D.bioFull.map((p, i) => `<p${i === 0 ? ' class="lede-serif"' : ''}>${esc(p)}</p>`).join('')}</div>
    <div class="portrait-pair">${frame(r, 'm/portraitDress', T("about.BUDGET_STEPS.s05"), { sizes: '(max-width: 900px) 50vw, 22vw', max: 1200 })}${frame(r, 'm/portraitTeal', T("about.BUDGET_STEPS.s06"), { sizes: '(max-width: 900px) 50vw, 22vw', max: 1200, fcls: 'drop' })}</div>
  </div>
</section>
${MOD('film') ? `<section class="band-night sec" aria-labelledby="vid-h">
  <div class="wrap split top">
    <div class="split-copy"><p class="eyebrow on-dark">Film</p><h2 id="vid-h" data-r="lines">From valley <em>to</em> valley</h2><p class="muted-dark">A short film across her valleys. Press play.</p></div>
    <div class="vid" data-vid><video class="profile-vid" controls muted preload="none" playsinline poster="${src(r, 'm/videoPoster', 800)}"><source src="${r}${M['file/video.webm'].src[0]}" type="video/webm"><source src="${r}${M['file/video.mp4'].src[0]}" type="video/mp4">Your browser cannot play this video.</video></div>
  </div>
</section>` : ''}
<section class="sec" id="approach" aria-labelledby="ap-h"><span id="team"></span>
  <div class="wrap split top${M['m/team2'] ? '' : ' one'}">
    <div class="split-copy"><p class="eyebrow">Her approach</p><h2 id="ap-h" data-r="lines">${T("about.BUDGET_STEPS.s17")}</h2><dl class="approach">${D.approach.map((a, i) => `<div><dt><span>0${i + 1}</span>${esc(a.k)}</dt><dd>${esc(a.v.replace('{{reach}}', reachSay()))}</dd></div>`).join('')}</dl></div>
    ${M['m/team2'] ? `<div class="split-media media-pair">${frame(r, 'm/team2', 'Vineyard rows under dramatic clouds with rolling hills behind', { sizes: '(max-width: 900px) 100vw, 45vw', max: 1600, par: '0.08' })}${frame(r, 'm/portraitPinkSeated', T("about.BUDGET_STEPS.s07"), { sizes: '(max-width: 900px) 100vw, 45vw', max: 1200, fcls: 'mp-2' })}</div>` : ''}
  </div>
</section>
${citiesBand(r, { id: 'reach-h', eb: 'Geographic reach', head: `${T("about.BUDGET_STEPS.s08", numWord(nCities()))}`, extra: `<p class="cb-more"><a class="tlink" href="${r}${ROUTES.buy}">${T("about.BUDGET_STEPS.s09", ARROW)}</a><a class="tlink" href="${r}${ROUTES.sell}">${T("about.BUDGET_STEPS.s10", ARROW)}</a></p>` })}
<section class="sec band-stone" aria-labelledby="helps-h">
  <div class="wrap"><div class="sec-head"><div><p class="eyebrow">How she helps</p><h2 id="helps-h" data-r="lines">Buyers and sellers</h2></div><p class="${lc(D.helps[2] || '').trim()}">${esc(D.helps[2] || '')}</p></div>
  <div class="duo helps" data-r="stagger">${D.helps.slice(0, 2).map((h, i) => { const [k, ...v] = h.split(':'); return `<div><p class="duo-n">0${i + 1}</p><h3>${esc(k)}</h3><p>${esc(v.join(':').trim())}</p></div>`; }).join('')}</div></div>
</section>
${D.testimonials.length ? `<section class="band-night words" id="reviews" aria-labelledby="tq-h"><div class="wrap words-in"><div class="words-side"><p class="eyebrow on-dark">In their words</p><h2 id="tq-h" data-r="lines">What clients and agents say</h2><p class="tside-p">${LAUNCH ? `${D.testimonials.length} reviews, in each writer’s own words.` : ph(`${T("about.BUDGET_STEPS.s11", D.testimonials.length)}`)}</p></div>${quoteSlider(r, D.testimonials)}</div></section>` : '<!-- clean-up 2026-11-14: no review cleared for the site, so the reviews band and every link to it are left out -->'}
${D.awards.length ? `<section class="accolades" id="credentials" aria-labelledby="aw-h"><div class="wrap"><p class="eyebrow center">Accolades &amp; credentials</p><h2 id="aw-h" class="vh">Accolades and credentials</h2></div>${awardsStrip(r)}</section>` : '<!-- go-live 3b: no credential cleared for the site, so the credentials strip is left out -->'}
${ctaBand(r)}
`,
});

// =====================================================================
// BLOG HUB + POSTS
// =====================================================================
// merge (G4): the same-topic pages at old post addresses (seo-pages/posts/) are listed on the journal, so none is an orphan
const oldPostsBand = r => { const ps = fs.existsSync(POSTS_DIR) ? fs.readdirSync(POSTS_DIR).filter(x => x.endsWith('.md')).sort().map(n => seoFile(`posts/${n}`)) : []; const mk = MARKET_NEW ? `<li><a href="${marketHref(r)}">${esc(MARKET_NEW.fm.h1 || MARKET_NEW.fm.title)}</a></li>` : ''; return ps.length || mk ? `<section class="sec-tight"><div class="wrap"><p class="eyebrow">Guides</p><ul class="chips">${mk}${ps.map(f => `<li><a href="${r}${f.fm.url.replace(/^\/+|\/+$/g, '')}/">${esc(f.fm.h1 || f.fm.title)}</a></li>`).join('')}</ul></div></section>` : ''; };
const postCities = [...new Set(ALLP.map(p => p.city).filter(Boolean))];
// go-live 3b: no article -> the journal says so and offers the next step (noindex, not in the sitemap)
// C (F63): the journal leads with the newest article that has a photo; the rest keep their order
// C19: every post, newest first (the F63 lead-with-a-photo rule gives way: the cards run by date)
const JOURNAL = ALLP;
page({
  file: 'blog/index.html', sec: 'blog/', noindex: !ALLP.length,
  title: T("blog.JOURNAL.title"),
  desc: ALLP.length ? `${T("blog.JOURNAL.s01", HUB_COUNT)}` : T("blog.JOURNAL.tpl"),
  ld: [crumbLd([['Home'], ['Blog']])],
  main: r => `
${photoHero(r, { key: 'film/blog', alt: T("blog.JOURNAL.alt"), aerial: true, short: true, pos: '50% 50%', crumbsHtml: crumbs(r, [['Home', ''], ['Journal']], 'on-dark'), eb: ALLP.length ? `${HUB_COUNT} articles` : 'Journal', h1: T("blog.JOURNAL.h1"), lede: T("blog.JOURNAL.lede") })}
${oldPostsBand(r)}${!ALLP.length ? `<section class="sec-tight"><div class="wrap">${noneBar({ eb: 'No articles yet', p: NO_POSTS, href: '../contact-us/', act: T("blog.JOURNAL.act") })}</div></section>` : `<section class="sec-tight"><div class="wrap">
  <h2 class="sr-only">All articles</h2><div class="chipbar" data-chips data-cities="${esc(JSON.stringify(Object.fromEntries(Object.entries(CITY).map(([s, c]) => [s, c.name]))))}" role="group" aria-label="Filter articles by city"><button type="button" class="chip" aria-pressed="true" data-chip="">All</button>${postCities.map(c => `<button type="button" class="chip" aria-pressed="false" data-chip="${c}">${CITY[c].name}</button>`).join('')}</div>
  <p class="sr-only" role="status" aria-live="polite" data-chip-status></p><p class="chip-none" data-chip-none hidden></p>
  <div data-pager data-size="12"><div class="pgrid jrnl" data-posts data-results>${JOURNAL.map((b, i) => postCard(r, b, { sizes: '(max-width: 599px) 104px, (max-width: 1100px) 50vw, 60vw', lead: i % 6 === 0 }).replace('<article class="pcard', `<article data-pos="${i % 6}" class="pcard`)).join('')}</div>
  <p class="more" hidden data-more-wrap><button class="btn btn-line" type="button" data-more>Show more articles</button><span class="more-n" data-more-n></span></p></div>
</div></section>`}
${ALLP.length ? citiesBand(r, { id: 'bcg-h', eb: 'City guides', head: 'Read about each city' }) : ''}
${ctaBand(r, { h: 'Have a question about your neighborhood?', p: T("blog.JOURNAL.p") })}
`,
});

// article body (4-blog 5, 24, 26): FAQ answers as paragraphs, no break inside "8 a.m.", one pull quote (a sentence of
// her own text) and one inline photo (her photo of the article's city) placed between paragraphs. Words are hers.
// round 2 D15 (the FAQ questions are accordions, closed on phones); round 2b D09 replaced the a city segment headings with her real table
// round 2b D09: her tables back as tables (tables.json, from the backup): the run of cell text the extract flattened into
// the body is found cell by cell and replaced; th labels ride on each td (data-l) for the phone's stacked cards
const decodeEnt = s => String(s).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&#x27;/g, '’').replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/\s+/g, ' ').trim();
const reCell = t => decodeEnt(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, '[\'’]').replace(/"/g, '["“”]').replace(/ /g, '\\s+');
const tablesIn = (b, h) => {
  for (const t of TABLES[b.slug] || []) {
    const cells = t.rows.flat(), re = new RegExp(cells.map(reCell).join('\\s*'));
    const m = h.match(re); if (!m) throw new Error(`D09: table not found in the body of ${b.slug} (first cell "${cells[0]}")`);
    const [head, ...rows] = t.rows;
    const html = `<div class="art-table"><table><thead><tr>${head.map(c => `<th scope="col">${esc(decodeEnt(c))}</th>`).join('')}</tr></thead><tbody>${rows.map(rw => `<tr>${rw.map((c, i) => `<td data-l="${esc(decodeEnt(head[i] || ''))}">${esc(decodeEnt(c))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
    h = h.replace(m[0], () => html);
  }
  return h;
};
// round 2b D09: a sentence splitter that keeps "Oct. 10", "U.S.", "a.m." and "0.89" whole: a sentence ends at . ! or ?
// followed by a space and a capital (or an opening quote), unless the word before the stop is a known abbreviation
const ABBR = /(?:^|\s)(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|St|Ave|Blvd|Rd|Dr|Mr|Mrs|Ms|No|vs|approx|Inc|Co|U\.S|a\.m|p\.m|e\.g|i\.e)\.$/i;
const sentences = t => { const out = []; let cur = ''; const parts = t.split(/(?<=[.!?]["”’)]?)(\s+)(?=["“]?[A-Z])/); for (let i = 0; i < parts.length; i++) { const p = parts[i]; if (/^\s+$/.test(p)) { if (ABBR.test(cur)) cur += p; else { out.push(cur.trim()); cur = ''; } } else cur += p; } if (cur.trim()) out.push(cur.trim()); return out; };
// round 2b D09: ordered lists that continue across a post (one item each, split by a sub-list) keep counting
const olRun = h => { let n = 0, lastEnd = -1; return h.replace(/<ol>([\s\S]*?)<\/ol>/g, (m, inner, at) => { const between = lastEnd < 0 ? null : h.slice(lastEnd, at); const cont = between !== null && /^\s*(<ul>[\s\S]*?<\/ul>\s*)?$/.test(between); const k = (inner.match(/<li>/g) || []).length; const start = cont ? n + 1 : 1; n = cont ? n + k : k; lastEnd = at + m.length; return start > 1 ? `<ol start="${start}">${inner}</ol>` : m; }); };
// round 2b D09: the drop cap is a real element; a leading quote mark rides small inside it, before the letter
const dropCap = h => h.replace(/^(\s*<p>)(["“‘']?)([A-Za-z0-9])/, (m, p, q, c) => `${p}<span class="dc">${q ? `<span class="dc-q">${q === '"' ? '“' : q === "'" ? '‘' : q}</span>` : ''}${c}</span>`);
const faqs = h => { const i = h.search(/<h2>[^<]*FAQ[^<]*<\/h2>/i); if (i < 0) return h; return h.slice(0, i) + h.slice(i).replace(/<h3>([^<]*\?)<\/h3>([\s\S]*?)(?=<h3>|<h2>|$)/g, (m, q, a) => `<details class="art-faq" open data-wide-open><summary><h3>${q}</h3></summary>${a.trim()}</details>`); };
// AEO-013: every body h2/h3 gets a unique slug id from its own text (stable between builds), so a section can be linked and cited
const headIds = h => { const used = new Set(); return h.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (m, n, inner) => { let s = decodeEnt(inner.replace(/<[^>]+>/g, '')).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'part'; if (/^\d+$/.test(s)) s = `part-${s}`; let id = s, k = 2; while (used.has(id)) id = `${s}-${k++}`; used.add(id); return `<h${n} id="${id}">${inner}</h${n}>`; }); };
// SE-105 (C18): an article with no photo of its own (the typographic card) or one under 1200 px wide shares its city's photo; that
// same photo is then shown in the article, so the share image is a picture the page carries (the key names it for both)
const ogCityKey = b => (b.typo || (M[`b/${b.slug}`]?.w || 0) < 1200) && b.city ? (M[`r/${b.city}`] ? `r/${b.city}` : M[`n/${b.city}`] ? `n/${b.city}` : '') : '';
const artBody = b => {
  let h = tablesIn(b, b.body).replace(/<\/h3>\s*<ul>\s*<li>([\s\S]*?)<\/li>\s*<\/ul>/g, (m, a) => /<li>/.test(a) ? m : `</h3><p>${a}</p>`).replace(/(\d) (a\.m\.|p\.m\.)/g, '$1&nbsp;$2');
  h = olRun(h);
  const paras = [...h.matchAll(/<p>([\s\S]*?)<\/p>/g)].filter(m => !/<a |<strong>/.test(m[1]) && m[1].length > 160);
  // her city photo inside one article per city (FIG_POST), never the article's own photo
  const ogKey = ogCityKey(b), figKey = ogKey || (b.city && FIG_POST[b.city] === b.slug && M[`n/${b.city}`] ? `n/${b.city}` : '');
  const fig = figKey ? `<figure class="art-fig">${frame('{{R}}', figKey, figKey.startsWith('r/') ? heroAlt(b.city) : (D.neighborhoods.find(x => x.slug === b.city)?.hero?.alt) || '', { sizes: '(max-width: 999px) 100vw, 60vw', max: ogKey ? 99999 : 1600 })}<figcaption>${T("blog.fig.s01", CITY[b.city].name)}</figcaption></figure>` : '';
  const insertAfter = (html, m, add) => { const i = html.indexOf(m[0]); return i < 0 ? html : html.slice(0, i + m[0].length) + add + html.slice(i + m[0].length); };
  // the quote is the closing sentence of one paragraph, set two paragraphs later (never right under its source); it
  // starts on a full sentence (a capital or an opening quote, never a fragment after "Oct." or "0.")
  const qi = Math.floor(paras.length * .55), qp = paras[qi], qa = paras[Math.min(qi + 2, paras.length - 1)];
  if (qp && qa && qa !== qp) { const ss = sentences(qp[1].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ')); const sent = ss.slice(1).reverse().find(x => x.length >= 50 && x.length <= 170 && /^["“]?[A-Z]/.test(x)); if (sent) h = insertAfter(h, qa, `<blockquote class="art-quote pullquote"><p>${sent}</p></blockquote>`); }
  const fp = paras[Math.floor(paras.length * .3)];
  if (fp && fig) h = insertAfter(h, fp, fig);
  return headIds(dropCap(faqs(h)));
};
// B (F5): the body links to her pages: the first mention of the article's city (in a paragraph's text, never in
// a heading, a quote or a picture's words) goes to the city guide, and a closing line sends a seller to the city's home
// value and the seller's guide, a buyer to the buyer's guide, the city guide and the calculator.
const linkCity = (html, s) => { const c = CITY[s]; if (!c) return html; const re = new RegExp('\\b' + c.name.replace(/ /g, '\\s') + '\\b'); let done = false;
  return html.replace(/(<blockquote\b[\s\S]*?<\/blockquote>)|<p>([\s\S]*?)<\/p>/g, (m, q, inner) => { if (q || done || /<a\b/.test(inner)) return m; const parts = inner.split(/(<[^>]+>)/); const k = parts.findIndex((t, i) => i % 2 === 0 && re.test(t)); if (k < 0) return m; done = true; parts[k] = parts[k].replace(re, x => `<a href="{{R}}neighborhoods/${s}/">${x}</a>`); return `<p>${parts.join('')}</p>`; }); };
const SELL_POST = /sell|appraisal|preparing|timing|landlord|price|median|sold/;
const artNext = b => { const c = b.city && CITY[b.city]; if (!c) return `<p class="art-next">Buying? Read <a href="{{R}}buy/">the buyer’s guide</a>. Selling? Ask <a href="{{R}}home-valuation/">what your home is worth</a>.</p>`;
  const hv = HV_CITIES.includes(b.city) ? `home-valuation/${b.city}/` : 'home-valuation/';
  return SELL_POST.test(b.slug) ? `<p class="art-next">Selling in ${c.name}? See <a href="{{R}}${hv}">what ${c.name} homes are worth</a> and <a href="{{R}}sell/">the seller’s guide</a>.</p>`
    : `<p class="art-next">Buying in ${c.name}? Read <a href="{{R}}buy/">the buyer’s guide</a>${MOD('calculator') ? ', ' : ' and '}<a href="{{R}}neighborhoods/${b.city}/">${T("blog.hv.s01", c.name)}</a>${MOD('calculator') ? ` and <a href="{{R}}${ROUTES.calc}">the mortgage calculator</a>` : ''}.</p>`; };
// B (F37): a long article (4 sections or more) lists them under the byline, folded, on every width
function artToc(body) { const hs = [...body.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]; return hs.length < 4 ? '' : `<nav class="art-toc" aria-label="In this article"><details><summary>In this article <span class="art-toc-n">${hs.length} sections</span></summary><ol>${hs.map(([, id, t]) => `<li><a href="#${id}">${t.replace(/<[^>]+>/g, '')}</a></li>`).join('')}</ol></details></nav>`; };
for (const b of POSTS) {
  const rel = relOf(b);
  const body = linkCity(artBody(b), b.city) + artNext(b), dek = dekOf(b.description);
  const iso = (([m, d, y]) => `${y}-${String(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].indexOf(m) + 1).padStart(2, '0')}-${d.padStart(2, '0')}`)(b.date.replace(',', '').split(' '));
  // C17: the date the article's own text last changed (ledger), shown as "Updated" when it is later than the post date
  const modIso = artStamp(`blog/${b.slug}/index.html`, [b.title, b.description, body, dek, b.hero?.alt || '', b.date], iso), mod = modIso.slice(0, 10);
  POST_ISO[`blog/${b.slug}/index.html`] = modIso;
  FEED.push({ file: `blog/${b.slug}/index.html`, title: b.title, desc: b.description, pub: iso });
  page({
    file: `blog/${b.slug}/index.html`, sec: 'blog/', bodyClass: 'article',
    // C46: no hero, or a hero narrower than 1200 px (not eligible for large previews): share the city photo instead
    ogImage: ogCityKey(b) ? (m => m.src[1920] || m.src[1600])(M[ogCityKey(b)]) : '',
    // the whole headline, never cut (every one of the 31 was over the old 40-character cut and ended in "…": what a searcher
    // reads first); the brand tail only where the two fit in 60 characters together
    title: b.title + (b.title.length + T("blog.modIso.s01").length <= 60 ? T("blog.modIso.s02") : ''), wholeTitle: true,
    desc: b.description,
    ld: [crumbLd([['Home'], ['Blog'], [b.title]]), { '@context': 'https://schema.org', '@type': 'BlogPosting', headline: b.title, datePublished: iso, dateModified: mod, author: { '@type': 'Organization', '@id': `${ORIGIN}/#organization`, name: T("blog.modIso.name"), url: `${ORIGIN}/` }, publisher: { '@type': 'Organization', name: T("blog.modIso.name_2") } }],
    main: r => `
<article>
  <header class="art-hero${b.typo ? ' typo' : ''}">
    ${b.typo ? '<span class="art-contour" aria-hidden="true"></span>' : `<div class="art-media">${pic(r, `b/${b.slug}`, b.hero?.alt || '', { eager: true, max: 1600, sizes: '100vw', attrs: 'data-h' })}</div>`}
    <div class="art-hero-in wrap">${crumbs(r, [['Home', ''], ['Journal', 'blog/'], [curly(esc(b.title))]], 'on-dark')}<p class="eyebrow on-dark">${meta(b.date, b.city && `<a href="${r}neighborhoods/${b.city}/">${CITY[b.city].name}</a>`)}</p><h1 id="h1" class="art-h" data-r="hero">${esc(b.title)}</h1></div>
  </header>
  <div class="wrap art-head">${dek ? `<p class="art-dek${lc(dek)}">${esc(dek)}</p>` : ''}<p class="art-meta">By <a href="${r}">${T("blog.modIso.s05")}</a> <span aria-hidden="true">·</span> about ${Math.max(1, Math.round(b.words / 230))} minutes to read${mod > iso ? ` <span aria-hidden="true">·</span> <time datetime="${mod}">Updated ${longDate(mod)}</time>` : ''}</p>${artToc(body)}</div>
  <div class="wrap art-grid">
    <div class="prose art-body">${body.replace(/\{\{R\}\}/g, r)}</div>
    <aside class="art-side"><div class="pd-sticky">${agentCard(r, { compact: true })}<a class="btn btn-ink btn-block" href="${r}contact-us/">${T("blog.modIso.s06", ARROW)}</a>${b.city ? `<a class="btn btn-line btn-block" href="${r}neighborhoods/${b.city}/">${CITY[b.city].name} guide</a>` : ''}</div></aside>
  </div>
</article>
<section class="sec band-stone" aria-labelledby="rel-h" data-sheet><div class="wrap"><div class="sec-head"><div><p class="eyebrow">Journal</p><h2 id="rel-h" data-r="lines">Keep reading</h2></div></div><div class="pgrid rel-rail">${rel.map(p => postCard(r, p, { sizes: '(max-width: 599px) 80vw, 50vw' }).replace('<h3>', `<h3 id="rel-${p.slug}">`)).join('')}</div></div></section>
${askBand(r, { flow: 'article', p: 'ar', cls: 'sec city-ask', u: b.city && CITY[b.city] ? Math.max(12, CITY[b.city].name.length + 6) : 13, head: b.city && CITY[b.city] ? `${T("blog.modIso.s03")}<span class="ask-nw">about ${CITY[b.city].name}</span>` : (T("blog.modIso.tpl") + '<span class="ask-nw">a message</span>'), lede: b.city && CITY[b.city] ? `${T("blog.modIso.s04", CITY[b.city].name)}` : T("blog.modIso.tpl_2"), hidden: `<input type="hidden" name="article" value="${curly(esc(b.title))}" data-answer>${b.city && CITY[b.city] ? `<input type="hidden" name="city" value="${esc(CITY[b.city].name)}" data-answer>` : ''}` })}
${ctaBand(r, { h: 'Have a question about this area?', p: T("blog.modIso.p") })}
`,
  });
}

// =====================================================================
// CONTACT, CASH OFFER, PRIVACY
// =====================================================================
page({
  file: 'contact-us/index.html', sec: 'contact-us/', bodyClass: 'contact',
  title: T("contact.modIso.title"),
  desc: T("contact.modIso.desc"),
  ld: [crumbLd([['Home'], ['Contact']])],
  main: r => `
<section class="profile-top contact-top" aria-labelledby="h1">
  <div class="profile-img">${frame(r, 'm/portraitTeal', T("contact.modIso.s01"), { sizes: '(max-width: 900px) 100vw, 50vw', eager: true, max: 1200, attrs: 'data-h' })}</div>
  <div class="profile-copy">
    ${crumbs(r, [['Home', ''], ['Contact']])}
    <p class="eyebrow">Let’s talk</p>
    <h1 id="h1" class="profile-h" data-r="hero"><span class="hn">Contact</span> <span class="hn">${T("contact.modIso.s03")}</span> <span class="h1-sub">${T("contact.modIso.s04")}</span></h1>
    <p class="role" data-r="up">${esc(D.contactLead)}</p>
    <div class="actions contact-act"><a class="btn btn-ink" href="${TEL}">Call ${PHONE}</a><a class="btn btn-line" href="#c-name">Write a message</a></div>
    <ul class="contact-lines" data-r="up"><li><span class="k">Call or text</span><a class="v" href="${TEL}">${PHONE}</a></li><li><span class="k">Email</span><a class="v" href="mailto:${EMAIL}">${EMAIL}</a></li><li><span class="k">Office hours</span><span class="v">${HOURS}</span></li>${brokerLine() ? `<li><span class="k">Licence</span><span class="v"><span class="lic">${esc(agentLine())}</span><span class="lic">${esc(brokerLine())}</span></span></li>` : ''}${addressLine() ? `<li><span class="k">Office</span><address class="v">${esc(addressLine())}</address></li>` : ''}</ul>
  </div>
</section>
<section class="sec band-stone" id="write" aria-labelledby="msg-h">
  <div class="wrap form-wrap">
    <div class="form-side"><h2 id="msg-h" data-r="lines">${T("contact.modIso.s05")}</h2><p class="lede" data-r="up">${T("contact.modIso.s06")}</p></div>
    <form class="form card-form" ${formAttr('contact')} aria-labelledby="msg-h" novalidate>
      <div class="grid2"><div class="field"><label for="c-name">Full name</label><input id="c-name" name="name" autocomplete="name" aria-required="true"></div><div class="field"><label for="c-email">Email <span class="opt">(email or phone, one is enough)</span></label><input id="c-email" name="email" type="email" autocomplete="email"></div></div>
      <div class="grid2"><div class="field"><label for="c-phone">Phone</label><input id="c-phone" name="phone" type="tel" autocomplete="tel"></div><div class="field"><label for="c-int">I’m interested in</label><select id="c-int" name="interest"><option value="" disabled selected>Choose one</option><option>Selling and buying</option><option>Selling</option><option>Buying</option><option>Renting</option><option>Other</option></select></div></div>
      <div class="field"><label for="c-msg">Message</label><textarea id="c-msg" name="message" placeholder="Which city, buying or selling, and when?"></textarea></div>
      ${consent(r)}${honeypot()}
      <button class="btn btn-ink" type="button" data-send>Send message ${ARROW}</button>
      ${status()}
    </form>
  </div>
</section>
<section class="next-strip band-stone" aria-label="Or start here">   <!-- OWNER M333 (2026-11-27): its own strip, out of the form's column, so the sticky heading has nothing to slide over -->
  <div class="wrap form-next"><p class="eyebrow next-h">Or start here</p><ul class="chips">${MOD('calculator') ? `<li><a href="${r}${ROUTES.calc}">Mortgage calculator</a></li>` : ''}<li><a href="${r}${ROUTES.value}">Home valuation</a></li><li><a href="${r}${ROUTES.sell}">Seller’s guide</a></li><li><a href="${r}${ROUTES.buy}">Buyer’s guide</a></li></ul></div>
</section>
${ctaBand(r, { primary: `<a class="btn btn-paper" href="mailto:${EMAIL}">${T("contact.modIso.s02", ARROW)}</a>` })}
`,
});

page({
  file: 'privacy/index.html',
  title: T("contact.modIso.title_2"),
  desc: LAUNCH ? T("contact.modIso.s07") : T("contact.modIso.str"),
  main: r => `
${plainHead(r, { crumbsHtml: crumbs(r, [['Home', ''], ['Privacy']]), eb: 'Legal', h1: 'Privacy', lede: T("contact.modIso.lede") })}
<section class="sec-tight legal"><div class="wrap"><div class="prose legal-body">${licBoth() ? `<p class="lic legal-lic">${licBoth()}</p>` : ''}<h2>Privacy policy</h2>${FACT('privacyHtml') ? `
${FACT('privacyHtml')}` : `<p>${ph('Full policy to be confirmed before launch.')}</p>
${[['Information we collect', 'pv-1'], ['How it is used', 'pv-2'], ['Sharing', 'pv-3']].map(([t, id]) => `<h3 class="legal-h" id="${id}">${t}</h3><p>${ph('Wording to be confirmed before launch.')}</p>`).join('')}`}
<h3 class="legal-h" id="pv-4">Contact</h3><p>Questions: email <a href="mailto:${EMAIL}">${EMAIL}</a> or call <a href="${TEL}">${PHONE}</a>.</p></div></div></section>
${ctaBand(r, { h: 'Questions about your information?', p: T("contact.modIso.p"), primary: `<a class="btn btn-paper" href="mailto:${EMAIL}">${T("contact.modIso.s08", ARROW)}</a>` })}
`,
});

fs.writeFileSync(path.join(BUILD_DATA, 'tiles.json'), JSON.stringify([...TILESET].sort()));   // read by tiles.mjs only
return TILESET.size;
}

if (!fs.existsSync(path.join(PACK_DIR, 'tables.json'))) toolMissing('tables.mjs');
const tiles = pages();
// ---------- 5. map stills ----------
if (MOD('terrainMap') && (process.argv.includes('--stills') || !fs.existsSync(STILLS) || !fs.existsSync(path.join(STATIC, 'assets', 'v4', 'map-still-wide.jpg')))) {
  toolMissing('stills.mjs');
  syncStatic();
  pages();
}
// round 2b D16/D17: the map tiles and the phone city stills are drawn here from her valleys' elevation (tiles.mjs), never
// fetched from a street-map server; a tile or still that is missing (or older than tiles.mjs) is drawn now
await node('tiles.mjs', 900000, { clean: [path.join(SRC, 'assets', 'site-media', 'city-stills')] });

// release fix 2: the one page that credits every open photo the site shows (noindex, so not in the sitemap, and in no G1 group)
photoCreditsPage();

// ---------- IDX-004: 404.html, sitemap.xml, robots.txt ----------
// Written after the last pages() run (its clean step deletes everything that is not a kept folder). 404.html is noindex with no
// canonical and root-absolute links (a host serves it at any depth). sitemap.xml lists the canonical URL of every page written;
// robots.txt disallows everything until SITE_INDEX=1, then allows all and names the sitemap. DEF-07: no listing page is kept
// off AI crawlers here because the listing pages are sample pages; revisit when real listing data ships.
page({
  file: '404.html', notFound: true, close: false, bodyClass: 'nf',
  title: T("tail.tiles.title"),
  desc: T("tail.tiles.desc"),
  main: r => `
${plainHead(r, { eb: 'Error 404', h1: 'We can’t find that&nbsp;page', lede: 'The address may have changed or been mistyped.', extra: `<div class="actions"><a class="btn btn-ink" href="/">Go to the home page ${ARROW}</a><a class="tlink" href="/contact-us/">${T("tail.tiles.s01")}</a></div><nav class="nf-nav" aria-label="Main pages"><p class="eyebrow">Or go to</p><ul class="nf-go">${[['Neighborhoods', 'neighborhoods/'], ['Home valuation', ROUTES.value], ['Sell', ROUTES.sell], ['Buy', ROUTES.buy], ...(MOD('calculator') ? [['Mortgage calculator', ROUTES.calc]] : []), ['Journal', 'blog/']].map(([t, h]) => `<li><a href="/${h}">${t}</a></li>`).join('')}</ul></nav>` })}
`,
});
{
  // <lastmod> is the date a page's content last changed, not the build time: stamping every page on every build tells
  // search engines everything changed, and they learn to ignore the field. lastmod.json (committed) keeps each
  // page's content fingerprint and date; asset version hashes (app.<hash>.js, ?v=) are left out of the fingerprint.
  // (LEDGER and ledger are read at the top of this file, before any page is written.)
  // SE-004: W3C datetime with time and timezone (a date-only value fails). The time recorded is when this build first saw
  // the page's new content; an older date-only entry is upgraded once.
  const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const next = {}, stamps = {};
  for (const f of written) {
    const raw = fs.readFileSync(path.join(SITE, f), 'utf8'), body = raw.replace(/\.[0-9a-f]{8,}\.(js|css|mjs)\b/g, '.$1').replace(/\?v=[\w.-]+/g, '');
    // the fingerprint is the text of <main> only (seo-core.mjs ledgerBody): a menu, footer or asset change re-dates no page.
    // An entry written by the old whole-page fingerprint still matches once and is moved to the new one with its date.
    const sha = s => createHash('sha256').update(s).digest('hex').slice(0, 16), hash = sha(ledgerBody(raw)), legacy = sha(body);
    const kept = ledger[f]?.hash === hash || ledger[f]?.hash === legacy ? { ...ledger[f], hash } : null;
    next[f] = kept && /T\d\d:\d\d:\d\dZ$/.test(kept.date) ? kept : { hash, date: now };
    // a data page records the sources and periods of its figures; its date moves when they move
    const st = dataStamp(body);
    if (st) { next[f] = { ...next[f], period: st.period }; stamps[f] = st; }
  }
  // go-live: the preview build owns the ledger. A launch build only reads it (each page keeps the date its preview content
  // last changed, so two launch builds give the same dates) and never writes it; noindex pages stay out of the sitemap.
  // A data page whose periods differ from its ledger entry (its data moved since the last preview build, or it is new) takes
  // the date its data was read: the same on every launch build of that data, and never earlier than its ledger date.
  for (const f of Object.keys(ART)) if (next[f]) next[f] = { ...next[f], art: ART[f].hash, artDate: ART[f].date };   // C17: the article-text ledger, written by the preview build
  if (LAUNCH) { for (const f of written) { const st = stamps[f], led = ledger[f] && /T\d\d:\d\d:\d\dZ$/.test(ledger[f].date) ? ledger[f] : null;
    if (st && st.date && led?.period !== st.period) { const d = `${st.date}T00:00:00Z`; next[f] = { ...next[f], date: led && led.date > d ? led.date : d }; }
    else if (led) next[f] = led; } }
  else { const t = JSON.stringify(Object.fromEntries(Object.keys(next).sort().map(k => [k, next[k]])), null, 1) + '\n'; if (!fs.existsSync(LEDGER) || fs.readFileSync(LEDGER, 'utf8') !== t) fs.writeFileSync(LEDGER, t); }   // written only when its text changes
  for (const f of Object.keys(POST_ISO)) if (next[f]) next[f] = { ...next[f], date: POST_ISO[f] };   // B (F26), C17
  // the JSON-LD dateModified, article:modified_time and the byline date of each page are its ledger date, the one the sitemap's <lastmod> says
  for (const f of written) { const p = path.join(SITE, f), h = fs.readFileSync(p, 'utf8'), s = syncModified(h, next[f].date); if (s !== h) fs.writeFileSync(p, s); }
  const urls = written.filter(f => !NOINDEX.has(f)).sort().map(f => `  <url><loc>${esc(urlOf(f))}</loc><lastmod>${next[f].date}</lastmod></url>`).join('\n');
  fs.writeFileSync(path.join(SITE, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n${T("tail.urls.s01")}\n${urls}\n</urlset>\n`);
  if (ART_STALE.size) console.warn(`WARNING (C17): the ledger holds no current article-text date for ${ART_STALE.size} post(s) (e.g. ${[...ART_STALE][0]}); their <lastmod> is the ledger's page date. Run the preview build and commit _build/lastmod.json.`);
  // C16 (IDX-015): the journal's RSS 2.0 feed at /blog/feed.xml: every indexable post, newest first; pubDate = datePublished;
  // lastBuildDate = the newest item's date (a content date, never the build clock); no <generator>
  {
    const items = FEED.filter(x => !NOINDEX.has(x.file)).sort((a, b) => (a.pub < b.pub ? 1 : a.pub > b.pub ? -1 : a.file < b.file ? -1 : 1));
    if (items.length) {
      const rfc = d => new Date(`${d}T00:00:00Z`).toUTCString();
      fs.mkdirSync(path.join(SITE, 'blog'), { recursive: true });
      fs.writeFileSync(path.join(SITE, 'blog', 'feed.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0">\n<channel>\n<title>${T("tail.rfc.s01")}</title>\n<link>${esc(urlOf('blog/index.html'))}</link>\n<description>${T("tail.rfc.s02")}</description>\n<language>en-us</language>\n<lastBuildDate>${rfc(items[0].pub)}</lastBuildDate>\n${items.map(x => `<item>\n<title>${esc(x.title)}</title>\n<link>${esc(urlOf(x.file))}</link>\n<guid isPermaLink="true">${esc(urlOf(x.file))}</guid>\n<pubDate>${rfc(x.pub)}</pubDate>\n<description>${esc(x.desc)}</description>\n</item>`).join('\n')}\n</channel>\n</rss>\n`);
    }
  }
  fs.writeFileSync(path.join(SITE, 'robots.txt'), INDEXABLE ? `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n` : 'User-agent: *\nDisallow: /\n');
  // 2026-11-14 (the search check, WG-6): /llms.txt, the site in plain text for an answer engine: the name, what the home
  // page says of itself, and every page of the sitemap under its own title with its own description. Nothing is written
  // here that a page does not already say. Only the live, indexable site has one (a draft's is the signer's notice).
  if (LAUNCH && INDEXABLE) {
    // C (F68): who she is, in words an answer can quote; each line is said on the site already
    const aboutHer = () => `${T("tail.aboutHer.s01", licenceLine(), Object.values(CITY).map(c => c.name).join(', '), valleySay(), HOURS, PHONE, EMAIL)}`;
    const un = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
    const of = f => { const h = fs.readFileSync(path.join(SITE, f), 'utf8'); return { url: urlOf(f), title: un((/<title>([^<]*)<\/title>/.exec(h) || [])[1]).replace(new RegExp('\\s*\\|\\s*' + escRe(ID.brand.name) + '(' + escRe(ID.brand.suffix) + ')?$'), ''), desc: un((/<meta name="description" content="([^"]*)"/.exec(h) || [])[1]) }; };
    const all = written.filter(f => !NOINDEX.has(f)).sort(), line = f => { const p = of(f); return `- [${p.title.replace(/[\[\]]/g, '')}](${p.url})${p.desc ? ': ' + p.desc : ''}`; };
    const part = (head, list) => list.length ? `\n## ${head}\n\n${list.map(line).join('\n')}\n` : '';
    const isCity = f => /^neighborhoods\/[^/]+\/index\.html$/.test(f), isPost = f => /^blog\/[^/]+\/index\.html$/.test(f);
    // the home-value pages and the four guides under heads of their own
    const isHV = f => /^home-valuation\/[^/]+\/index\.html$/.test(f), isGuide = f => /^(how-much-does-a-real-estate-agent-cost|sell-your-house-without-an-agent|first-time-home-buyer|relocating)\/index\.html$/.test(f);
    fs.writeFileSync(path.join(SITE, 'llms.txt'), `${T("tail.isHV.s01", of('index.html').desc, PHONE, EMAIL, aboutHer(), part('Main pages', all.filter(f => f !== 'index.html' && !isCity(f) && !isPost(f) && !isHV(f) && !isGuide(f))), part('Home values by city', all.filter(isHV)), part('Communities', all.filter(isCity)), ORIGIN, part('Optional', all.filter(isGuide).concat(all.filter(isPost))))}`);   // guides and journal posts are the llmstxt.org "Optional" section
    // llms-full.txt (llmstxt.org), the text of <main> of every indexable page, from the pages just written
    fs.writeFileSync(path.join(SITE, 'llms-full.txt'), `${T("tail.p.s01", of('index.html').desc, ['index.html'].concat(all.filter(f => f !== 'index.html')).map(f => { const p = of(f); return `# ${p.title}\n\nSource: ${p.url}\n\n${mainMarkdown(fs.readFileSync(path.join(SITE, f), 'utf8')).replace(/^# .*\n+/, '')}\n`; }).join('\n---\n\n'))}`);
    // the IndexNow key file at the root (the IndexNow documentation), its key made once at
    // random and kept in indexnow-key.txt (a public proof of the host, not a secret); indexnow-ping.mjs sends the sitemap
    const KEYF = fs.existsSync(path.join(PACK_DIR, 'indexnow-key.txt')) ? path.join(PACK_DIR, 'indexnow-key.txt') : path.join(META_DIR, 'indexnow-key.txt');
    if (!fs.existsSync(KEYF)) fs.writeFileSync(KEYF, randomBytes(16).toString('hex') + '\n');
    const inKey = fs.readFileSync(KEYF, 'utf8').trim();
    if (!/^[0-9a-f]{32}$/.test(inKey)) throw new Error('_build/indexnow-key.txt: not a 32-character hex key');
    fs.writeFileSync(path.join(SITE, `${inKey}.txt`), inKey);
  }
}

// ---------- credits ----------
// each city photo from the areas photo table, with the credit its licence asks for (city-photos.mjs)
const cityPhotoCredits = (rows => rows.length ? `- City photos (open licence, Wikimedia Commons):\n${rows.join('\n')}\n` : '')(Object.entries(CITY_PHOTO).filter(([, e]) => !e.default && e.url).map(([s, e]) => `  - ${CITY[s].name}: ${e.credit}, ${e.licence}, ${e.url}`));
// every picture that was copied from her old the old site site is an open-licence Commons photo (data/open-photos.tsv), credited as its licence asks (CC BY and CC BY-SA: graded, so "modified")
const openPhotoCredits = (rows => rows.length ? `- Open-licence photos replacing her old site's images (Wikimedia Commons):\n${rows.join('\n')}\n` : '')(Object.entries(OPEN_PHOTO).map(([k, e]) => `  - ${k}: ${e.credit}, ${e.licence}${/^CC BY/.test(e.licence) ? ', modified' : ''}, ${e.licence_url || 'no licence link'}, ${e.source_page}`));
fs.writeFileSync(path.join(SITE, 'CREDITS.md'), `${T("tail.openPhotoCredits.s01", creditRows(), cityPhotoCredits, openPhotoCredits, LEAFLET, Object.keys(M).length)}`);
// ---------- C20 (SEC-010): security headers for every page ----------
// The two head scripts are inline, so the CSP lists their sha256 hashes (read from the pages just written, so a script edit
// updates the header on the next build). The forms' onsubmit="return false" is allowed by hash too ('unsafe-hashes').
{
  const sha = s => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
  const inline = new Set(), attrs = new Set();
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (e.name.startsWith('.') || ['assets', '_build', '_shots'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.html')) {
      const h = fs.readFileSync(p, 'utf8');
      for (const m of h.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*\btype="(?:application\/ld\+json|application\/json)")[^>]*>([\s\S]*?)<\/script>/g)) inline.add(m[1]);
      for (const m of h.matchAll(/ on[a-z]+="([^"]*)"/g)) attrs.add(m[1]);
    }
  } };
  walk(SITE);
  const csp = [
    "default-src 'self'",
    `script-src 'self'${ROBOT ? T("tail.csp.s01") : ''} ${[...inline].map(sha).join(' ')}`.trim(),   // the robot check's script, loaded when a form starts   // no other host since 2026-11-14 (the map library is served from the site)
    `script-src-attr ${attrs.size ? "'unsafe-hashes' " + [...attrs].map(sha).join(' ') : "'none'"}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    ...(BOOKING || ROBOT ? [`frame-src ${[ROBOT ? T("tail.csp.s02") : '', BOOKING ? new URL(BOOKING).origin : ''].filter(Boolean).join(' ')}`] : []),   // and the robot check's frame   // only her booking calendar, only once she has one
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  // go-live: the live site also tells browsers to use https only (one year; subdomains are not included: the client's
  // other names, such as mail, are not ours to decide)
  // 2026-11-14 (the search check, WG-7): Cross-Origin-Opener-Policy same-origin: a page another site opens (or that opens
  // another site) gets no handle on this one; the site opens no pop-up of its own that needs one
  // C33 (PRF-008): the files whose name carries a content hash get a year and `immutable`. One splat in each pattern, matching the
  // <name>.<hash>.<ext> bundles and the hashed fonts only: assets/v4 also holds files whose name stays the same when they change
  // (contours.svg, map-still-*.jpg, the unhashed names no longer built), and an immutable rule must never cover those.
  const HASHED_CACHE = ['/assets/v4/app.*.js', ...(MOD('terrainMap') ? ['/assets/v4/map.*.js'] : []), ...(MOD('chat') ? ['/assets/v4/chat.*.js'] : []), '/assets/v4/site.*.css', '/assets/fonts/*']
    .map(p => `\n${p}\n  Cache-Control: public, max-age=31536000, immutable\n`).join('')
    // head 21:02: the photos (assets/site-media) keep their names when a photo is re-graded, so a week and a day of revalidation, never immutable
    + '\n/assets/site-media/*\n  Cache-Control: public, max-age=604800, stale-while-revalidate=86400\n';
  // 2026-11-14e (the audit's SEC-010): Permissions-Policy switches off every browser feature the site does not use (tools features.mjs
  // names what it uses); ON: autoplay (the home hero film and the lower band film are muted and started by the script),
  // fullscreen and picture-in-picture (the About film's native controls after a tap). interest-cohort is left out on purpose:
  // browsers no longer know it and print an error for an unknown feature
  fs.writeFileSync(path.join(SITE, '_headers'), `/*\n  Content-Security-Policy: ${csp}\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n  X-Frame-Options: DENY\n  Cross-Origin-Opener-Policy: same-origin\n  Permissions-Policy: accelerometer=(), autoplay=(self), browsing-topics=(), camera=(), clipboard-read=(), clipboard-write=(), display-capture=(), encrypted-media=(), fullscreen=(self), gamepad=(), geolocation=(), gyroscope=(), hid=(), idle-detection=(), magnetometer=(), microphone=(), midi=(), payment=(), picture-in-picture=(self), publickey-credentials-get=(), screen-wake-lock=(), serial=(), sync-xhr=(), usb=(), web-share=(), xr-spatial-tracking=()\n${LAUNCH ? '  Strict-Transport-Security: max-age=31536000\n' : ''}` + HASHED_CACHE);
}
// ---------- C28 (URL-008 / REF-010): one permanent hop from each live page folded into /sell/ (owner-approved 2026-10-22) ----------
// Cloudflare Pages `_redirects`. The v5 comment above lists the folded routes; these three are on today's live site and have ranking history.
// Six of the eight cutover redirects the owner approved 2026-10-22 (decisions log; map: site-checks/.../migrate/redirect-map.csv).
// Owner 2026-10-23: /home-valuation and /mortgage-calculator are real pages at those addresses, so they get no rule.
// /test and /cash-offer-draft get no rule: they answer 404 (Pages has no 410), which is what "gone" needs.
// /terms-and-conditions waits for a Terms page; /home-search/listings waits for the MLS decision (DEF-07).
const REDIRECTS = [
  ['/sellers-guide', '/sell/'], ['/cash-offer', '/sell/'],
  ['/buyers-guide', '/buy/'],
  [T("tail.REDIRECTS.s01"), '/about/'], ['/team', '/about/'], ['/testimonials', '/about/'],
  // CP1 (2026-11-25, plan B section 4): four old posts that are not on this site go to the guide of their own city,
  // not the blog index (no archived text exists, so a restored post is not possible); the first two answered 404 in stage 1
  // E1-07 (2026-11-28): these two go to the closest current post instead, never a city guide (Google: many old URLs to one
  // unrelated page can count as a soft 404). The Internet Archive holds no copy of either (wayback available: no snapshot)
  ['/blog/downtown-san-joses-holidays-arrive-in-stages-this-year-heres-what-opens-when', T("tail.REDIRECTS.s02")],
  ['/blog/atherton-drive-is-turning-into-south-mantecas-main-street-one-end-at-a-time', T("tail.REDIRECTS.s03")],
  // CP1 (G9): her old site's areas page and its two home-search pages, which Search Console still shows (16 months)
  ['/our-areas', '/neighborhoods/'], ['/real-estate-search', '/buy/'], ['/real-estate-wrapper', '/buy/'],
];
// go-live 2026-11-12: every other address of her live site (old-addresses.txt: the 2026-10-17 capture plus her
// sitemaps of 2026-11-12) that no page of this build serves gets one permanent hop by its section: a listing that is not
// on this site -> /properties/, an article that is not here -> /blog/, a city guide -> /neighborhoods/. GONE answer 404 on
// purpose (owner 2026-10-22). OPEN wait for the owner: no rule (404) unless a launch build names a target in launch.json
// "openRedirects" (/terms-and-conditions waits for a Terms page; /home-search/listings for the MLS decision, DEF-07).
// An old address that fits none of these stops the build: it needs a decision, never a silent 404.
const GONE = new Set(['/test', '/cash-offer-draft']), OPEN = new Set(['/terms-and-conditions', '/home-search/listings']);
// a page of a module that is switched off is gone on purpose: its old address answers 404 (modules.mjs)
if (!MOD('calculator')) GONE.add('/mortgage-calculator');
// A (decision 2, 2026-11-25): with no listing shown there is no /properties/ page: /properties goes to /buy/ and an old
// listing goes to the guide of its city when its address names one of the eleven ("...-a city-ca"), else to /buy/
const propTarget = p => { if (D.listings.length) return '/properties/'; const m = Object.keys(CITY).find(s => p.includes(`-${s}-ca`)); return m ? `/neighborhoods/${m}/` : '/buy/'; };
const SECTION = [['/properties/', propTarget], ['/blog/', '/blog/'], ['/neighborhoods/', '/neighborhoods/']];
const served = p => p === '/' || fs.existsSync(path.join(SITE, p.slice(1), 'index.html')) || fs.existsSync(path.join(SITE, `${p.slice(1)}.html`));
const OLD = fs.readFileSync(path.join(PACK_DIR, 'old-addresses.txt'), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
// head decision 11:39: these 2 old posts get a same-topic page at their own address (content lane), never a section redirect;
// until that page exists G9 answers red for them
const OWN_PAGE_OLD = new Set(['/blog/the-old-springtown-golf-course-is-a-park-again-heres-whats-actually-out-there', T("tail.OWN_PAGE_OLD.s01")]);
// CP1 (G9): plus every address Search Console shows (gsc-old-urls.txt), so an old listing seen there but not in her
// sitemaps gets the same section rule; addresses under /home-search/listings/ are the splat rule's below
for (const p of fs.readFileSync(path.join(PACK_DIR, 'gsc-old-urls.txt'), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#') && !s.startsWith('/home-search/listings/') && !OWN_PAGE_OLD.has(s))) if (!OLD.includes(p) && !OLD.includes(p.replace(/\/$/, ''))) OLD.push(p);
const ruled = new Set(REDIRECTS.map(([s]) => s)), MORE = [], UNMAPPED = [];
for (const p of OLD) {
  if (served(p) || ruled.has(p) || GONE.has(p)) continue;
  if (OPEN.has(p)) { const t = LAUNCH ? String(LAUNCH_CFG.openRedirects?.[p] || '') : ''; if (t) MORE.push([p, t]); continue; }
  if (p === '/properties' && !D.listings.length) { MORE.push([p, '/buy/']); continue; }
  const s = SECTION.find(([pre]) => p.startsWith(pre));
  if (s) MORE.push([p, typeof s[1] === 'function' ? s[1](p) : s[1]]); else UNMAPPED.push(p);
}
if (UNMAPPED.length) throw new Error(`_redirects: old address(es) with no rule, page or decision: ${UNMAPPED.join(', ')} (add a rule above or to GONE / OPEN)`);
for (const [, t] of [...REDIRECTS, ...MORE]) if (!served(t.replace(/#.*$/, ''))) throw new Error(`_redirects: target ${t} is not a page of this build`);
// A (decision 3): /home-search/listings, once launch.json openRedirects gives it a target, takes every address under
// it (/home-search/listings/<anything>) too, in one splat rule
const SPLAT = MORE.filter(([s]) => s === '/home-search/listings').map(([s, t]) => [`${s}/*`, t]);
fs.writeFileSync(path.join(SITE, '_redirects'), [...REDIRECTS, ...MORE].flatMap(([s, t]) => [`${s} ${t} 301`, `${s}/ ${t} 301`]).concat(SPLAT.map(([s, t]) => `${s} ${t} 301`)).join('\n') + '\n');
console.log(`_redirects: ${REDIRECTS.length} approved + ${MORE.length} by section = ${REDIRECTS.length + MORE.length} rules (x2 with the trailing slash) for ${OLD.length} old addresses`);
// ---------- round 2b D07 / D08 / D11: the build report and the page-wide lints ----------
fs.writeFileSync(path.join(BUILD_DATA, 'keys.json'), JSON.stringify(REG.rows, null, 1));   // read by lint.mjs --selftest only
console.log('hero and closing-band photo per page (D07; a repeat would have stopped the build):');
for (const r of REG.rows) console.log(`  ${r.file.replace(/\/?index\.html$/, '/').padEnd(44).slice(0, 44)} hero ${String(r.hero).padEnd(40).slice(0, 40)} band ${r.band}`);
console.log('property photos (D08):'); for (const p of PHOTO_LOG) console.log('  ' + p);
// go-live 3b: the table check covers the articles this build publishes (all of them unless the blog is switched off), so a
// lost article still turns it red but an empty blog does not
const lint = lintSite(SITE, written, { tables: Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'tables.json'), 'utf8'))).filter(([slug]) => D.blog.some(b => b.slug === slug))), rows: REG.rows });
for (const f of lint.failures) console.log(`LINT FAIL ${f}`);
console.log(`LINT: ${lint.checks} checks over ${written.length} pages, ${lint.failures.length} failures`);
if (lint.failures.length) process.exitCode = 1;
// every count-tagged claim of the page text, checked after the pages are written; all failures, then exit 1
{ const { claimProblems } = await import('./claims.mjs'); const { CLAIMS } = await import('./seo-pages.mjs');
  const cp = claimProblems(JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'data', 'market.json'), 'utf8')));
  for (const p of cp) console.log(`CLAIM FAIL ${p}`);
  console.log(`CLAIMS: ${CLAIMS.length} tagged sentences, ${cp.length} failures`);
  if (cp.length) process.exitCode = 1; }
// a sentence that stands in 4 or more pages of one kind, or a shared one typed into a page file, fails the build
{ const { sharedProblems, loadShared } = await import('./shared-words.mjs'); const shp = sharedProblems();
  for (const p of shp) console.log(`SHARED-WORDS FAIL ${p}`);
  console.log(`SHARED-WORDS: ${Object.keys(loadShared()).length} shared sentences, ${shp.length} failures`);
  if (shp.length) process.exitCode = 1; }
// 2b: a rank or comparison with no count tag, or a typed count of valleys or cities, in a city or guide page fails the build
{ const { untaggedRanks, typedCounts } = await import('./rank-guard.mjs'); const rg = [...untaggedRanks(), ...typedCounts()];
  for (const p of rg) console.log(`RANK-GUARD FAIL ${p}`);
  console.log(`RANK-GUARD: ${rg.length} failures`);
  if (rg.length) process.exitCode = 1; }
// go-live: a launch build with a placeholder left is not ready (each needs its fact in launch.json)
if (LAUNCH) {
  const left = [...new Set(PH_LEFT)];
  if (left.length) { console.log(`LAUNCH NOT READY: ${left.length} placeholder text(s) left; each needs its fact in _build/launch.json:`); for (const t of left) console.log(`  - ${t}`); process.exitCode = 1; }
  else console.log('LAUNCH FACTS: no placeholder left');
}
console.log(`v4 built: ${written.length} pages; app.js ${Math.round(fs.statSync(path.join(SITE, V.app)).size / 1024)} KB, ${MOD('terrainMap') ? `map.js ${Math.round(fs.statSync(path.join(SITE, V.map)).size / 1024)} KB, ` : ''}site.css ${Math.round(fs.statSync(path.join(SITE, V.css)).size / 1024)} KB, version ${VER.v}; map tiles needed: ${tiles}`);
