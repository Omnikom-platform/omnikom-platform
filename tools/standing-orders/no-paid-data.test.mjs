// D14 "Use free public data and our own tools; never pay for data or a score."  Test of no-paid-data.mjs.
//   n1 a tmp file calling https://serpapi.com/search fails naming file:line     n2 a citation link (semrush.com/blog) passes
//   n3 the real tree passes (every hit allowlisted with its owner)              n5 every host and key name is caught; look-alikes are not
//   node tools/standing-orders/no-paid-data.test.mjs     ends "OK: ..." (exit 0) or "FAILED: ..." (exit 1)
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scan, trackedFiles, ALLOW } from './no-paid-data.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const bad = [];
const eq = (name, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(name + ': got ' + JSON.stringify(got) + ' want ' + JSON.stringify(want)); };

const dir = mkdtempSync(join(tmpdir(), 'omnikom-no-paid-data-'));   // a new folder each run: a stale or parallel run's file cannot reach this one (the test deletes nothing)
const put = (p, t) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), t); return p; };
try {
  // n1: a call names file:line and the rule
  put('tools/audit/serp.mjs', "const a = 1;\nconst r = await fetch('https://serpapi.com/search?q=x');\n");
  const n1 = scan(dir, ['tools/audit/serp.mjs']);
  eq('n1 one hit', n1.length, 1);
  eq('n1 where', n1[0] && n1[0].file + ':' + n1[0].line, 'tools/audit/serp.mjs:2');
  eq('n1 names the rule', /serpapi\.com/.test(n1[0]?.text || '') && /D14/.test(n1[0]?.rule || ''), true);

  // n2: citations do not count
  put('rules/c.json', '{ "url": "https://www.semrush.com/blog/search-intent/", "u2": "https://ahrefs.com/blog/x/", "u3": "https://serpapi.com/blog" }\n');
  eq('n2 blog links pass', scan(dir, ['rules/c.json']).length, 0);
  put('rules/d.json', '{ "url": "https://blog.google/technology/safety-security/serpapi-lawsuit/" }\n');
  eq('n2 a look-alike name passes', scan(dir, ['rules/d.json']).length, 0);
  put('rules/e.json', '{ "a": "https://www.semrush.com/blog/x/", "b": "https://api.semrush.com/analytics/v1/" }\n');
  eq('n2 a blog link does not hide a call on the same line', scan(dir, ['rules/e.json']).map(h => h.line), [1]);

  // n5: every host and key name is caught
  const calls = ['https://api.dataforseo.com/v3/serp', 'https://serpapi.com/search', 'https://api.semrush.com/', 'https://apiv2.ahrefs.com/', 'https://api.brightdata.com/x', 'https://app.zenserp.com/api/v2', 'https://app.scrapingbee.com/api/v1', 'process.env.SERPAPI_KEY', 'process.env.DATAFORSEO_LOGIN', 'https://eu.api.dataforseo.com/v3', 'import.meta.env.VITE_SERPAPI_KEY', 'NEXT_PUBLIC_DATAFORSEO_LOGIN'];
  calls.forEach((c, i) => put('x/c' + i + '.mjs', 'const v = ' + JSON.stringify(c) + ';\n'));
  eq('n5 each call', calls.map((c, i) => scan(dir, ['x/c' + i + '.mjs']).length), calls.map(() => 1));
  put('x/ok.mjs', "// we use the free Google keys: PSI, CrUX and Bing Webmaster\nconst u = 'https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed';\nconst w = 'https://ssl.bing.com/webmaster/api.svc/json/GetQueryStats';\nconst CRUX_API_KEY = process.env.CRUX_API_KEY;\n");
  put('x/p.py', "r = requests.get('https://serpapi.com/search.json')\n");
  put('x/m.mts', "const r = await fetch('https://api.dataforseo.com/v3/serp');\n");
  eq('n5 a .py and a .mts file are scanned', scan(dir, ['x/p.py', 'x/m.mts']).map(h => h.file), ['x/p.py', 'x/m.mts']);
  eq('n5 free keys pass', scan(dir, ['x/ok.mjs']).length, 0);
} catch (e) { bad.push('threw: ' + e.message); }

// n3: the real tree; every allowlist row names an owner and a path that still has a hit
const files = trackedFiles(ROOT);
eq('n3 the tree lists files', files.length > 100, true);
const real = scan(ROOT, files);
eq('n3 real tree passes', real.map(h => h.file + ':' + h.line + ' ' + h.text.slice(0, 80)), []);
for (const a of ALLOW) if (!a.owner || !a.why) bad.push('allowlist row without owner or why: ' + a.path);

if (bad.length) { console.error('FAILED: no-paid-data\n  ' + bad.join('\n  ')); process.exit(1); }
console.log('OK: no paid data API is called (D14): scan of ' + files.length + ' files, ' + ALLOW.length + ' allowlisted');
