// done: what was already done about a job, before anyone orders or starts it. `omnikom done "<words>" [--also "<other name>"]... [--json]`
// It reads the workspace (the one home value: OMNIKOM_WORKSPACE, else the folder above this checkout whose code/main is a checkout):
// the two engine registers, every branch and tag of code/main and of the client and site repositories (commit messages; for the latter the
// paths too), the unmerged branches, work/STATE.md, the job folders (.md), STATE and LOG, the position file and its archive, and the owner's words.
// Another repository found (3 folders deep) is named as not read. Every line is redacted whole before it is cut.
// A line, a commit or a register entry matches when it holds every word of the query, or every word of one --also name.
// Reads only. The one file written is an index of the text files, outside the workspace, rebuilt per file when its size or time changed.
// It never says a job is done: it shows what was found. A place it could not read is always named. It never prints and never exits.
// Synchronous file calls on purpose: on a busy laptop 5000 stats take 0.2 s this way and 1.5 to 4 s through the promise pool.
import { existsSync, readdirSync, statSync, lstatSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { Usage, Blocked } from '../lib/errors.mjs';
import { result } from '../lib/ctx.mjs';
import { redact, render } from '../lib/redact.mjs';
import { importRepo } from '../lib/repo.mjs';

const MAX_LINES = 20, MAX_HITS = MAX_LINES - 2, MAX_OWNER = 8, PER_FILE = 2, WIDTH = 170, GIT_MS = 60000, BIG = 4 << 20;
const HO = 'head-of-operations';
const OWNER = `${HO}/01-owner-words.md`;
const POSITION = `${HO}/.claude/POSITION.md`;
const ARCHIVE = `${HO}/.claude/position-archive`;
const STATE = 'code/main/work/STATE.md';
const HIVE = `${HO}/drafts/hive`;
const REGISTERS = [`${HIVE}/OMNIFRAME/jobs/UNIFY-MASTER/REGISTER/register.json`, 'code/main/work/map/register.json'];
// folders that are never opened, by name: keys, film, tools, client run data, generated copies
const NEVER = new Set(['.git', 'node_modules', 'film', '.tools', '.secrets', 'creds and accounts login', 'site-checks', '.datapool', '.pewp', 'records', 'refs-backup', 'builders']);
const skipDir = (name, parent) => NEVER.has(name.toLowerCase()) || name.toLowerCase().startsWith('scratch') || (name === 'out' && parent === 'e2e');

const oneLine = e => String((e && (e.code || e.message)) || e).split('\n')[0].slice(0, 80);
// a paragraph of the words file that starts like this is a note about an order, not his words
const NOTE = /^(Taken as|Taken with|Done:|Done at|Head (note|\d)|HEAD (note|\d)|Head:|\(Context)/;
// ---- which text files are read. -> [{ rel, kind }]; a junction or link is not a file and not a folder here, so it is never followed
function listFiles(ws, notRead) {
  const out = [];
  const list = (rel, required) => {
    try { return readdirSync(join(ws, rel), { withFileTypes: true }); } catch (e) {
      if (required || e.code !== 'ENOENT') notRead.push(`${rel} (${e.code === 'ENOENT' ? 'missing' : 'unreadable: ' + oneLine(e)})`);
      return [];
    }
  };
  const md = (rel, entries, kind) => { for (const e of entries) if (e.isFile() && e.name.endsWith('.md')) out.push({ rel: `${rel}/${e.name}`, kind }); };
  const folders = (entries, parent) => entries.filter(e => e.isDirectory() && !skipDir(e.name, parent)).map(e => e.name);
  // <base>/<department>/{STATE,LOG}.md and <base>/<department>/jobs/<job>[/<one folder>]/*.md
  const departments = base => {
    for (const dept of folders(list(base, true))) {
      const d = `${base}/${dept}`;
      const top = list(d);
      md(d, top.filter(e => /^(STATE|LOG)\b.*\.md$/.test(e.name)), 'job');
      if (!top.some(e => e.isDirectory() && e.name === 'jobs')) continue;
      const jobs = list(`${d}/jobs`);
      md(`${d}/jobs`, jobs, 'job');
      for (const job of folders(jobs)) {
        const j = `${d}/jobs/${job}`;
        const inside = list(j);
        md(j, inside, 'job');
        for (const sub of folders(inside, job)) md(`${j}/${sub}`, list(`${j}/${sub}`), 'job');
      }
    }
  };
  out.push({ rel: OWNER, kind: 'owner' }, { rel: POSITION, kind: 'position' }, { rel: STATE, kind: 'state' });
  md(ARCHIVE, list(ARCHIVE, true), 'position');
  departments(HIVE);
  departments('departments');
  return out;
}

// ---- the index: the text of every listed file, kept outside the workspace and re-read only when size or time changed
async function loadTexts(ws, files, indexFile, notRead) {
  let old = {};
  try { const raw = JSON.parse(readFileSync(indexFile, 'utf8')); if (raw.ws === ws) old = raw.files; } catch { /* no index yet, or a broken one: every file is read */ }
  const next = {};
  let changed = false;
  for (const [n, f] of files.entries()) {
    // hand the event loop back now and then: git's pipes drain while the files are read, and a blocked loop is not counted against its limit
    if (n % 100 === 99) await new Promise(go => setImmediate(go));
    try {
      const s = statSync(join(ws, f.rel));
      const had = old[f.rel];
      if (had && had.size === s.size && had.time === s.mtimeMs) next[f.rel] = had;
      else {
        if (f.kind === 'job' && s.size > BIG) { notRead.push(`${f.rel} (over 4 MB)`); continue; }
        next[f.rel] = { size: s.size, time: s.mtimeMs, text: readFileSync(join(ws, f.rel), 'utf8') };
        changed = true;
      }
    } catch (e) { notRead.push(`${f.rel} (${e.code === 'ENOENT' ? 'missing' : 'unreadable: ' + oneLine(e)})`); }
  }
  if (changed || Object.keys(old).length !== Object.keys(next).length) {
    try {
      mkdirSync(dirname(indexFile), { recursive: true });
      const tmp = `${indexFile}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify({ ws, files: next }));
      renameSync(tmp, indexFile);
    } catch { /* the index only saves time: without it the next run reads every file again */ }
  }
  return next;
}

// ---- matching
const matcher = names => {
  const sets = names.map(n => n.toLowerCase().split(/\s+/).filter(Boolean)).filter(s => s.length);
  return { sets, hit: text => { const low = String(text).toLowerCase(); return sets.some(words => words.every(w => low.includes(w))); } };
};
const cut = (text, m) => {
  const t = String(text).replace(/\s+/g, ' ').trim();
  if (t.length <= WIDTH) return t;
  const low = t.toLowerCase();
  const at = Math.max(0, Math.min(...m.sets.flat().map(w => low.indexOf(w)).filter(i => i >= 0), t.length) - 50);
  return (at ? '...' : '') + t.slice(at, at + WIDTH) + (at + WIDTH < t.length ? '...' : '');
};

// A line's date: a date near its start, else (a "- 14:05" line) its heading's day with that time, else its heading's date. A line with none
// of these has only the file's time, and is shown as "file date". His words: the words file, except its note paragraphs, and every line of the
// position file or its archive that holds OWNER and a quote.
// OWNER followed at once by his quote. A question to him (ASK OWNER) and a file name (OWNER-METHOD.md) are not his words.
const HIS = /(?<!\b(?:ASK|ASKED|TELL|TOLD) )\bOWNER\b(?!-)[^"\u201c]{0,60}["\u201c]/;
function textHits(rel, kind, entry, m) {
  if (!m.hit(entry.text)) return [];
  const out = [];
  let head = '', note = false;
  entry.text.split('\n').forEach((line, i) => {
    const heading = line.startsWith('#');
    if (heading || !line.trim()) note = false;
    else if (kind === 'owner' && NOTE.test(line)) note = true;
    const own = (heading ? /(20\d\d-\d\d-\d\d)(?:[ T](\d\d:\d\d))?/ : /^\W{0,6}(20\d\d-\d\d-\d\d)(?:[ T](\d\d:\d\d))?/).exec(line);
    const date = own ? own.slice(1).filter(Boolean).join(' ') : '';
    if (heading && date) head = date;
    if (!m.hit(line)) return;
    const clock = /^\s*-\s+(\d\d:\d\d)\b/.exec(line);
    const known = date || (clock && head ? `${head.slice(0, 10)} ${clock[1]}` : head);
    const as = note ? 'note' : kind === 'position' && HIS.test(line) ? 'owner' : kind;
    out.push({ kind: as, date: known || new Date(entry.time).toISOString().slice(0, 10), ...(known ? {} : { fileDate: true }), place: `${rel}:${i + 1}`, file: rel, order: i, raw: line });
  });
  return out;
}
const lastHeadingDay = text => [...String(text || '').matchAll(/^#.*?(20\d\d-\d\d-\d\d)/gm)].map(x => x[1]).sort().pop();

// the latest day written in a register item: 2026-12-13, 13 Dec, or 12-13 (the year is the register's)
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function dayIn(text, year) {
  const two = n => String(n).padStart(2, '0');
  const days = [];
  for (const x of text.matchAll(/(?<![\d-])(20\d\d-\d\d-\d\d)(?![\d-])/g)) days.push(x[1]);
  if (year) {
    for (const x of text.matchAll(/(?<![\d-])([12]?\d|3[01]) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/g)) days.push(`${year}-${two(MONTHS.indexOf(x[2].toLowerCase()) + 1)}-${two(x[1])}`);
    for (const x of text.matchAll(/(?<![\d-])(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?![\d-])/g)) days.push(`${year}-${x[1]}-${x[2]}`);
  }
  return days.sort().pop() || '';
}

// ---- the registers: a part by its name, other names, code and description; each item of its work list on its own
function registerHits(ws, rel, m, notRead) {
  let raw, reg;
  try { raw = readFileSync(join(ws, rel), 'utf8'); reg = JSON.parse(raw); if (!Array.isArray(reg.parts)) throw new Error('no list of parts'); } catch (e) {
    notRead.push(`${rel} (${e.code === 'ENOENT' ? 'missing' : 'unreadable: ' + oneLine(e)})`);
    return null;
  }
  const lineOf = (needle, from = 0) => { const at = raw.indexOf(needle, from); return at < 0 ? { at: from, n: 1 } : { at, n: raw.slice(0, at).split('\n').length }; };
  const made = (/20\d\d-\d\d-\d\d/.exec(String(reg.made || '')) || [''])[0];
  const out = [];
  for (const p of reg.parts) {
    const start = lineOf(`"id": ${JSON.stringify(p.id)}`);
    const date = (p.lastChange && p.lastChange.date) || '';
    const names = [p.id, p.name, ...(p.aka || []), p.what, ...(p.code || [])].join(' ');
    if (m.hit(names)) out.push({ kind: 'register', date, place: `${rel}:${start.n}`, file: rel, order: start.n, raw: `part ${p.name} [${p.state || 'state not given'}] ${(p.code || []).join(' ')}` });
    for (const w of p.work || []) {
      if (!m.hit(`${p.name} ${(p.aka || []).join(' ')} ${w.what} ${w.at || ''}`)) continue;
      const at = lineOf(`"what": ${JSON.stringify(w.what)}`, start.at);
      out.push({ kind: 'register', date: dayIn(`${w.at || ''} ${w.what}`, (made || date).slice(0, 4)), place: `${rel}:${at.n}`, file: rel, order: at.n, raw: `work [${w.status || '?'}] ${w.what} (${p.name}) ${w.at || ''}` });
    }
  }
  return { hits: out, parts: reg.parts.length };
}

// ---- which repositories: looked for three folders deep, never through a link; a worktree has a .git FILE and is skipped (its repository is read).
// Read: code/main, clients/<name>, clients/<name>/<folder>, sites/<name>. Any other is named as not read.
function findRepos(ws, notRead) {
  const read = [], others = [];
  const walk = (rel, depth) => {
    let entries;
    try { entries = readdirSync(join(ws, rel), { withFileTypes: true }); } catch (e) { notRead.push(`${rel || 'the workspace'} (unreadable: ${oneLine(e)})`); return; }
    for (const e of entries) {
      if (!e.isDirectory() || skipDir(e.name, rel.split('/').pop())) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      let repo = false;
      try { repo = lstatSync(join(ws, r, '.git')).isDirectory(); } catch { /* no .git here */ }
      if (repo && r !== 'code/main') {
        if (/^clients\/[^/]+(\/[^/]+)?$/.test(r)) read.push({ label: r, kind: 'client' });
        else if (/^sites\/[^/]+$/.test(r)) read.push({ label: r, kind: 'site' });
        else others.push(r);
      }
      if (depth < 3) walk(r, depth + 1);
    }
  };
  walk('', 1);
  if (!existsSync(join(ws, 'clients'))) notRead.push('clients (missing)');
  return { read, others };
}

// ---- git. A repository: commit messages (and, for a client's or a site's, the paths) of every branch and tag
const shortRef = r => String(r || '').replace(/^refs\/(heads|tags)\//, '').replace(/^refs\/remotes\/[^/]+\//, '');
// every git call has a time limit; the repository calls run side by side (a process start costs up to a second on a busy laptop)
function gitAsk(cwd, args, limit) {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR', 'GIT_NAMESPACE']) delete env[k];
  const start = performance.now();   // a busy file read can hold the timer back: the time that passed decides, not who was first
  return new Promise((resolve, reject) => execFile('git', ['--git-dir=.git', '-c', 'core.quotepath=false', ...args], { cwd, env, encoding: 'utf8', timeout: limit, maxBuffer: 1 << 28, windowsHide: true },
    (e, out, err) => {
      if ((e && e.killed) || performance.now() - start > limit) return reject(new Error(`git gave no answer in ${limit / 1000} s`));
      return e ? reject(new Error(String(err || e.message).split('\n')[0])) : resolve(out);
    }));
}
async function gitHits(dir, label, kind, m, paths, notRead, limit) {
  if (!existsSync(join(dir, '.git'))) { notRead.push(`${label} (missing: no git repository)`); return null; }
  try {
    const [log, refs] = await Promise.all([
      gitAsk(dir, ['log', '--all', '--source', '--date=format:%Y-%m-%d %H:%M', '--format=%x1e%H%x1f%P%x1f%S%x1f%cd%x1f%B%x1f', ...(paths ? ['--name-only'] : [])], limit),
      gitAsk(dir, ['for-each-ref', '--sort=-committerdate', '--format=%(refname)%1f%(objectname)%1f%(committerdate:format:%Y-%m-%d %H:%M)%1f%(subject)', 'refs/heads', 'refs/remotes'], limit),
    ]);
    const commits = log.split('\x1e').slice(1).map(r => { const [sha, parents, ref, date, body, files = ''] = r.split('\x1f'); return { sha, parents, ref, date, body, files: files.split('\n').filter(Boolean) }; });
    let merged = null;
    let unmerged = [];
    const all = refs.split('\n').filter(Boolean).map(l => { const [ref, sha, date, subject] = l.split('\x1f'); return { ref, name: shortRef(ref), sha, date, subject }; });
    const tips = all.filter(b => /^refs\/(heads|remotes\/[^/]+)\/(master|main)$/.test(b.ref)).map(b => b.sha);
    if (tips.length) {
      // what master holds: every commit reached from a master or main tip, walked over the parents the log gave
      const by = new Map(commits.map(c => [c.sha, c.parents]));
      merged = new Set();
      while (tips.length) { const sha = tips.pop(); if (merged.has(sha)) continue; merged.add(sha); tips.push(...String(by.get(sha) || '').split(' ').filter(Boolean)); }
      unmerged = all.filter(b => b.name !== 'HEAD' && !merged.has(b.sha)).filter((b, i, list) => list.findIndex(x => x.name === b.name) === i);
    } else notRead.push(`${label} branches not merged (no master or main branch)`);
    // the matching commits, those of one subject together
    const subjects = new Map();
    for (const c of commits) {
      const byPath = !m.hit(c.body);
      if (byPath && !(paths && m.hit(`${c.body}\n${c.files.join('\n')}`))) continue;
      const file = byPath ? c.files.find(f => m.sets.flat().some(w => f.toLowerCase().includes(w))) : '';
      const subject = c.body.split('\n')[0];
      if (!subjects.has(subject)) subjects.set(subject, []);
      subjects.get(subject).push({ ...c, file, off: Boolean(merged) && !merged.has(c.sha) });
    }
    const hits = [];
    const named = new Set();
    for (const [subject, same] of subjects) {
      same.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      const one = same.find(c => !c.off) || same[0];
      const off = same.filter(c => c.off);
      const branches = [...new Set(off.filter(c => c.ref !== 'refs/stash').map(c => shortRef(c.ref)))];
      if (same.length > 1) for (const b of branches) named.add(b);
      const list = branches.slice(0, 3).join(', ') + (branches.length > 3 ? ` +${branches.length - 3}` : '');
      const mark = (branches.length ? ` [${one.off ? 'not on master' : 'also on'}: ${list}]` : '') + (off.some(c => c.ref === 'refs/stash') ? ' [stash]' : '');
      const sha = one.sha.slice(0, 8);
      hits.push({ kind, subject, date: one.date, place: `${label} ${sha}${mark}`, file: `${label} ${sha}`, order: 0, raw: subject + (one.file ? ` (path ${one.file})` : '') });
    }
    for (const b of unmerged) if (!named.has(b.name) && m.hit(`${b.name} ${b.subject}`)) hits.push({ kind: 'branch', date: b.date, place: `${label} unmerged branch ${b.name}`, file: `${label} ${b.name}`, order: 0, raw: b.subject });
    return { hits, commits: commits.length, unmerged: unmerged.length };
  } catch (e) { notRead.push(`${label} (unreadable: ${oneLine(e)})`); return null; }
}

// ---- which hits are shown: the owner's first, then each kind of place takes a turn (newest first) so none is crowded out; shown newest first
// by day; on one day the lines with a date of their own before "file date"; "no date" is last of all
const newest = (a, b) => {
  const x = a.date.slice(0, 10), y = b.date.slice(0, 10);
  if (x !== y) return x < y ? 1 : -1;
  if (Boolean(a.fileDate) !== Boolean(b.fileDate)) return a.fileDate ? 1 : -1;
  return a.date < b.date ? 1 : a.date > b.date ? -1 : b.order - a.order;
};
function pick(all) {
  const owner = all.filter(h => h.kind === 'owner').sort(newest);
  const seen = new Map();
  const groups = new Map();
  for (const h of all.filter(x => x.kind !== 'owner').sort(newest)) {
    const n = (seen.get(h.file) || 0) + 1;
    seen.set(h.file, n);
    if (n > (h.kind === 'register' ? 4 : PER_FILE)) continue;
    if (!groups.has(h.kind)) groups.set(h.kind, []);
    groups.get(h.kind).push(h);
  }
  const rest = [...groups.values()].reduce((n, g) => n + g.length, 0);
  const first = owner.slice(0, Math.max(MAX_OWNER, MAX_HITS - rest));
  const chosen = [];
  const room = MAX_HITS - Math.min(first.length, MAX_HITS);
  for (let i = 0; chosen.length < Math.min(room, rest); i++) for (const g of groups.values()) if (g[i] && chosen.length < room) chosen.push(g[i]);
  return [...first.slice(0, MAX_HITS), ...chosen.sort(newest)];
}

// ---- how old a find is, and whether a newer one of the same thing is among the finds. Four cases and no guess beyond them: a later version of a
// brief in its folder (brief-2, brief-v2, a later date in the name), the same file name in another job folder, the same commit subject, the owner's later line
const later = (a, b) => {
  if (!a.date || !b.date) return false;
  const x = a.date.slice(0, 10), y = b.date.slice(0, 10);
  return x !== y ? x > y : a.date.length > 10 && b.date.length > 10 && a.date > b.date;
};
const BRIEF = /^brief(?:[-_ ]?v?(\d{1,2}))?(?:[-_ ](20\d\d-\d\d-\d\d))?\.md$/i;
const jobOf = rel => (/^(.*\/jobs\/[^/]+)\//.exec(rel) || [])[1];
const briefOf = h => {
  const at = h.file.lastIndexOf('/'), x = jobOf(h.file) && BRIEF.exec(h.file.slice(at + 1));
  return x ? { folder: h.file.slice(0, at), version: `${x[2] || ''} ${String(x[1] || 1).padStart(2, '0')}` } : null;
};
// every job folder has a brief, a review, a build: two of those are different things, not an old and a new one
const JOB_NAME = /^(brief|build|review|return|talk|notes?|plan|list|state|log|position|progress|hand-?over|readme|measurements)([-_ .].*)?\.md$/i;
const ownName = file => { const name = file.slice(file.lastIndexOf('/') + 1); return JOB_NAME.test(name) ? '' : name; };
function markNewer(all) {
  const newestOf = list => list.reduce((best, h) => (!best || later(h, best) ? h : best), null);
  const by = key => { const groups = new Map(); for (const h of all) { const k = key(h); if (!k) continue; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(h); } return groups; };
  const mark = (h, found) => { if (found && !h.newer) h.newer = found.subject === undefined ? found.place : found.file; };
  for (const list of by(h => briefOf(h) && briefOf(h).folder).values()) {
    const top = list.reduce((best, h) => (briefOf(h).version > briefOf(best).version ? h : best), list[0]);
    for (const h of list) if (briefOf(top).version > briefOf(h).version) mark(h, top);
  }
  for (const list of by(h => jobOf(h.file) && ownName(h.file)).values()) {
    for (const h of list) mark(h, newestOf(list.filter(o => jobOf(o.file) !== jobOf(h.file) && later(o, h))));
  }
  for (const list of by(h => h.subject).values()) for (const h of list) mark(h, newestOf(list.filter(o => later(o, h))));
  const owner = all.filter(h => h.kind === 'owner');
  for (const h of owner) mark(h, newestOf(owner.filter(o => later(o, h))));
}
const ageOf = (date, now) => {
  if (!date) return null;
  const t = new Date(now * 1000), [y, mo, d] = date.slice(0, 10).split('-').map(Number);
  const days = Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(y, mo - 1, d)) / 86400000);
  return days <= 0 ? 'today' : days === 1 ? '1 day' : `${days} days`;
};

export async function done(ctx) {
  const words = ctx.positionals.slice(1).join(' ').trim();
  if (!words) throw new Usage('done needs the words to look for: omnikom done "<words>" [--also "<other name>"]');
  const m = matcher([words, ...(ctx.flags.also || [])]);
  const { findWorkspace } = await importRepo('tools/departments/builder-lib.mjs');
  const ws = ctx.env.OMNIKOM_WORKSPACE || findWorkspace(ctx.repo);
  const code = ws && join(ws, 'code', 'main');
  if (!code || !existsSync(join(code, '.git'))) throw new Blocked('no workspace found (a folder whose code/main is a checkout)', 'set OMNIKOM_WORKSPACE to the workspace folder');
  const indexFile = ctx.env.OMNIKOM_DONE_INDEX || join(homedir(), '.omnikom', `done-index-${createHash('sha256').update(ws).digest('hex').slice(0, 12)}.json`);
  const notRead = [];
  const hits = [];

  // git is started first and works while the files are read
  const found = findRepos(ws, notRead);
  const repos = [{ label: 'code/main', kind: 'commit' }, ...found.read];
  const asked = repos.map(r => gitHits(join(ws, r.label), r.label, r.kind, m, r.kind !== 'commit', notRead, Number(ctx.env.OMNIKOM_DONE_GIT_MS) || GIT_MS));
  await new Promise(go => setImmediate(go));

  const files = listFiles(ws, notRead);
  const texts = await loadTexts(ws, files, indexFile, notRead);
  for (const f of files) if (texts[f.rel]) hits.push(...textHits(f.rel, f.kind, texts[f.rel], m));

  let parts = 0;
  for (const rel of REGISTERS) {
    const r = registerHits(ws, rel, m, notRead);
    if (r) { hits.push(...r.hits); parts += r.parts; }
  }
  let commits = 0, unmerged = 0, others = 0;
  for (const r of await Promise.all(asked)) {
    if (!r) continue;
    hits.push(...r.hits);
    commits += r.commits;
    unmerged += r.unmerged;
    others++;
  }

  // the whole line is redacted and only then cut: a cut through a key would leave a part no shape matches
  markNewer(hits);
  const shown = pick(hits).map(({ kind, date, fileDate, place, newer, raw }) => ({ kind, date, ...(fileDate ? { fileDate } : {}), age: ageOf(date, ctx.now()), place, ...(newer ? { newer } : {}), text: cut(redact(raw, ctx.env), m) }));
  const counts = { files: Object.keys(texts).length, commits, unmerged, parts, repos: others, hits: hits.length };
  return result(true, 'ok', { words, hits: shown, notShown: hits.length - shown.length, counts, notRead, otherRepos: found.others, wordsEnd: lastHeadingDay(texts[OWNER] && texts[OWNER].text) || null });
}

export function doneText(obj, env) {
  if (!obj.data) return render(obj, { env });   // a usage error or BLOCKED: the one JSON object, as every command prints it
  const { hits, notShown, counts: c, notRead, otherRepos, wordsEnd } = obj.data;
  const lines = hits.map(h => `${h.kind === 'owner' ? 'OWNER ' : h.kind === 'note' ? 'NOTE ' : ''}${h.fileDate ? 'file date ' : ''}${h.date || 'no date'}  ${h.place}${h.age ? ` (${h.age})` : ''}  ${h.text}${h.newer ? `  newer: ${h.newer}` : ''}`);
  if (!lines.length) lines.push('nothing found for these words in the places below');
  const top = hits.slice(0, 3).map(h => h.place).join(', ') || 'nothing';
  lines.push(`Already done? searched: register, git log (all branches and tags), unmerged branches, work/STATE.md, job folders and STATE/LOG, position and archive, owner's words, client and site commits${notRead.length ? ` (${notRead.length} not read)` : ''}; found: ${top}`);
  const bad = notRead.length ? notRead.slice(0, 8).join(', ') + (notRead.length > 8 ? `, and ${notRead.length - 8} more (--json)` : '') : 'nothing';
  lines.push(`Looked: ${c.files} files (.md only), ${c.commits} commits (${c.repos} repos: code/main, clients, sites), ${c.unmerged} unmerged branches, ${c.parts} register parts; owner's words file ends ${wordsEnd || 'unknown'}; never read: tables (.tsv) and job folders more than one deep; not read: ${bad}; ${otherRepos.length ? `repositories found (looked 3 folders deep), not read: ${otherRepos.join(', ')}; ` : ''}${notShown} more not shown`);
  return lines.map(l => redact(l, env)).join('\n') + '\n';
}
