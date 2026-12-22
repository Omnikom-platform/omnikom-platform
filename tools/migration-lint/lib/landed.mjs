// lib/landed.mjs (KIT2-MIG1, HEAD 2026-12-22 10:24: "no landed migration file can change content without CI going red before the land").
// tools/migration-lint/landed.tsv holds one row per migration: <name> TAB <sha256 of the bytes git stores>. A file whose bytes differ from its
// row is red, so is a row with no file; and a row the merge base's record holds stays as it is (the record only gains rows). A migration whose
// row is not in the merge base yet has not landed: its row may still change with it. No readable merge base is red, never a pass.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { makeGit } from '../../omnikom-cli/lib/git.mjs';
import { changedSinceBase } from '../../omnikom-cli/lib/ci-base.mjs';

export const RECORD = 'tools/migration-lint/landed.tsv';
const RULE = 'A landed migration is never edited, deleted or renamed: restore its bytes and put the change in a new migration.';

// the bytes git stores (.gitattributes: * text=auto eol=lf turns CRLF into LF), so a Windows checkout and a Linux checkout give one hash; latin1 keeps every byte
export const landedSha = bytes => createHash('sha256').update(bytes.toString('latin1').replace(/\r\n/g, '\n'), 'latin1').digest('hex');

// '#' lines and blank lines skipped -> { rows: Map name -> sha, bad: [problem] }
export function parseRecord(text) {
  const rows = new Map(), bad = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const m = /^([^\t]+\.sql)\t([0-9a-f]{64})$/.exec(line);
    if (!m) bad.push(`${RECORD}: not a "name<TAB>sha256" row: ${line}`);
    else if (rows.has(m[1])) bad.push(`${m[1]}: two rows in ${RECORD}`);
    else rows.set(m[1], m[2]);
  }
  return { rows, bad };
}

// files: Map name -> sha of the folder now; record and base: the text of the record now and at the merge base (null = the file is not there). Pure.
export function compareRecord({ files, record, base }) {
  const now = parseRecord(record ?? ''), old = parseRecord(base ?? '');
  const problems = record === null ? [`there is no record: ${RECORD} is missing`] : [...now.bad];
  for (const [name, sha] of files) {
    const row = now.rows.get(name);
    if (row === undefined) problems.push(`${name}: no row in ${RECORD}; for a new migration add this line:\n${name}\t${sha}`);
    else if (row !== sha) problems.push(`${name}: changed: recorded ${row}, file ${sha}. ${RULE}`);
  }
  for (const name of now.rows.keys()) if (!files.has(name)) problems.push(`${name}: a row but no file (deleted or renamed). ${RULE}`);
  for (const [name, sha] of old.rows) {
    const row = now.rows.get(name);
    if (row !== sha) problems.push(`${name}: the record only gains rows: the merge base holds ${sha}, this tree ${row ?? 'no row'}. ${RULE}`);
  }
  return problems;
}

// -> { files: n, problems: [...], notes: [...] }. The merge base is lib/ci-base.mjs's: OMNIKOM_CI_BASE, else origin/master, else backup-gh/master.
export function checkLanded({ repo, dir, env = process.env }) {
  const files = new Map(readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => [f, landedSha(readFileSync(join(dir, f)))]));
  const record = existsSync(join(repo, RECORD)) ? readFileSync(join(repo, RECORD), 'utf8') : null;
  const notes = [], unread = [];
  let base = null;
  const c = changedSinceBase({ repo, env });
  if (!c.ok) unread.push(`no readable merge base, so the rows cannot be compared: ${c.reason}`);
  else {
    const git = makeGit(repo), there = git.run(['ls-tree', '--name-only', c.base, '--', RECORD]);
    const shown = there.ok && there.out ? git.run(['show', `${c.base}:${RECORD}`]) : null;
    if (!there.ok || (shown && !shown.ok)) unread.push(`no readable merge base: ${RECORD} cannot be read at ${c.base.slice(0, 8)}`);
    else if (shown) base = shown.out;
    else notes.push(`the merge base ${c.base.slice(0, 8)} has no record yet: the rows are compared with the files only`);
  }
  return { files: files.size, problems: [...unread, ...compareRecord({ files, record, base })], notes };
}
