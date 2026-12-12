// TEST-LEAD-MARKER (S12): no test or tool file posts to a GHL host; a test that posts a form or lead to a live URL carries the marker.
// Run: node tools/standing-orders/test-lead-marker.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MARKER = 'TEST Omnikom check - please ignore';
// host names written in two parts so this file never holds a whole host
export const GHL_HOSTS = ['leadconnectorhq' + '.com', 'msgsndr' + '.com', 'gohighlevel' + '.com'];
// files another department owns: a hit here is listed, never edited (HEAD 2026-12-12 18:29)
export const ALLOW = {
  // each file posts a lead to a live site URL (a variable base) and carries no marker; not this job's file to edit
  'supabase/tests/e2e-lead.mjs': 'PLATFORM: posts a test lead to SITE_URL/api/lead, text says "Safe to ignore", not the marker',
  'supabase/tests/e2e-crm.mjs': 'PLATFORM: form post to site/api/lead without the marker',
  'supabase/tests/e2e-crm-3b.mjs': 'PLATFORM: form post to site/api/lead without the marker',
  'supabase/tests/e2e-crm-a16.mjs': 'PLATFORM: form post to site/api/lead without the marker',
};
const SKIP_DIRS = new Set(['node_modules', '.git', '.claude', '.tools', '.secrets', 'film', 'creds and accounts login']);
const CODE = /\.(mjs|js|cjs|mts|cts|ts|tsx|jsx|sh|ps1|py|ya?ml)$/i;
const SELF = 'tools/standing-orders/test-lead-marker.test.mjs';

function walk(dir, root, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, root, out);
    else if (CODE.test(e.name)) out.push(path.relative(root, p).split(path.sep).join('/'));
  }
  return out;
}

export function scan(root, opts = {}) {
  const allow = opts.allow ?? ALLOW;
  const hostRe = new RegExp('(?:[\\w-]+\\.)*(?:' + GHL_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|') + ')', 'i');
  const hits = [];
  for (const f of walk(root, root, [])) {
    if (f === SELF || f in allow) continue;
    let text;
    try { if (fs.statSync(path.join(root, f)).size > 1_000_000) continue; text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    const m = hostRe.exec(text);
    if (m) { hits.push({ file: f, rule: 'GHL host named: ' + m[0] }); continue; }
    if (!/(^|\/)(tests?|e2e|tools)\/|\.(test|spec)\.|e2e/i.test(f)) continue;
    if (!/method\s*:\s*['"`]POST['"`]|-X\s+POST|\.post\(|-Method\s+Post\b|\bcurl\b[^\n]*\s(?:-d|--data(?:-raw|-binary)?|-F|--form)\s/i.test(text)) continue;
    if (!/\/api\/(lead|leads|form|forms|contact|submit)\b/i.test(text)) continue;
    const hostsSeen = [...text.matchAll(/https?:\/\/([A-Za-z0-9._-]+)/g)].map((x) => x[1].toLowerCase());
    const local = (h) => !h.includes('.') || /^(localhost|127\.|0\.0\.0\.0)/.test(h) || /\.(test|example|invalid|local)$/.test(h);
    const envBase = /process\.env|Deno\.env|import\.meta\.env|\$env:/.test(text) || (/\.sh$/.test(f) && /\$\{?[A-Z_]*(URL|BASE|HOST|SITE)/.test(text));
    if (hostsSeen.length && hostsSeen.every(local) && !envBase) continue;
    if (text.includes(MARKER)) continue;
    hits.push({ file: f, rule: 'live form or lead post without the marker "' + MARKER + '"' });
  }
  return hits;
}

const here = path.dirname(fileURLToPath(import.meta.url));
const REAL_ROOT = path.resolve(here, '..', '..');
const tmp = (files) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tlm-'));
  for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), text); }
  return d;
};
const host = (h) => 'https://' + h;

test('t1 a test posting to a GHL host fails', () => {
  // each host written here by name, not read from GHL_HOSTS, so a wrong host list goes red
  for (const h of ['services.leadconnectorhq' + '.com', 'api.msgsndr' + '.com', 'rest.gohighlevel' + '.com']) {
    const hits = scan(tmp({ 'tools/x/a.test.mjs': `await fetch('${host(h)}/contacts', { method: 'POST' });\n` }));
    assert.equal(hits.length, 1, h);
    assert.equal(hits[0].file, 'tools/x/a.test.mjs');
    assert.match(hits[0].rule, /GHL host/);
  }
});

test('t2 the advisor pack words that only name GHL pass', () => {
  const d = tmp({ 'factory/advisor/packs/p/additions.mjs': "const CRMS = String.raw`(?:hubspot|gohighlevel|go high level|ghl)`;\n" });
  assert.deepEqual(scan(d), []);
});

test('t3 a live form post without the marker fails, with the marker passes', () => {
  const post = (extra) => `${extra}await fetch('https://client-site.com/api/lead', { method: 'POST', body: '{}' });\n`;
  const bad = scan(tmp({ 'tests/lead.test.mjs': post('') }));
  assert.equal(bad.length, 1);
  assert.match(bad[0].rule, /marker/);
  assert.deepEqual(scan(tmp({ 'tests/lead.test.mjs': post('// ' + MARKER + '\n') })), []);
});

test('t3b a post to localhost needs no marker', () => {
  assert.deepEqual(scan(tmp({ 'tests/l.test.mjs': "await fetch('http://127.0.0.1:8787/api/lead', { method: 'POST' });\n" })), []);
});

test('t4 the real tree passes (other departments\' files only through ALLOW)', () => {
  const hits = scan(REAL_ROOT);
  assert.deepEqual(hits.map((h) => h.file + ': ' + h.rule), []);
});

test('t6 a GHL host in a .tsx, .py or workflow file fails', () => {
  const H = 'https://services.' + GHL_HOSTS[0] + '/contacts';
  for (const f of ['tests/a.test.tsx', 'tests/a_test.py', '.github/workflows/x.yml']) {
    assert.deepEqual(scan(tmp({ [f]: `curl -X POST ${H}\n` }), { allow: {} }).map((h) => h.file), [f], f);
  }
});

test('t7 a live post by curl -d or PowerShell -Method Post without the marker fails', () => {
  assert.equal(scan(tmp({ 'tests/x.sh': "curl -s -d '{}' https://client-site.com/api/lead\n" }), { allow: {} }).length, 1);
  assert.equal(scan(tmp({ 'tools/x.ps1': 'Invoke-RestMethod -Method Post -Uri https://client-site.com/api/lead\n' }), { allow: {} }).length, 1);
});

test('t8 a post whose base comes from the environment with a localhost default needs the marker', () => {
  const t = "const base = process.env.SITE_URL || 'http://localhost:4321';\nawait fetch(base + '/api/lead', { method: 'POST' });\n";
  assert.equal(scan(tmp({ 'tests/e.test.mjs': t }), { allow: {} }).length, 1);
});

test('t5 every ALLOW entry still hits (a stale entry fails)', () => {
  const hits = new Set(scan(REAL_ROOT, { allow: {} }).map((h) => h.file));
  for (const f of Object.keys(ALLOW)) assert.ok(hits.has(f), 'ALLOW names a file with no hit: ' + f);
});
