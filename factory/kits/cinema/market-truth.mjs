// the truth check. Every rank phrase ("the third highest") and every comparison with
// another city ("behind a city", "more than a city", "between X and Y", "level with X") a market post prints is worked out
// again from the month's data file (data/market-months/<YYYY-MM>.json) on the PRINTED figures (fmtFact), so a tie the reader
// sees (3.1 and 3.1) can never be told as an order. Also: no signed figure after "by" ("by -5.0%"), no signed figure before
// "days" ("+1 days"), "1 day", and "a"/"an" by the sound of the next word ("an October"). Used by the MARKET-POSTS gate
// (proof/market-posts.test.mjs, on the built page) and by market-posts.mjs before it writes a post (on the generated text).
import { fmtFact } from './seo-pages.mjs';

const dig = (o, k) => k.split('.').reduce((v, x) => (v != null && typeof v === 'object' && Object.hasOwn(v, x) ? v[x] : undefined), o);
// past twelve, for a list of up to thirty cities
const ORDS = ['second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth', 'twentieth', 'twenty-first', 'twenty-second', 'twenty-third', 'twenty-fourth', 'twenty-fifth', 'twenty-sixth', 'twenty-seventh', 'twenty-eighth', 'twenty-ninth', 'thirtieth'];
// rank words: +1 = the end of the larger value, -1 = the end of the smaller value
export const RANK_WORDS = {
  'most expensive': 1, 'least expensive': -1, 'most common': 1, 'least common': -1, 'most frequent': 1, 'least frequent': -1,
  highest: 1, lowest: -1, cheapest: -1, longest: 1, shortest: -1, slowest: 1, fastest: -1, quickest: -1, strongest: 1, weakest: -1,
  closest: 1, nearest: 1, furthest: -1, narrowest: 1, widest: -1, largest: 1, smallest: -1, busiest: 1, quietest: -1,
  deepest: 1, thinnest: -1, dearest: 1, biggest: 1, most: 1, fewest: -1, least: -1,
};
const SUP = Object.keys(RANK_WORDS).sort((a, b) => b.length - a.length).map((w) => w.replace(/ /g, '\\s+')).join('|');
// a change measure has a sign: its rank words are told with "rose" or "fell" ("rose the most", "fell the least"), and the verb must
// agree with the sign of the printed figure; the same words without a verb ("the highest change ... down") are never accepted there
export const CHANGE_KEYS = ['zhviChange1y', 'zhviChange5y', 'redfin.homesSoldYoYpct'];
const RANK_RE = new RegExp('(?:\\b(rose|fell)\\s+)?\\bthe\\s+(?:(' + ORDS.join('|') + ')\\s+)?(' + SUP + ')\\b', 'gi');
const ZERO_RE = /\bdid not change\b/gi;
const NUMW = 'two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:-(?:one|two|three|four|five|six|seven|eight|nine))?|thirty';
const CONTEXT = new RegExp('\\b(?:cities|group|among|on this site|on this list|on the list|of all|across the|ranks?|ranked|places|sits|lands|stands|holds|comes|of (?:the )?(?:' + NUMW + '))\\b', 'i');
// which measure a sentence speaks of; first match wins; none: the sentences before it in the same paragraph
export const MEASURES = [
  ['zhviChange5y', /five-year|over five years/i],
  ['redfin.homesSoldYoYpct', /change in homes sold|sales change|in homes sold from last year/i],
  ['redfin.shareSoldAboveListPct', /over[- ]asking|over[- ]list|above list|above (?:the )?asking|beat their list|more than (?:the |they )?ask|sold over|went over list/i],
  ['zhviChange1y', /one-year|over one year|annual|yearly|twelve-month|over the year|year's change|change over the year/i],
  ['belowPeakPct', /peak|\brecords?\b|\bon record\b|its high|highest month|from the top|gap to/i],
  ['redfin.monthsOfSupply', /supply|stock|homes for sale|what is listed/i],
  ['redfin.medianDaysOnMarket', /\bdays?\b|speed|pace|time to sell|\bwait\b|slowest|fastest|quickest/i],
  ['redfin.homesSold', /closings|closed sales|volume|number of (?:sales|homes sold)|homes sold|busiest|quietest|count of sales|sales count|sales recorded|recorded sales/i],
  ['redfin.saleToListPct', /asking|sale-to-list|list price|against list|final to asking/i],
  ['redfin.medianSale', /median/i],
  ['zhvi', /index|value|dearest|expensive|cost/i],
];
// comparisons with a named city X (Y): what they say about X's printed figure against this city's
const REL = [
  ['between', 'between X and Y'],
  ['level', 'level with X(?:(?:, | and )X)*'], ['level', 'X(?:(?:, | and )X)* (?:is |are )?level with'], ['level', 'the same (?:figure |place )?as X'], ['level', 'X (?:shows?|prints?|has|have|shares?) the same'],
  ['up', 'X (?:comes in |one place |a place |one step |a step )?(?:above|higher)(?: it)?\\b'], ['down', 'X (?:one place |a place |one step |a step )?below(?: it)?\\b'],
  ['down', 'X (?:is )?the (?:closest|nearest) city (?:beneath|below) it'], ['down', 'X (?:is )?the next (?:city|one) down'], ['down', 'the (?:step|next one) down is X'],
  ['up', 'X (?:is )?the next (?:city|one) up'], ['up', 'the (?:step|next one) up is X'],
  ['up', 'only X and the cities above it'], ['up', 'X (?:had|saw) more'], ['up', 'X is nearer'], ['down', 'X (?:is )?further off'],
  ['down', 'X (?:is )?the next one (?:quicker|faster)'], ['down', 'X recording fewer sales'], ['up', 'a step quicker than X'], ['up', 'wider than the gap in X'],
  ['up', 'less than X'], ['down', 'more than X'], ['up', '(?:under|below|beneath) X'], ['down', '(?:one place |a place |one step |a step )?above X'],
  ['toward', 'behind X'], ['toward', 'X leads it'], ['away', '(?:ahead of|in front of) X'], ['away', 'X trails it'],
];
const ORD_N = (o) => (o ? ORDS.indexOf(o.toLowerCase()) + 2 : 1);
// "a"/"an": a vowel sound (October, eleven, 8, 11, 18, hour) takes "an"; one, uni-, use, euro take "a"
const VOWEL = (w) => /^(?:[aeio]|u(?!ni|s[aeiou]|r[aeiou]|ti|bi)|8|11\b|11[,\d]{0,1}\b|18\b|hour|honest)/i.test(w) && !/^(?:one|once|eu|uni|use|usu)/i.test(w);
export const articleOf = (w) => (VOWEL(w) ? 'an' : 'a') + ' ' + w;

export function formatProblems(t) {
  const out = [];
  for (const m of t.matchAll(/\bby [+-]\d[\d,.]*%?/g)) out.push('a signed figure after "by": "' + m[0] + '" (the direction word gives the sign; print the size)');
  for (const m of t.matchAll(/[+-]\d[\d,.]*\s+days?\b/g)) out.push('a signed figure before "days": "' + m[0] + '"');
  for (const m of t.matchAll(/(?<![\d.,])1 days\b/g)) out.push('"' + m[0] + '": one day is "1 day"');
  for (const m of t.matchAll(/(?<![\d.,])(?:0|[2-9]|\d{2,}) day\b/g)) out.push('"' + m[0] + '": more than one day is "days"');
  for (const m of t.matchAll(/\b([Aa]n?) ([A-Za-z0-9][\w-]*)/g)) {
    const want = VOWEL(m[2]) ? 'an' : 'a';
    if (m[1].toLowerCase() !== want) out.push('"' + m[0] + '": "' + want + '" before "' + m[2] + '"');
  }
  return out;
}

// the printed figure of each city for a measure, as a number ("$1,360,455" -> 1360455, "-6.3%" -> -6.3)
export function printed(snap, k) {
  const out = {};
  for (const [c, o] of Object.entries(snap.cities)) {
    const v = dig(o, k); if (typeof v !== 'number') continue;
    out[c] = Number(fmtFact({ path: k, value: v, unit: '' }).replace(/[$,%+]/g, ''));
  }
  return out;
}
const sentencesOf = (p) => p.replace(/\s+/g, ' ').trim().split(/(?<=[.?:;])\s+(?=[A-Z$+\-\d])/);

// paras: the post's paragraphs as plain text (figures printed); returns { fails, ranks, rels }
export function truthProblems(paras, city, snap) {
  const fails = [], names = {}, cnt = { ranks: 0, rels: 0 };
  for (const [c, o] of Object.entries(snap.cities)) names[o.name] = c;
  const own = snap.cities[city]?.name;
  const others = Object.keys(names).filter((n) => n !== own).sort((a, b) => b.length - a.length).map((n) => n.replace(/ /g, '\\s+'));
  const X = '(' + others.join('|') + ')';
  const rels = REL.map(([kind, s]) => [kind, new RegExp('\\b' + s.replace(/X/g, X).replace('Y', X) + '(?![\\w])', 'g')]);
  const nameOf = (s) => names[s.replace(/\s+/g, ' ')];
  for (const para of paras) {
    for (const e of formatProblems(para)) fails.push(e);
    let lastKey = null, lastDir = 0;
    for (const sen of sentencesOf(para)) {
      const hit = MEASURES.find(([, re]) => re.test(sen));
      const key = hit ? hit[0] : lastKey;
      if (hit) lastKey = hit[0];
      let rest = sen; const found = [];
      for (const [kind, re] of rels) {
        rest = rest.replace(re, (m, ...g) => { found.push({ kind, xs: g.filter((v) => typeof v === 'string' && nameOf(v)).map(nameOf), all: [...m.matchAll(new RegExp(X, 'g'))].map((q) => nameOf(q[1])), m }); return ' \u00a7 '; });
      }
      const left = others.length ? rest.match(new RegExp('\\b' + X + '\\b')) : null;
      if (left) fails.push('a comparison with ' + left[1] + ' the check cannot read: "' + sen + '"');
      const ranks = [];
      if (CONTEXT.test(sen)) {
        for (const m of rest.matchAll(RANK_RE)) { const verb = m[1] && m[1].toLowerCase(), base = RANK_WORDS[m[3].toLowerCase().replace(/\s+/g, ' ')]; ranks.push({ n: ORD_N(m[2]), d: verb === 'fell' ? -base : base, verb, m: m[0] }); }
        for (const m of rest.matchAll(ZERO_RE)) ranks.push({ zero: true, m: m[0] });
      }
      if (!ranks.length && !found.length) continue;
      if (!key) { fails.push('a rank or comparison with no measure the check can name: "' + sen + '"'); continue; }
      const pv = printed(snap, key), mine = pv[city];
      if (typeof mine !== 'number') { fails.push(key + ' has no figure for ' + city + ': "' + sen + '"'); continue; }
      const vals = Object.values(pv), ties = Object.keys(pv).filter((c) => c !== city && pv[c] === mine);
      for (const r of ranks) {
        cnt.ranks++;
        const isChange = CHANGE_KEYS.includes(key);
        if (r.zero) { if (!isChange || mine !== 0) fails.push('"' + r.m + '" on ' + key + ': the printed figure of ' + city + ' is ' + mine + ', not 0: "' + sen + '"'); }
        else if (r.verb && !isChange) { fails.push('"' + r.m + '" on ' + key + ': a measure that has no sign is not told with rose or fell: "' + sen + '"'); continue; }
        else if (!r.verb && isChange) { fails.push('"' + r.m + '" on ' + key + ': a change has a sign, so its rank is told with rose or fell and the figure\'s own sign, not "' + r.m + '" alone: "' + sen + '"'); continue; }
        else if (r.verb && (r.verb === 'rose' ? mine <= 0 : mine >= 0)) { fails.push('"' + r.m + '" on ' + key + ': the printed figure of ' + city + ' is ' + mine + ' (' + (mine > 0 ? 'up' : mine < 0 ? 'down' : 'no change') + '), not ' + (r.verb === 'rose' ? 'up' : 'down') + ': "' + sen + '"'); continue; }
        const want = 1 + vals.filter((v) => (r.d > 0 ? v > mine : v < mine)).length;
        if (!r.zero && r.n !== want) fails.push('"' + r.m + '" on ' + key + ': the printed figures make ' + city + ' number ' + want + ' from that end, not ' + r.n + ': "' + sen + '"');
        if (ties.length) {
          const tn = ties.map((c) => snap.cities[c].name);
          if (!(/level with|the same/.test(para) && tn.every((n) => para.includes(n)))) fails.push('"' + r.m + '" on ' + key + ': ' + city + ' prints the same figure as ' + tn.join(', ') + ' and the paragraph does not say they are level: "' + sen + '"');
        }
      }
      const up = vals.filter((v) => v > mine).sort((a, b) => a - b)[0], down = vals.filter((v) => v < mine).sort((a, b) => b - a)[0];
      const dir = ranks.length ? ranks[ranks.length - 1].d : lastDir;
      if (ranks.length) lastDir = dir;
      for (const f of found) {
        cnt.rels++;
        const xs = f.all.filter(Boolean);
        const shares = (c) => Object.keys(pv).filter((o) => o !== c && o !== city && pv[o] === pv[c]);
        if (f.kind === 'level') { for (const c of xs) if (pv[c] !== mine) fails.push('"' + f.m + '" on ' + key + ': ' + c + ' prints ' + pv[c] + ', ' + city + ' ' + mine + ': "' + sen + '"'); continue; }
        if (f.kind === 'between') {
          const [a, b] = xs, okA = (pv[a] === up && pv[b] === down) || (pv[a] === down && pv[b] === up);
          if (!okA) fails.push('"' + f.m + '" on ' + key + ': the printed neighbours of ' + city + ' (' + mine + ') are ' + up + ' and ' + down + ', not ' + pv[a] + ' and ' + pv[b] + ': "' + sen + '"');
          for (const c of [a, b]) if (shares(c).length) fails.push('"' + f.m + '" on ' + key + ': ' + c + ' shares its printed figure with ' + shares(c).join(', ') + ', so it is not one place away: "' + sen + '"');
          continue;
        }
        let side = f.kind;
        if (side === 'toward' || side === 'away') {
          if (!dir) { fails.push('"' + f.m + '" with no rank in the sentence: behind/ahead of has no direction: "' + sen + '"'); continue; }
          side = (side === 'toward') === (dir > 0) ? 'up' : 'down';
        }
        const c = xs[0], want = side === 'up' ? up : down;
        if (pv[c] === mine) fails.push('"' + f.m + '" on ' + key + ': ' + c + ' and ' + city + ' both print ' + mine + ', a tie told as an order: "' + sen + '"');
        else if (pv[c] !== want) fails.push('"' + f.m + '" on ' + key + ': ' + c + ' prints ' + pv[c] + ', but the next city ' + side + ' from ' + city + ' (' + mine + ') prints ' + want + ': "' + sen + '"');
        else if (shares(c).length) fails.push('"' + f.m + '" on ' + key + ': ' + c + ' shares its printed figure with ' + shares(c).join(', ') + ', so it is not one place away: "' + sen + '"');
      }
    }
  }
  return { fails, ...cnt };
}

// the paragraphs of a built post: the dek and every <p> of the article body (the source note left out)
export function paragraphsOfHtml(h, text) {
  const i = h.indexOf('class="prose art-body"'), j = h.indexOf('<aside class="art-side"', i);
  const body = i < 0 ? '' : h.slice(i, j < 0 ? undefined : j);
  const dek = (h.match(/<p class="art-dek"[^>]*>[\s\S]*?<\/p>/) || [])[0] || '';
  return [dek, ...[...body.matchAll(/<p(?![^>]*src-note)[^>]*>[\s\S]*?<\/p>/g)].map((m) => m[0])].filter(Boolean).map(text);
}
// the paragraphs of a generated post (market-posts.mjs postOf): tokens printed as the site prints them, links as their words
export function paragraphsOfPost(p, city, snap) {
  const c = snap.cities[city];
  const fill = (t) => t.replace(/\{\{fact:(?:([a-z][a-z-]*)@)?([A-Za-z0-9_.]+)(\|abs)?\}\}/g, (_, own, k, abs) => { const v = dig(own ? snap.cities[own] : c, k); const s = fmtFact({ path: k, value: abs && typeof v === 'number' ? Math.abs(v) : v, unit: '' }); return abs ? s.replace(/^[+-]/, '') : s; })
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  return [p.lede, ...p.blocks.filter((b) => !b.startsWith('## ') && !b.startsWith('|'))].map(fill);
}

// ONE post on all the cities. The first city named in a sentence is that sentence's subject, and the sentence
// runs through the same rank and comparison rules as truthProblems (no second judge, no copy of the rules). A sentence that names
// no city may not hold a rank or a comparison (nothing to judge it against).
export function truthProblemsAll(paras, snap) {
  const names = {}; for (const [c, o] of Object.entries(snap.cities)) names[o.name] = c;
  const any = new RegExp('\\b(' + Object.keys(names).sort((a, b) => b.length - a.length).map((n) => n.replace(/ /g, '\\s+')).join('|') + ')\\b');
  const fails = [], cnt = { ranks: 0, rels: 0 };
  for (const para of paras) for (const e of formatProblems(para)) fails.push(e);
  for (const para of paras) for (const sen of sentencesOf(para)) {
    const m = any.exec(sen);
    if (!m) { if (CONTEXT.test(sen) && RANK_RE.test((RANK_RE.lastIndex = 0, sen))) fails.push('a rank with no city named in the sentence: "' + sen + '"'); RANK_RE.lastIndex = 0; continue; }
    const r = truthProblems([sen], names[m[1].replace(/\s+/g, ' ')], snap);
    for (const e of r.fails) if (!/^(?:a signed figure|"?\d|an? )/.test(e) || true) fails.push(e);
    cnt.ranks += r.ranks; cnt.rels += r.rels;
  }
  return { fails: [...new Set(fails)], ...cnt };
}

// the city table of a built post: every row is one city (its name in the first cell), every other cell a data-fact span whose
// text is the printed figure of that city for that measure and whose data-city is the row's city
export function tableProblems(html, snap) {
  const fails = [], names = {}; let cells = 0;
  for (const [c, o] of Object.entries(snap.cities)) names[o.name] = c;
  const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, ' ').trim();
  const seen = new Set();
  const tab = /<div class="art-table[^"]*"><table>[\s\S]*?<\/table><\/div>/.exec(html);
  if (!tab) return { fails: ['no city table (div.art-table) in the post'], cells };
  for (const tr of tab[0].match(/<tr>(?:(?!<\/tr>)[\s\S])*<\/tr>/g) || []) {
    const tds = tr.match(/<td[\s\S]*?<\/td>/g);
    if (!tds) continue;
    const city = names[plain(tds[0])];
    if (!city) { fails.push('a table row names no city of the month: "' + plain(tds[0]) + '"'); continue; }
    if (seen.has(city)) fails.push('city ' + city + ' is in the table twice');
    seen.add(city);
    for (const td of tds.slice(1)) {
      const sp0 = /<span data-fact="([^"]+)"([^>]*)>([^<]*)<\/span>/.exec(td), sp = sp0 && [sp0[0], sp0[1], (/ data-city="([^"]*)"/.exec(sp0[2]) || [])[1], sp0[3]];
      if (!sp) { fails.push(city + ': a table cell holds no figure span'); continue; }
      cells++;
      const [, k, dc, text] = sp, v = dig(snap.cities[city], k);
      if (typeof v !== 'number') { fails.push(city + ': ' + k + ' has no figure in the month file'); continue; }
      const want = fmtFact({ path: k, value: v, unit: '' });
      if (dc !== city) fails.push(city + ': the ' + k + ' cell names city "' + dc + '"');
      if (text.trim() !== want) fails.push(city + ': the ' + k + ' cell prints ' + text.trim() + ', the month file prints ' + want);
    }
  }
  for (const c of Object.keys(snap.cities)) if (!seen.has(c)) fails.push('city ' + c + ' has no row in the table');
  return { fails, cells };
}
