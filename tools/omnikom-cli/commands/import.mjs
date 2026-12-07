// omnikom import <home> --workspace <uuid> [--write]: the held data of a client home (its import record) into the workspace's entries.
// A dry run is the default: the plan is printed (kind, file:line, date, sha prefix; never a ledger cell). --write sends one
// service.import_entry per planned row over ctx.sql(); the row names the import as its maker (key = the record key). No --as: a
// person's name is never written for the import. Never set_answer, never add_entry, never the go-live day.
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Usage } from '../lib/errors.mjs';
import { isUuid } from '../lib/args.mjs';
import { uuidLit, lit, jsonLit } from '../lib/sql.mjs';
import { result } from '../lib/ctx.mjs';
import { planImport, RECORD } from '../lib/held-import.mjs';

const USAGE = 'usage: omnikom import <home> --workspace <uuid> [--write]';
const KINDS = { request: 'requests', deploy: 'deploys', measure: 'measures' };
const WHY = { request: 'no ledgers/REQUESTS.md listed', deploy: 'no ledgers/register.tsv listed', measure: 'no dated measure folder listed' };
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export async function importMain(argv, { read, schemaText, send, out, err }) {
  let home = null, workspace = null, write = false, bad = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write') write = true;
    else if (a === '--workspace') workspace = argv[++i];
    else if (a.startsWith('--')) bad = true;
    else if (home === null) home = a;
    else bad = true;
  }
  if (bad || home === null || !isUuid(workspace)) { err(USAGE); return 2; }
  const plan = await planImport({ home, read, schemaText });
  if (plan.refused) { err('refused: ' + plan.refused.path + ': ' + plan.refused.reason + '; nothing written'); return 1; }
  let key = null;
  try { key = JSON.parse(Buffer.from(read(RECORD)).toString('utf8')).key; } catch { key = null; }
  const text = rel => String(rel);
  for (const kind of Object.keys(KINDS)) {
    if (plan.notInRecord.includes(kind)) { out('NOT IN RECORD: ' + kind + ' (' + WHY[kind] + ')'); continue; }
    const mine = plan.calls.filter(c => c.kind === kind), sk = plan.skipped.filter(s => s.kind === kind);
    out(KINDS[kind] + ': ' + mine.length + ' to write, ' + sk.length + ' SKIPPED');
    for (const c of mine) out('  ' + kind + ' ' + text(c.file) + ':' + c.line + ' ' + c.row.on_date + ' sha ' + String(c.row.evidence).split('@')[1].slice(0, 8));
    for (const s of sk) out('  SKIPPED ' + kind + ' ' + text(s.file) + ':' + s.line + ' ' + s.reason);
  }
  for (const n of plan.notRead) out('  NOT-A-READ ' + n.file);
  if (plan.notInRecord.length === 3) { err('nothing to import: the record lists no ledger, no register and no measure folder'); return 1; }
  if (!write) { out('dry run: nothing written; add --write to send ' + plan.calls.length + ' rows'); return 0; }
  let made = 0, seen = 0;
  for (const c of plan.calls) {
    let r;
    try { r = await send('import_entry', { workspace, kind: c.kind, row: c.row, key }); } catch (e) { err('stopped at ' + c.file + ':' + c.line + ': ' + String(e && e.message).slice(0, 120)); return 1; }
    if (r && r.new) made++; else seen++;
  }
  out('written: ' + made + ' new, ' + seen + ' already there');
  return 0;
}

// the verb: ctx.sql() is the only way out; --target picks the database
export async function importGroup(ctx) {
  const home = ctx.positionals[1];
  if (!home) throw new Usage(USAGE);
  const argv = [home, '--workspace', String(ctx.flags.workspace === undefined ? '' : ctx.flags.workspace)];
  if (ctx.flags.write) argv.push('--write');
  for (const k of Object.keys(ctx.flags)) if (!['workspace', 'write', 'target', 'json'].includes(k)) argv.push('--' + k);
  const lines = [];
  const root = resolve(home);
  const schemaText = readFileSync(join(ctx.repo || REPO, 'skills', 'programmatic-enterprise-web-performance', 'schemas', 'measure-methods.json'), 'utf8');
  const send = async (fn, a) => {
    const r = ctx.sql().scalar('service.import_entry(' + uuidLit(a.workspace) + ', ' + lit(a.kind) + ', ' + jsonLit(a.row) + ', ' + lit(a.key) + ')');
    if (!r.ok) throw new Error(r.code + ' ' + String(r.message).slice(0, 80));
    return r.value;
  };
  const exit = await importMain(argv, { read: rel => readFileSync(join(root, rel)), schemaText, send, out: l => lines.push(l), err: l => lines.push(l) });
  if (exit === 2) throw new Usage(USAGE);
  return result(exit === 0, exit === 0 ? 'ok' : 'REFUSED', { lines });
}
export const importText = obj => ((obj.data && obj.data.lines) || []).join('\n') + '\n';