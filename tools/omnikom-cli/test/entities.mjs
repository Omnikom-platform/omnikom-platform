// Tests for `omnikom entities` (commands/entities.mjs): free-text industry -> pack (authority-lib pickPack) -> the writer of contracts/entities-from-plan.mjs.
//   node tools/omnikom-cli/test/run.mjs --modules entities      exit 0 = every check passed
// No network, no key, no target. The sitemap is the contracts test fixture (TEST words); the position files are TEST JSON written here.
// The code under test is reached only through `cli`, so test/mutate.mjs can run this file against a broken COPY of the CLI.
import { mkdtempSync, writeFileSync, readFileSync, rmSync, existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function entitiesTests({ check, cli, REPO_ROOT }) {
  const root = mkdtempSync(join(tmpdir(), 'omnikom-entities-'));
  try {
    const plan = join(root, 'plan');
    mkdirSync(plan, { recursive: true });
    copyFileSync(join(REPO_ROOT, 'contracts', 'test', 'fixtures', 'plan-l5', 'sitemap.json'), join(plan, 'sitemap.json'));
    const pos = (name, obj) => { const f = join(root, name + '.json'); writeFileSync(f, JSON.stringify(obj)); return f; };
    const run = (position, extra = []) => cli(['entities', '--plan', plan, '--position', position, '--workspace', 'test-l5', ...extra], {});
    const openOf = r => (r.json && r.json.data && r.json.data.open) || [];
    const d = r => (r.json && r.json.data) || {};

    let r = await run(pos('realtor', { industry: 'Realtor' }));
    check('entities: "Realtor" picks the real-estate pack', r.exit === 0 && d(r).pack === 'real-estate-agent' && d(r).industrySource === 'position.industry', r.all.slice(0, 300));
    check('entities: a matched industry writes entities.json and an entities-open.json with no table row', existsSync(join(plan, 'entities.json')) && existsSync(join(plan, 'entities-open.json')) && !openOf(r).some(o => o.key === 'table' && /matched no pack/.test(o.why)), r.all.slice(0, 300));

    r = await run(pos('plumber', { industry: 'Plumber' }));
    check('entities: "Plumber" picks the home-services pack', r.exit === 0 && d(r).pack === 'home-services', r.all.slice(0, 300));

    r = await run(pos('chiro', { industry: 'Chiropractor' }));
    const row = openOf(r).find(o => o.key === 'table');
    check('entities: "Chiropractor" gets the default table and one open row naming the candidate tables', r.exit === 0 && d(r).pack === 'medical-dental' && !!row && /dental/.test(row.why) && /chiropractic/.test(row.why) && /med-spa/.test(row.why), r.all.slice(0, 300));
    const ent = existsSync(join(plan, 'entities.json')) ? JSON.parse(readFileSync(join(plan, 'entities.json'), 'utf8')) : {};
    check('entities: the open rows are also written to entities-open.json', existsSync(join(plan, 'entities-open.json')) && JSON.stringify(JSON.parse(readFileSync(join(plan, 'entities-open.json'), 'utf8'))) === JSON.stringify(openOf(r)) && typeof ent === 'object', r.all.slice(0, 300));

    r = await run(pos('unknown', { industry: 'Xyzzy Quux' }));
    check('entities: an unknown word falls back to local-generic and lists the open row "matched no pack"', r.exit === 0 && d(r).pack === 'local-generic' && d(r).via === 'fallback' && openOf(r).some(o => o.key === 'table' && o.why === 'the industry matched no pack'), r.all.slice(0, 300));

    r = await run(pos('none', {}));
    check('entities: no industry anywhere is the same fallback, listed open, source "none"', r.exit === 0 && d(r).via === 'fallback' && d(r).industrySource === 'none' && openOf(r).some(o => o.why === 'the industry matched no pack'), r.all.slice(0, 300));

    r = await run(pos('plumber2', { industry: 'Plumber' }), ['--industry', 'Realtor']);
    check('entities: --industry beats position.industry, and the output names --industry as the one used', r.exit === 0 && d(r).pack === 'real-estate-agent' && d(r).industrySource === '--industry' && d(r).industry === 'Realtor', r.all.slice(0, 300));

    r = await cli(['entities', '--position', pos('p', { industry: 'Realtor' }), '--workspace', 'test-l5'], {});
    check('entities: a missing --plan exits 2 as USAGE naming --plan', r.exit === 2 && r.json && r.json.code === 'USAGE' && /--plan/.test(r.json.error), r.all.slice(0, 300));
  } finally { rmSync(root, { recursive: true, force: true }); }
}
