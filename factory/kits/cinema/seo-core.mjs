import { T } from './pack.mjs';
// seo-core.mjs: the pure rules of the SEO/AEO/GEO fix (). Guarded by proof/seo-fix.test.mjs.
export const FAQ_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c', ndash: '\u2013', mdash: '\u2014', hellip: '\u2026' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (FAQ_ENT[e.toLowerCase()] ?? m));
const bare = h => h.replace(/<(script|style|template|svg)\b[\s\S]*?<\/\1>/gi, ' ');
// the visible text of a piece of HTML: tags dropped, entities decoded, one space between words
export const faqText = h => decode(bare(h).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// M1: the lastmod ledger fingerprints the text of <main> only. A menu, footer, script or asset-hash change moves no page's date;
// a change of the page's own words does. A page with no <main> (the 404) falls back to its whole body.
export const ledgerBody = html => { const m = /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(html); return faqText(m ? m[1] : html); };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = iso => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso); return m ? `${MONTHS[+m[2] - 1]} ${+m[3]}, ${m[1]}` : iso; };
export const BYLINE_MARK = '@@LEDGER@@';
// L1: the visible byline of a city page; its date is the ledger date, filled in by syncModified once the ledger is known
export const bylineHtml = (withDate = true) => `${T("seo_core.bylineHtml.s01", withDate ? `, updated <time class="byline-date" datetime="${BYLINE_MARK}">${BYLINE_MARK}</time>` : '')}`;
const JSON_UNSAFE = new RegExp('[<>&' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');
const safeJson = o => JSON.stringify(o).replace(JSON_UNSAFE, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const MODIFIED = new Set(['WebPage', 'BlogPosting', 'Article']);
// M1: JSON-LD dateModified, the article:modified_time meta and the byline date all carry the ledger date (the sitemap's lastmod)
export const syncModified = (html, iso) => html
  .replace(/(<script type="application\/ld\+json">)([\s\S]*?)(<\/script>)/g, (all, a, json, c) => {
    let j; try { j = JSON.parse(json); } catch { return all; }
    let hit = false;
    for (const n of (j['@graph'] || [j])) if ([].concat(n['@type']).some(x => MODIFIED.has(x))) { n.dateModified = iso; hit = true; }
    return hit ? a + safeJson(j) + c : all;
  })
  .replace(/(<meta property="article:modified_time" content=")[^"]*(")/, (m, a, b) => a + iso + b)
  .split(BYLINE_MARK + '</time>').join(longDate(iso) + '</time>').split(BYLINE_MARK).join(iso);

// H1: the opening hours of the HOURS constant ("Monday to Friday, 9 AM to 5 PM") as schema.org OpeningHoursSpecification
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function openingHoursOf(hours) {
  const m = /^(\w+day) to (\w+day), (\d{1,2}) (AM|PM) to (\d{1,2}) (AM|PM)$/.exec(String(hours).trim()), a = m && DAYS.indexOf(m[1]), b = m && DAYS.indexOf(m[2]);
  if (!m || a < 0 || b < a) throw new Error(`HOURS "${hours}" is not "<Day> to <Day>, <h> AM to <h> PM": openingHoursOf cannot read it`);
  const hh = (n, ap) => String((+n % 12) + (ap === 'PM' ? 12 : 0)).padStart(2, '0') + ':00';
  return { '@type': 'OpeningHoursSpecification', dayOfWeek: DAYS.slice(a, b + 1), opens: hh(m[3], m[4]), closes: hh(m[5], m[6]) };
}

// H2: every H2 that ends in "?" with the first plain paragraph after it (before the next H2): the visible question and answer.
// J3 G3 (2026-12-10): an answer that writes a signed percent ("-1.4%") is marked signed; it stays on the page but h2Questions leaves it
// out of the FAQPage, since programmatic-check.mjs G3 forbids signed percents in FAQ answers (proof/seo-fix.test.mjs checks both)
export const SIGNED_PCT = /(?:^|[^\w])[-+\u2212]\d[\d,]*(?:\.\d+)?%/;
export function h2QuestionsAll(body) {
  const out = [], re = /<h2\b[^>]*>([\s\S]*?)<\/h2>/g; let m;
  while ((m = re.exec(body))) {
    const q = faqText(m[1]); if (!q.endsWith('?')) continue;
    const rest = body.slice(m.index + m[0].length), stop = rest.search(/<h2\b/), seg = stop < 0 ? rest : rest.slice(0, stop);
    const p = /<p\b(?![^>]*class="[^"]*\b(?:src-note|eyebrow)\b)[^>]*>([\s\S]*?)<\/p>/.exec(seg), a = p ? faqText(p[1]) : '';
    if (a) out.push({ q, a, signed: SIGNED_PCT.test(a) });
  }
  return out;
}
export const h2Questions = (body) => h2QuestionsAll(body).filter((x) => !x.signed).map(({ q, a }) => ({ q, a }));

// M2: the posts the journal hub lists = its cards (allp) plus the blog pages its Guides chips link to that are not cards already
export const hubUrls = (allp, bandUrls = []) => [...new Set(allp.map(p => 'blog/' + p.slug).concat(bandUrls.map(u => String(u).replace(/^\/+|\/+$/g, '')).filter(u => /^blog\/[a-z0-9-]+$/.test(u))))];
// L2: the posts of a city beyond the cards its page shows: listed as links so no post has fewer inbound links than its city gives it
export const restOfPosts = (posts, shown = 3) => posts.slice(shown);

// M3: the text of a page's <main> as markdown for llms-full.txt (headings as #, paragraphs and list items as lines)
export function mainMarkdown(html) {
  const m = /<main\b[^>]*>([\s\S]*?)<\/main>/.exec(html); if (!m) return '';
  let h = bare(m[1]).replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n\n${'#'.repeat(Math.min(6, +n))} ${faqText(t)}\n\n`);
  h = h.replace(/<li\b[^>]*>/gi, '\n- ').replace(/<\/(p|div|section|ul|ol|dl|dd|dt|tr|details|summary|figure|figcaption|blockquote|article|nav|aside|li)>|<br\s*\/?>/gi, '\n\n');
  return decode(h.replace(/<[^>]+>/g, '')).split('\n').map(l => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
