// HELD-IMPORT: the plan of "omnikom import <home>". Reads ONLY the files the home's import record lists (every sha256 checked first),
// and turns the three ledgers (REQUESTS.md, register.tsv, dated measure folders) into the rows service.import_entry takes.
// Never a guess: a line that does not parse is SKIPPED with its reason. Pure: read(rel) and schemaText come from the caller.
import { createHash } from 'node:crypto';

export const RECORD = '.pewp/import-record.json';
const sha = b => createHash('sha256').update(b).digest('hex');
const ISO = /\b(\d{4})-(\d{2})-(\d{2})\b/;
const MON = { jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12' };
const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

// the evidence of a row: the path relative to the home + the record's sha256 of that file
function stamp(row, path, hash) {
  row.evidence = path + '@' + hash;
  return row;
}

function requests(text, path, hash, calls, skipped) {
  const lines = text.split(/\r?\n/);
  const years = new Set((text.match(/\b\d{4}-\d{2}-\d{2}\b/g) || []).map(d => d.slice(0, 4)));
  lines.forEach((ln, i) => {
    if (!ln.trim().startsWith('|')) return;
    const c = cells(ln);
    if (c.length !== 6 || !/^[A-Z]?\d+$/.test(c[0])) return;   // the head row, the rule row and any other text: not a request row
    const at = { kind: 'request', file: path, line: i + 1 };
    const [, ask, why, before, status, answer] = c;
    if (!ask || !why) { skipped.push({ ...at, reason: 'no request or no reason in the row' }); return; }
    if (answer) { skipped.push({ ...at, reason: 'answers wait for their job' }); return; }
    if (!/^(OPEN|SENT)\b/.test(status)) { skipped.push({ ...at, reason: 'the status is not open' }); return; }
    let on = null;
    const iso = ISO.exec(ln);
    if (iso) on = iso[0];
    else {
      const dm = /\bSENT\s+(\d{1,2})\s+([A-Za-z]{3})/.exec(status);
      if (dm && MON[dm[2].toLowerCase()] && years.size === 1) on = [...years][0] + '-' + MON[dm[2].toLowerCase()] + '-' + dm[1].padStart(2, '0');
    }
    if (!on) { skipped.push({ ...at, reason: 'no date in the row' }); return; }
    const row = { on_date: on, ask, why, state: 'open' };
    const again = before.match(/\b\d{4}-\d{2}-\d{2}\b/g);
    if (again) row.asked_again = again;
    calls.push({ ...at, row: stamp(row, path, hash) });
  });
}

function deploys(text, path, hash, calls, skipped) {
  const lines = text.split(/\r?\n/);
  const head = (lines[0] || '').split('\t');
  const col = n => head.indexOf(n);
  lines.forEach((ln, i) => {
    if (i === 0 || !ln.trim()) return;
    const f = ln.split('\t'), at = { kind: 'deploy', file: path, line: i + 1 };
    const g = n => (col(n) >= 0 ? (f[col(n)] || '').trim() : '');
    if (f.length !== head.length || !g('host') || !g('stage') || !/^\d+$/.test(g('files'))) { skipped.push({ ...at, reason: 'the line does not parse' }); return; }
    const row = { host: g('host'), on_date: g('date'), at: g('time_utc'), stage: g('stage'), deploy_id: g('id'), project: g('project'), deployment: g('deployment'), clean_sha256: g('clean_sha256'), signed_sha256: g('signed_sha256'), files: Number(g('files')) };
    calls.push({ ...at, row: stamp(row, path, hash) });
  });
}

export async function planImport({ home, read, schemaText }) {
  const out = { refused: null, calls: [], skipped: [], notRead: [], notInRecord: [] };
  const refuse = (path, reason) => { out.refused = { path, reason }; out.calls = []; out.skipped = []; return out; };
  let rec;
  try { rec = JSON.parse(Buffer.from(read(RECORD)).toString('utf8')); } catch { return refuse(RECORD, 'the import record is missing or not JSON'); }
  const files = Array.isArray(rec.files) ? rec.files : [];
  const listed = files.map(f => f.path);
  const data = new Map(), hashes = new Map();
  for (const rel of listed) {
    let b;
    try { b = Buffer.from(read(rel)); } catch { return refuse(rel, 'a file the record lists is missing'); }
    const got = sha(b);
    if (got !== files.find(f => f.path === rel).sha256) return refuse(rel, 'the file differs from its sha256 in the record');
    data.set(rel, b); hashes.set(rel, got);
  }
  const text = rel => data.get(rel).toString('utf8');
  const reqFile = listed.find(p => /(^|\/)ledgers\/REQUESTS\.md$/.test(p));
  const regFile = listed.find(p => /(^|\/)ledgers\/register\.tsv$/.test(p));
  const measures = listed.filter(p => /^measure\/\d{4}-\d{2}-\d{2}\//.test(p));
  if (reqFile) requests(text(reqFile), reqFile, hashes.get(reqFile), out.calls, out.skipped); else out.notInRecord.push('request');
  if (regFile) deploys(text(regFile), regFile, hashes.get(regFile), out.calls, out.skipped); else out.notInRecord.push('deploy');
  if (!measures.length) { out.notInRecord.push('measure'); return out; }

  const schema = JSON.parse(schemaText), schemaHash = sha(Buffer.from(schemaText));
  const sources = new Set(schema.methods.flatMap(m => m.sources));
  let host = null;
  try { host = new URL(rec.live).hostname.toLowerCase(); } catch { host = null; }
  for (const path of measures) {
    const [, day, name] = /^measure\/(\d{4}-\d{2}-\d{2})\/([^/]+)$/.exec(path) || [];
    if (!day || name === 'method.json') continue;
    const source = name.replace(/\.json$/, '');
    const at = { kind: 'measure', file: path, line: 1 };
    if (!name.endsWith('.json') || !sources.has(source)) { out.notRead.push({ file: path }); continue; }
    if (!host) { out.skipped.push({ ...at, reason: 'no live host in the record' }); continue; }
    let method = null, from = null;
    const own = 'measure/' + day + '/method.json';
    if (data.has(own)) {
      try { method = JSON.parse(text(own)).method || null; } catch { method = null; }
      from = own; hashes.set('\0', hashes.get(own));
    }
    if (!method) {
      const methods = schema.methods.filter(m => m.sources.includes(source)).map(m => m.word);
      if (methods.length === 1) { method = methods[0]; from = 'schemas/measure-methods.json'; hashes.set('\0', schemaHash); }
      else { out.skipped.push({ ...at, reason: 'the schema gives ' + methods.length + ' methods' }); continue; }
    }
    let numbers;
    try { numbers = JSON.parse(text(path)); } catch { out.skipped.push({ ...at, reason: 'the file is not JSON' }); continue; }
    const row = { host, on_date: day, source, method, numbers };
    out.calls.push({ ...at, row: stamp(row, from, hashes.get('\0')), sha: hashes.get(path) });
  }
  return out;
}