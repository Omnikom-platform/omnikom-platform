// / 2b (head 12:13): two guards on the words of the city and guide pages. They run in the build (after the claims), in
// proof/claims.test.mjs and in proof/rank-guard.test.mjs.
//  1. untaggedRanks(): a sentence that RANKS a city among the others, or compares it with a named city (the highest, the third lowest,
//     "than any other city", "except a city", "behind a city"), with no count tag ({{cities}}, {{valleys}}, {{set}}) in it. Such a
//     rank lives on a figure the monthly task or the census year changes, so it must be a tagged claim the claims check works out
//     (claims.mjs), or be cut. A hand-typed rank goes false with no check.
//  2. typedCounts(): the count of valleys or cities typed as a word or digit ("three valleys", "eleven cities", "all 22 cities")
//     where a {{valleys}} / {{cities}} tag belongs, so the count follows the data (places.mjs).
// Scope: seo-pages/{buy,sell,home-value,realtor,guides}/*.md, the front matter and the body, never the writer's notes after the last
// "---" line, plus the sentences of seo-pages/_shared-words.json.
import { ID } from './pack.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CITY } from './places.mjs';
import { PACK_DIR as HERE } from './pack.mjs';
export const GUARD_KINDS = ['buy', 'sell', 'home-value', 'realtor', 'guides'];
const SUP = 'highest|lowest|fastest|slowest|longest|shortest|largest|smallest|biggest|cheapest|fewest|strongest|weakest|busiest|quietest|dearest|oldest|newest|youngest|richest|poorest|widest|narrowest|quickest|most expensive|least expensive|most common|least common|most|least';
const ORD = 'second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth';
const nameRe = (own = '') => '(?:' + Object.values(CITY).map((c) => c.name).filter((n) => n !== own).sort((a, b) => b.length - a.length).join('|') + ')(?! Hills)';
const CTX = new RegExp('\\b(among|anywhere|any other|on this site|she sees|she serves|' + ID.person.first + ' (?:serves|covers)|of her|here|(?:the|these|her|other) cities)\\b', 'i');
const TAG = /\{\{(?:cities|Cities|valleys|Valleys|set)(?::n)?(?:@\d+)?\}\}/;
// own: the name of the page's own city (a sentence may name it freely; only the OTHER cities make a comparison)
export function rankOf(s, own = '') {
  const N = nameRe(own);
  const strong = new RegExp(`\\b(?:${ORD})[- ](?:${SUP})\\b|\\b(?:than|of)(?: in)? any (?:other )?(?:city|cities|town|place)\\b(?! average)|\\bexcept ${N}|\\b(?:newer|older|younger|higher|lower|faster|slower|cheaper|more|less|fewer|larger|smaller|bigger|longer|shorter) than\\b[^.]{0,30}${N}|\\b(?:behind|ahead of|level with|trails?|leads?|above|below) ${N}`, 'i').exec(s);
  if (strong) return strong[0];
  const weak = new RegExp(`\\bthe (?:${SUP})\\b`, 'i').exec(s);
  return weak && CTX.test(s) ? weak[0] : null;
}
const COUNT_RE = /\b(?:three|3)\s+valleys?\b|\b(?:all |her |the )?(?:eleven|11|twenty-two|twenty two|22)\s+cities\b|\b(?:all|her|the) (?:eleven|twenty-two)\b/i;
const sentences = (line) => line.split(/(?<=[.?!])\s+(?=[A-Z"{])/);
function* texts(dir) {
  for (const k of GUARD_KINDS) {
    const d = path.join(dir, k);
    if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).filter((f) => f.endsWith('.md') && !f.startsWith('_'))) {
      const t = fs.readFileSync(path.join(d, f), 'utf8').replace(/\r\n/g, '\n');
      const m = /^---\n([\s\S]*?)\n---\n/.exec(t), off = m ? m[0].split('\n').length - 1 : 0;
      let body = t.slice(m ? m[0].length : 0); const e = body.search(/^---$/m); if (e >= 0) body = body.slice(0, e);
      const lines = [...(m ? m[1].split('\n').map((l, i) => [l, i + 2]) : []), ...body.split('\n').map((l, i) => [l, i + off + 1])];
      for (const [line, no] of lines) if (line.trim() && !/^(#|Hero lede:|Then:|Placement:|form:|status:|url:|search:|keyword_row:|check_words:)/.test(line)) yield { where: `${k}/${f}:${no}`, line };
    }
  }
  const sh = path.join(dir, '_shared-words.json');
  if (fs.existsSync(sh)) for (const [id, e] of Object.entries(JSON.parse(fs.readFileSync(sh, 'utf8')))) yield { where: `_shared-words.json:${id}`, line: e.text };
}
const ownOf = (where) => { const m = /\/([a-z-]+)\.md:/.exec(where); return (m && CITY[m[1]]?.name) || ''; };
export function untaggedRanks(dir = path.join(HERE, 'seo-pages')) {
  const out = [];
  for (const { where, line } of texts(dir)) for (const s of sentences(line)) { if (TAG.test(s)) continue; const r = rankOf(s, ownOf(where)); if (r) out.push(`${where}: a rank or comparison with no count tag ("${r}"): tag it so the claims check reads it, or cut it: "${s.trim().slice(0, 160)}"`); }
  return out;
}
export function typedCounts(dir = path.join(HERE, 'seo-pages')) {
  const out = [];
  for (const { where, line } of texts(dir)) { const m = COUNT_RE.exec(line.replace(/\{\{[^}]*\}\}/g, '')); if (m) out.push(`${where}: a typed count ("${m[0]}"): use {{valleys}} or {{cities}}, so it follows the list: "${line.trim().slice(0, 140)}"`); }
  return out;
}
