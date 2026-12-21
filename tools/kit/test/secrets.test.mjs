// T-S1, T-S2, T-S3: kit secrets (D8). Fake secret files built at run time; deps injected; no env switch in the shipped code.
import { readFileSync, existsSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { put } from './lib.mjs';
import { exportSecrets, importSecrets, runSecrets, D8_NAMES } from '../secrets.mjs';

const NOW = new Date('2026-12-21T10:00:00Z');
const mkWs = (D, name) => {
  const ws = join(D, name); const secret = {};
  for (const n of D8_NAMES) { secret[n] = 'KIT_FAKE_' + randomBytes(12).toString('hex'); put(join(ws, n), 'A=' + secret[n] + '\n'); }
  return { ws, secret };
};
const deps = (extra = {}) => ({ isRemovable: () => true, readPass: () => 'correct horse', device: 'BOX-1', now: () => NOW, ...extra });
const exportTo = (D, ws, dev = 'BOX-1') => exportSecrets({ ws, to: join(D, 'usb'), device: dev }, deps());
const throwsBlocked = (ctx, fn, what) => { try { fn(); } catch (e) { ctx.ok(e.name === 'Blocked', what + ': ' + e.name + ' ' + e.message); return; } throw new Error(what + ': no error'); };
const tree = dir => { const o = []; const w = d => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); e.isDirectory() ? w(p) : o.push(p); } }; if (existsSync(dir)) w(dir); return o; };

export const tests = [
  { id: 'T-S1', async run(ctx) {
    const { ws, secret } = mkWs(ctx.dir, 'ws-a');
    const out = [];
    const r = exportTo(ctx.dir, ws);
    ctx.eq(r.count, 2, 'two files exported');
    const doc = JSON.parse(readFileSync(r.file, 'utf8'));
    ctx.ok(doc.N === 131072 && doc.r === 8 && doc.p === 1 && doc.maxmem === 268435456 && doc.kdf === 'scrypt', 'scrypt settings');
    ctx.eq(Date.parse(doc.notAfter) - NOW.getTime(), 86400000, 'valid 24 h');
    ctx.ok(!readFileSync(r.file, 'utf8').includes('KIT_FAKE_'), 'no plain value in the .enc');
    // the import runs through the CLI function; every line it says and all it writes to stdout and stderr is kept
    const ws2 = join(ctx.dir, 'ws-b'); const mf = join(ctx.dir, 'h', '.claude', 'machine.local.json');
    put(mf, JSON.stringify({ workspaceDir: ws2, kitDevice: 'BOX-1' }));
    const keep = { o: process.stdout.write, e: process.stderr.write };
    process.stdout.write = s => { out.push(String(s)); return true; }; process.stderr.write = s => { out.push(String(s)); return true; };
    let code;
    try { code = await runSecrets(['import', '--file', r.file], { ...ctx.env, OMNIKOM_MACHINE_FILE: mf }, { isTTY: true, readPass: () => 'correct horse', now: () => NOW }, l => out.push(l)); }
    finally { process.stdout.write = keep.o; process.stderr.write = keep.e; }
    ctx.eq(code, 0, 'import exit 0');
    ctx.ok(/imported 2 files/.test(out.join('\n')), 'the import line: ' + out.join('|').slice(0, 200));
    for (const n of D8_NAMES) ctx.ok(readFileSync(join(ws2, n)).equals(readFileSync(join(ws, n))), 'bytes equal ' + n);
    ctx.ok(!existsSync(r.file), 'the .enc is deleted');
    const text = out.join('\n');
    for (const v of Object.values(secret)) ctx.ok(!text.includes(v), 'a value in stdout or stderr');
  } },
  { id: 'T-S2', async run(ctx) {
    const { ws } = mkWs(ctx.dir, 'ws-a');
    const check = (label, mutate, d = deps(), file) => {
      const r = exportTo(ctx.dir, ws); if (mutate) mutate(r.file);
      const target = join(ctx.dir, 'ws-' + label);
      throwsBlocked(ctx, () => importSecrets({ ws: target, file: r.file }, d), label);
      ctx.eq(tree(target), [], label + ': nothing written');
      ctx.ok(existsSync(r.file), label + ': the .enc stays');
    };
    check('pass', null, deps({ readPass: () => 'wrong' }));
    check('flip', f => { const d = JSON.parse(readFileSync(f, 'utf8')); const b = Buffer.from(d.ct, 'base64'); b[0] ^= 1; d.ct = b.toString('base64'); writeFileSync(f, JSON.stringify(d)); });
    check('expired', null, deps({ now: () => new Date(NOW.getTime() + 86400000 + 1000) }));
    check('device', null, deps({ device: 'OTHER-2' }));
    // the header is authenticated too: a longer notAfter, a changed device or a cut tag on the file is a changed file
    const edit = fn => f => { const d = JSON.parse(readFileSync(f, 'utf8')); fn(d); writeFileSync(f, JSON.stringify(d)); };
    check('extended', edit(d => { d.notAfter = new Date(NOW.getTime() + 10 * 86400000).toISOString(); }), deps({ now: () => new Date(NOW.getTime() + 86400000 + 1000) }));
    check('redevice', edit(d => { d.device = 'OTHER-2'; }), deps({ device: 'OTHER-2' }));
    check('tag4', edit(d => { d.tag = Buffer.from(d.tag, 'base64').subarray(0, 4).toString('base64'); }));
    // a non-removable target and a name off the D8 list also stop
    throwsBlocked(ctx, () => exportSecrets({ ws, to: join(ctx.dir, 'fixed'), device: 'BOX-1' }, deps({ isRemovable: () => false })), 'fixed disk');
    throwsBlocked(ctx, () => exportSecrets({ ws, to: join(ctx.dir, 'usb'), device: 'BOX-1', names: ['code/main/.env'] }, deps()), 'name off the list');
    // an existing different file: refused (4) unless force
    const r = exportTo(ctx.dir, ws); const tgt = join(ctx.dir, 'ws-diff');
    put(join(tgt, D8_NAMES[0]), 'other\n');
    let refused = null;
    try { importSecrets({ ws: tgt, file: r.file }, deps()); throw new Error('no refusal'); } catch (e) { ctx.eq(e.name, 'Refused', 'differs -> Refused'); refused = e; }
    ctx.eq(readFileSync(join(tgt, D8_NAMES[0]), 'utf8'), 'other\n', 'untouched');
    // the registry row names this refusal under the exit omnikom returns for it (wrap.mjs mapExit of the kit's own code), and under no other
    const { mapExit, loadRegistry } = await import('../../omnikom-cli/lib/wrap.mjs');
    const { exitOf } = await import('../lib/kit-errors.mjs');
    const code = String(mapExit(exitOf(refused, 'secrets').code, ''));
    const exits = loadRegistry().commands['kit secrets'].exits;
    ctx.eq(Object.keys(exits).filter(k => /differs/.test(exits[k])), [code], 'kit secrets row: the exit whose text names the refusal (differs)');
    importSecrets({ ws: tgt, file: r.file, force: true }, deps());
    ctx.ok(readFileSync(join(tgt, D8_NAMES[0])).equals(readFileSync(join(ws, D8_NAMES[0]))), 'force replaces');
  } },
  { id: 'T-S3', async run(ctx) {
    const { ws } = mkWs(ctx.dir, 'ws-a');
    const home = join(ctx.dir, 'h'); const mf = join(home, '.claude', 'machine.local.json');
    put(mf, JSON.stringify({ workspaceDir: ws, kitDevice: 'BOX-1' }));
    // a) the CLI with stdin not a TTY (the spawned child gets a pipe)
    const to = join(ctx.dir, 'fixed-target');
    const r = ctx.kit(['secrets', 'export', '--to', to, '--device', 'BOX-1'], { home, env: { KIT_SECRETS_REMOVABLE_OK: '1', KIT_SECRETS_PASS_FILE: join(ctx.dir, 'pass.txt'), KIT_SECRETS_DEVICE_PREFIX: 'BOX' } });
    ctx.eq(r.status, 3, 'no TTY -> exit 3: ' + r.out.slice(0, 200));
    ctx.ok(/owner at the keyboard/.test(r.out), 'line: ' + r.out.slice(0, 200));
    ctx.eq(tree(to), [], 'nothing written (no TTY)');
    // b) a TTY, every old test switch set, a fixed-disk target: still exit 3, nothing written
    writeFileSync(join(ctx.dir, 'pass.txt'), 'x');
    const env = { ...ctx.env, OMNIKOM_MACHINE_FILE: mf, KIT_SECRETS_REMOVABLE_OK: '1', KIT_SECRETS_PASS_FILE: join(ctx.dir, 'pass.txt'), KIT_SECRETS_DEVICE_PREFIX: 'BOX' };
    const lines = [];
    let code = 0;
    const keep = {}; for (const k of ['KIT_SECRETS_REMOVABLE_OK', 'KIT_SECRETS_PASS_FILE', 'KIT_SECRETS_DEVICE_PREFIX']) { keep[k] = process.env[k]; process.env[k] = env[k]; }
    try { code = await runSecrets(['export', '--to', to, '--device', 'BOX-1'], env, { isTTY: true, readPass: () => 'correct horse' }, l => lines.push(l)); }
    catch (e) { code = e.name === 'Blocked' ? 3 : 1; }
    finally { for (const k of Object.keys(keep)) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; } }
    ctx.eq(code, 3, 'fixed disk with every switch set -> 3: ' + lines.join('|'));
    ctx.eq(tree(to), [], 'nothing written (fixed disk)');
  } },
  { id: 'T-S4', async run(ctx) {
    const out = [];
    for (const a of [['export', '--help'], ['--help'], ['help']]) { out.length = 0; const code = await runSecrets(a, ctx.env, { isTTY: false }, l => out.push(l)); ctx.eq(code, 0, 'help exit 0 ' + a.join(' ')); ctx.ok(out.join('\n').includes('the keyboard check is not proof a person is present; the owner word per device is the guard'), 'help carries the owner sentence: ' + a.join(' ')); }
  } },
];
