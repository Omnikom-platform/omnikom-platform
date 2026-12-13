// node make-generator.mjs --plan P.json --out GEN_DIR [--core DIR] [--words DIR] [--media DIR] [--fonts DIR] [--fetch-fonts] [--validator FILE]
// --fetch-fonts (needs --fonts DIR): every font family the plan names with no row in DIR/fonts.json is fetched into DIR (weights 400 and 600).
// Writes the generator folder of SEAMS section 4: build.mjs, CORE.lock.json, core/, client/.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, cpSync, copyFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { writeLock, coreVersion } from './lib/lock.mjs';
import { getFonts, GAP_MS, realHttp } from './tools/get-fonts.mjs';
import { missingFonts } from './core/lib/fonts.mjs';   // the faces the core reads (first family of --font-display and --font-text), no generic

const HERE = dirname(fileURLToPath(import.meta.url));

function args(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (argv[i] === '--fetch-fonts') { o['fetch-fonts'] = true; i -= 1; continue; }   // the one flag with no value
    if (!argv[i].startsWith('--') || argv[i + 1] === undefined) return null;
    o[argv[i].slice(2)] = argv[i + 1];
  }
  return o;
}
class Refusal extends Error {}
const refuse = (msg) => { throw new Refusal(msg); };
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();

// validatePlan(plan) -> [{code, path, msg}]; --validator FILE is the test seam, the default is ./plan/validate.mjs.
async function loadValidator(file) {
  const path = file ? resolve(file) : join(HERE, 'plan', 'validate.mjs');
  if (!existsSync(path)) refuse('no plan validator found at ' + path);
  const mod = await import(pathToFileURL(path).href);
  if (typeof mod.validatePlan !== 'function') refuse('validator ' + path + ' exports no validatePlan');
  return mod.validatePlan;
}

function styleValue(plan, ...keys) {
  let v = plan.style;
  for (const k of keys) v = v == null ? undefined : v[k];
  if (!v || v.value === undefined || v.value === '') refuse('plan.style.' + keys.join('.') + '.value is missing');
  return v.value;
}
const fontValue = (v) => (/[\s]/.test(v) && !/["',]/.test(v) ? JSON.stringify(v) : String(v));
const px = (v) => (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v)) ? v + 'px' : String(v));

export function tokensCss(plan) {
  const p = (k) => styleValue(plan, 'palette', k);
  return ':root {\n' + [
    ['--bg', p('bg')], ['--ink', p('ink')], ['--accent', p('accent')], ['--surface', p('surface')], ['--muted', p('muted')],
    ['--font-display', fontValue(styleValue(plan, 'type', 'display'))],
    ['--font-text', fontValue(styleValue(plan, 'type', 'text'))],
    ['--radius', px(styleValue(plan, 'shape', 'radius'))],
  ].map(([k, v]) => '  ' + k + ': ' + v + ';').join('\n') + '\n}\n';
}

// words/<route with / as __>.md ; home is index.md
export function wordsName(route) {
  const t = route.replace(/^\/+|\/+$/g, '').replace(/\.html$/, '');
  return (t === '' ? 'index' : t.split('/').join('__')) + '.md';
}
const fm = (v) => { const s = oneLine(v ?? ''); return /^[\w][^:#]*$/.test(s) && !/:\s|\s#/.test(s) || s === '' ? s : JSON.stringify(s); };
function stubWords(page) {
  return '---\ntitle: ' + fm(page.title) + '\ndescription: ' + fm(page.description) + '\nh1: ' + fm(page.h1) + '\n---\n';
}

const README = `# What you may edit

Everything in this folder (client/) is yours to edit: site.json (menus, pages, forms, style), tokens.css, words/, media/.
The build reads these and nothing else from the client side.

Do not edit anything in ../core/. It is the shared core, copied here whole; the build stops when a core file differs
from ../CORE.lock.json. To take a newer core, run update-core.mjs: it replaces core/ and the lock and never touches client/.

plan.feeder.json is the plan exactly as the feeder wrote it. It is a record; the build never reads it.
`;

// Fetches into DIR each named face with no row in DIR/fonts.json (weights 400 and 600), one family at a time; a failure is one line, never a stop.
async function fetchMissingFonts(css, dirIn, { http, sleep, log }) {
  const dir = resolve(dirIn), list = join(dir, 'fonts.json');
  let have = [];
  if (existsSync(list)) {
    try { have = JSON.parse(readFileSync(list, 'utf8')); } catch (e) { refuse(list + ' cannot be read: ' + oneLine(e.message)); }
    if (!Array.isArray(have)) refuse(list + ' must be a list of rows');
  }
  const todo = missingFonts(css, have.filter((r) => r && typeof r === 'object'));
  const added = [];
  let stopped = '';
  for (let i = 0; i < todo.length; i++) {
    const family = todo[i];
    if (stopped) { log('FONT NOT FETCHED: ' + family + ': ' + stopped); continue; }
    if (i) await sleep(GAP_MS);
    const tmp = mkdtempSync(join(tmpdir(), 'fetch-fonts-'));
    try {
      const rows = await getFonts({ families: family + ':400,600', out: tmp, http, sleep });
      mkdirSync(dir, { recursive: true });
      for (const r of rows) copyFileSync(join(tmp, r.file), join(dir, r.file));
      added.push(...rows);
    } catch (e) {
      const why = oneLine(e.message);
      log('FONT NOT FETCHED: ' + family + ': ' + why);
      if (/stopped: HTTP/.test(why)) stopped = why;
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  if (added.length) writeFileSync(list, JSON.stringify(have.concat(added), null, 2) + '\n');
}

export async function makeGenerator({ plan: planFile, out, core, words, media, fonts, validator, fetchFonts, fontsHttp, fontsSleep, log }) {
  if (fetchFonts && !fonts) refuse('--fetch-fonts needs --fonts DIR');
  const outDir = resolve(out);
  if (existsSync(outDir) && readdirSync(outDir).length > 0) refuse(outDir + ' exists and is not empty');
  let bytes, plan;
  try { bytes = readFileSync(planFile); plan = JSON.parse(bytes.toString('utf8')); } catch (e) { refuse('cannot read plan ' + planFile + ': ' + oneLine(e.message)); }
  const coreDir = resolve(core || join(HERE, 'core'));
  if (!existsSync(coreDir)) refuse('core folder not found: ' + coreDir);
  const problems = (await loadValidator(validator))(plan);
  if (problems.length) {
    refuse('plan fails validation (' + problems.length + '): ' + problems.slice(0, 3).map((x) => oneLine(x.code + ' ' + x.path + ' ' + x.msg)).join('; ') + (problems.length > 3 ? '; ...' : ''));
  }
  const css = tokensCss(plan); // throws before anything is written
  if (fetchFonts) await fetchMissingFonts(css, fonts, { http: fontsHttp || realHttp, sleep: fontsSleep || ((ms) => new Promise((r) => setTimeout(r, ms))), log: log || ((l) => console.error(l)) });
  const stubs = words ? null : (plan.pages || []).map((p) => [wordsName(p.route), stubWords(p)]);

  mkdirSync(join(outDir, 'client', 'words'), { recursive: true });
  mkdirSync(join(outDir, 'client', 'media'), { recursive: true });
  writeFileSync(join(outDir, 'build.mjs'), "// Generated by make-generator. Edit client/, never core/.\nimport { run } from './core/build.mjs';\nrun(import.meta.url);\n");
  cpSync(coreDir, join(outDir, 'core'), { recursive: true });
  writeLock(outDir, coreVersion(coreDir));
  writeFileSync(join(outDir, 'client', 'plan.feeder.json'), bytes);
  writeFileSync(join(outDir, 'client', 'site.json'), JSON.stringify(plan, null, 2) + '\n');
  writeFileSync(join(outDir, 'client', 'tokens.css'), css);
  writeFileSync(join(outDir, 'client', 'README.md'), README);
  if (words) cpSync(resolve(words), join(outDir, 'client', 'words'), { recursive: true });
  else for (const [name, text] of stubs) writeFileSync(join(outDir, 'client', 'words', name), text);
  if (media) cpSync(resolve(media), join(outDir, 'client', 'media'), { recursive: true });
  if (fonts && (!fetchFonts || existsSync(resolve(fonts)))) cpSync(resolve(fonts), join(outDir, 'client', 'fonts'), { recursive: true });   // fonts.json + the .woff2 files it names
  return outDir;
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const a = args(process.argv.slice(2));
  if (!a || !a.plan || !a.out) { console.error('usage: node make-generator.mjs --plan P.json --out GEN_DIR [--core DIR] [--words DIR] [--media DIR] [--fonts DIR] [--fetch-fonts]'); process.exit(2); }
  try {
    const dir = await makeGenerator({ plan: a.plan, out: a.out, core: a.core, words: a.words, media: a.media, fonts: a.fonts, fetchFonts: a['fetch-fonts'] === true, validator: a.validator });
    console.log('generator written: ' + dir);
  } catch (e) {
    if (!(e instanceof Refusal)) console.error('make-generator: ' + oneLine(e.stack || e.message));
    else console.error('make-generator: ' + oneLine(e.message));
    process.exit(1);
  }
}
