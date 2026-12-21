// T-O1, T-O2, T-O3: kit position rotate on POSITION.md fixtures built at run time; hook points are injected deps of rotate(), never an env switch.
import { existsSync, readFileSync, writeFileSync, appendFileSync, readdirSync, mkdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { put } from './lib.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const rd = p => readFileSync(p);
const posOf = ws => join(ws, 'head-of-operations', '.claude', 'POSITION.md');
const arcOf = ws => join(ws, 'head-of-operations', '.claude', 'position-archive', 'POSITION-' + new Date().toISOString().slice(0, 7) + '.md');
const mkBody = (n, headAt, len = 115) => {
  const L = ['HISTORY: older lines are not kept here', '# Position'];
  for (let i = 3; i <= n; i++) L.push(headAt.includes(i) ? ('## 2026-12-' + String(i % 28 + 1).padStart(2, '0') + ' block header at ' + i).padEnd(len, ' ').trimEnd() : ('line ' + String(i).padStart(6, '0') + ' ').padEnd(len, 'x'));
  return L.join('\n') + '\n';
};
const leftovers = ws => readdirSync(dirname(posOf(ws))).filter(n => n.startsWith('POSITION.md.kit-'));
const say = () => {};
const wsOf = ctx => join(ctx.dir, 'ws');
const rotateOf = async () => (await import('../position.mjs')).rotate;
const throws = async (fn) => { try { await fn(); } catch (e) { return e; } return null; };
const machine = (ctx, ws) => {
  put(join(ctx.dir, '.claude', 'machine.local.json'), JSON.stringify({ workspaceDir: ws, claudeExe: 'C:\\tools\\claude.exe', procExe: 'x', kitDevice: 'KITBOX-a1b2c3' }) + '\n');
  put(join(ctx.dir, '.omnikom-kit', 'state.json'), JSON.stringify({ packSha256: 'f'.repeat(64), resumeAt: { packSha256: 'f'.repeat(64) } }) + '\n');
};

export const tests = [
  { id: 'T-O1', async run(ctx) {
    const ws = wsOf(ctx), pos = posOf(ws), arc = arcOf(ws);
    // under 80,000 B: not needed, exit 0, nothing written
    const small = mkBody(600, [300]);
    put(pos, small);
    ctx.ok(small.length < 80000, 'small fixture ' + small.length);
    let r = ctx.kit(['position', 'rotate', '--workspace', ws]);
    ctx.ok(r.status === 0 && /rotate not needed/.test(r.out), 'not needed: ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.eq(readFileSync(pos, 'utf8'), small, 'small file untouched');
    // 4 MB, 34,907 lines, last "## " 215 lines from the end
    const n = 34907, heads = [500, 9000, 20000, n - 215];
    const orig = mkBody(n, heads);
    put(pos, orig);
    ctx.ok(orig.length > 4000000, 'big fixture ' + orig.length);
    r = ctx.kit(['position', 'rotate', '--workspace', ws, '--dry-run']);
    ctx.ok(r.status === 0 && /rotate: kept/.test(r.out), 'dry exit ' + r.status + ': ' + r.out.slice(0, 200));
    ctx.ok(rd(pos).equals(Buffer.from(orig)) && !existsSync(arc), 'dry writes nothing');
    r = ctx.kit(['position', 'rotate', '--workspace', ws]);
    ctx.ok(r.status === 0, 'rotate exit ' + r.status + ': ' + r.out.slice(0, 300));
    ctx.ok(/rotate: kept \d+\/\d+, moved \d+\/\d+ to .*POSITION-\d{4}-\d{2}\.md/.test(r.out), 'kept/moved line (brief: "rotate: kept <lines>/<bytes>, moved <lines>/<bytes> to <archive>"): ' + r.out.slice(0, 300));
    const m = /rotate: integrity sha256 ([0-9a-f]{64}) = ([0-9a-f]{64}) byte-equal/.exec(r.out);
    ctx.ok(m && m[1] === m[2], 'integrity line: ' + r.out.slice(0, 400));
    const now = rd(pos).toString('utf8'), nl = now.split('\n'); nl.pop();
    const origLines = orig.split('\n'); origLines.pop();
    ctx.ok(/^KIT-ROTATED .*: older lines, including those line 1 describes, are in \.claude\/position-archive\/POSITION-\d{4}-\d{2}\.md; last heading: ## 2026-12-/.test(nl[2]), 'pointer line: ' + nl[2]);
    const tail = nl.slice(3);
    ctx.ok(Buffer.byteLength(tail.join('\n') + '\n') <= 64000, 'tail <= 64,000 B');
    ctx.eq(tail, origLines.slice(origLines.length - tail.length), 'T is the last whole lines');
    const archive = rd(arc);
    const rebuilt = Buffer.concat([Buffer.from(nl.slice(0, 2).join('\n') + '\n'), archive, Buffer.from(tail.join('\n') + '\n')]);
    ctx.eq(sha(rebuilt), sha(orig), 'sha(L12 + archive + T) = sha(original)');
    ctx.eq(leftovers(ws), [], 'no kit-* names left');
    r = ctx.kit(['position', 'rotate', '--workspace', ws]);
    ctx.ok(r.status === 0 && /rotate not needed/.test(r.out), '2nd run: ' + r.out.slice(0, 200));
    // an old KIT-ROTATED line is dropped (P); integrity holds
    const before2 = rd(pos).toString('utf8'), arc1 = rd(arc);
    const grown = before2 + mkBody(900, []).split('\n').slice(2).join('\n');
    put(pos, grown);
    r = ctx.kit(['position', 'rotate', '--workspace', ws]);
    ctx.ok(r.status === 0 && /byte-equal/.test(r.out), 'second rotation: ' + r.status + ' ' + r.out.slice(0, 300));
    const g = grown.split('\n'); g.pop();
    const p2 = rd(pos).toString('utf8').split('\n'); p2.pop();
    ctx.eq(p2.filter(l => l.startsWith('KIT-ROTATED ')).length, 1, 'one pointer after the second rotation');
    const part2 = rd(arc).subarray(arc1.length);
    const t2 = p2.slice(3);
    const o2 = Buffer.from(g.filter(l => !l.startsWith('KIT-ROTATED ')).join('\n') + '\n');
    ctx.eq(sha(Buffer.concat([Buffer.from(p2.slice(0, 2).join('\n') + '\n'), part2, Buffer.from(t2.join('\n') + '\n')])), sha(o2), 'integrity without P');
    // last block of 70 KB: kept tail 64,000 B, the pointer carries the heading, resume brief line 2 = that heading
    const L = ['HISTORY: x', '# Position'];
    for (let i = 0; i < 400; i++) L.push(('old ' + i + ' ').padEnd(99, 'o'));
    const hd = '## 2026-12-21 the 70 KB block';
    L.push(hd);
    for (let i = 0; i < 700; i++) L.push(('blk ' + i + ' ').padEnd(99, 'b'));
    const big70 = L.join('\n') + '\n';
    put(pos, big70);
    machine(ctx, ws);
    r = ctx.kit(['position', 'rotate', '--workspace', ws]);
    ctx.ok(r.status === 0, '70 KB exit ' + r.status + ': ' + r.out.slice(0, 300));
    const q = rd(pos).toString('utf8').split('\n'); q.pop();
    ctx.ok(q[2].endsWith('last heading: ' + hd), 'pointer carries the heading: ' + q[2]);
    ctx.ok(Buffer.byteLength(q.slice(3).join('\n') + '\n') <= 64000 && Buffer.byteLength(q.slice(3).join('\n') + '\n') > 63000, 'kept ~64,000 B');
    ctx.ok(!q.some(l => l.startsWith('## ')), 'no ## line is left');
    r = ctx.kit(['resume', '--workspace', ws, '--no-launch']);
    ctx.ok(r.status === 0, 'resume exit ' + r.status + ': ' + r.out.slice(0, 200));
    const brief = readFileSync(join(ws, 'head-of-operations', '.claude', 'RESUME-BRIEF.md'), 'utf8').split('\n');
    ctx.eq(brief[1], hd, 'resume brief line 2 = the heading');
    // a later rotation with no new "## " line keeps the heading of the old pointer
    const more = []; for (let i = 0; i < 200; i++) more.push(('new ' + i + ' ').padEnd(99, 'n'));
    appendFileSync(pos, more.join('\n') + '\n');
    r = ctx.kit(['position', 'rotate', '--workspace', ws]);
    ctx.ok(r.status === 0 && /byte-equal/.test(r.out), 'rotation with no ## line: ' + r.status + ' ' + r.out.slice(0, 300));
    const q2 = rd(pos).toString('utf8').split('\n');
    ctx.ok(q2[2].endsWith('last heading: ' + hd), 'the old pointer heading carried: ' + q2[2]);
    r = ctx.kit(['resume', '--workspace', ws, '--no-launch']);
    ctx.eq(readFileSync(join(ws, 'head-of-operations', '.claude', 'RESUME-BRIEF.md'), 'utf8').split('\n')[1], hd, 'resume brief line 2 = the heading after a 2nd rotation');
  } },

  { id: 'T-O2', async run(ctx) {
    const rotate = await rotateOf();
    const ws = wsOf(ctx), pos = posOf(ws), arc = arcOf(ws);
    const orig = mkBody(2000, [1500]);
    put(pos, orig);
    const late = { read: 'late-read\n', step3: 'late-3\n', step5: 'late-5\n' };
    const hook = name => {
      if (name === 'read' || name === 'step3') appendFileSync(pos, late[name]);
      if (name === 'step4') writeFileSync(pos, 'late-4\n');     // POSITION.md is absent after step 4: the head writes a new one
      if (name === 'step5') appendFileSync(pos, late.step5);    // a 2nd line on that new file: the link meets EEXIST
    };
    await rotate(ws, { hook, say });
    const now = rd(pos).toString('utf8');
    const lines = now.split('\n'); lines.pop();
    const keptEnd = lines.length - 4;
    ctx.eq(lines.slice(keptEnd), ['late-read', 'late-3', 'late-4', 'late-5'], 'late lines in the order written');
    const kept = lines.slice(0, keptEnd);
    ctx.ok(kept[2].startsWith('KIT-ROTATED '), 'kept = L12 + pointer + T');
    const a = rd(arc).toString('utf8');
    ctx.eq(a.split('late-').length - 1, 0, 'no late line in the archive');
    const o = orig.split('\n'); o.pop();
    ctx.eq(sha(Buffer.concat([Buffer.from(kept.slice(0, 2).join('\n') + '\n'), rd(arc), Buffer.from(kept.slice(3).join('\n') + '\n')])), sha(orig), 'archive holds M exactly once');
    ctx.eq(leftovers(ws), [], 'no kit-* names left');
  } },

  { id: 'T-O3', async run(ctx) {
    const rotate = await rotateOf();
    const ws = wsOf(ctx), pos = posOf(ws), arc = arcOf(ws);
    const orig = mkBody(2000, [1500]);
    put(pos, orig);
    put(arc, 'old archive bytes\n');
    const A0 = statSync(arc).size;
    // 0. a throw before step 3 (after the read): an archive of earlier runs keeps every byte
    let e = await throws(() => rotate(ws, { say, hook: n => { if (n === 'read') throw new Error('boom0'); } }));
    ctx.ok(e && e.name === 'Failed' && /rotate failed/.test(e.message) && /nothing lost/.test(e.message), 'failed 0: ' + (e && e.message));
    ctx.eq(statSync(arc).size, A0, 'archive length = A0 after a throw before step 3');
    ctx.ok(rd(pos).equals(Buffer.from(orig)), 'POSITION.md = original bytes (0)');
    ctx.eq(leftovers(ws), [], 'no kit-* names after rollback 0');
    // 1. throw after step 3: archive back to A0, POSITION.md = original
    e = await throws(() => rotate(ws, { say, hook: n => { if (n === 'step3') throw new Error('boom3'); } }));
    ctx.ok(e && e.name === 'Failed' && /rotate failed/.test(e.message) && e.message.includes('boom3'), 'failed 1: ' + (e && e.message));
    ctx.eq(statSync(arc).size, A0, 'archive length = A0');
    ctx.ok(rd(pos).equals(Buffer.from(orig)), 'POSITION.md = original bytes');
    ctx.eq(leftovers(ws), [], 'no kit-* names after rollback 1');
    // 2. a new line between 4 and 6, then a throw: original + that line
    e = await throws(() => rotate(ws, { say, hook: n => { if (n === 'step4') writeFileSync(pos, 'late-4\n'); if (n === 'step5') throw new Error('boom5'); } }));
    ctx.ok(e && e.name === 'Failed' && /rotate failed/.test(e.message), 'failed 2: ' + (e && e.message));
    ctx.eq(statSync(arc).size, A0, 'archive length = A0 (2)');
    ctx.ok(rd(pos).equals(Buffer.from(orig + 'late-4\n')), 'POSITION.md = original + the line');
    ctx.eq(leftovers(ws), [], 'no kit-* names after rollback 2');
    // 3. throw in step 7: done, clean-up failed; the second run finds the leftover
    put(pos, orig);
    e = await throws(() => rotate(ws, { say, hook: n => { if (n === 'read') appendFileSync(pos, 'late-read\n'); if (n === 'step7') throw new Error('boom7'); } }));
    ctx.ok(e && e.name === 'Failed' && /rotate done; clean-up failed/.test(e.message), 'clean-up failed: ' + (e && e.message));
    const lines = rd(pos).toString('utf8').split('\n'); lines.pop();
    ctx.eq(lines[lines.length - 1], 'late-read', 'late line kept');
    ctx.ok(lines[2].startsWith('KIT-ROTATED '), 'rotation is done');
    const posNow = rd(pos), arcNow = rd(arc);
    ctx.ok(arcNow.length > A0, 'archive holds M');
    e = await throws(() => rotate(ws, { say }));
    ctx.ok(e && e.name === 'Failed' && /leftover/.test(e.message) && /settle by hand/.test(e.message), 'leftover: ' + (e && e.message));
    ctx.ok(rd(pos).equals(posNow) && rd(arc).equals(arcNow), 'the second run wrote nothing');
  } },
];
