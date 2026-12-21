// kit position rotate --workspace <ws> [--dry-run]: moves all but the tail of head-of-operations/.claude/POSITION.md to
// head-of-operations/.claude/position-archive/POSITION-YYYY-MM.md, no line lost or reordered (plan 3.7, order of steps 1-7).
// Hook points (deps.hook(name)) are an injected dep of the exported rotate(); nothing in the environment can reach them.
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync, linkSync, unlinkSync, readdirSync, statSync, openSync, writeSync, fsyncSync, closeSync, truncateSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { scriptMain, Usage, Failed, parseFlags } from './lib/kit-errors.mjs';

const MAX_KEEP = 64000, TRIGGER = 80000, TAIL_LINES = 300, ROUNDS = 3;
const sha = b => createHash('sha256').update(b).digest('hex');
const lineSplit = buf => { const out = []; let s = 0; for (let i = buf.indexOf(10); i !== -1; i = buf.indexOf(10, s)) { out.push(buf.subarray(s, i + 1)); s = i + 1; } if (s < buf.length) out.push(buf.subarray(s)); return out; };
const text = b => b.toString('utf8').replace(/\r?\n$/, '');
const sizeOf = p => { try { return statSync(p).size; } catch { return 0; } };

function appendDurable(p, buf) {
  const fd = openSync(p, 'a');
  try { writeSync(fd, buf); fsyncSync(fd); } finally { closeSync(fd); }
}

export async function rotate(ws, deps = {}) {
  const hook = deps.hook || (() => {}), say = deps.say || (l => process.stdout.write(l + '\n')), now = deps.now || new Date();
  const dry = !!deps.dry;
  const dir = join(ws, 'head-of-operations', '.claude'), pos = join(dir, 'POSITION.md');
  const tmp = pos + '.kit-tmp', old = pos + '.kit-old', nw = n => pos + '.kit-new-' + n;
  const left = existsSync(dir) ? readdirSync(dir).filter(n => n.startsWith('POSITION.md.kit-')) : [];
  if (left.length) throw new Failed('leftover ' + left[0] + '; settle by hand');
  if (!existsSync(pos)) throw new Failed('rotate: ' + pos + ' is absent');
  const O = readFileSync(pos), S0 = O.length;
  if (S0 < TRIGGER) { say('rotate not needed ' + S0 + ' B'); return 0; }
  const all = lineSplit(O);
  const isP = l => l.subarray(0, 12).toString('latin1') === 'KIT-ROTATED ';
  const lines = all.filter(l => !isP(l));
  const Oclean = Buffer.concat(lines);
  const n = lines.length;
  let lastHead = -1; for (let i = n - 1; i >= 0; i--) if (lines[i].subarray(0, 3).toString('latin1') === '## ') { lastHead = i; break; }
  let start = Math.max(2, Math.min(lastHead < 0 ? n : lastHead, n - TAIL_LINES));
  let tb = 0; for (let i = start; i < n; i++) tb += lines[i].length;
  while (start < n - 1 && tb > MAX_KEEP) { tb -= lines[start].length; start++; }
  if (tb > MAX_KEEP) { tb = 0; start = n; }
  const L12 = Buffer.concat(lines.slice(0, 2)), M = Buffer.concat(lines.slice(2, start)), T = Buffer.concat(lines.slice(start));
  if (M.length === 0) { say('rotate not needed ' + S0 + ' B'); return 0; }
  const ym = now.toISOString().slice(0, 7);
  const arc = join(dir, 'position-archive', 'POSITION-' + ym + '.md');
  const oldP = all.filter(isP).map(text).filter(l => l.includes('last heading: ')).pop();   // no "## " line left: carry the old pointer's heading
  const heading = lastHead >= 0 ? text(lines[lastHead]) : oldP ? oldP.slice(oldP.indexOf('last heading: ') + 14) : '(no ## line in POSITION.md)';
  const eol = lines[1].length > 1 && lines[1][lines[1].length - 2] === 13 ? '\r\n' : '\n';
  const pointer = Buffer.from('KIT-ROTATED ' + now.toISOString() + ': older lines, including those line 1 describes, are in .claude/position-archive/POSITION-' + ym + '.md; last heading: ' + heading + eol);
  const kept = Buffer.concat([L12, pointer, T]);
  // 2. integrity in the original order, before any write
  const a = sha(Oclean), b = sha(Buffer.concat([L12, M, T]));
  if (a !== b) throw new Failed('rotate: integrity check failed (' + b + ' != ' + a + '); nothing written');
  const summary = () => {
    say('rotate: kept ' + (2 + 1 + lines.length - start) + '/' + kept.length + ', moved ' + (start - 2) + '/' + M.length + ' to ' + arc);
    say('rotate: integrity sha256 ' + a + ' = ' + b + ' byte-equal');
  };
  if (dry) { summary(); return 0; }

  let step = 'build', A0 = sizeOf(arc), renamed = false, linked = false, nextNew = 1;
  const appended = new Set();
  const linkRetry = (from, onEexist) => {
    for (let round = 0; round < ROUNDS; round++) {
      try { linkSync(from, pos); return; } catch (e) { if (e.code !== 'EEXIST') throw e; onEexist(); }
    }
    throw new Error('POSITION.md kept changing: ' + ROUNDS + ' rounds');
  };
  try {
    hook('read');
    step = '1'; writeFileSync(tmp, kept); { const fd = openSync(tmp, 'r+'); fsyncSync(fd); closeSync(fd); }
    step = '3'; A0 = sizeOf(arc); mkdirSync(join(dir, 'position-archive'), { recursive: true }); appendDurable(arc, M);
    hook('step3');
    step = '4'; renameSync(pos, old); renamed = true;
    hook('step4');
    step = '5'; { const o = readFileSync(old); if (o.length > S0) appendFileSync(tmp, o.subarray(S0)); }
    hook('step5');
    step = '6';
    linkRetry(tmp, () => { const f = nw(nextNew++); renameSync(pos, f); appended.add(f); appendFileSync(tmp, readFileSync(f)); });
    linked = true;
  } catch (e) {
    try {
      if (existsSync(arc)) truncateSync(arc, A0);   // A0 is read before any write: a throw before step 3 keeps every archive byte
      if (renamed) {
        const settle = () => {
          if (existsSync(pos)) { const f = nw(nextNew++); renameSync(pos, f); }
          for (let i = 1; i < nextNew; i++) { const f = nw(i); if (existsSync(f) && !appended.has('back' + f)) { appendFileSync(old, readFileSync(f)); appended.add('back' + f); } }
        };
        settle();
        linkRetry(old, settle);
        unlinkSync(old);
      }
      for (const nme of readdirSync(dir).filter(x => x.startsWith('POSITION.md.kit-'))) unlinkSync(join(dir, nme));
    } catch (e2) {
      throw new Failed('rotate failed ' + step + ': ' + e.message + '; rollback failed: ' + e2.message + '; archive length ' + A0 + '; settle by hand');
    }
    throw new Failed('rotate failed ' + step + ': ' + e.message + '; archive length ' + A0 + '; nothing lost');
  }
  // 7. clean-up last: no rollback after the link
  try {
    hook('step7');
    for (const nme of [tmp, old, ...readdirSync(dir).filter(x => x.startsWith('POSITION.md.kit-new-')).map(x => join(dir, x))]) { step = nme; if (existsSync(nme)) unlinkSync(nme); }
  } catch (e) {
    throw new Failed('rotate done; clean-up failed ' + (step === '6' ? 'POSITION.md.kit-*' : step) + ': ' + e.message + '; nothing lost');
  }
  summary();
  return 0;
}

export async function runPosition(argv, env = process.env, say = l => process.stdout.write(l + '\n')) {
  const rest = argv[0] === 'rotate' ? argv.slice(1) : argv;
  const f = parseFlags(rest, ['workspace'], ['dry-run']);
  if (!f.workspace) throw new Usage('position rotate --workspace <ws> [--dry-run]');
  return rotate(f.workspace, { say, dry: !!f['dry-run'] });
}

await scriptMain(import.meta.url, 'position', runPosition);
