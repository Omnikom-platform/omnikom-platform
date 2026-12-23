// CHAIN-8 points 3 and 4: search-console waits for intake (it reads business.json); the rivals session gets the sites of the held web result pages (never a position);
// its second try and the empty list it leaves. Invented business, a stub Claude, no network, no browser, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SKILL = path.join(here, '..');
const UNDER = process.env.RIVALS_UNDER_TEST || 'rivals.mjs';
const R = await import(pathToFileURL(path.join(here, UNDER)).href);
const PIPE = JSON.parse(fs.readFileSync(process.env.PIPELINE_UNDER_TEST || path.join(SKILL, 'pipeline.json'), 'utf8'));
const step = (id) => PIPE.steps.find((s) => s.id === id);
const W = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof d === 'string' ? d : JSON.stringify(d, null, 1)); };
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// a stub Claude: fails on its first FAILS calls, then answers one rival
const STUB = String.raw`
const fs = require("fs"), path = require("path");
const dir = process.env.STUB_DIR, calls = path.join(dir, "calls.txt");
fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(calls, "x\n");
const n = fs.readFileSync(calls, "utf8").trim().split("\n").length;
let stdin = "";
process.stdin.on("data", (d) => { stdin += d; });
process.stdin.on("end", () => {
  fs.writeFileSync(path.join(dir, "stdin.txt"), stdin);
  if (n <= Number(process.env.STUB_FAILS || 0)) { process.stderr.write("stub failure\n"); process.exit(1); }
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: JSON.stringify({ rows: [{ name: "Fern Drains", domain: "ferndrains.test", handle: null, platform: "web", kind: "agency", evidenceUrl: "https://ferndrains.test/", closeness: 4 }] }), usage: {}, total_cost_usd: 0 }));
});
`;

async function ask(fails = 0) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chain8-')), cwd = path.join(tmp, 'c'), pewp = path.join(cwd, 'site-checks', 'acme', '.pewp'), rec = path.join(tmp, 'stub');
  const stub = path.join(tmp, 'stub.cjs');
  W(stub, STUB);
  const business = { name: 'Alder Drains', domain: 'alderdrains.test', offer: 'drain repair', serviceArea: ['Marlow, OR'] };
  W(path.join(pewp, 'business.json'), business); W(path.join(pewp, 'approved', 'business.json'), business);
  const o = (domain, title, position) => ({ domain, title, position, url: 'https://' + domain + '/' });
  W(path.join(pewp, 'research', 'serp.json'), { captures: [{ query: 'drain repair marlow', location: { localized: true }, organic: [o('zed-plumbing.test', 'Zed Plumbing of Marlow', 1), o('alderdrains.test', 'Alder Drains', 2), o('brook-rooter.test', 'Brook Rooter', 3)] }] });
  process.env.PEWP_MODELS_FILE = path.join(SKILL, 'schemas', 'models.json');
  const { killTree } = await import(pathToFileURL(path.join(SKILL, '..', '..', 'tools', 'proc-guard', 'index.mjs')).href);
  const r = await R.runClaudeStep({ mark: { playbook: 'playbooks/rivals.md', modelKey: 'phrases', runner: 'rivals' }, skillDir: SKILL, pewp, env: { ...process.env, PEWP_CLAUDE_CMD: stub, STUB_DIR: rec, STUB_FAILS: String(fails) }, timeoutMs: 120000, kill: killTree });
  const sent = fs.readFileSync(path.join(rec, 'stdin.txt'), 'utf8');
  return { r, cwd, pewp, sent, calls: fs.readFileSync(path.join(rec, 'calls.txt'), 'utf8').trim().split('\n').length, list: J(path.join(pewp, 'research', 'competitors-candidates.json')) };
}

test('P3: search-console waits for intake, which writes the business.json it asks for', () => {
  assert.ok(step('search-console').dependsOn.includes('intake'), JSON.stringify(step('search-console').dependsOn));
});

test('P4: the prompt holds the sites of the held web result pages, by name, without a position and without the business itself; rivals waits for research without depending on it', async () => {
  const a = await ask();
  assert.equal(a.r.state, 'RUN', a.r.line);
  const data = JSON.parse(a.sent.slice(a.sent.indexOf('\n{') + 1, a.sent.lastIndexOf('}') + 1));
  assert.deepEqual(data.webResults, [{ domain: 'brook-rooter.test', name: 'Brook Rooter' }, { domain: 'zed-plumbing.test', name: 'Zed Plumbing of Marlow' }]);
  assert.match(a.sent, /"webResults"/);
  assert.ok((step('rivals').after || []).includes('research'), 'after research');
  assert.ok(!step('rivals').dependsOn.includes('research'), 'a BLOCKED research must not block rivals');
});

test('P5: a failed session is tried once more; two failures leave an empty list with the reason, which rivals-check passes on as PARTIAL', async () => {
  const one = await ask(1);
  assert.equal(one.calls, 2);
  assert.equal(one.r.state, 'RUN', one.r.line);
  assert.equal(one.list.rows.length, 1);
  const two = await ask(2);
  assert.equal(two.calls, 2);
  assert.deepEqual(two.list.rows, []);
  assert.match(two.list.failed, /answer not usable/);
  const c = spawnSync(process.execPath, [path.join(here, 'rivals-check.mjs'), 'profile:acme', '--cwd', two.cwd], { encoding: 'utf8', timeout: 120000, windowsHide: true });
  assert.equal(c.status, 0, c.stdout + c.stderr);
  assert.match(c.stdout.trim().split(/\r?\n/).pop(), /^PARTIAL: /, c.stdout);
});
