// The doorway gate (book: build gates): the pages of one programmatic family (one page type bound to a value, e.g. a city guide per
// city) must not be the same page with the city swapped. Google's spam policies name these doorway pages ("substantially similar pages
// ... targeted at specific regions or cities"). It needs all pages of a family at once, so it runs after the per-page gates (site.mjs).
// The measure is the audit's own (head-of-operations audit script analyze.mjs, frameShare and template sentences), ported unchanged:
//   text      the page's <main> with its forms removed, tags to spaces, entities decoded
//   frame     5-word shingles of the text with every bound value of the family (the city names, their variants) and every number masked;
//             frame share of two pages = shared shingles / the smaller page's shingles
//   sentence  a sentence of 6+ words, masked the same way, counted once per page
// checkFamilies(pages: [{ path, family, bound, text }], { allow }) -> [{ gate, msg }]. allow: the design's required wording ([{ text, reason }],
// design.mjs): a sentence equal to an entry's text (masked the same way) is not counted by the sentence check; nothing else is exempt. bound: a string or a list of strings; a page with no bound
// value is in no family; a family of one passes. msg starts with the page path(s), as the per-page gates' lines do.
export const FAMILY_GATES = ['family-frame', 'family-sentence'];
export const FRAME_LIMIT = 0.2;        // a pair at or above this share fails
export const SENTENCE_PAGES = 3;       // a masked sentence on this many pages of one family fails

const dec = (s) => s.replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&lsquo;|\u2019|\u2018/g, "'").replace(/&quot;|&ldquo;|&rdquo;|\u201c|\u201d/g, '"').replace(/&nbsp;/g, ' ')
  .replace(/&mdash;|\u2014/g, ' - ').replace(/&ndash;|\u2013/g, '-').replace(/&[a-z#0-9]+;/g, ' ');
const textOf = (h) => dec(h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<svg[\s\S]*?<\/svg>/gi, ' ')
  .replace(/<(br|p|div|li|h[1-6]|section|tr|td|th|dt|dd|figcaption|blockquote)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim();
const words = (t) => (t.toLowerCase().match(/[a-z0-9$%][a-z0-9$%'.,-]*/g) || []).map((w) => w.replace(/[.,]+$/, ''));
const shingles = (ws, k = 5) => { const S = new Set(); for (let i = 0; i + k <= ws.length; i++) S.add(ws.slice(i, i + k).join(' ')); return S; };
const maskWith = (terms) => (t) => { let s = t.toLowerCase(); for (const c of terms) s = s.split(c).join(' CITY '); return s.replace(/\$?\d[\d,.]*%?/g, ' NUM '); };
const sentencesOf = (t) => t.split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).filter((s) => s.split(' ').length >= 6);

// the text the gate reads from a built page: its <main>, forms removed
export function pageText(html) {
  const m = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  return textOf((m ? m[1] : html).replace(/<form[\s\S]*?<\/form>/gi, ' '));
}

// the build's pages -> the gate's input: contract pages bound to a row; family = the page type; bound = the slug, the slug with spaces,
// and the bound row's title field (cols: the merged collections)
export function familyPages(pages, contract, cols) {
  return pages.filter((p) => p.kind === 'page' && p.bind).map((p) => {
    const coll = ((contract.pageTypes || {})[p.type] || {}).bind;
    const tf = coll && cols[coll] && cols[coll].titleField;
    const title = p.bound && tf && typeof p.bound[tf] === 'string' ? p.bound[tf] : null;
    return { path: p.path, family: p.type, bound: [p.bind, p.bind.replace(/-/g, ' '), title].filter(Boolean), text: pageText(p.html) };
  });
}

export function checkFamilies(pages, { allow = [] } = {}) {
  const out = [];
  const fams = new Map();
  for (const p of pages) {
    const b = [].concat(p.bound ?? []).filter((x) => typeof x === 'string' && x.trim());
    if (!b.length || !p.family) continue;
    if (!fams.has(p.family)) fams.set(p.family, []);
    fams.get(p.family).push({ ...p, b });
  }
  for (const [fam, ps] of fams) {
    if (ps.length < 2) continue;
    const terms = [...new Set(ps.flatMap((p) => p.b.map((x) => x.toLowerCase().trim())))].sort((x, y) => y.length - x.length);
    const mask = maskWith(terms);
    for (const p of ps) p.msh = shingles(words(mask(p.text)));
    for (let i = 0; i < ps.length; i++) for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], c = ps[j];
      let n = 0; for (const s of a.msh) if (c.msh.has(s)) n++;
      const share = +(n / Math.min(a.msh.size, c.msh.size) || 0).toFixed(3);
      if (share >= FRAME_LIMIT) out.push({ gate: 'family-frame', msg: `${a.path} ${c.path}: frame share ${share.toFixed(3)} in family ${fam} (the limit is below ${FRAME_LIMIT.toFixed(2)}): the pages are the same text with the place swapped` });
    }
    const allowed = new Set(allow.flatMap((e) => [e.text, ...sentencesOf(e.text)]).map((x) => mask(x).replace(/\s+/g, ' ').trim()));
    const seen = new Map();
    for (const p of ps) for (const s of new Set(sentencesOf(p.text).map((x) => mask(x).replace(/\s+/g, ' ').trim()))) { if (!seen.has(s)) seen.set(s, new Set()); seen.get(s).add(p.path); }
    for (const [s, on] of seen) if (on.size >= SENTENCE_PAGES && !allowed.has(s)) out.push({ gate: 'family-sentence', msg: `${[...on].join(' ')}: one sentence is on ${on.size} of ${ps.length} pages of family ${fam}: "${s.slice(0, 160)}"` });
  }
  return out;
}
