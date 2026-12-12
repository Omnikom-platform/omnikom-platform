// D14 "Use free public data and our own tools; never pay for data or a score."
// No paid data API is CALLED in the repo's code: a host of a paid data vendor or the name of its key counts; a blog link or a citation does not.
// Free Google and Bing keys (PSI, CrUX, Bing Webmaster) are allowed and are not on this list.
// No program of its own: no-paid-data.test.mjs runs scan() on the real tree, and CI runs that test through run.mjs (B18: no unwired program).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const RULE = 'D14: never pay for data; use free public data and our own tools';
const HOSTS = String.raw`(?:[\w-]+\.)*(?:dataforseo|serpapi|semrush|ahrefs)\.com|(?:[\w-]+\.)*(?:brightdata|zenserp|scrapingbee)\.\w+`;
const KEYS = String.raw`SERPAPI_\w*|DATAFORSEO_\w*|SEMRUSH_\w*KEY|AHREFS_\w*(?:KEY|TOKEN)|BRIGHTDATA_\w*|ZENSERP_\w*|SCRAPINGBEE_\w*`;
// a host (any depth of subdomain) counts unless /blog follows it (a citation); a key name counts also behind a prefix (VITE_, NEXT_PUBLIC_)
const CALL = new RegExp(String.raw`(?<![\w.-])(?:${HOSTS})(?!\w|-)(?!/blog(?:[/?#"'\s)]|$))|(?<![A-Za-z0-9])(?:${KEYS})`, 'gi');
const CODE = /\.(?:mjs|cjs|js|jsx|ts|mts|cts|tsx|py|json|ya?ml|sh|ps1|psm1|cmd|bat|sql|toml|html)$/i;
const SKIP = /^(?:work|archive|film|docs)\//;

// a path that holds a hit and must stay: path, owner of the file, why. Another department's file is never edited; it is named here.
export const ALLOW = [];
const allowed = p => ALLOW.some(a => a.path === p);

export function trackedFiles(root) {
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 60000 });
  if (r.status !== 0) throw new Error('git ls-files failed: ' + r.stderr);
  return r.stdout.split('\0').filter(Boolean);
}

export function scan(root, files) {
  const self = /^tools\/standing-orders\//;
  const hits = [];
  for (const f of files) {
    if (!CODE.test(f) || SKIP.test(f) || self.test(f) || allowed(f)) continue;
    let text; try { text = readFileSync(join(root, f), 'utf8'); } catch { continue; }
    text.split(/\r?\n/).forEach((l, i) => {
      CALL.lastIndex = 0;
      const m = CALL.exec(l);
      if (m) hits.push({ file: f, line: i + 1, text: l.trim().slice(0, 160), match: m[0], rule: RULE });
    });
  }
  return hits;
}

