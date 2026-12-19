import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

export const PROVEN_JSON = 'proven/PROVEN.json';
export const PROVEN_MD = 'proven/PROVEN.md';
export const PENDING_DIR = 'proven/pending';
const ID = /^[a-z0-9][a-z0-9._-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
export const realDate = s => DATE.test(String(s)) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
export const sha256 = text => createHash('sha256').update(String(text).replace(/\r\n/g, '\n')).digest('hex');

// ---------------------------------------------------------------------------------------------- the scanner
// the source with every comment, string, template and regex literal blanked (same length, newlines kept), so braces and names inside them
// are never seen. Throws on an unterminated one (fail closed).
const REGEX_AFTER = /[(,=:[!&|?{};+\-*%<>~^]$/;
const REGEX_WORD = /(^|[^\w$.])(return|typeof|case|in|of|delete|void|throw|new|else|do|yield|await)$/;
export function blank(src) {
  const s = String(src), out = s.split('');
  const wipe = (a, b) => { for (let i = a; i < b; i++) if (s[i] !== '\n') out[i] = ' '; };
  let last = '';   // the last significant character before the cursor, with the word it ends
  const prevText = () => last;
  // scan code from i; stop at the unmatched '}' when inTemplate (a \${ } hole); returns the index after it
  function code(i, inHole) {
    let depth = 0;
    while (i < s.length) {
      const c = s[i], d = s[i + 1];
      if (c === '/' && d === '/') { let j = s.indexOf('\n', i); if (j < 0) j = s.length; wipe(i, j); i = j; continue; }
      if (c === '/' && d === '*') { const j = s.indexOf('*/', i + 2); if (j < 0) throw new Error('unterminated comment'); wipe(i, j + 2); i = j + 2; continue; }
      if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < s.length && s[j] !== c) { if (s[j] === '\\') j++; if (s[j] === '\n' && c) { /* a raw newline ends nothing: keep scanning, the quote may continue by backslash-newline only */ if (s[j - 1] !== '\\') throw new Error('unterminated string'); } j++; }
        if (j >= s.length) throw new Error('unterminated string');
        wipe(i + 1, j); i = j + 1; last = 'a'; continue;
      }
      if (c === '`') { i = template(i); last = 'a'; continue; }
      if (c === '/') {
        const before = s.slice(0, i).replace(/\s+$/, '');
        const tail = before.slice(-12);
        const isRegex = before === '' || REGEX_AFTER.test(before) || REGEX_WORD.test(tail);
        if (isRegex) {
          let j = i + 1, cls = false;
          while (j < s.length) {
            if (s[j] === '\\') { j += 2; continue; }
            if (s[j] === '\n') throw new Error('unterminated regex');
            if (s[j] === '[') cls = true; else if (s[j] === ']') cls = false; else if (s[j] === '/' && !cls) break;
            j++;
          }
          if (j >= s.length) throw new Error('unterminated regex');
          wipe(i + 1, j); i = j + 1; last = 'a'; continue;
        }
      }
      if (inHole) { if (c === '{') depth++; else if (c === '}') { if (depth === 0) return i + 1; depth--; } }
      i++;
    }
    if (inHole) throw new Error('unterminated template hole');
    return i;
  }
  function template(i) {
    let j = i + 1;
    for (;;) {
      if (j >= s.length) throw new Error('unterminated template');
      const c = s[j];
      if (c === '\\') { j += 2; continue; }
      if (c === '`') { wipe(i + 1, j); return j + 1; }
      if (c === '$' && s[j + 1] === '{') { const end = code(j + 2, true); wipe(j, end); j = end; continue; }
      j++;
    }
  }
  void prevText;
  code(0, false);
  return out.join('');
}

const esc = n => n.replace(/[$]/g, '\\$');
// the declarations of NAME in the blanked source: function NAME(, export function NAME(, async function NAME(, const NAME = (arrow or value)
function declarations(masked, name) {
  const n = esc(name), res = [];
  const fn = new RegExp('(?:^|[^\\w$.])((?:export\\s+(?:default\\s+)?)?(?:async\\s+)?function\\s*\\*?\\s+' + n + '\\s*\\()', 'g');
  const cn = new RegExp('(?:^|[^\\w$.])((?:export\\s+)?(?:const|let|var)\\s+' + n + '\\s*=)', 'g');
  for (const [re, kind] of [[fn, 'function'], [cn, 'const']]) {
    let m;
    while ((m = re.exec(masked))) { const start = m.index + m[0].length - m[1].length; res.push({ start, kind }); }
  }
  return res.sort((a, b) => a.start - b.start);
}

// the end (exclusive) of the declaration that starts at start
function declEnd(masked, start, kind) {
  let i = start, depth = 0, seenBody = false;
  if (kind === 'function') {
    // the parameters, then the body: the first '{' outside the parentheses
    let paren = 0;
    for (; i < masked.length; i++) { const c = masked[i]; if (c === '(') paren++; else if (c === ')') paren--; else if (c === '{' && paren === 0) break; }
    if (i >= masked.length) throw new Error('no body found');
    for (; i < masked.length; i++) { const c = masked[i]; if (c === '{') { depth++; seenBody = true; } else if (c === '}') { depth--; if (seenBody && depth === 0) return i + 1; } }
    throw new Error('unbalanced braces');
  }
  // const NAME = ...: to the ';' outside every bracket (or the end of the line when the value is closed and the next line starts a new statement)
  for (; i < masked.length; i++) {
    const c = masked[i];
    if ('({['.includes(c)) depth++; else if (')}]'.includes(c)) depth--;
    else if (c === ';' && depth === 0) return i + 1;
    else if (c === '\n' && depth === 0 && /[)}\]\w$'"`]\s*$/.test(masked.slice(start, i)) && /^\s*(?:\n|(?:export|const|let|var|function|async|class|import|return|if|for|while)\b)/.test(masked.slice(i, i + 40) + '\n') && i > start + 8 && !/=>\s*$/.test(masked.slice(start, i)) && !/=\s*$/.test(masked.slice(start, i))) return i;
  }
  throw new Error('no end found');
}

// the text of the function NAME in src: throws when it is not there, there twice, or the source cannot be scanned (fail closed)
export function functionBody(src, name) {
  let masked;
  try { masked = blank(src); } catch (e) { throw new Error('cannot scan the source: ' + e.message); }
  const d = declarations(masked, name);
  if (d.length === 0) throw new Error('function ' + name + ' not found');
  if (d.length > 1) throw new Error('function ' + name + ' found ' + d.length + ' times');
  let end;
  try { end = declEnd(masked, d[0].start, d[0].kind); } catch (e) { throw new Error('function ' + name + ': ' + e.message); }
  return String(src).slice(d[0].start, end);
}

// ---------------------------------------------------------------------------------------------- rows
export const hashKey = (path, fn) => path + '#' + fn;

// the hashes of a row's functions and test, read through read(path) -> text | null. Throws with the reason when something is missing.
export function hashesOf(row, read) {
  const hashes = {};
  for (const f of row.files) {
    const text = read(f.path);
    if (text == null) throw new Error('file ' + f.path + ' not found');
    for (const fn of f.functions) hashes[hashKey(f.path, fn)] = sha256(functionBody(text, fn));
  }
  const t = read(row.test);
  if (t == null) throw new Error('proof test ' + row.test + ' not found');
  return { hashes, testHash: sha256(t) };
}

export function validateRows(doc) {
  const bad = [];
  if (!doc || doc.version !== 1 || !Array.isArray(doc.rows)) return ['PROVEN.json: want { "version": 1, "rows": [] }'];
  const seen = new Set();
  doc.rows.forEach((r, i) => {
    const at = 'row ' + i + (r && r.id ? ' (' + r.id + ')' : '');
    if (!r || typeof r !== 'object') { bad.push(at + ': not an object'); return; }
    if (!ID.test(String(r.id || ''))) bad.push(at + ': id must be lower-case letters, digits, . _ -');
    else if (seen.has(r.id)) bad.push(at + ': id is used twice'); else seen.add(r.id);
    if (typeof r.words !== 'string' || !r.words.trim()) bad.push(at + ': words (plain words) missing');
    if (!Array.isArray(r.files) || !r.files.length || !r.files.every(f => f && typeof f.path === 'string' && Array.isArray(f.functions) && f.functions.length && f.functions.every(x => typeof x === 'string'))) bad.push(at + ': files must be [{ path, functions: [name] }]');
    if (typeof r.test !== 'string' || !r.test) bad.push(at + ': test (the proof test file) missing');
    if (!realDate(r.provenDate)) bad.push(at + ': provenDate is not a real date');
    if (!r.hashes || typeof r.hashes !== 'object' || !/^[0-9a-f]{64}$/.test(String(r.testHash || ''))) bad.push(at + ': hashes and testHash missing');
    else if (Array.isArray(r.files) && !r.files.every(f => f && Array.isArray(f.functions) && f.functions.every(x => /^[0-9a-f]{64}$/.test(String(r.hashes[hashKey(f.path, x)] || ''))))) bad.push(at + ': a function has no hash');
    if (!(r.ownerCheck === '' || realDate(r.ownerCheck))) bad.push(at + ': ownerCheck must be "" or the date of the owner\'s check');
  });
  return bad;
}

// ---------------------------------------------------------------------------------------------- PROVEN.md
const oneLine = s => String(s).replace(/\s+/g, ' ').trim();
export function renderProvenMd(doc) {
  const head = [
    '# Proven',
    '',
    'What works and is locked. A line here is a function that was built, ran properly and was proven by its test. Its code and its test do not change without the owner\'s word (tools/proven-guard.mjs fails the commit).',
    'The owner ticks a line by telling HEAD "tick <id>"; HEAD writes the [x]. Do not edit this file otherwise: it is written by omnikom land.',
    '',
  ];
  if (!doc.rows.length) return head.concat(['No rows yet.', '']).join('\n');
  const lines = doc.rows.map(r => '- [' + (r.ownerCheck ? 'x' : ' ') + '] ' + r.id + ' | ' + oneLine(r.words) + ' | ' + r.files.map(f => f.path + ' ' + f.functions.join(', ')).join('; ') + ' | test ' + r.test + ' | proven ' + r.provenDate + (r.ownerCheck ? ' | checked ' + r.ownerCheck : ''));
  return head.concat(lines, ['']).join('\n');
}

// ids with a [x] in the markdown
export function tickedIds(md) {
  const ids = [];
  for (const l of String(md).split('\n')) { const m = /^- \[[xX]\] ([a-z0-9][a-z0-9._-]*)(?: |$)/.exec(l); if (m) ids.push(m[1]); }
  return ids;
}

// the rows with ownerCheck = date for every id the markdown ticks (a row already checked keeps its date; an unticked box never clears one)
export function syncTicks(doc, md, date) {
  if (!realDate(date)) throw new Error('the date of the check is not a real date');
  const ticked = new Set(tickedIds(md));
  return { ...doc, rows: doc.rows.map(r => (ticked.has(r.id) && !r.ownerCheck ? { ...r, ownerCheck: date } : r)) };
}

// ---------------------------------------------------------------------------------------------- PROVEN-CHANGE
// every "PROVEN-CHANGE: <id> <owner> <date>" line of the messages, with a real date: [{ id, owner, date }]
export function provenChanges(messages) {
  const out = [];
  for (const msg of messages) for (const l of String(msg).split('\n')) {
    const m = /^PROVEN-CHANGE:[ \t]+(\S+)[ \t]+(\S+)[ \t]+(\S+)[ \t]*$/.exec(l.replace(/\r$/, ''));
    if (m && ID.test(m[1]) && realDate(m[3])) out.push({ id: m[1], owner: m[2], date: m[3] });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------- the check
// read(path) -> the text at HEAD or null; baseDoc: PROVEN.json at the merge base (null = none); changes: provenChanges() of the range
// -> an array of FAIL lines (empty = ok)
export function checkRows({ doc, baseDoc, read, changes }) {
  const fails = [];
  const bad = validateRows(doc);
  if (bad.length) return bad.map(b => 'FAIL ' + b);
  const allowed = new Set(changes.map(c => c.id));
  const words = id => ' (a PROVEN-CHANGE: ' + id + ' <owner> <date> line in a commit message of the range, from the owner\'s word, allows it)';
  // a row with a PROVEN-CHANGE in the range is still checked: its hashes must be the code's, written by --relock in the same range (HEAD 19:28);
  // else master keeps the old hash after the land and every later branch fails
  const relockHint = id => ' (PROVEN-CHANGE ' + id + ' is in the range: run node tools/proven-guard.mjs --relock ' + id + ' and commit ' + PROVEN_JSON + ' in the same range)';
  const fix = id => (allowed.has(id) ? relockHint(id) : words(id));
  for (const r of doc.rows) {
    for (const f of r.files) {
      const text = read(f.path);
      if (text == null) { fails.push('FAIL ' + r.id + ': file ' + f.path + ' is gone' + fix(r.id)); continue; }
      for (const fn of f.functions) {
        let now;
        try { now = sha256(functionBody(text, fn)); } catch (e) { fails.push('FAIL ' + r.id + ': function ' + fn + ' in ' + f.path + ': ' + e.message + fix(r.id)); continue; }
        if (now !== r.hashes[hashKey(f.path, fn)]) fails.push('FAIL ' + r.id + ': function ' + fn + ' in ' + f.path + ' changed; it is proven' + fix(r.id));
      }
    }
    const t = read(r.test);
    if (t == null) fails.push('FAIL ' + r.id + ': proof test ' + r.test + ' is gone' + fix(r.id));
    else if (sha256(t) !== r.testHash) fails.push('FAIL ' + r.id + ': proof test ' + r.test + ' changed; it is proven' + fix(r.id));
  }
  if (baseDoc && Array.isArray(baseDoc.rows)) {
    const now = new Map(doc.rows.map(r => [r.id, r]));
    for (const b of baseDoc.rows) {
      const r = now.get(b.id);
      if (allowed.has(b.id)) {
        // a relock resets the owner's tick: the changed code is no longer what he proved (HEAD 19:28)
        const relocked = r && (JSON.stringify(r.hashes) !== JSON.stringify(b.hashes) || r.testHash !== b.testHash);
        if (relocked && b.ownerCheck && r.ownerCheck === b.ownerCheck) fails.push('FAIL ' + b.id + ': the row has new hashes and keeps the owner\'s check of ' + b.ownerCheck + '; a relock sets it back to unticked (node tools/proven-guard.mjs --relock ' + b.id + ')');
        continue;
      }
      if (!r) { fails.push('FAIL ' + b.id + ': the row was removed from ' + PROVEN_JSON + fix(b.id)); continue; }
      const strip = x => JSON.stringify({ ...x, ownerCheck: undefined });
      if (strip(r) !== strip(b)) fails.push('FAIL ' + b.id + ': the row was edited in ' + PROVEN_JSON + fix(b.id));
      else if (b.ownerCheck && r.ownerCheck !== b.ownerCheck) fails.push('FAIL ' + b.id + ': the owner\'s check was changed or cleared' + fix(b.id));
    }
  }
  return fails;
}

// ---------------------------------------------------------------------------------------------- git and files
function git(root, args, input) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', input, timeout: 60000, maxBuffer: 1 << 28, windowsHide: true });
  return { ok: !r.error && r.status === 0, out: r.stdout || '', err: String(r.stderr || (r.error && r.error.message) || '') };
}
export const fileReader = root => p => { const f = join(root, p); return existsSync(f) ? readFileSync(f, 'utf8') : null; };
const shaReader = (root, sha) => p => { const r = git(root, ['show', sha + ':' + p]); return r.ok ? r.out : null; };
export const parse = (text, what) => { try { return JSON.parse(text); } catch (e) { throw new Error(what + ' is not JSON: ' + e.message); } };

// the check of a repo at root against base (a ref; '' = none): -> { fails, lines }
export function runGuard(root, base) {
  const read = fileReader(root);
  const txt = read(PROVEN_JSON);
  if (txt == null) return { fails: [], lines: ['proven-guard: no ' + PROVEN_JSON + ' (nothing proven)'] };
  let doc;
  try { doc = parse(txt, PROVEN_JSON); } catch (e) { return { fails: ['FAIL ' + e.message], lines: [] }; }
  let baseDoc = null, messages = [];
  if (base) {
    const mb = git(root, ['merge-base', base, 'HEAD']);
    if (!mb.ok) return { fails: ['FAIL cannot find the merge base of ' + base + ' and HEAD: ' + mb.err.split('\n')[0]], lines: [] };
    const baseSha = mb.out.trim();
    const bt = git(root, ['show', baseSha + ':' + PROVEN_JSON]);
    if (bt.ok) { try { baseDoc = parse(bt.out, 'PROVEN.json at the base'); } catch (e) { return { fails: ['FAIL ' + e.message], lines: [] }; } }
    const lg = git(root, ['log', '--format=%B%x00', baseSha + '..HEAD']);
    if (!lg.ok) return { fails: ['FAIL cannot read the commit messages: ' + lg.err.split('\n')[0]], lines: [] };
    messages = lg.out.split('\0');
  }
  const changes = provenChanges(messages);
  const fails = checkRows({ doc, baseDoc, read, changes });
  const used = changes.filter(c => doc.rows.some(r => r.id === c.id) || (baseDoc && baseDoc.rows.some(r => r.id === c.id)));
  return { fails, lines: ['proven-guard: ' + doc.rows.length + ' proven row(s), ' + changes.length + ' PROVEN-CHANGE line(s) in the range' + (used.length ? ' (' + used.map(c => c.id).join(', ') + ')' : '')] };
}

// --relock <id> (HEAD 19:28): after a PROVEN-CHANGE the row takes the hashes of the code in the tree now, and its owner's check is cleared
// (the changed code is no longer what he proved; he ticks it again). Writes PROVEN.json and PROVEN.md; nothing is committed. Throws on no such row.
export function relock(root, id) {
  const read = fileReader(root);
  const txt = read(PROVEN_JSON);
  if (txt == null) throw new Error('no ' + PROVEN_JSON);
  const doc = parse(txt, PROVEN_JSON);
  const bad = validateRows(doc);
  if (bad.length) throw new Error(bad[0]);
  const row = doc.rows.find(r => r.id === id);
  if (!row) throw new Error('no proven row ' + id + ' in ' + PROVEN_JSON);
  const h = hashesOf(row, read);
  writeProven(root, { ...doc, rows: doc.rows.map(r => (r.id === id ? { ...r, hashes: h.hashes, testHash: h.testHash, ownerCheck: '' } : r)) });
  return { id, wasChecked: row.ownerCheck };
}

export function writeProven(root, doc) {
  mkdirSync(join(root, 'proven'), { recursive: true });
  writeFileSync(join(root, PROVEN_JSON), JSON.stringify(doc, null, 2) + '\n');
  writeFileSync(join(root, PROVEN_MD), renderProvenMd(doc));
}

// land: the pending rows (proven/pending/ID.json at sha) become rows of PROVEN.json with the hashes taken at sha, ownerCheck "", and PROVEN.md is
// rewritten; a [x] already in PROVEN.md is read into ownerCheck. Writes the working tree of root and removes the pending files; nothing is
// committed. -> { added: [ids], ticked: [ids] }. Throws, and writes nothing, when a pending file is wrong.
export function landPending(root, sha, date) {
  if (!realDate(date)) throw new Error('the date is not a real date');
  const read = shaReader(root, sha);
  const ls = git(root, ['ls-tree', '--name-only', sha, PENDING_DIR + '/']);
  const names = ls.ok ? ls.out.split('\n').filter(n => /\.json$/.test(n)) : [];
  const cur = read(PROVEN_JSON);
  let doc = cur == null ? { version: 1, rows: [] } : parse(cur, PROVEN_JSON);
  const bad = validateRows(doc);
  if (bad.length) throw new Error(bad[0]);
  const added = [];
  for (const n of names) {
    const p = parse(read(n) || '', n);
    const id = String(p.id || '');
    const row = { id, words: p.words, files: p.files, test: p.test, provenDate: date, commit: sha, hashes: {}, testHash: '', ownerCheck: '' };
    if (!ID.test(id)) throw new Error(n + ': id must be lower-case letters, digits, . _ -');
    if (n !== PENDING_DIR + '/' + id + '.json') throw new Error(n + ': the file name must be the id (' + id + '.json)');
    if (doc.rows.some(r => r.id === id)) throw new Error(n + ': id ' + id + ' is already a proven row');
    if (typeof p.words !== 'string' || !p.words.trim() || !Array.isArray(p.files) || !p.files.length || typeof p.test !== 'string') throw new Error(n + ': want { id, words, files: [{ path, functions }], test }');
    let h;
    try { h = hashesOf(row, read); } catch (e) { throw new Error(n + ': ' + e.message); }
    row.hashes = h.hashes; row.testHash = h.testHash;
    doc = { ...doc, rows: doc.rows.concat([row]) };
    added.push(id);
  }
  const mdNow = fileReader(root)(PROVEN_MD) || '';
  const before = doc.rows.filter(r => r.ownerCheck).map(r => r.id);
  doc = syncTicks(doc, mdNow, date);
  const ticked = doc.rows.filter(r => r.ownerCheck && !before.includes(r.id)).map(r => r.id);
  if (!added.length && !ticked.length) return { added, ticked };
  writeProven(root, doc);
  for (const n of names) git(root, ['rm', '-q', '-f', '--ignore-unmatch', n]);   // the pending file leaves the tree and the index
  git(root, ['add', PROVEN_JSON, PROVEN_MD]);
  return { added, ticked };
}
