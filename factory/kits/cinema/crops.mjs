// Clean crops of listing photos (v4.1 brief 7): a frame whose corner carries a baked-in mark is cropped so cards and
// heroes show the photo clean; the detail page states the disclosure as text under it. Runs from build.mjs when a crop
// file is missing. Needs ffmpeg on PATH (as film.mjs does). Crops are listed in lib.mjs CROPS.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { M, CROPS } from './lib.mjs';
import { SRC as SITE } from './out.mjs';
import { mediaFile } from './media-io.mjs';   // crops read and write the INPUT media folder

// ffmpeg with a time limit; on a timeout or a failure the half-written file is removed (the next run would skip it as made)
// made only in a media-gen run (temp file renamed over the name); a build only checks that it exists
const ff = (args, ms = 120000) => { const out = args[args.length - 1]; try { return mediaFile(out, (tmp) => execFileSync('ffmpeg', [...args.slice(0, -1), tmp], { stdio: 'inherit', timeout: ms })); } catch (e) { throw new Error(`ffmpeg ${e.code === 'ETIMEDOUT' ? `stopped at its ${ms / 1000} s time limit` : e.code === 'ENOENT' ? 'is not on PATH' : `failed (exit ${e.status})`} making ${out}`, { cause: e }); } };

export function makeCrops() {
  let made = 0;
  for (const [key, c] of Object.entries(CROPS)) {
    const src = M[c.from], out = M[key]; if (!src || !out) continue;
    for (const w of Object.keys(src.src)) {
      const a = path.join(SITE, src.src[w]), b = path.join(SITE, out.src[w]);
      if (fs.existsSync(b)) continue;
      if (ff(['-v', 'error', '-y', '-i', a, '-vf', `crop=iw:trunc(ih*${c.keep}/2)*2:0:0`, '-q:v', '3', b])) made++;
    }
  }
  return made;
}
if (process.argv[1] && (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })()) process.env.CINEMA_MEDIA_MAKE = '1', console.log(`crops made: ${makeCrops()}`);
