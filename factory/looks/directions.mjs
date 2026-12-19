// Directions for one client colour. node factory/looks/directions.mjs --brand <hex>[,<hex>...] [--second <hex>] [--n 3] [--prefer-ground paper|night]
//   [--only-ground paper|night] --out <dir>
// Writes direction-1.json ... (each file is a look the signal kit takes as is: build.mjs --look <file>) and prints one line per direction and
// one line per dropped candidate. Exit 1 with one line when no direction passes.
import fs from 'node:fs';
import path from 'node:path';
import * as D from './lib/directions.mjs';

const USAGE = 'usage: directions.mjs --brand #rrggbb[,#rrggbb...] [--second #rrggbb] [--n 3] [--prefer-ground paper|night] [--only-ground paper|night] --out <dir>';
const fail = (m) => { console.error(m); process.exit(1); };
const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i += 2) { if (!args[i].startsWith('--') || args[i + 1] === undefined) fail(USAGE); opt[args[i].slice(2)] = args[i + 1]; }
for (const k of Object.keys(opt)) if (!['brand', 'second', 'n', 'prefer-ground', 'only-ground', 'out'].includes(k)) fail('unknown option --' + k + '. ' + USAGE);
if (!opt.brand || !opt.out) fail(USAGE);
const n = opt.n == null ? 3 : Number(opt.n);
if (!Number.isInteger(n) || n < 1 || n > 12) fail('--n must be a whole number from 1 to 12, got ' + opt.n);
for (const k of ['prefer-ground', 'only-ground']) if (opt[k] != null && opt[k] !== 'paper' && opt[k] !== 'night') fail('--' + k + ' must be paper or night, got ' + opt[k]);
try {
  const brands = opt.brand.split(',').map((x) => x.trim());
  const r = D.directions({ brand: brands, second: opt.second, prefer: opt['prefer-ground'] ? { ground: opt['prefer-ground'] } : {} }, { n, ...(opt['only-ground'] ? { grounds: [opt['only-ground']] } : {}) });
  for (const d of r.dropped) console.log('dropped ' + d.brand + ': ' + d.why);
  if (!r.directions.length) fail('no direction passes: ' + r.refused.count + ' of ' + r.considered + ' looks refused' + (r.dropped.length ? ', ' + r.dropped.length + ' candidate(s) dropped' : ''));
  if (r.note) console.log('note: ' + r.note);
  fs.mkdirSync(path.resolve(opt.out), { recursive: true });
  r.directions.forEach((d, i) => {
    const file = path.join(path.resolve(opt.out), 'direction-' + (i + 1) + '.json');
    fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
    console.log('direction-' + (i + 1) + ' ' + d.name + ' ' + d.palette.ground + ' ' + d.type + ' ' + d.shape + ' ' + d.depth + ' fill ' + d.why.match(/is ([\d.]+):1 on the page/)[1] + ':1' + (d.weak ? ' WEAK (the fill is under ' + D.STRONG + ':1 against the page; no strong direction exists for this colour)' : '') + ' -> ' + file);
  });
  console.log(r.directions.length + ' direction(s) for ' + r.brand + ' (' + r.passed + ' of ' + r.considered + ' looks pass; ' + r.refused.count + ' refused)');
} catch (e) { fail(e.message.split('\n')[0]); }
