// lib-browse-guard.mjs -- the scan behind test-browse-like-person.mjs (BROWSE-LIKE-A-PERSON, owner 2026-12-12; CLAUDE.md rule 4).
// R1: a navigation or request (Page.navigate, goto, openTab, /json/new, Target.createTarget, fetch, curl, https) whose URL is an engine host.
// R2: an engine host written as a URL anywhere outside lib-reach-engine.mjs (engine reads go through reachEngine).
// R3: a search operator inside a quoted query string, or a URL passed as the query of typeQuery / googleTyped.
// Non-test code under the scanned folders only; comment lines are skipped. PENDING = sites the wave 2 builders still move; EXEMPT = the owner's two exceptions.
import fs from 'node:fs';
import path from 'node:path';

export const SCAN_DIRS = ['skills/programmatic-enterprise-web-performance/scripts', 'skills/programmatic-enterprise-web-performance/collector/src'];
const HOSTS = '(?:google\\.(?:com?\\.)?[a-z]{2,3}|bing\\.com|chatgpt\\.com|chat\\.openai\\.com|duckduckgo\\.com|perplexity\\.ai|yelp\\.com|bbb\\.org|trustpilot\\.com|copilot\\.microsoft\\.com|facebook\\.com/ads)';
export const URL_LITERAL = new RegExp('(?:https?:)?//(?:[\\w-]+\\.)*' + HOSTS, 'i');
// the page opener of the work browser is held to vantage.mjs by test-open-plain O5, and vantage's openTab refuses an engine address (B3)
export const NAV_VERB = /(Page\.navigate|\.goto\(|openTab\(|openPlain\(|\/json\/new|Target\.createTarget|\bfetch\(|\bcurl\b|https?\.(?:get|request)\(|httpJson\()/;
// a navigation whose URL is a named engine address (GOOGLE_HOME, HOME, homeUrl, FOOTER_URL, a config base)
export const NAV_NAMED = /\b(GOOGLE_HOME|homeUrl|FOOTER_URL|C\.base|\.base)\b/;
export const OPERATOR_IN_STRING = /(?:['"\x60]|\^)(site|inurl|intitle|intext|allinurl|allintitle|filetype|related|cache):(?:\$\{|['"\x60]\s*\+|\\S)/i;
// R4 (HEAD 2026-12-12 16:41): a suggest-like address (suggestqueries, osjson, /complete/search, /AS/Suggestions, an /ac/? path) is allowed only on the EXEMPT lines
export const SUGGEST_LIKE = /(?:https?:)?\/\/[^\s'"`]*(?:suggestqueries|osjson\.aspx|\/complete\/search|\/AS\/Suggestions|\/ac\/\?)/i;
export const URL_AS_QUERY = /\b(?:typeQuery|googleTyped)\(\s*[\w.]+\s*,\s*[\w.]*(?:url|href|link|origin)[\w.]*\s*[,)]/i;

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

// BROWSE-GUARD2: an engine URL that reaches a navigate through a variable or a helper of the same file.
// INDIRECT_VERB adds the readers a variable is passed to; it never changes NAV_VERB. The work browser's page opener is left out on purpose:
// test-open-plain O5 holds it to vantage.mjs, and vantage's openTab refuses an engine address (same as NAV_VERB).
export const INDIRECT_VERB = new RegExp(NAV_VERB.source.slice(0, -1) + '|readPage\\(|newTab\\()');
const ASSIGN = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/;
const FUNC = /(?:\bfunction\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)|\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(([^)]*)\)\s*=>)/;
const word = (n, text) => new RegExp('(?<![\\w$.])' + n.replace(/\$/g, '\\$') + '(?![\\w$])').test(text);
const indent = (s) => s.match(/^\s*/)[0].length;
const isEngineLine = (s) => URL_LITERAL.test(s) || NAV_NAMED.test(s);

// pass 1 over one file's lines: tainted[i] = names holding an engine address at line i (the block of the assignment, at most 40 lines);
// helpers = names of functions whose body (next 12 lines) navigates one of their own parameters
function flow(lines, ex = []) {
  const tainted = lines.map(() => new Set());
  const helpers = new Set();
  lines.forEach((text, i) => {
    if (isComment(text) || ex.some((e) => text.includes(e.match))) return;   // an EXEMPT line holds no tainted address
    const a = text.match(ASSIGN);
    if (a && isEngineLine(text)) {
      const ind = indent(text);
      for (let j = i + 1; j < lines.length && j <= i + 40; j++) {
        if (lines[j].trim() && indent(lines[j]) < ind) break;
        tainted[j].add(a[1]);
      }
    }
    const f = text.match(FUNC);
    if (f) {
      const params = (f[2] ?? f[4] ?? '').split(',').map((p) => p.trim().replace(/^\.\.\./, '').split('=')[0].trim()).filter((p) => /^[A-Za-z_$][\w$]*$/.test(p));
      const body = lines.slice(i, i + 12);
      if (params.some((p) => body.some((b) => !isComment(b) && NAV_VERB.test(b) && word(p, b)))) helpers.add(f[1] ?? f[3]);
    }
  });
  return { tainted, helpers };
}

// -> [{ file, line, kind: 'R1'|'R2'|'R3', text }] (relative path with /). exempt: [{ file, match, reason }] skips a line of that file holding match
export function scan(root, { exempt = EXEMPT, dirs = SCAN_DIRS } = {}) {
  const found = [];
  for (const d of dirs) for (const abs of walk(path.join(root, d), [])) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    if (isTestFile(rel) || /(^|\/)lib-reach-engine\.mjs$|(^|\/)lib-browse-guard\.mjs$/.test(rel)) continue;
    const ex = exempt.filter((e) => e.file === rel);
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    const { tainted, helpers } = flow(lines, ex);
    lines.forEach((text, i) => {
      if (isComment(text) || ex.some((e) => text.includes(e.match))) return;
      const at = (kind) => found.push({ file: rel, line: i + 1, kind, text: text.trim().slice(0, 160) });
      const viaHelper = [...helpers].some((h) => new RegExp('(?<![\\w$.])' + h.replace(/\$/g, '\\$') + '\\(').test(text) && !FUNC.test(text));
      if (URL_LITERAL.test(text)) at(NAV_VERB.test(text) || viaHelper ? 'R1' : 'R2');
      else if (NAV_VERB.test(text) && NAV_NAMED.test(text)) at('R1');
      else if ((INDIRECT_VERB.test(text) && [...tainted[i]].some((n) => word(n, text))) || (viaHelper && [...tainted[i]].some((n) => word(n, text)))) at('R1');
      if (SUGGEST_LIKE.test(text)) at('R4');
      if (OPERATOR_IN_STRING.test(text) || URL_AS_QUERY.test(text)) at('R3');
    });
  }
  return found;
}

// the owner's exceptions: a line of file holding match is not a violation (reason = his words)
// NAMED REASON CLOUDFLARE_LOCAL_EDGE (owner 2026-12-13 05:14, via HEAD): a client's own site page that a Cloudflare wall blocks is re-read through the laptop's local Edge (no proxy; the debug Edge on 9333, our own tab only).
// The US exit is NOT tried for that page; the local-Edge read is the evidence and carries no quality mark. Code: lib-snapwall.mjs pathsFor / isCloudflare, snapshot-site.mjs gate. Test: test-snapwall.mjs C4, C6, C7.
// Owner's words: "if a site gets blocked by that cloudflare error that means it is due to the datacenter ip address so the only thing we need to do for those types is to use my local browser since it won't affect the quality of the data gathering"
export const CLOUDFLARE_LOCAL_EDGE = {
  quote: "if a site gets blocked by that cloudflare error that means it is due to the datacenter ip address so the only thing we need to do for those types is to use my local browser since it won't affect the quality of the data gathering",
  at: "2026-12-13 05:14",
  readOnlyBy: "the laptop's Edge with no proxy",
};
export const EXEMPT = [
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/google-local.mjs', match: 'tbm=map', reason: 'owner: the Google Maps tbm=map&pb= plain HTTP request is exempt (a plain request, no page, has not walled)' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/research-bing.mjs', match: 'ssl.bing.com/webmaster/api.svc', reason: 'HEAD 2026-12-12 13:56: the keyed Bing Webmaster API is an official API, not a search page' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/sitemap-submit.mjs', match: 'ssl.bing.com/webmaster/api.svc', reason: 'HEAD 2026-12-12 13:56: the keyed Bing Webmaster API is an official API, not a search page' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/measure-sources.mjs', match: 'ssl.bing.com/webmaster/api.svc', reason: 'HEAD 2026-12-12 13:56: the keyed Bing Webmaster API is an official API, not a search page' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources.mjs', match: 'google.com/complete/search', reason: 'owner 2026-12-12 16:52: OmniFrame network request - no browser, no results page, proven IP-independent 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources.mjs', match: 'osjson.aspx', reason: 'owner 2026-12-12 16:52: OmniFrame network request - no browser, no results page, proven IP-independent 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/stream-collect.mjs', match: 'google.com/complete/search', reason: 'owner 2026-12-12 16:52: OmniFrame network request - no browser, no results page, proven IP-independent 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/request-lane.mjs', match: 'google.com/complete/search', reason: 'owner 2026-12-12 16:52: OmniFrame network request - no browser, no results page, proven IP-independent 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/request-lane.mjs', match: 'osjson.aspx', reason: 'owner 2026-12-12 16:52: OmniFrame network request - no browser, no results page, proven IP-independent 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/mapsList.mjs', match: "'https://www.google.com/maps/search/'", reason: 'owner 2026-12-12 16:52: OmniFrame network request restore: master read at its own location (antidetect browser page at a built address with the point or geo in it), not a plain request' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/mapsList.mjs', match: "'?hl=en&gl=us'", reason: 'owner 2026-12-12 16:52: OmniFrame network request restore: master read at its own location (antidetect browser page at a built address with the point or geo in it), not a plain request' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources-extra.mjs', match: "trends.google.com/trends/explore", reason: 'owner 2026-12-12 16:52: OmniFrame network request restore: master read at its own location (antidetect browser page at a built address with the point or geo in it), not a plain request' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/us-browser-reader.mjs', match: "trends.google.com/trends/explore", reason: 'owner 2026-12-12 16:52: OmniFrame network request restore: the US Edge reads Trends at its explore address with the geo code and the term in it (068e4843), not a typed search' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/bing-local.mjs', match: 'bing.com/maps?q=', reason: 'owner 2026-12-12 16:52: OmniFrame network request, no browser, proven 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/scripts/request-lane.mjs', match: 'bing.com/maps/overlaybfpr', reason: 'owner 2026-12-12 16:52: OmniFrame network request, no browser, proven 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources-extra.mjs', match: 'bing.com/search?q=', reason: 'owner 2026-12-12 16:52: OmniFrame network request, no browser, proven 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources-extra.mjs', match: "indexFetch('site:' + d", reason: 'owner 2026-12-12 16:52: OmniFrame network request, no browser, proven 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/bing-local.mjs', match: "origin: 'https://www.bing.com'", reason: 'owner 2026-12-12 16:52: OmniFrame network request, no browser, proven 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/bing-local.mjs', match: "ctx.cookies('https://www.bing.com')", reason: 'owner 2026-12-12 16:52: OmniFrame network request, no browser, proven 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/bing-local.mjs', match: "https://www.bing.com/maps')", reason: 'owner 2026-12-12 16:52: OmniFrame network request, no browser, proven 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources-extra.mjs', match: "'curl.exe', ['-s', '-m', '25'", reason: 'owner 2026-12-12 16:52: OmniFrame network request, no browser, proven 2026-12-02' },
  { file: 'skills/programmatic-enterprise-web-performance/collector/src/sources-extra.mjs', match: "const TRENDS_HOST = 'https://trends.google.com';", reason: 'owner 2026-12-12 16:52: OmniFrame network request restore (CLAUDE.md rule 4, "Trends geo" among the restored network reads; HEAD 2026-12-13 17:18): the Google Trends widgetdata read (explore token, then comparedgeo) is a plain keyed data request through the US exit, not a search page' },
];

// a violation is pending when an entry names its file and a substring of its line
export const isPending = (v, pending) => pending.some((p) => p.file === v.file && v.text.includes(p.match));
