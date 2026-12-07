// entities --plan <dir> --position <file> --workspace <slug> [--industry <x>] [--table <id>]
//   the entity declaration of an approved plan: <dir>/sitemap.json -> <dir>/entities.json and <dir>/entities-open.json (contracts/entities-from-plan.mjs).
//   The free-text industry is read only here: --industry (a manager's explicit word) wins over position.industry; the result names the one used.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Usage } from '../lib/errors.mjs';
import { need } from '../lib/args.mjs';
import { importRepo } from '../lib/repo.mjs';
import { result } from '../lib/ctx.mjs';

const readJson = (path, what) => {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (e) { throw new Usage(`${what} is not readable JSON: ${path}`); }
};
const named = v => (typeof v === 'string' && v.trim() ? v.trim() : null);
const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.why < b.why ? -1 : a.why > b.why ? 1 : 0);

export async function entities(ctx) {
  const planDir = need(ctx.flags, 'plan');
  const position = readJson(need(ctx.flags, 'position'), '--position');
  const workspace = need(ctx.flags, 'workspace');
  const table = named(ctx.flags.table);
  const fromFlag = named(ctx.flags.industry), fromPosition = named(position && position.industry);
  const industry = fromFlag || fromPosition;
  const industrySource = fromFlag ? '--industry' : fromPosition ? 'position.industry' : 'none';
  const sitemap = readJson(join(planDir, 'sitemap.json'), 'the plan sitemap.json');

  const { loadRules, pickPack } = await importRepo('skills/programmatic-enterprise-web-performance/scripts/authority-lib.mjs');
  const picked = pickPack(loadRules(), {}, industry);
  const { entitiesFromPlan } = await importRepo('contracts/entities-from-plan.mjs');
  const out = entitiesFromPlan({ sitemap, pack: picked.pack.slug, table: table || undefined, workspace });
  const open = [...out.open];
  if (picked.via === 'fallback') open.push({ key: 'table', why: 'the industry matched no pack' });
  open.sort(byKey);

  const entitiesFile = join(planDir, 'entities.json'), openFile = join(planDir, 'entities-open.json');
  writeFileSync(entitiesFile, JSON.stringify(out.entities, null, 2) + '\n');
  writeFileSync(openFile, JSON.stringify(open, null, 2) + '\n');
  return result(true, 'ok', { pack: picked.pack.slug, via: picked.via, industry, industrySource, table: table || null, open, files: [entitiesFile, openFile] });
}
