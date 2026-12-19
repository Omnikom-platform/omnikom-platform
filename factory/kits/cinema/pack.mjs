// The ONE loader of the cinema kit: every client value, file and path comes in through this module.
// `--pack <dir>` (else env CINEMA_PACK) names the client pack: a folder with pack.json, the client's data files and the media path.
// `--meta <dir>` (default <out>-meta) holds what the build keeps between runs (the sitemap ledger, packed-map caches, bundle scratch).
// `--deps <dir>` holds the pinned libraries (default: .deps in the pack folder). The kit writes only inside --out and --meta.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookSpec, refusal, fontRefusal } from './look.mjs';

export const KIT_DIR = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv;
const arg = (k) => { const i = argv.indexOf('--' + k); return i > 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
const packArg = arg('pack') || process.env.CINEMA_PACK;
if (!packArg) throw new Error('cinema kit: give --pack <dir> (a folder with pack.json)');
export const PACK_DIR = path.resolve(packArg);
const packFile = path.join(PACK_DIR, 'pack.json');
if (!fs.existsSync(packFile)) throw new Error(`cinema kit: ${packFile} is missing`);
export const PACK = JSON.parse(fs.readFileSync(packFile, 'utf8'));
export const ID = PACK.identity || {};
export const TEXT = PACK.text || {};
export const DATA = PACK.data || {};
export const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');   // the client's lists and tables the code reads (listing slugs, overrides)
// the internal code prefix of the client's output (class names, page globals, id stems): a pack value, put in by the build
export const PFX = ID.prefix || '';
// the look of the build: null (today's path: no "look" key, or {"v": 4}) or { recipe } from pack.json "look" or --recipe <name> (look.mjs, factory/looks)
export const LOOKSPEC = (() => { try { return lookSpec(PACK.look, arg('recipe')); } catch (e) { throw new Error('cinema kit: LOOK ' + e.message); } })();
// a recipe is checked against the kit's own text pairs before anything else is read or written; a refused or unknown recipe stops the build by name
if (LOOKSPEC) { const fc = path.join(PACK_DIR, 'fonts', 'fonts.css'); const why = refusal(LOOKSPEC.recipe) || fontRefusal(LOOKSPEC.recipe, fs.existsSync(fc) ? fs.readFileSync(fc, 'utf8') : ''); if (why) { console.error('BUILD STOPPED: LOOK ' + why); process.exit(1); } }
// a named identity value the build cannot do without ('social.instagram' = identity.social.instagram): the pack lacks it, the build stops
export const need = (name) => { let o = ID; for (const p of name.split('.')) { if (o === undefined || o === null || !(p in Object(o))) throw new Error('cinema kit: the pack lacks identity.' + name); o = o[p]; } return o; };
// T('page.part.key', a, b): the pack's text with ⟦0⟧ ⟦1⟧ ... replaced by the arguments (one pass, never a replacement string)
export const T = (key, ...a) => {
  let o = TEXT;
  for (const k of key.split('.')) { if (o === undefined || o === null || !(k in Object(o))) throw new Error('cinema kit: the pack lacks text.' + key); o = o[k]; }
  if (typeof o !== 'string') throw new Error('cinema kit: text.' + key + ' is not a text');
  return a.length ? o.replace(/\u27e6(\d+)\u27e7/g, (m, i) => String(a[+i])) : o;
};
const outArg = arg('out') || process.env.CINEMA_OUT;
const metaArg = arg('meta') || process.env.CINEMA_META || (outArg ? path.resolve(outArg) + '-meta' : null);
if (!metaArg) throw new Error('cinema kit: give --out <dir> (and optionally --meta <dir>)');
export const META_DIR = path.resolve(metaArg);
export const DEPS_DIR = path.resolve(arg('deps') || process.env.CINEMA_DEPS || path.join(PACK_DIR, '.deps'));
export const MEDIA_DIR = path.resolve(PACK_DIR, PACK.mediaDir || '');
if (!/[\\/]assets[\\/]site-media$/.test(MEDIA_DIR)) throw new Error(`cinema kit: pack.json "mediaDir" must end in assets/site-media (got ${MEDIA_DIR})`);
// the folder that holds assets/site-media (the build reads media paths such as assets/site-media/m/x.jpg from here)
export const SITE_ROOT = path.resolve(MEDIA_DIR, '..', '..');
process.env.CINEMA_PACK = PACK_DIR; process.env.CINEMA_META = META_DIR; process.env.CINEMA_DEPS = DEPS_DIR;
