// Makes the plain pack's pictures: flat placeholders (two flat colour blocks, no photo, no text) and the plain wordmark and partner marks as SVG.
// Run: node tools/make-plain-images.mjs [--pack <dir>]   (default: packs/plain). The JPEG and PNG files are made by ffmpeg (SIGNAL_FFMPEG or ffmpeg on PATH);
// The source is made in a pixel format without chroma subsampling (yuvj444p for JPEG, rgb24 for PNG): the colour source of ffmpeg 6.x rounds an odd width or height
// down to the chroma grid (411 to 410), the 8.x source does not, so the same call made different sizes on different ffmpeg versions.
// the build needs ffmpeg again for the pictures at 700 px or wider (it makes their responsive copies), as it does for a real pack.
// The files are committed, so this only has to run again when this list changes.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--pack');
const PACK = path.resolve(i >= 0 ? process.argv[i + 1] : path.join(KIT, 'packs/plain'));
const FFMPEG = process.env.SIGNAL_FFMPEG || 'ffmpeg';

// [file under assets/, width, height, sky colour, ground colour]  (ground = the lower 30 percent)
const FLAT = [
  ['stock/home-hero.jpg', 1600, 900, 'D6DCE3', 'B8C0CB'],
  ['stock/hero-buying.jpg', 640, 427, 'D9DDD6', 'BDC4B8'],
  ['stock/hero-selling.jpg', 640, 427, 'DEDAD3', 'C6C0B4'],
  ['stock/hero-financing.jpg', 640, 427, 'D3DBE0', 'B4C1CA'],
  ['stock/hero-value.jpg', 606, 500, 'DADCE2', 'BCC0CB'],
  ['stock/hero-connect.jpg', 640, 427, 'DCD9DE', 'C2BDC8'],
  ['stock/hero-areas.jpg', 640, 427, 'D5DDDA', 'B6C5BF'],
  ['stock/hero-default.jpg', 640, 427, 'D8DCE0', 'BAC1C8'],
  ['stock/hero-team.jpg', 640, 427, 'DAD8D4', 'C0BCB5'],
  ['stock/city-1.jpg', 1200, 800, 'D7DDE2', 'B9C3CC'],
  ['stock/city-2.jpg', 1200, 800, 'DBDBD3', 'C1C1B4'],
  ['stock/city-3.jpg', 1200, 800, 'D4DADD', 'B5BFC4'],
  ['stock/band-lake.jpg', 600, 399, 'CBD3DA', 'A9B5C0'],
  ['stock/band-patio.jpg', 600, 424, 'D2D3D8', 'B3B6BF'],
  ['stock/og-image.jpg', 1200, 630, 'D8DCE1', 'BAC1CA'],
  ['stock/home-stone-trees-crop.jpg', 606, 500, 'D9DBDF', 'BCC0C7'],
  ['team/agent-1.jpg', 160, 160, 'D4D9DF', 'B6BEC8'],
  ['team/agent-2.jpg', 160, 160, 'DAD7D2', 'C0BBB2'],
  ['team/agent-3.jpg', 160, 160, 'D3DBD8', 'B4C2BD'],
  ['code/home-value-value-card-v4.png', 400, 411, 'E4E7EB', 'CDD3DA'],
  ['code/corridor-base.jpg', 640, 560, 'DDE3E6', 'C7D0D4'],
  ['apple-touch-icon.png', 180, 180, '2E3A4A', '222C39'],
];

const norm = (p) => path.join(PACK, 'assets', p);
for (const [f, w, h, sky, ground] of FLAT) {
  const dst = norm(f);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const jpg = /\.jpe?g$/i.test(f);
  execFileSync(FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x${sky}:s=${w}x${h}:d=1,format=${jpg ? 'yuvj444p' : 'rgb24'}`, '-vf', `drawbox=x=0:y=ih*0.7:w=iw:h=ih*0.3:color=0x${ground}:t=fill`, '-frames:v', '1', ...(jpg ? ['-q:v', '6'] : []), dst], { stdio: 'pipe', timeout: 60000 });
}

// the plain wordmark (the name in a plain sans face) and mark (a rounded square with one letter); dark text for light grounds, light text for dark grounds
const NAME = 'Sample Realty';
const wordmark = (ink) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 98" width="280" height="98" role="img" aria-label="${NAME}"><text x="140" y="58" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="700" letter-spacing="0.5" fill="${ink}">${NAME}</text></svg>\n`;
const mark = (ink) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="${NAME}"><rect x="4" y="4" width="56" height="56" rx="14" fill="none" stroke="${ink}" stroke-width="4"/><text x="32" y="43" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="30" font-weight="700" fill="${ink}">S</text></svg>\n`;
const partner = (label, ink) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 32" width="160" height="32" role="img" aria-label="${label}"><text x="80" y="22" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="18" font-weight="700" fill="${ink}">${label}</text></svg>\n`;
const SVG = [
  ['brand/sample-wordmark.svg', wordmark('#1F2A37')], ['brand/sample-wordmark-light.svg', wordmark('#FFFFFF')],
  ['brand/sample-mark.svg', mark('#1F2A37')], ['brand/sample-mark-light.svg', mark('#FFFFFF')],
  ['brand/partners/sample-partner-1.svg', partner('Partner One', '#4B5563')], ['brand/partners/sample-partner-2.svg', partner('Partner Two', '#4B5563')],
];
for (const [f, text] of SVG) { fs.mkdirSync(path.dirname(norm(f)), { recursive: true }); fs.writeFileSync(norm(f), text); }
console.log(`wrote ${FLAT.length} placeholder pictures and ${SVG.length} SVG marks to ${path.join(PACK, 'assets')}`);
