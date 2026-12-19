// check-targets   (DOORS part B)
// Both seeded-fault target checkers in one call, the one push.mjs also calls (checkAll): the CLI's own list (test/mutant-targets.mjs, in process) and the audit list
// (tools/audit/test/check-mutant-targets.mjs, a child). It prints the missing targets per list file and exits 1 on any; exit 0 means 0 missing.
// The lists no checker reads (a file that declares MUTANTS or SEC_MUTANTS) are named on the target line and are not a failure.
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { Usage } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { redact } from '../lib/redact.mjs';
import { checkTargets } from '../test/mutant-targets.mjs';

export const CLI_LIST = 'tools/omnikom-cli/test/mutate.mjs', AUDIT_LIST = 'tools/audit/test/mutants-sec.mjs';
const COVERED = new Set([CLI_LIST, AUDIT_LIST]);
const CHILD_MS = 120000;
const first = t => String(t || '').split('\n').map(s => s.trim()).find(Boolean) || '';

// the seeded-fault lists (a file that declares MUTANTS or SEC_MUTANTS as an array) anywhere under skills/ and tools/ that neither checker reads
const DECLARES = /^[ \t]*(?:export[ \t]+)?(?:const|let|var)[ \t]+(?:SEC_)?MUTANTS[ \t]*=/m;
export function unchecked(repo) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 6) return;
    let ents = []; try { ents = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git' && e.name !== '.tools') walk(p, depth + 1); continue; }
      if (!e.isFile() || !e.name.endsWith('.mjs')) continue;
      const rel = relative(repo, p).split('\\').join('/');
      if (COVERED.has(rel)) continue;
      try { if (DECLARES.test(readFileSync(p, 'utf8'))) out.push(rel); } catch { /* unreadable: not a list */ }
    }
  };
  walk(join(repo, 'skills'), 0); walk(join(repo, 'tools'), 0);
  return out.sort();
}

// -> { count, missing (the CLI list), auditMissing, auditOk, auditLine, loose, lists }
// opts.cliSide(cliDir) and opts.audit(args) -> { status, out, err } are the two seams; the defaults run the real checker and the real node.
export function checkAll(repo, opts = {}) {
  const cliSide = opts.cliSide || checkTargets;
  const audit = opts.audit || (args => {
    const r = spawnSync(process.execPath, args, { cwd: repo, encoding: 'utf8', timeout: CHILD_MS, windowsHide: true, maxBuffer: 1 << 26 });
    return { status: r.error ? -1 : r.status, out: String(r.stdout || '').trim(), err: String(r.stderr || '').trim() };
  });
  const c = cliSide(join(repo, 'tools', 'omnikom-cli'));
  const a = audit([join(repo, 'tools', 'audit', 'test', 'check-mutant-targets.mjs')]);
  const text = (a.out || '') + '\n' + (a.err || '');
  const fails = text.split('\n').map(s => s.trim()).filter(l => l.startsWith('FAIL '));
  const auditOk = a.status === 0;
  return {
    count: c.count, missing: c.missing, auditOk, auditLine: first(a.out || a.err),
    auditMissing: auditOk ? [] : (fails.length ? fails : [first(a.out || a.err) || 'the audit checker exit ' + a.status]),
    loose: unchecked(repo), lists: COVERED.size,
  };
}

// the "target check" line of push: how many lists were read, and the lists nobody reads
export const targetLine = t => 'target check: ' + t.lists + ' lists checked' + (t.loose.length ? '; NOT CHECKED: ' + t.loose.length + ' lists' : '');

export async function checkTargetsCommand(ctx) {
  if (ctx.positionals.length > 1) throw new Usage('check-targets takes no argument');
  for (const k of Object.keys(ctx.flags)) if (k !== 'json' && k !== 'list') throw new Usage('check-targets takes no --' + k);
  const t = checkAll(ctx.repo, { audit: args => { const r = ctx.spawn(process.execPath, args, { cwd: ctx.repo, encoding: 'utf8', timeout: CHILD_MS, windowsHide: true, maxBuffer: 1 << 26 }); return { status: r.error ? -1 : r.status, out: String(r.stdout || '').trim(), err: String(r.stderr || '').trim() }; } });
  const total = t.missing.length + t.auditMissing.length;
  return { ...result(total === 0, total === 0 ? 'ok' : 'TARGETS-MISSING', { ...t, total, all: ctx.flags.list === true }), exit: total === 0 ? 0 : 1 };
}

export const checkTargetsText = (o, env) => {
  const d = o.data;
  if (!d) return redact('ERROR ' + (o.error || o.code), env) + '\n';
  const lines = [];
  if (d.missing.length) { lines.push(CLI_LIST + ': ' + d.missing.length + ' missing'); for (const m of d.missing) lines.push('  ' + m); }
  if (d.auditMissing.length) { lines.push(AUDIT_LIST + ': ' + d.auditMissing.length + ' missing'); for (const m of d.auditMissing) lines.push('  ' + m); }
  if (d.loose.length && d.all) { lines.push('NOT CHECKED: ' + d.loose.length + ' lists'); for (const m of d.loose) lines.push('  ' + m); }
  else if (d.loose.length) lines.push('NOT CHECKED: ' + d.loose.length + ' lists, first 3: ' + d.loose.slice(0, 3).join(', ') + '; --list names all');
  lines.push('check-targets: ' + d.total + ' missing, ' + d.lists + ' lists checked');
  return redact(lines.join('\n'), env) + '\n';
};
