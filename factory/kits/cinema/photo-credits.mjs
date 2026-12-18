import { T } from './pack.mjs';
// which open photos a page shows, which of them large, and the one page /photo-credits/ that credits them all.
// Pure (no build state): lib.mjs writes the pages with it, proof/photo-credit.test.mjs checks a built folder with it.
// A page names inline only the photos it shows large (its own hero or band: a container class in LARGE_CLASS inside <main>);
// the small pictures (the menu's city thumbnails, the city and post cards) are credited on /photo-credits/ and nowhere else.
import { creditText } from './city-photos.mjs';

export const CREDITS_FILE = 'photo-credits/index.html';
export const PIC_SHOWN = /site-media\/(?:graded\/|phone\/)?([a-z]\/[A-Za-z0-9._-]+?)-(?:\d+(?:-\d+)?|ink)\.(?:jpe?g|png|webp|avif)/g;
export const LARGE_CLASS = new Set(['phero-media', 'cta-media', 'gband-media', 'art-media', 'art-fig', 'frame', 'split-media', 'value-media']);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const shownKeys = (html) => { const s = new Set(); for (const m of html.matchAll(PIC_SHOWN)) s.add(m[1]); return s; };
// the keys of the pictures inside <main> whose container (up to three tags above the <picture>) is a large one
export function largeKeys(html) {
  const a = html.indexOf('<main'), b = html.indexOf('</main>'), out = new Set();
  if (a < 0) return out;
  const main = html.slice(a, b < 0 ? html.length : b);
  for (const m of main.matchAll(/<\w+ class="([^"]*)"[^>]*>(?:<(?!picture)[^>]*>){0,3}<picture[^>]*>(?:<source[^>]*>)*<img\b([^>]*)>/g)) {
    if (!m[1].split(/\s+/).some((c) => LARGE_CLASS.has(c))) continue;
    for (const k of shownKeys(m[2])) out.add(k);
  }
  return out;
}
// the block at the foot of a page's <main>: the credit of each large photo not already printed on the page, then the link to the one credits page
export function inlineCredit(html, r, credited) {
  const items = [];
  for (const k of largeKeys(html)) { const e = credited[k]; if (!e) continue; const t = creditText(e); if (t && !html.includes(t)) items.push(`${esc(e.alt || '')}: ${t}`); }
  const link = `<a href="${r}photo-credits/">${items.length ? 'all photo credits' : 'Photo credits'}</a>`;
  return `<div class="wrap pic-credits"><p class="src-note">${items.length ? `${items.join('; ')}; ` : ''}${link}</p></div>`;
}
// the body of /photo-credits/: one row per photo the built site shows (keys: the sorted keys shown anywhere), TASL: title, author and source, licence link, modified
export function creditsMain(r, keys, credited) {
  const rows = keys.filter((k) => credited[k] && creditText(credited[k])).map((k) => `<li data-photo="${esc(k)}"><span class="pcr-t">${esc(credited[k].alt || '')}</span> ${creditText(credited[k])}</li>`);
  return `<section class="ihead" aria-labelledby="h1">
  <div class="wrap"><h1 id="h1" class="ihead-h" data-r="hero">Photo credits</h1><p class="ihead-lede" data-r="up">${T("photo_credits.rows.s01")}</p></div>
</section>
<section class="sec"><div class="wrap"><ul class="pcr-list">
${rows.join('\n')}
</ul></div></section>`;
}
// the checks on a built folder. files: Map file -> html. credited: key -> entry (the table and the cities). Returns the problems.
export function creditProblems(files, credited) {
  const bad = [], cp = files.get(CREDITS_FILE);
  const shown = new Set();
  for (const [f, html] of files) { if (f === CREDITS_FILE) continue; for (const k of shownKeys(html)) if (credited[k]) shown.add(k); }
  if (cp === undefined) return ['no ' + CREDITS_FILE + ' page'];
  if (!/<meta name="robots" content="noindex/.test(cp)) bad.push(CREDITS_FILE + ' is not noindex');
  const rows = new Map([...cp.matchAll(/<li data-photo="([^"]+)">([\s\S]*?)<\/li>/g)].map((m) => [m[1], m[2]]));
  for (const k of shown) { const t = creditText(credited[k]); if (!rows.has(k)) bad.push(CREDITS_FILE + ' does not name ' + k + ', which the site shows'); else if (!rows.get(k).includes(t)) bad.push(CREDITS_FILE + ' row ' + k + ' lacks its credit, licence link and source'); }
  for (const k of rows.keys()) if (!shown.has(k)) bad.push(CREDITS_FILE + ' lists ' + k + ', which no page shows');
  for (const [f, html] of files) {
    if (f === CREDITS_FILE) continue;
    const pc = (html.match(/<div class="wrap pic-credits">[\s\S]*?<\/div>/) || [''])[0], large = largeKeys(html);
    if (shownKeys(html).size && !/href="(?:\.\.\/)*\/?photo-credits\/"/.test(pc)) bad.push(f + ' has no link to photo-credits');
    for (const k of large) if (credited[k] && !html.includes(creditText(credited[k]))) bad.push(f + ' shows ' + k + ' large without its own credit');
    for (const [k, e] of Object.entries(credited)) if (!large.has(k) && creditText(e) && pc.includes(creditText(e))) bad.push(f + ' names ' + k + ' inline, but shows it small');
  }
  return bad;
}
