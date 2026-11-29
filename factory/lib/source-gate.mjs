// The source gate (VE-PL row P2, book: build gates): every figure on a generated page carries a source link in its section, or the build
// stops. The audit found blog posts full of numbers with no outbound link (head-of-operations audit row A8, measure in analyze.mjs).
//   text      the page's <main> with its forms removed, read by family-gate.mjs pageText() (one helper for both gates)
//   section   each <section> element of <main> is one section; the rest of <main> is cut at every <h2> (the part before the first <h2> is "(top)");
//             a section's heading is its first <h2>, else "(top)"
//   figure    a sentence of 6+ words (a word holds a letter or a digit, so a "·" between card facts is no word) that still holds a digit once
//             these are taken out: a phone number, the site's own phone and address strings (nap), anything inside <address>, a date, a time,
//             a year, opening hours, a 7-digit local phone, a list ordinal at the start ("1." or "1)"). No price is exempt: the contract has no
//             field that marks a price as the client's own service price. Read narrowly (fix 1, head ruling on the review): a 19xx/20xx number is
//             a year only after in, since, by, from, until, of, a month name or the copyright sign, or as "2019-2024" or "(2024)" ("sold 2000
//             homes" is a figure); month + number is a date only for 1-31 not followed by a plural word or a unit ("In March 25 homes sold" is a
//             figure); a range of hours needs am/pm, a weekday or "open" before it, or on/daily/every/each/a weekday after it; a 7-digit phone
//             is not followed by a plural word, a unit or "%" ("400-1200 square feet" is a figure)
//   source    an <a href> in the same section whose origin is http(s) and is not the business's own: not the site's domain or the client's domain
//             under any subdomain (www included), not one of its own profile URLs (settings socials, the agent node's sameAs); tel: and mailto:
//             are not sources
//   scope     every page but the 404, except the records of a thing for sale or rent (listingPage): the item pages of a collection whose
//             schemaType is in LISTING_TYPES and its list pages (bound to no row, every feed shows such a collection, the rest headings only); their
//             numbers (price, beds, baths) are the record's own fields, not claims. Contract pages and every other collection stay gated.
// checkSources({ html, path, origin, nap, domains, profiles }) -> [{ gate: 'source-link', msg }]; msg starts with the page path, as the doorway gate's lines do.
import { pageText } from './family-gate.mjs';

export const SOURCE_GATES = ['source-link'];
export const MIN_WORDS = 6;
export const LISTING_TYPES = ['RealEstateListing', 'Product', 'Offer', 'Vehicle', 'Car', 'Accommodation', 'Residence', 'House', 'SingleFamilyResidence', 'Apartment'];

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DAY = '(?:3[01]|[12]\\d|0?[1-9])(?:st|nd|rd|th)?';
const UNIT = '(?:sq|sqft|square|ft|feet|foot|acre|bed|bath|br|ba|mi|mile|km|percent|k|m)\\b';
// a plural noun-like word (ends in s, not was/is/has/as/us/this/its), a unit or "%" after a number makes it a quantity
const QTY_AFTER = `(?!\\s*%)(?!\\s+(?:(?!(?:was|is|has|as|us|this|its)\\b)[a-z]+s\\b|${UNIT}))`;
const WEEKDAY = '(?:mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)s?';
const HOUR = '(?:1[0-2]|0?[1-9])(?::[0-5]\\d)?', TO = '\\s*(?:-|\u2013|to)\\s*', AMPM = '\\s*(?:am|pm|a\\.m\\.|p\\.m\\.)(?![a-z])';
const YEAR = '(?:19|20)\\d{2}';
const NOT_FIGURES = [
  /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b/g,                                         // a phone number
  new RegExp(`(?<![\\d$,.])\\b\\d{3}[-.]\\d{4}\\b(?![\\d,])${QTY_AFTER}`, 'g'),                     // a 7-digit local phone: 555-0100
  new RegExp(`\\b${MONTH}\\s+${DAY}\\b${QTY_AFTER}(?:,?\\s+\\d{4}\\b)?`, 'gi'),                      // a date: March 3, 2025 (not March 25 homes)
  new RegExp(`\\b${DAY}\\s+(?:of\\s+)?${MONTH}(?:,?\\s+\\d{4})?\\b`, 'gi'),                        // a date: 3 March 2025
  new RegExp(`\\b${HOUR}(?:${AMPM})?${TO}${HOUR}${AMPM}|\\b${HOUR}${AMPM}${TO}${HOUR}\\b`, 'gi'),        // hours: 9am-5pm, 9 to 5 pm
  new RegExp(`(?<=\\b(?:open|opens|hours|daily|${WEEKDAY}(?:${TO}${WEEKDAY})?)\\s+)${HOUR}${TO}${HOUR}\\b${QTY_AFTER}`, 'gi'), // hours: open 9 to 5, Mon-Fri 9-5
  new RegExp(`\\b${HOUR}${TO}${HOUR}\\b(?=\\s+(?:on|daily|every|each|${WEEKDAY})\\b)`, 'gi'),             // hours: 10 to 2 on Saturday
  /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g,                                   // a date: 2025-03-03, 3/3/2025
  /\b\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)(?![a-z])|\b\d{1,2}:\d{2}\b/gi,                      // a time: 9 am, 9:30
  new RegExp(`\\b${YEAR}${TO}${YEAR}\\b|\\(${YEAR}\\)`, 'g'),                                         // a year: 2019-2024, (2024)
  new RegExp(`(?<=(?:\\b(?:in|since|by|from|until|of|${MONTH})\\s+|\u00a9\\s*))${YEAR}\\b`, 'gi'),            // a year: in 2009, since 1998, March 2021, \u00a9 2024
];

// the site's own name, address and phone strings from the settings row (one phone, one address)
export function napOf(settings = {}) {
  const a = settings && typeof settings.address === 'object' && settings.address ? settings.address : {};
  const line2 = [a.city, [a.region, a.postalCode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [settings && settings.phone, typeof (settings && settings.address) === 'string' ? settings.address : null, a.street, line2, a.postalCode]
    .filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim());
}

const sentencesOf = (t) => t.split(/(?<=[.!?])\s+|\n/).map((s) => s.trim()).filter((s) => (s.match(/\S+/g) || []).filter((w) => /[a-z0-9]/i.test(w)).length >= MIN_WORDS);
export function isFigure(sentence, nap = []) {
  let s = ` ${sentence} `;
  for (const n of [...nap].sort((x, y) => y.length - x.length)) s = s.split(n).join(' ');
  for (const re of NOT_FIGURES) s = s.replace(re, ' ');
  s = s.trim().replace(/^\d{1,3}[.)](?=\s)/, ' ');
  return /\d/.test(s);
}

// the client's own domains (beside the build origin) and profile URLs: the live domain of the site row and the settings socials (the sameAs of render.mjs agentNode)
export function ownOf({ settings = {}, site = {} } = {}) {
  return { domains: [site && site.domain].filter((d) => typeof d === 'string' && d.trim()), profiles: [...new Set((Array.isArray(settings && settings.socials) ? settings.socials : []).map((x) => x && x.url).filter((u) => typeof u === 'string' && u.trim()))] };
}
const bare = (host) => String(host).toLowerCase().replace(/^www\./, '');
const trail = (p) => `${p.replace(/\/+$/, '')}/`;
// own: the host is one of the own domains or under it (www., blog., ...), or the URL is one of the own profiles or a page under it
function own(u, origin, { domains = [], profiles = [] }) {
  const h = u.hostname.toLowerCase();
  if ([new URL(origin).hostname, ...domains].map(bare).some((d) => h === d || h.endsWith(`.${d}`))) return true;
  return profiles.some((p) => { try { const q = new URL(p); return bare(q.hostname) === bare(h) && trail(u.pathname).startsWith(trail(q.pathname)); } catch { return false; } });
}
const outbound = (chunk, origin, mine = {}) => [...chunk.matchAll(/<a\s[^>]*href="([^"]*)"/gi)].some(([, h]) => {
  try { const u = new URL(h.replace(/&amp;/g, '&'), origin); return /^https?:$/.test(u.protocol) && !own(u, origin, mine); } catch { return false; }
});

// a record of a thing for sale or rent: an item page of a LISTING_TYPES collection, or a list page of one: a contract page bound to no row
// whose every feed shows such a collection and whose other sections hold headings only (text fields of at most 90 characters)
const HEADING_MAX = 90;
export function listingPage(page, contract, cols) {
  const listing = (c) => Boolean(c && cols[c] && LISTING_TYPES.includes(cols[c].schemaType));
  if (page.kind === 'item') return listing(page.collection);
  const t = page.kind === 'page' && contract.pageTypes ? contract.pageTypes[page.type] : null;
  if (!t || t.bind) return false;
  const feeds = (t.sections || []).filter((s) => s.kind === 'feed');
  const headingsOnly = (t.sections || []).filter((s) => s.kind !== 'feed').every((s) => s.kind === 'fields' && Object.values(s.fields || {}).every((f) => f && f.type === 'text' && f.max <= HEADING_MAX));
  return feeds.length > 0 && feeds.every((s) => listing(s.accepts)) && headingsOnly;
}

// a raw newline in the source (a wrapped paragraph) is a space; only a block tag ends a line (as phrase-gate.mjs does)
const NEWLINES = /\s*\n\s*/g;

// <main> (forms and <address> out) -> [{ heading, html }]
export function sectionsOf(html) {
  const m = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const main = (m ? m[1] : html).replace(/<form[\s\S]*?<\/form>/gi, ' ').replace(/<address[\s\S]*?<\/address>/gi, ' ');
  const parts = [];
  let rest = '', last = 0;
  for (const s of main.matchAll(/<section\b[^>]*>[\s\S]*?<\/section>/gi)) { rest += main.slice(last, s.index) + ' '; parts.push(s[0]); last = s.index + s[0].length; }
  rest += main.slice(last);
  parts.push(...rest.split(/(?=<h2[\s>])/i));
  return parts.map((h) => { const hd = h.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i); return { heading: hd ? pageText(hd[1].replace(NEWLINES, ' ')) || '(top)' : '(top)', html: h }; });
}

export function checkSources({ html, path, origin, nap = [], domains = [], profiles = [] }) {
  const out = [];
  for (const sec of sectionsOf(html)) {
    const figs = sentencesOf(pageText(sec.html.replace(NEWLINES, ' '))).filter((s) => isFigure(s, nap));
    if (figs.length && !outbound(sec.html, origin, { domains, profiles })) out.push({ gate: 'source-link', msg: `${path}: section "${sec.heading}" has ${figs.length} figure(s) and no source link (an outbound link in the same section): "${figs[0].slice(0, 80)}"` });
  }
  return out;
}
