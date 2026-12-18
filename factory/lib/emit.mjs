// The factory's emit step: writes ONE self-enclosed generator folder for one client (job EMIT).
// The folder MIRRORS the repo where the build reaches: <out>/factory/kits/<kit>, <out>/factory/looks, <out>/contracts, plus <out>/pack (the client's pack),
// so the kit's own code runs unedited (its relative imports still land inside the folder) and a build needs no file outside it.
// Root scripts (factory/emit/root): build.mjs, check.mjs, stamp.mjs. GENERATOR.md is the template plus the kit's PACK.md.
// This file holds no client word and no client value.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EMIT_DIR = path.join(REPO, 'factory', 'emit');
export const KITS = {
  signal: {
    dir: 'factory/kits/signal',
    // what a generator does not carry: the kit's own tests, its client-free sample pack and the tools that write that pack and PACK.md
    skip: ['test', 'packs', 'lib/client-scan.mjs', 'tools/make-pack-md.mjs', 'tools/make-plain-images.mjs', 'tools/make-plain-pack.mjs', 'tools/plain-pack-base', 'tools/pack-md-template.md'],
  },
};
// what of factory/looks a build reads (lib, the facets, the design-farm copy, the fonts, the recipes, the site roles)
const LOOKS_KEEP = ['lib', 'facets', 'farm', 'fonts', 'recipes.json', 'site-roles.css'];
const ROOT_FILES = ['build.mjs', 'check.mjs', 'stamp.mjs'];
const MARK = '<!-- pack reference: the kit\'s PACK.md, word for word -->';

export class Refusal extends Error {}
const refuse = (m) => { throw new Refusal(m); };
const real = (p) => { let q = path.resolve(p); const rest = []; while (!fs.existsSync(q)) { rest.unshift(path.basename(q)); const up = path.dirname(q); if (up === q) break; q = up; } return path.join(fs.realpathSync(q), ...rest); };
const inside = (p, dir) => { const r = path.relative(real(dir), real(p)); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26, ...o });

// the look that goes into the pack: { recipe } | { own } | null (v4). Throws Refusal on a bad look.
async function chosenLook(packLook, recipe, lookFile) {
  const { lookSpec } = await import(pathToFileURL(path.join(REPO, 'factory/kits/signal/lib/look.mjs')).href);
  let file = null;
  if (lookFile) { try { file = JSON.parse(fs.readFileSync(path.resolve(lookFile), 'utf8')); } catch (e) { refuse('--look file: ' + e.message); } }
  let spec;
  try { spec = lookSpec(packLook, recipe, file); } catch (e) { refuse(e.message); }
  if (spec && spec.recipe) { const known = Object.keys(JSON.parse(fs.readFileSync(path.join(REPO, 'factory/looks/recipes.json'), 'utf8')).recipes); if (!known.includes(spec.recipe)) refuse('unknown recipe "' + spec.recipe + '"; known: ' + known.join(', ')); }
  return { spec, given: !!(recipe || lookFile) };
}

// the files a contracts folder needs: validate.mjs and place.mjs and everything they import by a relative path
function contractsClosure(dir) {
  const seen = new Set(), todo = ['validate.mjs', 'place.mjs'];
  while (todo.length) {
    const f = todo.pop(); if (seen.has(f)) continue;
    const abs = path.join(dir, f); if (!fs.existsSync(abs)) refuse('the contracts folder ' + dir + ' has no ' + f);
    seen.add(f);
    if (/\.mjs$/.test(f)) for (const m of fs.readFileSync(abs, 'utf8').matchAll(/(?:from|import)\s*['"](\.\/[^'"]+)['"]/g)) todo.push(path.posix.normalize(path.posix.join(path.posix.dirname(f.split(path.sep).join('/')), m[1])));
  }
  return [...seen].sort();
}

export async function emit({ kit, pack, out, look, recipe, date, contracts }) {
  const K = KITS[kit]; if (!K) refuse('kit "' + kit + '" cannot be emitted yet; known: ' + Object.keys(KITS).join(', '));
  if (!pack || !fs.existsSync(path.join(pack, 'pack.json'))) refuse('--pack must be a pack folder (pack.json not found in ' + pack + ')');
  if (!out) refuse('--out is required');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) refuse('--date must be YYYY-MM-DD');
  if (inside(out, REPO)) refuse('--out is inside the repo (' + REPO + '): client data never enters the repo');
  if (inside(out, pack)) refuse('--out is inside the pack: the pack is read only');
  if (inside(pack, out)) refuse('--out holds the pack');
  if (fs.existsSync(out) && fs.readdirSync(out).length) refuse('--out ' + out + ' is not empty');
  const kitDir = path.join(REPO, K.dir);
  const cdir = path.resolve(contracts || process.env.SIGNAL_CONTRACTS_DIR || path.join(REPO, 'contracts'));
  const packJson = JSON.parse(fs.readFileSync(path.join(pack, 'pack.json'), 'utf8'));
  const { spec, given } = await chosenLook(packJson.look, recipe, look);
  const needed = contractsClosure(cdir);
  const checked = sh(process.execPath, [path.join(kitDir, 'check-pack.mjs'), '--pack', pack]);
  if (checked.status !== 0) refuse('the pack cannot build:\n' + (checked.stdout + checked.stderr).trim());
  const head = sh('git', ['-C', REPO, 'rev-parse', 'HEAD']);
  if (head.status !== 0) refuse('the factory commit cannot be read (git rev-parse HEAD failed)');
  const dirty = sh('git', ['-C', REPO, 'status', '--porcelain', '--', K.dir, 'factory/looks', 'contracts']).stdout.trim() !== '';

  fs.mkdirSync(out, { recursive: true });
  const skip = new Set(K.skip.map((s) => path.join(kitDir, ...s.split('/'))));
  fs.cpSync(kitDir, path.join(out, K.dir), { recursive: true, filter: (s) => !skip.has(s) });
  for (const n of LOOKS_KEEP) fs.cpSync(path.join(REPO, 'factory/looks', n), path.join(out, 'factory/looks', n), { recursive: true });
  for (const f of needed) { fs.mkdirSync(path.dirname(path.join(out, 'contracts', f)), { recursive: true }); fs.copyFileSync(path.join(cdir, f), path.join(out, 'contracts', f)); }
  fs.cpSync(pack, path.join(out, 'pack'), { recursive: true });
  if (given) {   // the chosen look goes into the emitted pack (never into the client's own)
    const pj = path.join(out, 'pack/pack.json'), txt = fs.readFileSync(pj, 'utf8'), P = JSON.parse(txt);
    P.look = spec; fs.writeFileSync(pj, JSON.stringify(P, null, txt.includes('\n') ? 2 : 0));
  }
  for (const f of ROOT_FILES) fs.copyFileSync(path.join(EMIT_DIR, 'root', f), path.join(out, f));
  const day = date || new Date().toISOString().slice(0, 10);
  const stamp = { schema: 'omnikom-generator/1', kit, factoryCommit: head.stdout.trim(), factoryDirty: dirty, look: spec, date: day };
  fs.writeFileSync(path.join(out, 'generator.json'), JSON.stringify(stamp, null, 2) + '\n');
  const packMd = fs.readFileSync(path.join(out, K.dir, 'PACK.md'), 'utf8');
  const tpl = fs.readFileSync(path.join(EMIT_DIR, 'GENERATOR.template.md'), 'utf8');
  const fill = { KIT: kit, KITDIR: K.dir, COMMIT: stamp.factoryCommit, DATE: day, LOOK: spec ? JSON.stringify(spec) : '{"v": 4} (the kit\'s own look; the pack has no look key)' };
  const md = tpl.replace(/\{\{([A-Z]+)\}\}/g, (m, k) => { if (!(k in fill)) throw new Error('template placeholder ' + m + ' has no value'); return fill[k]; });
  fs.writeFileSync(path.join(out, 'GENERATOR.md'), md.replace(/\s*$/, '\n\n') + MARK + '\n\n' + packMd);
  return { out, stamp, files: walk(out).length };
}

const walk = (dir) => { const o = []; (function w(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) w(p); else o.push(p); } })(dir); return o; };

// ------------------------------------------------------------------ R2: every import of every code file stays inside the folder
// Imports (static, dynamic, side-effect), new URL(..., import.meta.url), absolute paths and file: URLs written in code, package imports.
// Paths the build composes at run time are proven by the traced build (test/emit-fs-trace.mjs), not here.
export function scanEnclosure(root) {
  const problems = [], R = path.resolve(root);
  const inR = (p) => { const r = path.relative(R, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
  for (const f of walk(R).filter((x) => /\.(mjs|js|cjs)$/.test(x))) {
    const t = fs.readFileSync(f, 'utf8'), rel = path.relative(R, f).split(path.sep).join('/'), line = (i) => rel + ':' + t.slice(0, i).split('\n').length;
    const specs = [];
    for (const m of t.matchAll(/(?:^|[;{}\s])(?:import|export)\b[^'"`;]*?\bfrom\s*(['"])([^'"]+)\1/g)) specs.push([m[2], m.index]);
    for (const m of t.matchAll(/(?:^|[;{}\s])import\s*(['"])([^'"]+)\1/g)) specs.push([m[2], m.index]);
    for (const m of t.matchAll(/\bimport\s*\(\s*(['"])([^'"]+)\1/g)) specs.push([m[2], m.index]);
    for (const [s, i] of specs) {
      if (s.startsWith('node:')) continue;
      if (s.startsWith('./') || s.startsWith('../')) { const abs = path.resolve(path.dirname(f), s); if (!inR(abs)) problems.push(line(i) + ' imports ' + s + ' which is outside the folder'); else if (!fs.existsSync(abs)) problems.push(line(i) + ' imports ' + s + ' which is not in the folder'); }
      else if (/^(file:|\/|[A-Za-z]:[\\/])/.test(s)) problems.push(line(i) + ' imports the absolute path ' + s);
      else problems.push(line(i) + ' imports the package or builtin "' + s + '" (a generator has no dependency)');
    }
    for (const m of t.matchAll(/new URL\(\s*(['"])([^'"]+)\1\s*,\s*import\.meta\.url/g)) { const abs = path.resolve(path.dirname(f), m[2]); if (!inR(abs)) problems.push(line(m.index) + ' reads ' + m[2] + ' which is outside the folder'); }
    for (const m of t.matchAll(/(['"`])((?:file:\/\/\/|(?<![A-Za-z0-9])[A-Za-z]:[\\/])[^'"`]*)\1/g)) problems.push(line(m.index) + ' writes the absolute path ' + m[2]);
  }
  return problems;
}

// ------------------------------------------------------------------ R4: every path GENERATOR.md names (above the pack reference) is in the folder
// A path is a backticked token with a "/" or a known extension; "node <file>" is checked for the file; a token with <...> or * is checked up to that part.
export function checkGeneratorPaths(md, root) {
  const i = md.indexOf(MARK), body = i < 0 ? md : md.slice(0, i), problems = [];
  for (const m of body.matchAll(/`([^`\n]+)`/g)) {
    let tok = m[1].trim();
    const node = /^node\s+(\S+)/.exec(tok); if (node) tok = node[1];
    else if (/\s/.test(tok) || tok.startsWith('-') || tok.startsWith('"') || tok.startsWith('{')) continue;
    if (!node && !(/\//.test(tok) || /\.(mjs|json|md|js|html|css|svg|jpg|png)$/.test(tok))) continue;
    if (/^(https?:|\/[a-z-]*\/?$)/.test(tok) || /^\/(assets|connect)/.test(tok)) continue;   // site URLs, not files
    const cut = tok.search(/[<*]/); let p = cut >= 0 ? tok.slice(0, cut) : tok;
    if (cut >= 0) p = p.replace(/[^/]*$/, '');
    if (!p) continue;
    if (!fs.existsSync(path.join(root, p))) problems.push('GENERATOR.md names ' + m[1] + ' which is not in the emitted folder');
  }
  return [...new Set(problems)];
}
