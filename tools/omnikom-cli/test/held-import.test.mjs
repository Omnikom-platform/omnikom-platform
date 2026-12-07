// REQUESTS.md grammar: ONE table, 6 cells: # | Request | Why we need it | Asked before | Status | Answer; # = [A-Z]?digits; Status first word OPEN or SENT = open; date = ISO in the row else Status 'D Mon' with the file's one year.
// Tests 1-12 of HELD-IMPORT (hand-over A): lib/held-import.mjs (planImport) and commands/import.mjs (importMain). Fixture: test/fixtures/held-import/home (TEST text only).
// Contract: planImport({home, read(rel)->Buffer, schemaText}) -> {refused:{path,reason}|null, calls:[{kind,file,line,row}], skipped:[{kind,file,line,reason}], notRead:[{file}], notInRecord:[kind]}
//           importMain(argv, {read, schemaText, send(fn,args), out(line), err(line)}) -> exit code; send answers {id, new:boolean}; send gets 'import_entry' only, args {workspace,kind,row,key}.
import { readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const WS = '55555555-5555-4555-8555-555555555555';
const REC = '.pewp/import-record.json';
const sha = b => createHash('sha256').update(b).digest('hex');

export async function heldImportTests({ check, lib, CLI_ROOT, REPO_ROOT }) {
  const FIX = join(CLI_ROOT || resolve(HERE, '..'), 'test', 'fixtures', 'held-import', 'home');
  const schemaText = readFileSync(join(REPO_ROOT || resolve(HERE, '..', '..', '..'), 'skills', 'programmatic-enterprise-web-performance', 'schemas', 'measure-methods.json'), 'utf8');
  let plan = null, cmd = null, loadErr = '';
  const noPlan = async () => ({ calls: [], skipped: [], notRead: [], notInRecord: [], refused: null });
  try { plan = await lib('held-import.mjs'); cmd = await lib('../commands/import.mjs'); } catch (e) { loadErr = String(e && (e.code || e.message)).slice(0, 120); }
  if (plan && !plan.planImport) plan = { planImport: noPlan };
  if (cmd && !cmd.importMain) cmd = { importMain: async () => 99 };
  // check() takes a value: resolve each test to a boolean first, with the reason shown on red
  const run = async (n, name, fn) => {
    let ok = false, why = loadErr;
    try { if (plan && cmd) { { const r = await fn(); ok = r === true; why = ok ? '' : 'assertion: ' + String(r); } } } catch (e) { why = 'threw ' + String(e && e.message).slice(0, 120); }
    check('held-import ' + n + ': ' + name, ok, why);
  };
  const real = rel => readFileSync(join(FIX, rel));
  const record = JSON.parse(real(REC).toString('utf8'));
  const reader = (over = {}, log = null) => rel => { if (log) log.push(rel); if (rel in over) { if (over[rel] === null) { const e = new Error('ENOENT ' + rel); e.code = 'ENOENT'; throw e; } return over[rel]; } return real(rel); };
  const withRecord = (rec, over = {}) => ({ ...over, [REC]: Buffer.from(JSON.stringify(rec)) });
  const doPlan = (over = {}, log = null) => plan.planImport({ home: FIX, read: reader(over, log), schemaText });
  const lines = () => { const o = [], e = []; return { o, e, out: s => o.push(String(s)), err: s => e.push(String(s)), all: () => o.concat(e) }; };
  const fake = () => { const seen = new Map(), sent = []; return { sent, send: async (fn, args) => { sent.push({ fn, args }); const k = JSON.stringify([args.kind, args.row]); const isNew = !seen.has(k); if (isNew) seen.set(k, 'id-' + seen.size); return { id: seen.get(k), new: isNew }; } }; };
  const main = (argv, over = {}, f = fake(), l = lines()) => cmd.importMain(argv, { read: reader(over), schemaText, send: f.send, out: l.out, err: l.err }).then(code => ({ code, f, l }));
  const reqText = real('ledgers/REQUESTS.md').toString('utf8').split('\n');
  const lineOf = tag => reqText.findIndex(t => t.includes(tag)) + 1;
  const byKind = (p, k) => p.calls.filter(c => c.kind === k);

  await run(1, 'the plan reads only the files the record lists', async () => {
    const log = []; const p = await doPlan({}, log);
    const listed = new Set(record.files.map(f => f.path).concat([REC]));
    if (log.length < 2) return 'expected reads of the listed files, got ' + log.length + ' reads';
    if (log.some(x => /extra\.md/.test(x))) return 'extra.md was opened';
    return log.every(x => listed.has(x)) && p.calls.length === 9 ? true : 'expected 9 planned calls, got ' + p.calls.length;
  });

  await run(2, 'a file whose sha256 differs from the record refuses the whole import, nothing planned', async () => {
    const b = Buffer.from(real('ledgers/register.tsv')); b[0] = b[0] ^ 1;
    const p = await doPlan({ 'ledgers/register.tsv': b });
    if (!(p.refused && /register\.tsv/.test(p.refused.path) && p.calls.length === 0)) return 'expected the plan refused on register.tsv, got ' + JSON.stringify(p.refused);
    const m = await main([FIX, '--workspace', WS, '--write'], { 'ledgers/register.tsv': b });
    if (!(m.code === 1 && m.l.all().join('\n').includes('register.tsv') && m.f.sent.length === 0)) return 'changed file: exit ' + m.code + ' sent ' + m.f.sent.length;
    const q = await doPlan({ 'ledgers/REQUESTS.md': null });
    if (!(q.refused && /REQUESTS\.md/.test(q.refused.path) && q.calls.length === 0)) return 'missing listed file not refused';
    const m2 = await main([FIX, '--workspace', WS, '--write'], { 'ledgers/REQUESTS.md': null });
    return m2.code === 1 && m2.l.all().join('\n').includes('REQUESTS.md') && m2.f.sent.length === 0 ? true : 'missing file: exit ' + m2.code + ' sent ' + m2.f.sent.length;
  });

  await run(3, 'REQUESTS.md rows become open requests', async () => {
    const p = await doPlan(); const rq = byKind(p, 'request');
    const want = [['ask-a1', '2026-11-03'], ['ask-a2', '2026-11-12'], ['ask-a3', '2026-11-21'], ['ask-a4', '2026-11-12']];
    if (rq.length !== 4) return 'expected 4 planned requests, got ' + rq.length;
    for (const [tag, d] of want) { const c = rq.find(x => String(x.row.ask).includes(tag)); if (!c) return 'no call for ' + tag; if (c.row.on_date !== d || c.row.state !== 'open' || !/REQUESTS\.md$/.test(c.file) || c.line !== lineOf(tag)) return tag + ' row ' + JSON.stringify([c.row.on_date, c.row.state, c.file, c.line]); }
    const sk = p.skipped.filter(s => s.kind === 'request');
    const a = sk.find(s => s.line === lineOf('ask-a5')), b = sk.find(s => s.line === lineOf('ask-a6'));
    return a && a.reason === 'no date in the row' && b && b.reason === 'answers wait for their job' && sk.every(s => /REQUESTS\.md$/.test(s.file)) && sk.length === 2 ? true : 'skipped ' + JSON.stringify(sk);
  });

  await run(4, 'register.tsv rows become deploy entries without site or client', async () => {
    const p = await doPlan(); const d = byKind(p, 'deploy');
    if (d.length !== 2) return 'expected 2 planned deploys, got ' + d.length;
    const keys = ['host', 'on_date', 'at', 'stage', 'deploy_id', 'project', 'deployment', 'clean_sha256', 'signed_sha256', 'files', 'evidence'];
    for (const c of d) { for (const k of keys) if (!(k in c.row)) return 'no key ' + k; if ('site' in c.row || 'client' in c.row) return 'site or client in a row'; }
    const live = d.find(c => c.row.deploy_id === 'dep-1');
    if (!(live && live.row.stage === 'live' && live.row.host === 'test-home.example' && live.row.on_date === '2026-11-10' && live.row.at === '2026-11-10T10:00:00Z' && live.row.project === 'test-project' && live.row.deployment === 'dpl-1')) return 'live row ' + JSON.stringify(live && live.row);
    // R2: no live in the record -> every measure is skipped
    const rec2 = { ...record }; delete rec2.live; const q = await doPlan(withRecord(rec2));
    const sm = q.skipped.filter(s => s.kind === 'measure');
    return byKind(q, 'measure').length === 0 && sm.length >= 2 && sm.every(s => s.reason === 'no live host in the record') ? true : 'no-live skipped ' + JSON.stringify(sm);
  });

  await run(5, "a measure read takes the folder's own method first, else a one-word schema source", async () => {
    const p = await doPlan(); const m = byKind(p, 'measure');
    const crux = m.find(c => /2026-11-27\/crux\.json$/.test(c.file)), crux20 = m.find(c => /2026-11-20\/crux\.json$/.test(c.file)), gsc = m.find(c => /gsc\.json$/.test(c.file));
    if (m.length !== 3 || !crux || !gsc) return 'expected 3 planned measures, got ' + m.length;
    const rs = x => record.files.find(f => f.path === x).sha256, sch = sha(Buffer.from(schemaText));
    if (!(crux.row.method === 'crux-api' && crux.row.host === 'test-home.example' && crux.row.on_date === '2026-11-27' && crux.row.evidence === 'measure/2026-11-27/method.json@' + rs('measure/2026-11-27/method.json'))) return 'crux ' + JSON.stringify(crux.row);
    if (!(gsc.row.method === 'gsc-api' && gsc.row.on_date === '2026-11-20' && gsc.row.evidence === 'schemas/measure-methods.json@' + sch)) return 'gsc ' + JSON.stringify(gsc.row);
    if (!(crux20 && crux20.row.method === 'crux-api' && crux20.row.evidence === 'schemas/measure-methods.json@' + sch)) return 'crux 11-20 ' + JSON.stringify(crux20 && crux20.row);
    const ai = p.skipped.find(s => s.kind === 'measure' && /ai\.json$/.test(s.file));
    if (!(ai && ai.reason === 'the schema gives 2 methods')) return 'ai skipped ' + JSON.stringify(ai);
    return p.notRead.some(n => /summary\.json$/.test(n.file)) && !m.some(c => /summary\.json$/.test(c.file)) ? true : 'summary not a NOT-A-READ';
  });

  await run(6, 'the import never writes golive.day', async () => {
    const f = fake(); const m = await main([FIX, '--workspace', WS, '--write'], {}, f);
    const all = JSON.stringify((await doPlan()).calls) + JSON.stringify(f.sent);
    return f.sent.length > 0 && !/golive|set_answer/.test(all) ? true : 'expected sends and no golive, sent ' + f.sent.length + ' text ' + (all.match(/golive|set_answer/) || [''])[0];
  });

  await run(7, 'the dry run is the default', async () => {
    const f = fake(), l = lines(); const d = await main([FIX, '--workspace', WS], {}, f, l);
    if (!(d.code === 0 && f.sent.length === 0 && l.o.length > 0)) return 'dry run: exit ' + d.code + ' sent ' + f.sent.length + ' lines ' + l.o.length;
    const g = fake(); await main([FIX, '--workspace', WS, '--write'], {}, g);
    return g.sent.length === 9 && g.sent.every(s => s.fn === 'import_entry' && s.fn !== 'add_entry') ? true : 'expected 9 import_entry sends, got ' + JSON.stringify(g.sent.map(s => s.fn));
  });

  await run(8, 'a second --write gives 0 new rows', async () => {
    const f = fake(); const a = lines(), b = lines();
    await main([FIX, '--workspace', WS, '--write'], {}, f, a); await main([FIX, '--workspace', WS, '--write'], {}, f, b);
    return /9 new/.test(a.o.join('\n')) && /0 new/.test(b.o.join('\n')) ? true : 'expected "9 new" then "0 new"; first ' + a.o.join('|').slice(-80) + ' second ' + b.o.join('|').slice(-80);
  });

  await run(9, 'a record that lists no ledger prints NOT IN RECORD per kind, and exits 1 only when none of the three is listed', async () => {
    const keep = (fn) => ({ ...record, files: record.files.filter(f => fn(f.path)) });
    const some = withRecord(keep(p => !p.endsWith('REQUESTS.md')));
    const p = await doPlan(some);
    if (!(p.notInRecord.length === 1 && p.notInRecord[0] === 'request')) return 'notInRecord ' + JSON.stringify(p.notInRecord);
    const m = await main([FIX, '--workspace', WS], some);
    if (!(m.code === 0 && /NOT IN RECORD.*request/.test(m.l.all().join('\n')))) return 'one missing: exit ' + m.code;
    const none = withRecord(keep(() => false));
    const n = await main([FIX, '--workspace', WS], none); const t = n.l.all().join('\n');
    return n.code === 1 && ['request', 'deploy', 'measure'].every(k => new RegExp('NOT IN RECORD.*' + k).test(t)) ? true : 'none listed: exit ' + n.code + ' text ' + t.slice(0, 120);
  });

  await run(10, 'every planned row carries evidence = the path relative to the home + the record sha256 of that file, and never fact_sha', async () => {
    const p = await doPlan(); const sch = 'schemas/measure-methods.json@' + sha(Buffer.from(schemaText));
    for (const c of p.calls) {
      if ('fact_sha' in c.row || /fact_sha/.test(JSON.stringify(c))) return 'fact_sha in ' + c.kind;
      const ev = String(c.row.evidence), [path, h] = ev.split('@'); const rf = record.files.find(f => f.path === path);
      if (ev === sch) continue;
      if (!(rf && rf.sha256 === h)) return 'evidence ' + ev;
      if (c.kind !== 'measure' && path !== c.file) return 'evidence path ' + path + ' != ' + c.file;
    }
    return p.calls.length === 9 ? true : 'expected 9 calls, got ' + p.calls.length;
  });

  await run(11, 'an imported row names the import as its maker', async () => {
    const f = fake(); await main([FIX, '--workspace', WS, '--write'], {}, f);
    if (!(f.sent.length === 9 && f.sent.every(s => s.args.key === 'TEST-HOME' && s.args.workspace === WS))) return 'expected 9 sends with key and workspace, got ' + f.sent.length + ' calls';
    const txt = JSON.stringify(f.sent.map(s => { const { evidence, ...rest } = s.args.row; return rest; }));
    if (/by_staff|staff|@|email/i.test(txt)) return 'staff id or email in a call';
    const l = lines(), g = fake(); const m = await main([FIX, '--workspace', WS, '--write', '--as', 'someone'], {}, g, l);
    return m.code === 2 && g.sent.length === 0 && /usage/i.test(l.all().join('\n')) ? true : '--as: exit ' + m.code + ' sent ' + g.sent.length;
  });

  await run(12, 'the printed plan carries no cell text of a ledger', async () => {
    const l = lines(), f = fake(); await main([FIX, '--workspace', WS], {}, f, l); const all = l.all().join('\n');
    const w = lines(); await main([FIX, '--workspace', WS, '--write'], {}, fake(), w);
    if (/TESTMARKER|ask-a1|why-a1|answer-a6|test-project/.test(all + '\n' + w.all().join('\n'))) return 'a cell text is printed';
    const rl = l.o.find(x => /request/i.test(x) && /REQUESTS\.md:\d+/.test(x));
    return rl && /2026-11-03/.test(rl) && /[0-9a-f]{8}/.test(rl) ? true : 'plan line lacks kind/file:line/date/sha prefix: ' + String(rl);
  });
}

// standalone: node tools/omnikom-cli/test/held-import.test.mjs
if ((() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase(); } })()) {
  const CLI_ROOT = resolve(HERE, '..'), REPO_ROOT = resolve(HERE, '..', '..', '..');
  let bad = 0;
  const check = (name, ok, d = '') => { if (ok !== true) bad++; console.log((ok === true ? 'ok   ' : 'FAIL ') + name + (ok === true || !d ? '' : '  <- ' + d)); };
  const lib = f => import(pathToFileURL(join(CLI_ROOT, 'lib', f)).href);
  await heldImportTests({ check, lib, CLI_ROOT, REPO_ROOT });
  console.log(bad ? bad + ' failed' : 'all ok'); process.exit(bad ? 1 : 0);
}
