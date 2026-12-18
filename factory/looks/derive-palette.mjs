// The own-look palette from a brand colour. node factory/looks/derive-palette.mjs --brand <hex> [--second <hex>] --ground paper|night
//   [--type <id> --shape <id> --depth <id> [--density <id>]]
// Prints the roles, their guard ratios and what was moved. Exit 1 with the refusal line. Without type/shape/depth the facets of brass-paper are used.
import * as D from './lib/derive.mjs';

const args = process.argv.slice(2), opt = {};
for (let i = 0; i < args.length; i += 2) { if (!args[i].startsWith('--') || args[i + 1] === undefined) { console.error('usage: derive-palette.mjs --brand #rrggbb [--second #rrggbb] --ground paper|night [--type id --shape id --depth id --density id]'); process.exit(1); } opt[args[i].slice(2)] = args[i + 1]; }
try {
  const palette = { brand: opt.brand, second: opt.second, ground: opt.ground };
  const r = D.ownLook({ name: 'cli', palette, type: opt.type || 'belleza-lato', shape: opt.shape || 'straight-edge', depth: opt.depth || 'long-shade', density: opt.density || 'comfortable' });
  const pal = D.derivePalette(palette);
  console.log('ROLES');
  for (const [k, v] of pal.decls) console.log('  ' + k + ': ' + v);
  console.log('RATIOS (' + r.ratios.length + ', all hold)');
  for (const x of r.ratios) console.log('  ' + x.pair + ' ' + x.ratio + ':1 (needs ' + x.min + ')');
  console.log('MOVED (' + pal.moved.length + ')');
  for (const m of pal.moved) console.log('  ' + m.role + ' ' + m.from + ' -> ' + m.to + ': ' + m.why);
  for (const w of pal.warnings) console.log('WARNING ' + w);
} catch (e) { console.error(e.message.split('\n')[0]); process.exit(1); }
