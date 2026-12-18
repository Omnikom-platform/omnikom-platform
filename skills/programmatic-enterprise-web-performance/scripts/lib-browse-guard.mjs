// lib-browse-guard.mjs -- the scan behind test-browse-like-person.mjs (BROWSE-LIKE-A-PERSON, owner 2026-12-12; CLAUDE.md rule 4).
// R1: a navigation or request (Page.navigate, goto, openTab, /json/new, Target.createTarget, fetch, curl, https) whose URL is an engine host.
// R2: an engine host written as a URL anywhere outside lib-reach-engine.mjs (engine reads go through reachEngine).
// R3: a search operator inside a quoted query string, or a URL passed as the query of typeQuery / googleTyped.
// Non-test code under the scanned folders only; comment lines are skipped. PENDING = sites the wave 2 builders still move; EXEMPT = the owner's two exceptions.
import fs from 'node:fs';
import path from 'node:path';

export const SCAN_DIRS = ['skills/programmatic-enterprise-web-performance/scripts', 'skills/programmatic-enterprise-web-performance/collector/src'];
const HOSTS = '(?:google\\.com|bing\\.com|chatgpt\\.com|chat\\.openai\\.com|duckduckgo\\.com|perplexity\\.ai|yelp\\.com|bbb\\.org|trustpilot\\.com|copilot\\.microsoft\\.com|facebook\\.com/ads)';
export const URL_LITERAL = new RegExp('(?:https?:)?//(?:[\\w-]+\\.)*' + HOSTS, 'i');
export const NAV_VERB = /(Page\.navigate|\.goto\(|openTab\(|openPage\(|openPlain\(|\/json\/new|Target\.createTarget|\bfetch\(|\bcurl\b|https?\.(?:get|request)\(|httpJson\()/;
// a navigation whose URL is a named engine address (GOOGLE_HOME, HOME, homeUrl, FOOTER_URL, a config base)
export const NAV_NAMED = /\b(GOOGLE_HOME|homeUrl|FOOTER_URL|C\.base|\.base)\b/;
export const OPERATOR_IN_STRING = /(?:['"\x60]|\^)(site|inurl|intitle|intext|allinurl|allintitle|filetype|related|cache):(?:\$\{|['"\x60]\s*\+|\\S)/i;
export const URL_AS_QUERY = /\b(?:typeQuery|googleTyped)\(\s*[\w.]+\s*,\s*[\w.]*(?:url|href|link|origin)[\w.]*\s*[,)]/i;

// a file that tells engines apart by the address it is given (engineOf) and then opens that address as it is: a built search link comes in through the argument
export const OPEN_GIVEN_URL = /\b(?:await|return)\s+open(?:Page|Tab|Plain)\(\s*\w+\s*,\s*url\b/;
// the call is allowed when one of the 3 lines before it refuses an engine host (isEngineHost(url)): a built engine link never reaches it
export const ENGINE_REFUSAL = /\bisEngineHost\(/;
export const ENGINE_AWARE_FILE = /\bengineOf\(/;

export const isTestFile = (rel) => /(^|\/)(test-[^/]*|[^/]*\.test)\.(mjs|js|cjs)$/.test(rel) || /(^|\/)(test|tests|__fixtures__|fixtures|node_modules)\//.test(rel);
const isComment = (line) => /^\s*(\/\/|\*|\/\*)/.test(line);

function walk(dir, out) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p, out); } else if (/\.(mjs|js|cjs|json)$/.test(e.name)) out.push(p);
  }
  return out;
}

// -> [{ file, line, kind: 'R1'|'R2'|'R3', text }] (relative path with /). exempt: [{ file, match, reason }] skips a line of that file holding match
export function scan(root, { exempt = EXEMPT, dirs = SCAN_DIRS } = {}) {
  const found = [];
  for (const d of dirs) for (const abs of walk(path.join(root, d), [])) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (isTestFile(rel) || /(^|\/)lib-reach-engine\.mjs$|(^|\/)lib-browse-guard\.mjs$/.test(rel)) continue;
    const ex = exempt.filter((e) => e.file === rel);
    const source = fs.readFileSync(abs, 'utf8');
    const ENGINE_AWARE = ENGINE_AWARE_FILE.test(source);
    const lines = source.split(/\r?\n/);
    lines.forEach((text, i) => {
      if (isComment(text) || ex.some((e) => text.includes(e.match))) return;
      const at = (kind) => found.push({ file: rel, line: i + 1, kind, text: text.trim().slice(0, 160) });
      if (URL_LITERAL.test(text)) at(NAV_VERB.test(text) ? 'R1' : 'R2');
      else if (NAV_VERB.test(text) && NAV_NAMED.test(text)) at('R1');
      else if (ENGINE_AWARE && OPEN_GIVEN_URL.test(text) && !lines.slice(Math.max(0, i - 3), i).some((l) => ENGINE_REFUSAL.test(l))) at('R1');
      if (OPERATOR_IN_STRING.test(text) || URL_AS_QUERY.test(text)) at('R3');
    });
  }
  return found;
}

// the owner's two exceptions: a line of file holding match is not a violation (reason = his words)
export const EXEMPT = [
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/google-local.mjs', match: 'tbm=map', reason: 'owner: the Google Maps tbm=map&pb= plain HTTP request is exempt (a plain request, no page, has not walled)' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/research-bing.mjs', match: 'ssl.bing.com/webmaster/api.svc', reason: 'HEAD 2026-12-12 13:56: the keyed Bing Webmaster API is an official API, not a search page' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/sitemap-submit.mjs', match: 'ssl.bing.com/webmaster/api.svc', reason: 'HEAD 2026-12-12 13:56: the keyed Bing Webmaster API is an official API, not a search page' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/measure-sources.mjs', match: 'ssl.bing.com/webmaster/api.svc', reason: 'HEAD 2026-12-12 13:56: the keyed Bing Webmaster API is an official API, not a search page' },
];

// a violation is pending when an entry names its file and a substring of its line
export const isPending = (v, pending) => pending.some((p) => p.file === v.file && v.text.includes(p.match));
