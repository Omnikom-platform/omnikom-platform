// the build READS the client's media (the site folder/assets/site-media) and never writes it.
// Media made from her own files (film.mjs hero, frames, graded copies, crops, slim and phone copies) is made only by
// media-gen.mjs, which runs the build's makers in their old order with CINEMA_MEDIA_MAKE=1 (CINEMA_MEDIA_FORCE=1 on --force).
// A normal build only checks that each such file exists: a missing one is recorded, and needMedia() (build.mjs, before any
// page is written) prints one line per file and exits 1.
// writeMedia: every media write goes to a new temp file in the same folder and is renamed over the old name, so a file with a
// second name (a hard link, e.g. a media folder linked from another checkout) is never changed through that other name.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MEDIA_DIR } from './pack.mjs';
const MEDIA = MEDIA_DIR;
export const MAKE = () => process.env.CINEMA_MEDIA_MAKE === '1';
export const FORCE = () => MAKE() && process.env.CINEMA_MEDIA_FORCE === '1';
const rel = (f) => path.relative(MEDIA, path.resolve(f)).split(path.sep).join('/');
export const missingMsg = (f) => `assets/site-media/${rel(f)} is missing: run the pack's media tool`;
const MISSING = new Set();
let checked = false, late = () => {};
// a file found missing after needMedia() (a phone crop, named only while its page renders): print its line, run late() (build.mjs
// takes the pages written so far away) and stop with exit 1; the real message is never wrapped in another error
export const onLateStop = (fn) => { late = fn; };
const lateStop = (f) => { console.error(missingMsg(f)); late(); process.exit(1); };

// make(tmp) writes the new file at tmp (same folder, same extension, so ffmpeg picks the same format); it is renamed over out
export function writeMedia(out, make) {
  if (process.env.CINEMA_MEDIA_READONLY === '1') throw new Error('CINEMA_MEDIA_READONLY=1: a write into the media folder is refused: ' + out);
  const ext = path.extname(out), tmp = path.join(path.dirname(out), `${path.basename(out, ext)}.~${process.pid}${ext}`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try { make(tmp); fs.renameSync(tmp, out); } finally { fs.rmSync(tmp, { force: true }); }
}
// a maker's write: in a media-gen run it is made (true); in a build it is only checked: an existing file is used as it is
// (false), a missing one is recorded (false), and after needMedia() has run a missing one stops the build at once (lateStop)
export function mediaFile(out, make) {
  if (MAKE()) { writeMedia(out, make); return true; }
  if (!fs.existsSync(out)) { if (checked) lateStop(out); MISSING.add(path.resolve(out)); }
  return false;
}
export function noteMissing(out) { if (!fs.existsSync(out)) MISSING.add(path.resolve(out)); }
// every file the manifest (media.json) names, one line each when it is not on disk.
// media.mjs makes them; a release that skipped it would otherwise build pages that point at nothing. exists takes a path from the site root.
export const missingManifestLines = (M, exists) => Object.values(M).flatMap((m) => Object.values(m.src || {})).filter((p) => !exists(p)).map((p) => `${p} is missing: run node media.mjs`);
export function needMedia() {
  checked = true;
  if (!MISSING.size) return;
  for (const f of [...MISSING].sort()) console.error(missingMsg(f));
  process.exit(1);
}
