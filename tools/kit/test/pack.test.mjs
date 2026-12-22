// T-P1..T-P5: kit pack and apply-pack, on fixtures built at run time under the test's own dir.
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, realpathSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeSource, readPack, packText, sha256, ghStub, put, wsKeyOf } from './lib.mjs';

const keys = p => p.files.map(f => f.area + ':' + f.rel).sort();
const pack = (ctx, s, extra = [], opts = {}) => ctx.kit(['pack', '--out', join(ctx.dir, 'out', 'head-pack.json.gz'), ...extra], { home: s.home, ...opts });
const OUT = ctx => join(ctx.dir, 'out', 'head-pack.json.gz');

export const tests = [
  { id: 'T-P1', needs: ['git', 'gitleaks'], async run(ctx) {
    const s = makeSource(ctx.dir);
    let r = pack(ctx, s, ['--json']);
    ctx.ok(r.status === 0, 'pack exit ' + r.status + ': ' + r.out.slice(0, 300));
    const p = readPack(OUT(ctx));
    ctx.eq(keys(p), s.want, 'packed set');
    ctx.ok(keys(p).includes('memory:cloudflare-admin-token.md') && keys(p).includes('memory:cloudflare-io-admin-token.md'), 'the two *-token.md notes must travel');
    const j = JSON.parse(r.stdout.trim().split('\n').pop());
    ctx.ok(j.files === p.files.length && /^[0-9a-f]{64}$/.test(j.sha256) && /^[0-9a-f]{64}$/.test(j.positionSha256), '--json shape');
    // a tracked file with a refused base name
    put(join(s.hoo, 'tools', 'k.pem'), 'x\n'); spawnSync('git', ['add', 'tools'], { cwd: s.hoo, timeout: 30000 });
    r = pack(ctx, s, [], { env: { TEMP: ctx.dir } });
    ctx.ok(r.status === 1 && /refused name head-of-operations\/tools\/k\.pem/.test(r.out), 'refusal: exit ' + r.status + ' ' + r.out.slice(0, 200));
    spawnSync('git', ['rm', '-q', '-f', 'tools/k.pem'], { cwd: s.hoo, timeout: 30000 });
    // 9 MB POSITION.md
    writeFileSync(join(s.hoo, '.claude', 'POSITION.md'), 'x'.repeat(9 * 1024 * 1024));
    r = pack(ctx, s);
    ctx.ok(r.status === 3 && /over 8 MB/.test(r.out), 'size cap: exit ' + r.status + ' ' + r.out.slice(0, 200));
    // a missing required file
    put(join(s.hoo, '.claude', 'POSITION.md'), '# p\n'); writeFileSync(join(s.ws, 'CLAUDE.md'), ''); 
    spawnSync(process.execPath, ['-e', 'require("fs").unlinkSync(process.argv[1])', join(s.ws, 'CLAUDE.md')], { timeout: 30000 });
    r = pack(ctx, s);
    ctx.ok(r.status === 3 && /CLAUDE\.md/.test(r.out), 'required file: exit ' + r.status + ' ' + r.out.slice(0, 200));
    r = ctx.kit(['bogus']);
    ctx.ok(r.status === 2, 'unknown verb exit ' + r.status);
    r = ctx.kit(['pack']);
    ctx.ok(r.status === 2, 'pack without --out exit ' + r.status);
  } },

  { id: 'T-P5', needs: ['git', 'gitleaks'], async run(ctx) {
    const s = makeSource(ctx.dir);
    const mail = 'ann' + '@clientdomain.com', us = '925-555-' + '0142', uk = '+44 20 7946 ' + '0958';
    put(join(s.mem, 'contacts.md'), ['mail ' + mail, 'call ' + us, 'intl ' + uk, 'ok amer@omnikom.io and x@example.test', 'ci 2026-12-20 build 12345'].join('\n') + '\n');
    const r = pack(ctx, s);
    ctx.ok(r.status === 0, 'pack exit ' + r.status + ': ' + r.out.slice(0, 300));
    const p = readPack(OUT(ctx)); const t = packText(p, 'memory', 'contacts.md');
    ctx.ok(t !== null, 'contacts.md not packed');
    ctx.ok(!t.includes(mail) && !t.includes(us) && !t.includes(uk), 'planted contact data still in the pack: ' + t);
    ctx.ok(t.includes('[email]') && (t.match(/\[phone\]/g) || []).length === 2, 'no [email]/[phone] marks: ' + t);
    ctx.ok(t.includes('amer@omnikom.io') && t.includes('x@example.test') && t.includes('2026-12-20 build 12345'), 'allowed text was changed: ' + t);
    const f = p.files.find(x => x.rel === 'contacts.md');
    ctx.eq(sha256(Buffer.from(t)), f.sha256, 'sha256 is of the redacted file');
    const un = join(ctx.dir, 'unpacked');
    for (const x of p.files) put(join(un, x.area, x.rel), Buffer.from(x.b64, 'base64').toString('utf8'));
    const g = spawnSync('gitleaks', ['dir', un, '--no-banner', '--redact', '--exit-code', '1'], { encoding: 'utf8', timeout: 120000 });
    ctx.ok(g.status === 0, 'gitleaks on the unpacked files exit ' + g.status);
  } },

  { id: 'T-P2', needs: ['git', 'gitleaks'], async run(ctx) {
    const s = makeSource(ctx.dir);
    const body = ['aB3dE5', 'gH7jK9', 'mN1pQ3', 'sT5vX7', 'zA9cD1', 'fG3hJ5'].join('');
    put(join(s.mem, 'leak.md'), 'the key is ghp_' + body + '\n');
    const r = pack(ctx, s);
    ctx.ok(r.status === 1, 'exit ' + r.status + ' (want 1): ' + r.out.slice(0, 300));
    ctx.ok(!existsSync(OUT(ctx)), 'an output file was written');
    ctx.ok(!r.out.includes(body) && !r.out.includes('ghp_'), 'key text was printed');
    ctx.ok(/gitleaks/.test(r.out), 'no gitleaks line: ' + r.out.slice(0, 300));
    ctx.eq(readdirSync(ctx.dir).filter(n => n.startsWith('kit-pack-')), [], 'stage left behind');
  } },

  { id: 'T-P3', needs: ['git', 'gitleaks'], async run(ctx) {
    const s = makeSource(ctx.dir);
    const gh = ghStub(ctx.dir);
    mkdirSync(join(ctx.dir, 'drive'));
    let r = pack(ctx, s, ['--publish'], { path: gh.dir });
    ctx.ok(r.status === 0, 'publish exit ' + r.status + ': ' + r.out.slice(0, 300));
    const gz = join(ctx.dir, 'drive', 'omnikom-kit', 'head-pack.json.gz');
    const side = readFileSync(gz + '.sha256', 'utf8').trim().split(/\s+/)[0];
    ctx.eq(sha256(readFileSync(gz)), side, 'published sha256 vs .sha256 file');
    ctx.eq(sha256(readFileSync(OUT(ctx))), side, 'published file vs --out file');
    r = pack(ctx, s, ['--publish'], { path: gh.dir, env: { KIT_DRIVE_DIR: join(ctx.dir, 'no-such-drive') } });
    ctx.ok(r.status === 3 && /absent/.test(r.out), 'absent drive: exit ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.ok(!existsSync(gh.marker), 'gh was started');
    // S18 (N4): no kitDevice = the slice-1 result, nothing else
    const kitDir = join(ctx.dir, 'drive', 'omnikom-kit');
    r = pack(ctx, s, ['--publish'], { path: gh.dir });
    ctx.ok(r.status === 0 && /versioned pack skipped: no kitDevice \(kit enrol, slice 2b\)/.test(r.out), 'no kitDevice: exit ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.eq(readdirSync(kitDir).sort(), ['head-pack.json.gz', 'head-pack.json.gz.sha256'], 'no kitDevice: the drive holds only the slice-1 files');
    ctx.ok(!existsSync(join(s.home, '.omnikom-kit', 'state.json')), 'no kitDevice: state.json was written');
    // S18: with a kitDevice: versioned pack with parent and device, newest 10 kept, the position archive copy
    const mk = JSON.parse(readFileSync(s.machineFile, 'utf8')); mk.kitDevice = 'KITA-aaaaaa'; writeFileSync(s.machineFile, JSON.stringify(mk) + '\n');
    const packs = join(kitDir, 'packs'); mkdirSync(packs, { recursive: true });
    for (let i = 0; i < 12; i++) { const n = '2020-01-' + String(i + 10) + 'T00-00-00-000Z-OLD.json.gz'; writeFileSync(join(packs, n), 'x'); writeFileSync(join(packs, n + '.sha256'), 'x'); }
    const arcSrc = join(s.hoo, '.claude', 'position-archive'); mkdirSync(arcSrc, { recursive: true });
    writeFileSync(join(arcSrc, 'POSITION-2026-12.md'), 'old history\nmore history\n');
    r = pack(ctx, s, ['--publish'], { path: gh.dir });
    ctx.ok(r.status === 0 && !/skipped/.test(r.out), 'kitDevice publish: exit ' + r.status + ' ' + r.out.slice(0, 200));
    let gzs = readdirSync(packs).filter(n => n.endsWith('.json.gz')).sort();
    ctx.eq(gzs.length, 10, 'newest 10 packs kept');
    ctx.eq(readdirSync(packs).filter(n => n.endsWith('.sha256')).length, 10, 'newest 10 .sha256 kept');
    const mine = gzs.filter(n => n.endsWith('-KITA-aaaaaa.json.gz')); ctx.eq(mine.length, 1, 'one new pack named STAMP-DEVICE');
    ctx.ok(/^\d{4}-\d{2}-\d{2}T[\d-]+Z-KITA-aaaaaa\.json\.gz$/.test(mine[0]), 'pack name ' + mine[0]);
    const v1 = readPack(join(packs, mine[0]));
    ctx.ok(Object.hasOwn(v1, 'parent') && v1.parent === null, 'first versioned pack: parent field missing or not null (got ' + (Object.hasOwn(v1, 'parent') ? JSON.stringify(v1.parent) : 'no parent field') + ')');
    ctx.eq(v1.device, 'KITA-aaaaaa', 'first versioned pack: device');
    const d1 = sha256(readFileSync(join(packs, mine[0])));
    ctx.eq(readFileSync(join(packs, mine[0] + '.sha256'), 'utf8').trim().split(/\s+/)[0], d1, 'packs .sha256');
    ctx.eq(sha256(readFileSync(join(kitDir, 'head-pack.json.gz'))), d1, 'head-pack.json.gz is the newest copy');
    ctx.eq(readFileSync(join(kitDir, 'position-archive', 'POSITION-2026-12.md'), 'utf8'), 'old history\nmore history\n', 'position archive copy');
    r = pack(ctx, s, ['--publish'], { path: gh.dir });
    ctx.ok(r.status === 0, 'second kitDevice publish: exit ' + r.status);
    const v2 = readPack(join(packs, readdirSync(packs).filter(n => n.endsWith('-KITA-aaaaaa.json.gz')).sort().pop()));
    ctx.ok(v2.parent === d1, 'second pack: parent ' + String(v2.parent) + ', want the first pack sha256 ' + d1);
    // packs of a device whose clock is ahead sort after this one: the pack just written is still kept
    for (let i = 0; i < 12; i++) { const n = '2099-01-' + String(i + 10) + 'T00-00-00-000Z-SKEW.json.gz'; writeFileSync(join(packs, n), 'x'); writeFileSync(join(packs, n + '.sha256'), 'x'); }
    r = pack(ctx, s, ['--publish'], { path: gh.dir });
    ctx.ok(r.status === 0, 'third kitDevice publish: exit ' + r.status);
    const d3 = sha256(readFileSync(join(kitDir, 'head-pack.json.gz')));
    const kept = readdirSync(packs).filter(n => n.endsWith('.json.gz'));
    ctx.eq(kept.length, 10, 'newest 10 packs kept beside a clock-ahead device');
    ctx.ok(kept.some(n => sha256(readFileSync(join(packs, n))) === d3), 'the pack just written was pruned: ' + kept.join(','));
  } },

  { id: 'T-P4', needs: ['git', 'gitleaks'], async run(ctx) {
    const s = makeSource(ctx.dir);
    let r = pack(ctx, s);
    ctx.ok(r.status === 0, 'pack exit ' + r.status + ': ' + r.out.slice(0, 300));
    const p = readPack(OUT(ctx));
    const dstHome = join(ctx.dir, 'dst'), dstWs = join(dstHome, 'work space');
    const target = f => f.area === 'memory' ? join(dstHome, '.claude', 'projects', wsKeyOf(dstWs), 'memory', f.rel) : f.area === 'lean' ? join(dstHome, '.claude', 'lean', f.rel) : join(dstWs, f.rel);
    const apply = (file, extra = [], ws = dstWs, home = dstHome) => ctx.kit(['apply-pack', '--file', file, '--workspace', ws, ...extra], { home });
    r = apply(OUT(ctx));
    ctx.ok(r.status === 0 && /written \d+, same 0, replaced 0/.test(r.out), 'first apply: exit ' + r.status + ' ' + r.out.slice(0, 300));
    for (const f of p.files) ctx.eq(sha256(readFileSync(target(f))), f.sha256, 'sha256 of ' + f.rel);
    const link = join(dstWs, '.claude', 'agents');
    ctx.eq(realpathSync(link), realpathSync(join(dstWs, 'head-of-operations', 'agents', 'definitions')), 'agents junction target');
    ctx.ok(existsSync(join(link, 'dept-role.md')), 'agents visible through the junction');
    const mt = p.files.map(f => statSync(target(f)).mtimeMs); const st = join(dstHome, '.omnikom-kit', 'state.json'); const stM = statSync(st).mtimeMs;
    r = apply(OUT(ctx));
    ctx.ok(r.status === 0 && /pack already applied/.test(r.out), 'second apply: exit ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.eq(p.files.map(f => statSync(target(f)).mtimeMs), mt, 'the second run wrote files');
    ctx.eq(statSync(st).mtimeMs, stM, 'the second run wrote state.json');
    // a changed source POSITION.md -> a second pack -> refused, untouched
    const posRel = 'head-of-operations/.claude/POSITION.md'; const posDst = join(dstWs, posRel);
    const old = readFileSync(posDst, 'utf8');
    writeFileSync(join(s.ws, posRel), old + '## 2026-12-21 newer block\n');
    const out2 = join(ctx.dir, 'out', 'pack2.json.gz');
    r = ctx.kit(['pack', '--out', out2], { home: s.home });
    ctx.ok(r.status === 0, 'pack 2 exit ' + r.status);
    writeFileSync(posDst, old + 'local change on the new machine\n'); const local = readFileSync(posDst, 'utf8');
    r = apply(out2);
    ctx.ok(r.status === 4 && r.out.includes(posRel), 'differing file: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.eq(readFileSync(posDst, 'utf8'), local, 'a refused apply changed a file');
    r = apply(out2, ['--force']);
    ctx.ok(r.status === 0 && /replaced 1/.test(r.out), 'force: exit ' + r.status + ' ' + r.out.slice(0, 300));
    ctx.ok(readFileSync(posDst, 'utf8').includes('2026-12-21 newer block'), 'force did not replace');
    const bdir = join(dstHome, '.omnikom-kit', 'backup'); const stamps = readdirSync(bdir);
    ctx.eq(readFileSync(join(bdir, stamps[0], 'ws', posRel), 'utf8'), local, 'backup holds the old copy');
    // a junction to another target: refused, nothing written
    const h2 = join(ctx.dir, 'dst2'), w2 = join(h2, 'ws'); mkdirSync(join(w2, '.claude'), { recursive: true }); mkdirSync(join(ctx.dir, 'elsewhere'));
    symlinkSync(join(ctx.dir, 'elsewhere'), join(w2, '.claude', 'agents'), 'junction');
    r = apply(OUT(ctx), [], w2, h2);
    ctx.ok(r.status === 4 && /agents/.test(r.out), 'junction conflict: exit ' + r.status + ' ' + r.out.slice(0, 200));
    ctx.ok(!existsSync(join(w2, 'CLAUDE.md')), 'files written despite the refusal');
    // a damaged pack
    const raw = readPack(OUT(ctx)); raw.files[0].b64 = Buffer.from('tampered').toString('base64');
    const bad = join(ctx.dir, 'out', 'bad.json.gz'); writeFileSync(bad, (await import('node:zlib')).gzipSync(JSON.stringify(raw)));
    r = apply(bad, [], join(ctx.dir, 'dst3', 'ws'), join(ctx.dir, 'dst3'));
    ctx.ok(r.status === 3 && /pack damaged/.test(r.out), 'damaged pack: exit ' + r.status + ' ' + r.out.slice(0, 200));
  } },
];
