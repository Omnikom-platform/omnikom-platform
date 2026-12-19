import { T } from './pack.mjs';
// One photo grade for editorial, stock, city and portrait images (round 2 D18), so they sit in the hero film's warm
// golden-hour palette. Colour balance only, no darkening (DESIGN.md 3): saturation down a little, a touch of gamma lift,
// warm shadows. Listing photos (l/) are NEVER graded, and no source file is changed: graded copies are written to
// assets/site-media/graded/<same path>, and lib.mjs points the media manifest at a graded copy when one exists.
// usage: node factory/kits/cinema/grade.mjs [--force] [--stats]   (build.mjs runs it when a copy is missing; needs ffmpeg)
//   --stats prints mean saturation and luminance (ffmpeg signalstats SATAVG / YAVG) for a sample, before and after.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaFile } from './media-io.mjs';

import { PACK_DIR as HERE, SITE_ROOT as SITE } from './pack.mjs';
export const GRADE = 'eq=saturation=0.86:gamma=1.02,colorbalance=rs=0.05:gs=0.02:bs=-0.06';
// which manifest keys are graded: her editorial and portrait photos (m/, minus logos and files), city photos (n/), guide
// photos (g/) and article photos (b/). Never l/ (listings) or a/ (credential badges).
export const graded = (k) => /^(m|n|g|b)\//.test(k) && !/^m\/logo/.test(k);
export const gradedPath = (p) => p.replace(/^assets\/site-media\//, 'assets/site-media/graded/');
export function makeGraded(M, force = false) {
  let made = 0;
  for (const [k, m] of Object.entries(M)) {
    if (!graded(k) || !m.src) continue;
    for (const p of Object.values(m.src)) {
      if (!/\.jpe?g$/i.test(p)) continue;
      const a = path.join(SITE, p), b = path.join(SITE, gradedPath(p));
      if (!fs.existsSync(a) || (!force && fs.existsSync(b))) continue;
      // a time limit; a timed-out or failed ffmpeg leaves no half-written copy (a later run skips every copy that exists)
      // made only in a media-gen run (temp file renamed over the name); a build only checks that it exists
      try { if (!mediaFile(b, (tmp) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', a, '-vf', GRADE, '-q:v', '2', tmp], { stdio: 'inherit', timeout: 120000 }))) continue; }
      catch (e) { throw new Error(`ffmpeg ${e.code === 'ETIMEDOUT' ? 'stopped at its 120 s time limit' : e.code === 'ENOENT' ? 'is not on PATH' : `failed (exit ${e.status})`} making ${b}`, { cause: e }); }
      made++;
    }
  }
  return made;
}
export function stats(file) {
  const out = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', '-'], { encoding: 'utf8', timeout: 60000 });
  const g = (k) => +(out.match(new RegExp(`lavfi\\.signalstats\\.${k}=([\\d.]+)`)) || [])[1];
  return { sat: g('SATAVG'), lum: g('YAVG') };
}
if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })()) {
  process.env.CINEMA_MEDIA_MAKE = '1';
  const M = JSON.parse(fs.readFileSync(path.join(HERE, 'media.json'), 'utf8'));
  console.log(`graded copies made: ${makeGraded(M, process.argv.includes('--force'))}`);
  if (process.argv.includes('--stats')) {
    for (const p of ['assets/site-media/m/aerialPool-1600.jpg', T("grade.p.s01"), 'assets/site-media/m/agentBg-1600.jpg', 'assets/site-media/g/sell-0-1600.jpg', T("grade.p.s02")]) {
      const a = stats(path.join(SITE, p)), b = stats(path.join(SITE, gradedPath(p)));
      console.log(`${p}: saturation ${a.sat.toFixed(1)} -> ${b.sat.toFixed(1)}, luminance ${a.lum.toFixed(1)} -> ${b.lum.toFixed(1)}`);
    }
    const h = stats(path.join(SITE, 'assets/site-media/hero/hero-wide.jpg'));
    console.log(`reference, hero film still: saturation ${h.sat.toFixed(1)}, luminance ${h.lum.toFixed(1)}`);
  }
}
