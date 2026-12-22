// Tests for `omnikom done "<words>"` (commands/done.mjs): what was already done about a job, read from a workspace.
// Everything is made by this file in one temp folder: a code repository, a client repository, job folders, the position file, the owner's
// words and the register. The real workspace is never read (every case sets OMNIKOM_WORKSPACE and OMNIKOM_DONE_INDEX).
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync, existsSync, utimesSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

export async function doneTests({ check, cli }) {
  const root = mkdtempSync(join(tmpdir(), 'omnikom-done-'));
  try {
    const ws = join(root, 'ws');
    const put = (rel, text) => { const f = join(ws, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); return f; };
    const git = (dir, args, date) => {
      const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {}) };
      for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[k];
      const r = spawnSync('git', args, { cwd: dir, env, encoding: 'utf8', timeout: 60000, windowsHide: true });
      if (r.error || r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr || r.error}`);
    };
    const commit = (dir, file, message, date) => { writeFileSync(join(dir, file), message); git(dir, ['add', file]); git(dir, ['commit', '-q', '--no-verify', '-m', message], date); };

    const code = join(ws, 'code', 'main');
    mkdirSync(code, { recursive: true });
    git(code, ['init', '-q', '-b', 'master']);
    commit(code, 'a.txt', 'first: the zebrafeed import', '2026-01-05T10:00:00Z');
    git(code, ['checkout', '-q', '-b', 'check/websites/quokka']);
    commit(code, 'b.txt', 'quokka widget built on a side branch', '2026-02-01T10:00:00Z');
    git(code, ['checkout', '-q', 'master']);

    const client = join(ws, 'clients', 'Made Up Client');
    mkdirSync(join(client, 'site-checks'), { recursive: true });
    git(client, ['init', '-q', '-b', 'master']);
    commit(client, 'pelican-report.txt', 'deliver the monthly narwhal report', '2026-03-01T10:00:00Z');
    writeFileSync(join(client, 'site-checks', 'run.md'), 'narwhal CLIENTRUNDATA\n');
    writeFileSync(join(client, 'notes.md'), 'narwhal CLIENTFILETEXT\n');

    put('head-of-operations/01-owner-words.md', '# words (2026-01-01)\n\n## 2026-01-02 10:00 (owner)\n"make the walrus page blue"\n\n## 2026-06-01 (owner)\n- 09:15 "no, the walrus page stays green"\n');
    put('head-of-operations/.claude/POSITION.md', '# Position\n## 2026-04-01 12:00 HEAD: now\n- 12:30 HEAD: ordered the okapi export twice\n');
    put('head-of-operations/.claude/position-archive/POSITION-2026-03.md', '## 2026-03-03 08:00 HEAD: then\n- the ibex export was parked\n');
    put('head-of-operations/drafts/hive/PLATFORM/STATE.md', '- 2026-07-01 STATE: the walrus page plan says blue\n');
    put('head-of-operations/drafts/hive/PLATFORM/LOG.md', '- 2026-02-02 LOG: tapir sync done\n');
    const brief = put('head-of-operations/drafts/hive/PLATFORM/jobs/J1/brief.md', '# J1 (2026-02-03)\nbuild the gecko list\n');
    put('departments/websites/jobs/J2/return.md', '# J2\n- 2026-02-04 return: the lemur card shipped\n');
    for (let i = 1; i <= 30; i++) put(`head-of-operations/drafts/hive/TOOLS/jobs/M${i}/review.md`, `- 2026-05-${String(i).padStart(2, '0')} review: the marmot step ${i}\n`);
    // what is never opened
    for (const bad of ['.secrets', 'creds and accounts login', 'film', 'site-checks', '.datapool', 'records', 'node_modules', 'scratch-1', 'refs-backup', 'e2e/out']) put(`head-of-operations/drafts/hive/PLATFORM/jobs/J1/${bad}/k.md`, `gecko NEVEROPEN ${bad}\n`);
    put('departments/websites/jobs/.secrets/k.md', 'gecko NEVEROPEN dept\n');
    put('elsewhere/k.md', 'gecko NEVEROPEN junction\n');
    symlinkSync(join(ws, 'elsewhere'), join(ws, 'head-of-operations/drafts/hive/PLATFORM/jobs/J1/link'), 'junction');
    const reg = { made: '2026-08-01', parts: [{ id: 'heron', name: 'Heron feed', aka: ['old stork name'], what: 'Reads the feed.', code: ['tools/heron.mjs'], lastChange: { date: '2026-05-05' }, work: [{ what: 'retry on a slow source', status: 'open', at: 'branch check/x' }] }] };
    const regRel = 'head-of-operations/drafts/hive/OMNIFRAME/jobs/UNIFY-MASTER/REGISTER/register.json';
    put(regRel, JSON.stringify(reg, null, 1));
    put('code/main/work/STATE.md', '# State\n');

    const index = join(root, 'index.json');
    const env = { OMNIKOM_WORKSPACE: ws, OMNIKOM_DONE_INDEX: index };
    const run = async (...args) => { const r = await cli(['done', ...args], env); return { ...r, lines: r.stdout.split('\n').filter(Boolean) }; };
    const hits = r => r.lines.filter(l => !l.startsWith('Already done?') && !l.startsWith('Looked:'));
    const dc = async (name, fn) => {
      let ok = false, detail = '';
      try { const [good, info] = await fn(); ok = good === true; detail = ok ? '' : String(info).slice(0, 700); }
      catch (e) { detail = `threw ${e && e.message}`; }
      check(`done: ${name}`, ok, detail);
    };

    await dc('a commit only on an unmerged branch is found and marked with the branch', async () => {
      const r = await run('quokka widget');
      return [r.exit === 0 && hits(r).some(l => l.includes('side branch') && l.includes('not on master: check/websites/quokka')) && hits(r).some(l => l.includes('unmerged branch check/websites/quokka')), r.all];
    });
    await dc('a commit on master is found and not marked as off master', async () => {
      const r = await run('zebrafeed');
      return [r.exit === 0 && hits(r).some(l => l.includes('zebrafeed import') && l.includes('code/main') && !l.includes('not on master')), r.all];
    });
    await dc('an old name given with --also is found, --also repeats', async () => {
      const a = await run('nothingcalledthis');
      const b = await run('nothingcalledthis', '--also', 'gecko list', '--also', 'tapir sync');
      return [a.exit === 0 && hits(a).every(l => l.startsWith('nothing found')) && hits(b).some(l => l.includes('gecko list')) && hits(b).some(l => l.includes('tapir sync')), a.all + b.all];
    });
    await dc('every word of the query must be on the line', async () => {
      const r = await run('gecko tapir');
      return [r.exit === 0 && r.lines.some(l => l.startsWith('nothing found')), r.all];
    });
    await dc("the owner's words come first, his latest on top, above a newer document", async () => {
      const r = await run('walrus page');
      const h = hits(r);
      return [r.exit === 0 && h.length >= 3 && h[0].startsWith('OWNER 2026-06-01 09:15') && h[0].includes('stays green') && h[0].includes('01-owner-words.md:7') && h[1].startsWith('OWNER 2026-01-02') && h[2].includes('STATE.md:1'), r.all];
    });
    await dc('job folders, departments/*/jobs, STATE, LOG, position and archive are read, with file:line and date', async () => {
      const out = [];
      for (const [q, at] of [['gecko list', '2026-02-03  head-of-operations/drafts/hive/PLATFORM/jobs/J1/brief.md:2'], ['lemur card', 'departments/websites/jobs/J2/return.md:2'], ['tapir sync', 'PLATFORM/LOG.md:1'], ['okapi export', '2026-04-01 12:30  head-of-operations/.claude/POSITION.md:3'], ['ibex export', 'position-archive/POSITION-2026-03.md:2']]) {
        const r = await run(q);
        if (!(r.exit === 0 && hits(r).some(l => l.includes(at)))) out.push(q + ' => ' + r.stdout);
      }
      return [out.length === 0, out.join('\n')];
    });
    await dc('a client repository gives commit messages and paths, never file text', async () => {
      const a = await run('narwhal');
      const b = await run('pelican-report');
      return [a.exit === 0 && hits(a).some(l => l.includes('monthly narwhal report') && l.includes('Made Up Client')) && hits(b).some(l => l.includes('pelican-report.txt')) && !/CLIENTFILETEXT|CLIENTRUNDATA/.test(a.stdout), a.all + b.all];
    });
    await dc('the register is searched by name, other name, code and work list', async () => {
      const out = [];
      for (const [q, want] of [['old stork name', 'Heron feed'], ['tools/heron.mjs', 'Heron feed'], ['retry slow source', 'retry on a slow source']]) {
        const r = await run(q);
        if (!(r.exit === 0 && hits(r).some(l => l.includes(want) && l.includes('register.json:')))) out.push(q + ' => ' + r.stdout);
      }
      return [out.length === 0, out.join('\n')];
    });
    await dc('key folders, film, client run data, generated copies and junctions are never opened', async () => {
      const r = await run('gecko');
      const held = readFileSync(index, 'utf8');
      return [r.exit === 0 && hits(r).some(l => l.includes('gecko list')) && held.includes('gecko list') && !r.stdout.includes('NEVEROPEN') && !held.includes('NEVEROPEN'), r.all];
    });
    await dc('at most 20 lines, newest first, then the paste line, then where it looked', async () => {
      const r = await run('marmot step');
      const days = hits(r).map(l => (/2026-\d\d-\d\d/.exec(l) || [''])[0]);
      const n = r.lines.length;
      return [r.exit === 0 && n <= 20 && days.length >= 10 && days[0] === '2026-05-30' && [...days].sort().reverse().join() === days.join()
        && r.lines[n - 2].startsWith('Already done? searched: ') && r.lines[n - 2].includes('; found: ') && r.lines[n - 2].includes('M30/review.md:1')
        && r.lines[n - 1].startsWith('Looked: ') && /\d+ files/.test(r.lines[n - 1]) && /\d+ commits/.test(r.lines[n - 1]) && /more not shown/.test(r.lines[n - 1]), r.all];
    });
    await dc('nothing found says so and says where it looked; a missing public register is "not read"', async () => {
      const r = await run('xylophone');
      const n = r.lines.length;
      return [r.exit === 0 && r.lines[0].startsWith('nothing found') && r.lines[n - 2].endsWith('found: nothing') && r.lines[n - 1].startsWith('Looked: ')
        && /not read: code\/main\/work\/map\/register\.json \(missing\)/.test(r.lines[n - 1]) && !/\bdone\b/i.test(r.lines[0]), r.all];
    });
    await dc('the index is rebuilt for a file whose size or time changed, and forgets a removed one', async () => {
      await run('gecko list');
      writeFileSync(brief, '# J1 (2026-02-03)\nbuild the toucan list\n');
      utimesSync(brief, new Date(), new Date(Date.now() + 5000));
      const a = await run('toucan list');
      const b = await run('gecko list');
      return [hits(a).some(l => l.includes('brief.md:2')) && !hits(b).some(l => l.includes('brief.md')), a.all + b.all];
    });
    await dc('--json gives the hits, the places and what was not read', async () => {
      const r = await cli(['done', 'walrus page', '--json'], env);
      const d = r.json && r.json.data;
      return [r.exit === 0 && d.hits[0].place.endsWith('01-owner-words.md:7') && d.hits[0].date === '2026-06-01 09:15' && Array.isArray(d.notRead) && d.counts.commits >= 3, r.all];
    });
    // ---- review 1: more places, the owner's words, dates, redaction, and a check for each rule
    const clean = async () => { const r = await run('nothingatall'); return r; };
    const lastOf = r => r.lines[r.lines.length - 1] || '';
    const hex = 'a1b2c3d4e5f60718'.repeat(4);
    put('departments/websites/jobs/K1/brief.md', `- 2026-02-05 the iguana signature ${'filler '.repeat(14)}iguana value ${hex} end ${'tail '.repeat(20)}\n`);
    await dc('R1 a 64-digit hex value on a long line is redacted whole: no part of it is printed', async () => {
      const a = await run('iguana');
      const b = await cli(['done', 'iguana', '--json'], env);
      const leaked = [a.stdout, b.stdout].some(text => Array.from({ length: hex.length - 11 }, (_, i) => hex.slice(i, i + 12)).some(part => text.includes(part)));
      return [a.exit === 0 && hits(a).some(l => l.includes('iguana signature')) && !leaked, a.all];
    });

    const repo = (rel, message, date) => { const d = join(ws, rel); mkdirSync(d, { recursive: true }); git(d, ['init', '-q', '-b', 'main']); commit(d, 'f.txt', message, date); return d; };
    repo('clients/Deep Client/web', 'the axolotl page of the inner repository', '2026-03-02T10:00:00Z');
    repo('sites/made-up-site', 'the axolotl page of the site repository', '2026-03-03T10:00:00Z');
    repo('head-of-operations/reference/borrowed', 'the axolotl page nobody reads', '2026-03-04T10:00:00Z');
    put('code/main/work/STATE.md', '# State (2026-06-02)\nthe axolotl page stands here\n');
    put('sites/made-up-wt/tree/.git', 'gitdir: nowhere\n');
    symlinkSync(join(ws, 'sites', 'made-up-site'), join(ws, 'sites', 'linked-site'), 'junction');
    await dc('R2 a repository one folder down in a client, a site repository and work/STATE.md are read', async () => {
      const r = await run('axolotl page');
      const h = hits(r).join('\n');
      return [r.exit === 0 && h.includes('clients/Deep Client/web ') && h.includes('sites/made-up-site ') && h.includes('code/main/work/STATE.md:2'), r.all];
    });
    await dc('R2 every other repository is named as not read; a worktree and a link are not', async () => {
      const r = await run('axolotl page');
      const last = lastOf(r);
      return [last.includes('repositories found (looked 3 folders deep), not read: head-of-operations/reference/borrowed') && !r.stdout.includes('nobody reads') && !last.includes('made-up-wt') && !r.stdout.includes('linked-site'), r.all];
    });

    put('head-of-operations/.claude/position-archive/POSITION-2026-09.md', '- 2026-09-01 10:00 OWNER: "the ocelot list stays", said to HEAD\n- 2026-09-02 10:00 HEAD: the ocelot list, the OWNER has not seen it\n- 2026-09-03 10:00 ASK OWNER: take "the ocelot list" out?\n- 2026-09-04 10:00 OWNER-CHECKS.md read: "the ocelot list" is in it\n- 2026-09-05 10:00 OWNER told of the mend; it waits for the next train and for the word of the team that asked for it: "the ocelot list"\n');
    put('departments/websites/jobs/K2/brief.md', '- 2026-11-01 the ocelot list in a brief\n');
    await dc("R3 a position line that holds OWNER and his quote counts as his words", async () => {
      const r = await run('ocelot list');
      const h = hits(r);
      return [h[0].startsWith('OWNER 2026-09-01 10:00') && h.filter(l => l.startsWith('OWNER ')).length === 1, r.all];
    });
    writeFileSync(join(ws, 'head-of-operations/01-owner-words.md'), readFileSync(join(ws, 'head-of-operations/01-owner-words.md'), 'utf8')
      + '\n## 2026-07-07 10:00 (owner)\n"keep the manatee form short"\n\nTaken as: the manatee form loses two fields,\nand the manatee form keeps the phone.\n\nDone: manatee form cut\n\nHead 10:30: manatee form sent\n');
    await dc('R3 "Taken as:", "Done:" and "Head hh:mm" paragraphs are notes, below his quote; the last line says when the words file ends', async () => {
      const r = await run('manatee form');
      const h = hits(r);
      return [h[0].startsWith('OWNER 2026-07-07 10:00') && h[0].includes('keep the manatee') && h.filter(l => l.startsWith('OWNER ')).length === 1 && h.filter(l => l.startsWith('NOTE ')).length === 2
        && lastOf(r).includes("owner's words file ends 2026-07-07"), r.all];
    });

    await dc('R4 a register date is the one written in "at" or "what", else "no date", sorted last; never the day the register was made', async () => {
      const part = { id: 'newt', name: 'Newt feed', lastChange: { date: '2026-05-05' }, work: [{ what: 'newt alpha without a day', status: 'open', at: 'branch check/n' }, { what: 'newt beta of 3 Nov', status: 'done' }, { what: 'newt gamma', status: 'done', at: 'LOG.md 2026-10-02' }] };
      writeFileSync(join(ws, regRel), JSON.stringify({ made: '2026-08-01', parts: [...reg.parts, part] }, null, 1));
      const r = await run('newt', '--also', 'work');
      const h = hits(r).filter(l => l.includes('register.json') && l.toLowerCase().includes('newt'));
      return [h.length === 4 && h[0].startsWith('2026-11-03') && h[0].includes('beta') && h[1].startsWith('2026-10-02') && h[1].includes('gamma') && h[3].startsWith('no date') && h[3].includes('alpha') && !r.stdout.includes('2026-08-01'), r.all];
    });

    const clientSide = (branch, message) => { git(client, ['checkout', '-q', '-b', branch]); commit(client, branch.replace(/\W/g, '-') + '.txt', message, '2026-03-05T10:00:00Z'); git(client, ['checkout', '-q', 'master']); };
    clientSide('side/puffin', 'puffin banner on a client side branch');
    writeFileSync(join(client, 'pelican-report.txt'), 'changed\n');
    git(client, ['stash', 'push', '-q', '-m', 'stingray draft']);
    await dc('R5 unmerged work of a client repository is marked, and a stash is marked "stash"', async () => {
      const a = await run('puffin banner');
      const b = await run('stingray draft');
      return [hits(a).some(l => l.includes('clients/Made Up Client') && l.includes('[not on master: side/puffin]')) && hits(b).some(l => l.includes('[stash]') && !l.includes('not on master')), a.all + b.all];
    });

    for (const [branch, day] of [['copy/one', '2026-04-10'], ['copy/two', '2026-04-11'], ['copy/three', '2026-04-12']]) {
      git(code, ['checkout', '-q', '-b', branch, 'master']);
      commit(code, branch.replace(/\W/g, '-') + '.txt', 'the wombat menu fix', day + 'T10:00:00Z');
      git(code, ['checkout', '-q', 'master']);
    }
    await dc('R6 one commit under several shas with the same subject is one line with its branches', async () => {
      const r = await run('wombat menu');
      const lines = hits(r).filter(l => l.includes('code/main ') && !l.includes('unmerged branch'));
      return [lines.length === 1 && ['copy/one', 'copy/two', 'copy/three'].every(b => lines[0].includes(b)), r.all];
    });

    const undated = put('departments/websites/jobs/K3/brief.md', 'the dingo note has no date\n');
    utimesSync(undated, new Date('2026-10-10T12:00:00Z'), new Date('2026-10-10T12:00:00Z'));
    put('departments/websites/jobs/K4/brief.md', '- 2026-10-10 the dingo note with a date\n');
    await dc('R7 a line without a date shows "file date <day>" and sorts after the dated lines of that day', async () => {
      const r = await run('dingo note');
      const h = hits(r);
      return [h[0].startsWith('2026-10-10  ') && h[1].startsWith('file date 2026-10-10  '), r.all];
    });

    put('departments/websites/jobs/K5/brief.md', Array.from({ length: 6 }, (_, i) => `- 2026-06-1${i} the bison row\n`).join(''));
    await dc('R8 one file gives at most two lines', async () => {
      const r = await run('bison row');
      return [hits(r).length === 2 && /4 more not shown/.test(lastOf(r)), r.all];
    });
    commit(code, 'c.txt', 'the marmot step in a commit', '2026-01-06T10:00:00Z');
    await dc('R8 the kinds of place take turns: an old commit is not crowded out by many newer files', async () => {
      const r = await run('marmot step');
      return [hits(r).some(l => l.includes('the marmot step in a commit')), r.all];
    });
    put('departments/websites/jobs/K6/inner/notes.md', '- 2026-02-06 the civet in a folder of a job\n');
    await dc('R8 a folder inside a job folder is read', async () => {
      const r = await run('civet');
      return [hits(r).some(l => l.includes('jobs/K6/inner/notes.md:1')), r.all];
    });
    put('departments/websites/jobs/K7/big.md', 'x'.repeat((4 << 20) + 10));
    await dc('R8 a job file over 4 MB is named as not read', async () => {
      const r = await clean();
      return [lastOf(r).includes('departments/websites/jobs/K7/big.md (over 4 MB)'), r.all];
    });
    const bare = join(ws, 'sites', 'no-master');
    mkdirSync(bare, { recursive: true });
    git(bare, ['init', '-q', '-b', 'trunk']);
    commit(bare, 'f.txt', 'something', '2026-03-06T10:00:00Z');
    await dc('R8 a repository without a master or main branch is said so', async () => {
      const r = await clean();
      return [lastOf(r).includes('sites/no-master branches not merged (no master or main branch)'), r.all];
    });
    const shut = ['.git', 'node_modules', 'film', '.tools', '.secrets', 'creds and accounts login', 'site-checks', '.datapool', '.pewp', 'records', 'refs-backup', 'builders', 'scratch-9', 'e2e/out'];
    shut.forEach((name, i) => put(`departments/websites/jobs/K8/${name === 'e2e/out' ? 'e2e/out' : name}/k.md`, `hoopoe SHUT${i}X\n`));
    // a folder of each name directly under the job folders' own level too
    shut.filter(n => n !== 'e2e/out').forEach((name, i) => put(`departments/websites/jobs/${name}/k.md`, `hoopoe SHUT${i}X\n`));
    put('departments/websites/jobs/e2e/out/k.md', `hoopoe SHUT${shut.length - 1}X\n`);
    put('departments/websites/jobs/K8/open.md', 'hoopoe the open one\n');
    const shutRun = await run('hoopoe');
    const shutHeld = readFileSync(index, 'utf8');
    for (const [i, name] of shut.entries()) {
      await dc(`R8 never opened: ${name}`, async () => [shutRun.exit === 0 && shutHeld.includes('hoopoe the open one') && !shutRun.stdout.includes(`SHUT${i}X`) && !shutHeld.includes(`SHUT${i}X`), shutRun.all]);
    }

    // ---- review 1, point 9: how old each find is, and a mark when a newer one of the same thing is among the finds
    const at = { now: () => Math.floor(new Date(2026, 11, 22, 12, 0).getTime() / 1000) };
    const aged = async words => { const r = await cli(['done', words], env, at); return { ...r, lines: r.stdout.split('\n').filter(Boolean) }; };
    const lineAt = (r, place) => hits(r).find(l => l.includes(place + ' ')) || '';
    put('departments/websites/jobs/V1/brief.md', '- 2026-12-13 the narrow tern plan\n');
    put('departments/websites/jobs/V1/brief-2.md', '- 2026-12-22 the narrow tern plan again\n');
    put('departments/websites/jobs/V1/notes.md', '- 2026-12-20 the narrow tern notes\n');
    await dc('R9 each find shows its age; an old brief carries the later version of it, which carries no mark', async () => {
      const r = await aged('narrow tern');
      const old = lineAt(r, 'V1/brief.md:1'), neu = lineAt(r, 'V1/brief-2.md:1'), notes = lineAt(r, 'V1/notes.md:1');
      return [old.includes('(9 days)') && old.endsWith('newer: departments/websites/jobs/V1/brief-2.md:1') && neu.includes('(today)') && !neu.includes('newer:') && !notes.includes('newer:'), r.all];
    });
    put('departments/websites/jobs/V2/egret-map.md', '- 2026-12-01 the grey egret check\n');
    put('departments/websites/jobs/V3/egret-map.md', '- 2026-12-21 the grey egret check\n');
    await dc('R9 the same file name in another job folder marks the older one', async () => {
      const r = await aged('grey egret');
      return [lineAt(r, 'V2/egret-map.md:1').endsWith('newer: departments/websites/jobs/V3/egret-map.md:1') && lineAt(r, 'V3/egret-map.md:1').includes('(1 day)') && !lineAt(r, 'V3/egret-map.md:1').includes('newer:'), r.all];
    });
    put('departments/websites/jobs/V2/review.md', '- 2026-12-01 the brown plover check\n');
    put('departments/websites/jobs/V3/review.md', '- 2026-12-21 the brown plover check\n');
    await dc('R9 a name every job folder has (review.md) marks nothing', async () => {
      const r = await aged('brown plover');
      return [lineAt(r, 'V2/review.md:1') !== '' && lineAt(r, 'V3/review.md:1') !== '' && !r.all.includes('newer: '), r.all];
    });
    commit(code, 'd.txt', 'the swift header fix', '2026-12-02T10:00:00Z');
    commit(client, 'swift.txt', 'the swift header fix', '2026-12-04T10:00:00Z');
    await dc('R9 a later commit with the same subject marks the older one', async () => {
      const r = await aged('swift header');
      const old = hits(r).find(l => l.includes('code/main ')) || '', neu = hits(r).find(l => l.includes('clients/Made Up Client ')) || '';
      return [/newer: clients\/Made Up Client [0-9a-f]{8}$/.test(old) && neu !== '' && !neu.includes('newer:'), r.all];
    });
    await dc("R9 a later line of the owner marks his older one", async () => {
      const r = await aged('walrus page');
      const owner = hits(r).filter(l => l.startsWith('OWNER '));
      return [owner.length === 2 && !owner[0].includes('newer:') && owner[1].endsWith('newer: head-of-operations/01-owner-words.md:7'), r.all];
    });

    await dc('a repository git does not answer for in time is named with that reason', async () => {
      const r = await cli(['done', 'gecko'], { ...env, OMNIKOM_DONE_GIT_MS: '1' });
      return [r.exit === 0 && r.stdout.includes('code/main (unreadable: git gave no answer in 0.001 s)'), r.all];
    });
    await dc('a missing place and an unreadable place are each named', async () => {
      rmSync(join(ws, 'head-of-operations/.claude/position-archive'), { recursive: true });
      rmSync(join(ws, 'head-of-operations/01-owner-words.md'));
      mkdirSync(join(ws, 'head-of-operations/01-owner-words.md'));
      writeFileSync(join(ws, regRel), '{ not json');
      mkdirSync(join(ws, 'clients', 'Broken', '.git'), { recursive: true });
      const r = await run('gecko');
      const last = r.lines.at(-1) || '';
      return [r.exit === 0 && last.includes('head-of-operations/.claude/position-archive (missing)') && /01-owner-words\.md \(unreadable/.test(last) && /REGISTER\/register\.json \(unreadable/.test(last) && /clients\/Broken \(unreadable/.test(last), r.all];
    });
    await dc('no words is a usage error; a workspace without a code repository is BLOCKED', async () => {
      const a = await cli(['done'], env);
      const b = await cli(['done', 'gecko'], { ...env, OMNIKOM_WORKSPACE: join(root, 'not-there') });
      return [a.exit === 2 && a.json.error.includes('words') && b.exit === 3 && b.json.code === 'BLOCKED', a.all + b.all];
    });
  } finally { rmSync(root, { recursive: true, force: true }); }
}
