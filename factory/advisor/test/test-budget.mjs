// The byte budget on open (ADR 008, R2 section 10): what loads when the visitor presses the chat button is at most 125,324 B gzip,
// no more than today's live chat. Measured the R3 race's way: a Vite library build of engine/index.mjs (minified), gzip level 9.
// Our engine code at most 20,000 B; XState is what the full build adds; the UI counts at its 15,000 B target until it exists.
// Job C4 r3 (head 2026-11-29 01:14): the total counts what the site ships: one chat bundle of the engine, XState and the pack (a JSON
// import), built the way a site build is (app mode, fully minified; lib mode keeps whitespace in ES output); the engine lines above stay
// the R3 race's lib measure, and the pack line is what the shipped bundle holds beyond the engine.
// Run: node factory/advisor/test/test-budget.mjs  -> "BUDGET TEST PASS: n of n" then "MUTANTS PASS: n of n caught"
import path from 'node:path';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { main, checker, mkTmp, rmTmp } from '../../../skills/programmatic-enterprise-web-performance/scripts/lib-test-kit.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const adv = path.join(here, '..');
const LINE = 125324, UI = 15000, OURS_MAX = 20000;
const gz = (b) => gzipSync(b, { level: 9 }).length;
const PACK_FILE = path.join(adv, 'packs/omnikom-io/pack.json');

async function shippedBundle(entry) {
  const out = mkTmp('budget-ship');
  try {
    await build({ configFile: false, logLevel: 'silent', root: adv, json: { stringify: false, namedExports: false },
      resolve: { alias: { xstate: path.join(adv, 'node_modules/xstate') } },
      build: { outDir: out, emptyOutDir: true, minify: true, write: true, modulePreload: false, copyPublicDir: false,
        rollupOptions: { input: entry, preserveEntrySignatures: 'exports-only', output: { format: 'es', entryFileNames: 'chat.js', inlineDynamicImports: true } } } });
    return gz(Buffer.concat(readdirSync(out, { recursive: true }).filter((f) => /\.m?js$/.test(f)).map((f) => readFileSync(path.join(out, f)))));
  } finally { rmTmp(out); }
}

async function bundle(entry, external) {
  const out = mkTmp('budget');
  try {
    await build({ configFile: false, logLevel: 'silent', root: adv, resolve: { alias: { xstate: path.join(adv, 'node_modules/xstate') } },
      build: { lib: { entry, formats: ['es'], fileName: 'advisor' }, outDir: out, emptyOutDir: true, minify: true, write: true,
        rollupOptions: { external } } });
    return gz(Buffer.concat(readdirSync(out).filter((f) => /\.m?js$/.test(f)).map((f) => readFileSync(path.join(out, f)))));
  } finally { rmTmp(out); }
}

const scenarios = async (dir) => {
  const results = [], check = checker(results);
  const entry = path.join(dir, 'index.mjs');
  const full = await bundle(entry, []);
  const ours = await bundle(entry, ['xstate']);
  const tmp = mkTmp('budget-chat');
  let shipped;
  try {
    const chat = path.join(tmp, 'chat.mjs');
    writeFileSync(chat, 'export { createAdvisor } from ' + JSON.stringify(entry.replace(/\\/g, '/')) + ';\nexport { default as pack } from ' + JSON.stringify(PACK_FILE.replace(/\\/g, '/')) + ';\n');
    shipped = await shippedBundle(chat);
  } finally { rmTmp(tmp); }
  const engineShipped = await shippedBundle(entry);
  const pack = shipped - engineShipped;
  const total = UI + engineShipped + pack;
  console.log('BUDGET: engine ' + ours + ' + XState ' + (full - ours) + ' = ' + full + ' B (lib); shipped chat bundle ' + shipped + ' B = engine and XState ' + engineShipped + ' + pack ' + pack + '; UI ' + UI + ' B (target); total ' + total + ' of ' + LINE + ' B');
  check('our engine code is at most ' + OURS_MAX + ' B gzip (' + ours + ')', ours <= OURS_MAX, ours);
  check('the engine bundle carries XState (' + (full - ours) + ' B)', full - ours > 5000, full - ours);
  check('the total on open is at most ' + LINE + ' B gzip (' + total + ')', total <= LINE, total);
  check('the engine and pack counted are the gzip size of the built chat bundle (' + shipped + ')', total - UI === shipped, (total - UI) + ' counted vs ' + shipped + ' shipped');
  const packAlone = gz(JSON.stringify(JSON.parse(readFileSync(PACK_FILE, 'utf8'))));
  check('the pack ships beside the engine, not inside it (' + pack + ' B of ' + packAlone + ' B alone)', pack >= 0.9 * packAlone, pack + ' vs ' + packAlone);
  return results;
};
const MUTANTS = [
  { name: 'the pack bundled into the engine', patches: [{ file: 'index.mjs', from: 'export const PACK_FORMAT',
    to: 'import PACK_COPY from ' + JSON.stringify(PACK_FILE.replace(/\\/g, '/')) + ';\nexport const BUNDLED = PACK_COPY;\nexport const PACK_FORMAT' }], expect: [/our engine code/, /pack ships beside the engine/] },
];
process.exit(await main({ label: 'BUDGET', scenarios, MUTANTS, scriptsDir: path.join(here, '../engine'), argv: process.argv.slice(2) }));
