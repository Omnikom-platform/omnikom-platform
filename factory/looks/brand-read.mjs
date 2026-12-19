// Reads a client's brand colours from their own site. No AI.
//   node factory/looks/brand-read.mjs --dir <folder> | --url <https://...> --save <dir> [--image <png>] [--json]
//   node factory/looks/brand-read.mjs --image <png> [--json]
// --dir reads every .html, .css and .svg file of a folder. --url takes one GET of the page, its stylesheets and its svg logo (8 files at most,
// 1 second apart), saves them under --save, and reads that folder. A 429 or 403 stops at once: "brand-read: BLOCKED <status> <host>", exit 2.
// --image reads a PNG (a screenshot of the site, or a logo) by the design farm's method; with --dir or --url a colour both reads found ranks first.
// --json prints { brand: [hex...], ground, fonts, detail }: brand is what directions.mjs --brand takes, best first; each detail entry says which read found it.
import { readBrand, fetchSite, Blocked, readImageBrand, combineReads } from './lib/brand-read.mjs';

const args = process.argv.slice(2), opt = {};
const usage = () => { console.error('usage: brand-read.mjs --dir <folder> | --url <https://...> --save <dir> [--image <png>] [--json]  |  --image <png> [--json]'); process.exit(1); };
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--json') opt.json = true;
  else if (['--dir', '--url', '--save', '--image'].includes(args[i]) && args[i + 1] !== undefined) opt[args[i].slice(2)] = args[++i];
  else usage();
}
if ((opt.dir && opt.url) || (opt.url && !opt.save) || (!opt.dir && !opt.url && !opt.image)) usage();
try {
  const folder = opt.dir || (opt.url ? opt.save : null);
  if (opt.url) await fetchSite(opt.url, folder);
  const css = folder ? readBrand(folder) : null, img = opt.image ? readImageBrand(opt.image) : null;
  const r = combineReads(css, img);
  if (opt.json) console.log(JSON.stringify({ brand: r.top.map((x) => x.hex), ground: r.ground, fonts: r.fonts, detail: r.top }, null, 2));
  else {
    console.log('brand-read: ' + [css ? css.files + ' file(s) read' : '', img ? 'image read' : ''].filter(Boolean).join(', '));
    if (!r.top.length) console.log('no brand colour found: only greys, white and black (or nothing) in ' + [css ? css.files + ' file(s)' : '', img ? 'the image' : ''].filter(Boolean).join(' and '));
    r.top.forEach((x, i) => console.log((i + 1) + '. ' + x.hex + '  weight ' + x.weight + '  uses ' + x.uses + (x.share != null ? '  share ' + (x.share * 100).toFixed(2) + '%' : '') + '  found: ' + x.found.join('+') + '  ' + x.where.join(', ')));
    console.log('ground: ' + r.ground);
    console.log('fonts: ' + (r.fonts.slice(0, 6).join(', ') || '(none named)'));
  }
} catch (e) {
  if (e instanceof Blocked) { console.error(e.message); process.exit(2); }
  console.error('brand-read: ' + e.message.replace(/^brand-read: /, '').split('\n')[0]); process.exit(1);
}
