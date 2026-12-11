// Tests for tools/pages-project.mjs: the deploy path reaches wrangler as ONE argument (no shell), also when the folder holds a space.
// Wrangler is a stub node script (PAGES_WRANGLER_SCRIPT) that records its argv; the Cloudflare API is a local http server
// (PAGES_API_BASE). Nothing leaves this machine. Every key value is a test string.
//   node tools/test/test-pages-project.mjs              the cases (the gate)
//   node tools/test/test-pages-project.mjs --mutants    the same cases against broken copies of the tool; each must turn its named case red
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';

const SELF = fileURLToPath(import.meta.url);
const REAL_TOOL = join(resolve(dirname(SELF), '..'), 'pages-project.mjs');
const TOOL = process.env.PAGES_TEST_TOOL || REAL_TOOL;   // --mutants points the cases at a broken copy

// [name, the case that must go red, the text that must occur exactly once in the tool, its replacement]
const MUTANTS = [
  ['P1 the shell is back on', 'space: argv', 'shell: false,', 'shell: true,'],
  ['P2 the deploy path is split on its spaces', 'space: argv', "'deploy', DEPLOY,", "'deploy', ...DEPLOY.split(' '),"],
  ['P3 the token is not scrubbed', 'space: output', "String(s).split(TOKEN).join('[token]')", 'String(s)'],
];
if (process.argv.includes('--mutants')) {
  const source = readFileSync(REAL_TOOL, 'utf8').replace(/\r\n/g, '\n');
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'omnikom-pages-mutant-'))), copy = join(scratch, 'pages-project.mjs'), survivors = [];
  const runCopy = text => { writeFileSync(copy, text, 'utf8'); const r = spawnSync(process.execPath, [SELF], { encoding: 'utf8', timeout: 120000, windowsHide: true, env: { ...process.env, PAGES_TEST_TOOL: copy } }); return { code: r.status, lines: String(r.stdout).split(/\r?\n/) }; };
  try {
    const control = runCopy(source);   // the unbroken copy is green, so a red below comes from the break
    if (control.code !== 0) { console.log(control.lines.join('\n')); console.log('PAGES MUTANTS: the unbroken copy is not green, nothing was measured'); process.exit(1); }
    for (const [name, wanted, from, to] of MUTANTS) {
      const count = source.split(from).length - 1;
      if (count !== 1) { console.log('SURVIVED ' + name + ': its target text occurs ' + count + ' times, not once'); survivors.push(name); continue; }
      const r = runCopy(source.replace(from, () => to)), line = r.lines.find(l => l.startsWith('FAIL ' + wanted));
      if (r.code === 1 && line) console.log('caught ' + name + ': ' + line.slice(0, 160));
      else { console.log('SURVIVED ' + name + ': ' + wanted + ' did not go red (exit ' + r.code + ')'); survivors.push(name); }
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  console.log('PAGES MUTANTS: ' + (MUTANTS.length - survivors.length) + ' of ' + MUTANTS.length + ' caught' + (survivors.length ? '; survived: ' + survivors.join(', ') : ''));
  process.exit(survivors.length ? 1 : 0);
}
const TOKEN = 'test-token-not-real-0001', ACCOUNT = 'test-account-0002';
let failed = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${name}${cond ? '' : ' ' + extra}`); if (!cond) failed++; };

const root = realpathSync(mkdtempSync(join(tmpdir(), 'omnikom-pages-test-')));
const stub = join(root, 'wrangler-stub.mjs');
writeFileSync(stub, `import { writeFileSync } from 'node:fs';
writeFileSync(process.env.STUB_OUT, JSON.stringify(process.argv.slice(2)));
console.log('uploaded with ' + process.env.CLOUDFLARE_API_TOKEN);
console.log('https://abc123.omnikom-test.pages.dev');
`);
const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ success: true, result: { subdomain: 'omnikom-test.pages.dev', production_branch: 'main' } }));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

function run(dir, out) {
  return new Promise(res => {
    const c = spawn(process.execPath, [TOOL, '--name', 'omnikom-test', '--deploy', dir], { env: { ...process.env, CLOUDFLARE_PAGES_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: ACCOUNT, PAGES_API_BASE: base, PAGES_WRANGLER_SCRIPT: stub, STUB_OUT: out }, windowsHide: true });
    let text = ''; c.stdout.on('data', d => text += d); c.stderr.on('data', d => text += d);
    c.on('close', code => res({ code, text }));
  });
}

try {
  for (const [label, folder] of [['space', 'dist with space'], ['no space', 'dist-plain']]) {
    const dir = join(root, folder); mkdirSync(dir); writeFileSync(join(dir, 'index.html'), '<title>x</title>');
    const out = join(root, `argv-${folder.replace(/ /g, '_')}.json`);
    const r = await run(dir, out);
    ok(`${label}: exit 0`, r.code === 0, r.text);
    let argv = []; try { argv = JSON.parse(readFileSync(out, 'utf8')); } catch { /* stub never ran */ }
    ok(`${label}: argv is pages deploy <dir> as one element, then the flags`, JSON.stringify(argv) === JSON.stringify(['pages', 'deploy', dir, '--project-name', 'omnikom-test', '--branch', 'main', '--commit-dirty=true']), JSON.stringify(argv));
    ok(`${label}: output has no token or account`, !r.text.includes(TOKEN) && !r.text.includes(ACCOUNT), r.text);
  }
} finally { server.close(); rmSync(root, { recursive: true, force: true }); }
console.log(failed ? `${failed} FAILED` : 'all passed');
process.exit(failed ? 1 : 0);
