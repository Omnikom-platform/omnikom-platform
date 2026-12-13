// node factory/emit.mjs --kit signal --pack <dir> [--look <file.json> | --recipe <name>] --out <dir> [--date YYYY-MM-DD] [--contracts <dir>]
// Writes one self-enclosed generator folder for one client (see factory/lib/emit.mjs). Exit 0 written; 1 refused (nothing written); 2 usage.
// --out must be a new or empty folder outside the repo and outside the pack. --contracts: the folder with the platform's validate.mjs and place.mjs the
// generator carries (default: SIGNAL_CONTRACTS_DIR if set, else the repo's contracts/).
import path from 'node:path';
import { emit, Refusal } from './lib/emit.mjs';

const a = process.argv.slice(2), arg = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : undefined; };
const known = new Set(['kit', 'pack', 'look', 'recipe', 'out', 'date', 'contracts']);
for (const x of a) if (x.startsWith('--') && !known.has(x.slice(2))) { console.error('unknown flag ' + x); process.exit(2); }
if (!arg('kit') || !arg('pack') || !arg('out')) { console.error('usage: node factory/emit.mjs --kit signal --pack <dir> [--look <file.json> | --recipe <name>] --out <dir> [--date YYYY-MM-DD] [--contracts <dir>]'); process.exit(2); }
try {
  const r = await emit({ kit: arg('kit'), pack: path.resolve(arg('pack')), out: path.resolve(arg('out')), look: arg('look'), recipe: arg('recipe'), date: arg('date'), contracts: arg('contracts') });
  console.log('EMITTED ' + r.stamp.kit + ' generator: ' + r.files + ' files -> ' + r.out + ' (factory ' + r.stamp.factoryCommit.slice(0, 8) + (r.stamp.factoryDirty ? '+uncommitted' : '') + ', look ' + (r.stamp.look ? JSON.stringify(r.stamp.look.recipe || r.stamp.look.own.name) : 'v4') + ', ' + r.stamp.date + ')');
} catch (e) {
  if (e instanceof Refusal) { console.error('emit refused: ' + e.message); process.exit(1); }
  throw e;
}
