// S16 "Test browsers run muted" (STANDING-ORDERS.md; ENFORCE-NONE job 8).
// Every place in tools/ and factory/ that launches Edge or Chrome passes --mute-audio: a spawn with --remote-debugging-port,
// chromium/firefox/webkit .launch(...), puppeteer.launch(...), launchPersistentContext(...). A launch without it fails, naming file:line.
// A launch in a file another department owns is listed in ALLOWLIST with its owner until that department fixes it; a listed file
// that is muted now (or gone) also fails, so the list only shrinks.
// Run: node tools/standing-orders/muted-browsers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '../..');
const SELF = 'tools/standing-orders/muted-browsers.test.mjs';
const CODE = /\.(mjs|js|cjs|ts|mts|ps1|sh)$/;
const FLAG = '--mute-audio';
// launch forms: a debug-port spawn, a Playwright or Puppeteer launch call.
// a spawned Chrome/Edge: a debug port or pipe, or the headless flag only Chromium takes (a --user-data-dir alone is also read by tests)
const PORT = /--remote-debugging-(?:port|pipe)|--headless=new/;
const CALL = /\b(?:chromium|firefox|webkit|puppeteer)\s*\.\s*(?:launch|launchPersistentContext)\s*\(/;

// the Playwright test runner launches the browser its config names: a defineConfig from @playwright/test with no --mute-audio in the file
const CONFIG = /\bdefineConfig\s*\(/;
const PW_TEST = /['"]@playwright\/test['"]/;

// unmuted launches in the given files: [{ file, line, form }]
export function findUnmuted(files) {
  const hits = [];
  for (const { path: file, text } of files) {
    if (!CODE.test(file) || file === SELF) continue;
    const lines = text.split(/\r?\n/);
    const pwConfig = PW_TEST.test(text) && !text.includes(FLAG);
    lines.forEach((ln, i) => {
      if (/^\s*(\/\/|#|\*|\/\*)/.test(ln)) return;
      if (pwConfig && CONFIG.test(ln)) hits.push({ file, line: i + 1, form: 'playwright config' });
      if (PORT.test(ln)) {
        const win = lines.slice(Math.max(0, i - 6), i + 7).join('\n');
        if (!win.includes(FLAG)) hits.push({ file, line: i + 1, form: 'browser spawn (' + ln.match(PORT)[0] + ')' });
      }
      const m = CALL.exec(ln);
      if (m) {
        const rest = [ln.slice(m.index + m[0].length), ...lines.slice(i + 1, i + 41)].join('\n');
        let depth = 1, end = rest.length;
        for (let k = 0; k < rest.length; k++) {
          if (rest[k] === '(') depth++;
          else if (rest[k] === ')' && --depth === 0) { end = k; break; }
        }
        if (!rest.slice(0, end).includes(FLAG)) hits.push({ file, line: i + 1, form: m[0].replace(/\s+/g, '').slice(0, -1) });
      }
    });
  }
  return hits;
}

// Launches found on the real tree in files another department owns: file -> owner, the charter slug first (docs/departments/<slug>.md
// lists the file under Owns; m5 checks it), then the hive department. Each owner fixes its own file and deletes its row.
export const ALLOWLIST = {
  'tools/audit/dashboard-csp/global-setup.ts': 'seo-and-audits (AUDIT)',
  'tools/audit/dashboard-csp/playwright.config.ts': 'seo-and-audits (AUDIT)',
  'tools/client-questions/questions-pdf.mjs': 'clients (WEBSITES)',
  'tools/proc-guard/test/child.mjs': 'platform-build (PLATFORM)',
  'tools/site-backup/backup.mjs': 'platform-build (PLATFORM)',
  'tools/site-backup/test-loaders.mjs': 'platform-build (PLATFORM)',
  'tools/site-backup/verify.mjs': 'platform-build (PLATFORM)',
  'tools/site-backup/view.mjs': 'platform-build (PLATFORM)',
};

// allowlist rows with no hit left (the file is muted now or gone)
export const staleRows = (hits, allow) => Object.keys(allow).filter((k) => !hits.some((h) => h.file === k));

const f = (p, text) => [{ path: p, text }];

test('m1 a launch without --mute-audio fails, naming file:line (every form)', () => {
  const cases = {
    port: "const a = ['--headless=new', '--remote-debugging-port=0', 'about:blank'];\nspawn(exe, a);",
    chromium: "const b = await chromium.launch({ channel: 'msedge', headless: true });",
    puppeteer: "const b = await puppeteer.launch({\n  headless: true,\n  args: ['--no-sandbox'],\n});",
    persistent: "const c = await chromium.launchPersistentContext(dir, { headless: false });",
  };
  for (const [name, text] of Object.entries(cases)) {
    const hits = findUnmuted(f('tools/x/' + name + '.mjs', 'import x from "y";\n' + text));
    assert.equal(hits.length, 1, name + ' must be caught');
    assert.equal(hits[0].file, 'tools/x/' + name + '.mjs');
    assert.equal(hits[0].line, 2, name + ' line');
  }
});

test('m1b a browser spawn without a debug port and a Playwright config without --mute-audio fail', () => {
  // proc-guard's test browser: a spawn of msedge with --headless=new and its own profile, no debug port
  const spawnHits = findUnmuted(f('tools/x/spawn.mjs', "import x from 'y';\nconst common = ['--headless=new', '--disable-gpu', `--user-data-dir=${dir}`];"));
  assert.deepEqual(spawnHits.map((h) => h.line), [2], 'a spawn with --headless=new must be caught');
  // the Playwright test runner launches Edge from its config (channel: 'msedge')
  const cfg = "import { defineConfig } from '@playwright/test';\nexport default defineConfig({\n  use: { channel: 'msedge', headless: true },\n});";
  assert.deepEqual(findUnmuted(f('tools/x/playwright.config.ts', cfg)).map((h) => h.line), [2], 'a Playwright config must be caught');
  const muted = cfg.replace('headless: true', "headless: true, launchOptions: { args: ['--mute-audio'] }");
  assert.deepEqual(findUnmuted(f('tools/x/playwright.config.ts', muted)), [], 'a muted Playwright config passes');
  assert.deepEqual(findUnmuted(f('tools/x/vite.config.ts', "import { defineConfig } from 'vite';\nexport default defineConfig({});")), [], 'a vite config is not a launch');
});

test('m2 the same launches with --mute-audio pass', () => {
  const cases = [
    "const a = ['--remote-debugging-port=0', '--mute-audio', 'about:blank'];",
    "const b = await chromium.launch({ headless: true, args: ['--mute-audio'] });",
    "const b = await puppeteer.launch({\n  headless: true,\n  args: ['--no-sandbox', '--mute-audio'],\n});",
    "const c = await chromium.launchPersistentContext(dir, { args: ['--mute-audio'] });",
  ];
  for (const text of cases) assert.deepEqual(findUnmuted(f('tools/x/a.mjs', text)), [], text);
});

test('m2b comments, prose files and the next launch do not mask or trigger', () => {
  assert.deepEqual(findUnmuted(f('tools/x/a.mjs', '// chromium.launch({}) is how we start\n# --remote-debugging-port')), []);
  assert.deepEqual(findUnmuted(f('tools/x/a.md', 'chromium.launch({})')), []);
  // the flag after the closing paren belongs to another call
  const hits = findUnmuted(f('tools/x/a.mjs', "const b = await chromium.launch({ headless: true });\nconst o = ['--mute-audio'];"));
  assert.equal(hits.length, 1);
});

test('m3 the real tree: no unmuted launch outside the allowlist, no stale allowlist row', () => {
  const tracked = execFileSync('git', ['ls-files', '-z', 'tools', 'factory'], { cwd: ROOT, maxBuffer: 1 << 28, timeout: 60000 })
    .toString().split('\0').filter((p) => p && CODE.test(p) && fs.existsSync(path.join(ROOT, p)));
  const files = tracked.map((p) => ({ path: p, text: fs.readFileSync(path.join(ROOT, p), 'utf8') }));
  const hits = findUnmuted(files);
  const bad = hits.filter((h) => !ALLOWLIST[h.file]).map((h) => h.file + ':' + h.line + ' ' + h.form + ' without ' + FLAG);
  assert.deepEqual(bad, [], 'S16: add --mute-audio to the launch args (or, for another department\'s file, add it to ALLOWLIST with its owner)');
  assert.deepEqual(staleRows(hits, ALLOWLIST), [], 'ALLOWLIST rows whose file is muted or gone: delete the row');
});
test('m5 each allowlist row names the charter that owns the file (docs/departments/<slug>.md, Owns)', () => {
  const wrong = [];
  for (const [file, owner] of Object.entries(ALLOWLIST)) {
    const slug = owner.split(/[\s(:]/)[0];
    const charter = path.join(ROOT, 'docs/departments', slug + '.md');
    if (!fs.existsSync(charter)) { wrong.push(file + ': ' + owner + ' is not a charter'); continue; }
    const owns = (fs.readFileSync(charter, 'utf8').split(/^## Owns\s*$/m)[1] || '').split(/^## /m)[0];
    const paths = [...owns.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);
    if (!paths.some((p) => file === p || (p.endsWith('/') && file.startsWith(p)))) wrong.push(file + ': ' + slug + ' does not own it');
  }
  assert.deepEqual(wrong, []);
});
test('m4 an allowlist row whose file no longer has an unmuted launch is stale', () => {
  assert.deepEqual(staleRows([{ file: 'a.mjs', line: 1, form: 'x' }], { 'a.mjs': 'AUDIT', 'b.mjs': 'AUDIT' }), ['b.mjs']);
  assert.deepEqual(staleRows([], {}), []);
});
