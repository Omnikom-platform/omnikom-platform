// Where the build writes the site (, owner M352, 2026-11-30): only into its output folder, never into a
// tracked one. The folder is `node build.mjs --out <dir>`, else the environment CINEMA_OUT (the build sets it for every
// script it starts, and readers such as coverage.mjs use it), else the out folder (git-ignored).
//   SRC        the site folder, the INPUT side:  (code, data, state) and assets/site-media (client media, git-ignored)
//   OUT_DIR    the built site: pages, bundles, fonts, sitemap, _headers ... and the inputs of static, copied in
//   BUILD_DATA OUT_DIR/.build: the build's own report files (keys.json, tiles.json); a dot folder is never uploaded
// prepareOut() (build.mjs, before anything is written): makes OUT_DIR, links OUT_DIR/assets/site-media to the input
// folder by a junction (the media is 2,900 files and several GB: a copy per build would double it on disk; launch.mjs and
// deploy-preview.mjs copy it dereferenced, so the folder they publish holds real files), and copies static in.
import fs from 'node:fs';
import path from 'node:path';
import { KIT_DIR, PACK_DIR, SITE_ROOT } from './pack.mjs';
import { MOD } from './modules.mjs';

const HERE = KIT_DIR;
export const SRC = SITE_ROOT;   // the folder that holds assets/site-media (pack.json "mediaDir")
export const STATIC = path.join(PACK_DIR, 'static');   // the client's static files; the kit's own are in KIT_STATIC
const KIT_STATIC = path.join(HERE, 'static');
const a = process.argv, i = /build\.mjs$/.test(a[1] || '') ? a.indexOf('--out') : -1;
if (i > 1 && (!a[i + 1] || a[i + 1].startsWith('--'))) throw new Error('build.mjs --out needs a folder');
export const OUT_DIR = path.resolve(i > 1 ? a[i + 1] : process.env.CINEMA_OUT || path.join(SRC, '_out'));
const inside = (p, d) => (p + path.sep).toLowerCase().startsWith(d.toLowerCase() + path.sep);
// the output folder may be the out folder or any folder outside the site folder, never the site folder itself or a folder in it
if (inside(SRC, OUT_DIR) || (inside(OUT_DIR, SRC) && !inside(OUT_DIR, path.join(SRC, '_out')))) throw new Error(`output folder ${OUT_DIR}: give the pack's _out or a folder outside the pack's site folder`);
process.env.CINEMA_OUT = OUT_DIR;
export const BUILD_DATA = path.join(OUT_DIR, '.build');

export function syncStatic() {
  fs.cpSync(KIT_STATIC, OUT_DIR, { recursive: true, preserveTimestamps: true });
  // terrainMap off: the stills of the 3D map are not copied (modules.mjs)
  fs.cpSync(STATIC, OUT_DIR, { recursive: true, preserveTimestamps: true, filter: (f) => MOD('terrainMap') || !/[\\/]map-still-[^\\/]*$/.test(f) });
}
export function prepareOut() {
  fs.mkdirSync(BUILD_DATA, { recursive: true });
  const media = path.join(SRC, 'assets', 'site-media'), link = path.join(OUT_DIR, 'assets', 'site-media');
  fs.mkdirSync(media, { recursive: true }); fs.mkdirSync(path.dirname(link), { recursive: true });
  let real = null; try { real = fs.realpathSync(link); } catch { /* missing */ }
  if (real && real.toLowerCase() !== fs.realpathSync(media).toLowerCase()) throw new Error(`${link} is not a link to ${media}`);
  if (!real) fs.symlinkSync(media, link, 'junction');
  syncStatic();
}
