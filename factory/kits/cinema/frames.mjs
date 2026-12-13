// Page-hero frames from the agent's own drone film (round 2 D09): every content page opens on her own photo or film, and
// no two heroes open on the same shot. Home keeps the film (frame 0 of the loop = source 1.2 s); these are other moments
// of the same 10.4 s take (assets/site-media/m/video.mp4), with the hero film's grade (film.mjs GRADE). Strips (sy/sh)
// are full-width bands cut at their own height for the shorter "aerial band" heroes, so nothing is upscaled.
// Outputs: assets/site-media/film/<name>-<w>.jpg (git-ignored client media). lib.mjs registers them as M['film/<name>'].
// usage: node factory/kits/cinema/frames.mjs [--force]     (build.mjs runs it when a frame is missing; needs ffmpeg)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaFile } from './media-io.mjs';

import { MEDIA_DIR } from './pack.mjs';
const SRC = path.join(MEDIA_DIR, 'm/video.mp4');
const OUT = path.join(MEDIA_DIR, 'film');
const GRADE = 'eq=contrast=1.05:saturation=0.96:gamma=1.04:brightness=0.01,colorbalance=rs=-0.01:bs=0.02:rh=0.035:gh=0.01:bh=-0.035';
// round 2b D07c: the six inner heroes come from one drone pass, so each is a different moment AND a different crop of
// it (a wide view, the curve of homes, the roofs on the right, a street band, the bare hills, a tight band of roofs).
// name: [source seconds, crop x, crop y, crop width, crop height] (1920 x 1080 source). A crop narrower than 1920 is
// scaled up to at most 1.5x (golden-hour aerials under a scrim hold that).
export const FRAMES = {
  props: [9.6, 0, 0, 1920, 1080],       // Properties index: the green field and the curve of homes, the whole view
  buy: [4.5, 0, 300, 1320, 742],        // Buyer's guide: the lower-left curve of streets and homes
  value: [6.4, 600, 260, 1320, 742],    // Home valuation: the roofs on the right, closer in
  cash: [0.4, 0, 360, 1920, 720],       // Cash offer: an aerial band (the streets and roofs)
  test: [8.4, 0, 0, 1920, 700],         // Testimonials: the hills at golden hour, no homes
  blog: [2.0, 520, 560, 1400, 520],     // Journal: a tight band of roofs and trees
};
export const WIDTHS = [1280, 1920];
const outH = (n) => Math.round(FRAMES[n][4] * 1920 / FRAMES[n][3] / 2) * 2;
export const frameKey = (n) => ({ w: 1920, h: outH(n), src: Object.fromEntries(WIDTHS.map((w) => [w, `assets/site-media/film/${n}-${w}.jpg`])) });
// a frame file records its spec in a sidecar, so a changed crop is re-cut without --force
export function makeFrames(force = false) {
  let made = 0;
  for (const [n, spec] of Object.entries(FRAMES)) for (const w of WIDTHS) {
    const [t, x, y, cw, ch] = spec, f = path.join(OUT, `${n}-${w}.jpg`), side = f + '.spec';
    if (!force && fs.existsSync(f) && fs.existsSync(side) && fs.readFileSync(side, 'utf8') === spec.join(',')) continue;
    // a time limit; a timed-out or failed ffmpeg leaves no half-written frame (its .spec is written only after success)
    // made only in a media-gen run (temp file renamed over the name); a build only checks that it exists
    let made1;
    try { made1 = mediaFile(f, (tmp) => execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(t), '-i', SRC, '-frames:v', '1', '-vf', `crop=${cw}:${ch}:${x}:${y},${GRADE},scale=${w}:-2:flags=lanczos`, '-q:v', '3', tmp], { stdio: 'inherit', timeout: 120000 })); }
    catch (e) { throw new Error(`ffmpeg ${e.code === 'ETIMEDOUT' ? 'stopped at its 120 s time limit' : e.code === 'ENOENT' ? 'is not on PATH' : `failed (exit ${e.status})`} making ${f}`, { cause: e }); }
    if (!made1) continue;
    mediaFile(side, (tmp) => fs.writeFileSync(tmp, spec.join(',')));
    made++;
  }
  return made;
}
if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })()) process.env.CINEMA_MEDIA_MAKE = '1', console.log(`frames made: ${makeFrames(process.argv.includes('--force'))}`);
