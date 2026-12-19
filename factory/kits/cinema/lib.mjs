import { T } from './pack.mjs';
// Shared helpers for the the site v4 design sample (static HTML generator). Design system: DESIGN.md.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FRAMES, frameKey, makeFrames } from './frames.mjs';
import { graded, gradedPath, makeGraded } from './grade.mjs';
import { slim, phoneCopy } from './slim.mjs';
import { FORCE, missingManifestLines } from './media-io.mjs';
import { faqText, h2Questions, openingHoursOf } from './seo-core.mjs';

import { KIT_DIR, PACK_DIR, ID, DATA, PFX, need, LOOKSPEC } from './pack.mjs';
import { colourOf } from './look.mjs';
// a recipe build names its look on the page (data-look) and gives the browser's theme colour as the look's dark band; no recipe: today's bytes
const LOOK_ATTR = LOOKSPEC ? ` data-look="${LOOKSPEC.recipe}"` : '';
const THEME = LOOKSPEC ? colourOf(LOOKSPEC.recipe, '--night') : '#0E1512';
import { MOD } from './modules.mjs';
const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const HERE = KIT_DIR;
import { OUT_DIR, SRC } from './out.mjs';
// the site is written into the output folder (out.mjs), never into the site folder; inputs are read from SRC
export const SITE = OUT_DIR;
export const D = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'data.json'), 'utf8'));
export const M = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'media.json'), 'utf8'));
// a manifest file that is not on disk stops the build here with every name (media.mjs makes them), before the graded fallback below can hide it
{ const gone = missingManifestLines(M, (p) => fs.existsSync(path.join(SRC, p))); if (gone.length) { console.error(gone.join('\n')); console.error(`build: ${gone.length} media.json file(s) missing`); process.exit(1); } }
// ---------- go-live (2026-11-12): launch mode and empty lists ----------
// SITE_LAUNCH=1 (set only by launch.mjs) builds the live site: the facts in launch.json replace the
// placeholders, the forms send their leads to /api/lead, and every list the client has not cleared for the live site
// (launch.json "show") is built EMPTY, so its page shows its empty state. A placeholder left in a launch build makes the
// build exit 1 ("LAUNCH NOT READY"). CINEMA_EMPTY=listings,testimonials,stats,awards,blog (or "all") empties those lists in any
// mode: that is how every empty state is proved (go-live step 3b).
export const LAUNCH = process.env.SITE_LAUNCH === '1';
// SITE_LAUNCH_CONFIG: another settings file (launch.mjs --config), for local proofs only; the live build reads launch.json
export const LAUNCH_CFG = LAUNCH ? JSON.parse(fs.readFileSync(process.env.SITE_LAUNCH_CONFIG || path.join(PACK_DIR, 'launch.json'), 'utf8')) : null;
export const LISTS = ['listings', 'testimonials', 'stats', 'awards', 'blog'];
const EMPTY = new Set(String(process.env.CINEMA_EMPTY || '').split(',').map(s => s.trim()).filter(Boolean));
for (const k of EMPTY) if (k !== 'all' && !LISTS.includes(k)) throw new Error(`CINEMA_EMPTY: unknown list "${k}" (known: ${LISTS.join(', ')}, all)`);
export const SHOWN = Object.fromEntries(LISTS.map(k => [k, !EMPTY.has('all') && !EMPTY.has(k) && (!LAUNCH || LAUNCH_CFG.show?.[k] === true)]));
for (const k of LISTS) { if (!Array.isArray(D[k])) throw new Error(`data.json "${k}" is not a list`); if (!SHOWN[k]) D[k] = []; }
// a launch fact (launch.json "facts"), trimmed; '' when not in launch mode or not given
export const FACT = k => (LAUNCH && typeof LAUNCH_CFG.facts?.[k] === 'string' ? LAUNCH_CFG.facts[k].trim() : '');
// round 2b D14: listing addresses are display-normalised (the raw MLS string stays on file as streetRaw): a lowercase
// word is title-cased, a lowercase suffix is expanded for display ("1463 103rd ave" -> "1463 103rd Ave") and the MLS typo
// "Steet" reads "Street" (H1, breadcrumb, title, meta, JSON-LD, alt and every card use l.street)
const SUFFIX = { ave: 'Ave', st: 'St', ct: 'Ct', dr: 'Dr', ter: 'Ter', ln: 'Ln', rd: 'Rd', pl: 'Pl', blvd: 'Blvd', way: 'Way', cir: 'Cir' };
export const normStreet = s => String(s || '').replace(/\bSteet\b/g, 'Street').split(/\s+/).map(w => /^\d/.test(w) ? w : Object.hasOwn(SUFFIX, w) ? SUFFIX[w] : (w === w.toLowerCase() && /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(' ');
for (const l of D.listings) { l.streetRaw = l.street; l.street = normStreet(l.street); for (const k of ['cardAlt', 'location']) if (l[k]) l[k] = l[k].replace(l.streetRaw, l.street); }
// round 2b D14: typographic quotes in headings and pull quotes (her body copy is never edited): text between tags only
export const curly = h => String(h).replace(/(^|>)([^<]+)/g, (m, a, t) => a + t.replace(/&quot;([^&]*?)&quot;/g, '“$1”').replace(/"([^"]*?)"/g, '“$1”').replace(/(^|[\s(\[—–])'(?=\w)/g, '$1‘').replace(/'/g, '’'));
// round 2 D09: page-hero frames from her own drone film (frames.mjs); D18: editorial, city, guide, article and portrait
// photos point at their graded copies (grade.mjs; listing photos are never graded). Both are made here when missing.
// made only in a media-gen run (CINEMA_MEDIA_MAKE=1); a build only checks that they exist (media-io.mjs)
makeFrames(FORCE()); makeGraded(M, FORCE());
for (const n of Object.keys(FRAMES)) M[`film/${n}`] = frameKey(n);
for (const [k, m] of Object.entries(M)) if (graded(k) && m.src) m.src = Object.fromEntries(Object.entries(m.src).map(([w, p]) => [w, /\.jpe?g$/i.test(p) && fs.existsSync(path.join(SRC, gradedPath(p))) ? gradedPath(p) : p]));
// speed fix 7 (2026-10-19): WebP copies of every JPG and small copies of the logo and the badges (slim.mjs)
slim(M);
export const V = { css: 'assets/v4/site.css', app: 'assets/v4/app.js', map: 'assets/v4/map.js', chat: 'assets/v4/chat.js' };   // build.mjs swaps in the content-hashed file names (PRF-008)
// her booking calendar's address (launch.json calendlyUrl; '' until she has one, owner M275). Set, the
// chat offers "Pick a time" and _headers lets that origin, and only it, into a frame (build.mjs)
export const BOOKING = LAUNCH && MOD('chat') ? String(LAUNCH_CFG.calendlyUrl || '').trim() : '';
if (BOOKING && !/^https:\/\/calendly\.com\/[\w-]+(\/[\w-]+)*\/?$/.test(BOOKING)) throw new Error(`${T("lib.BOOKING.s01", BOOKING)}<name> address`);
// the public site key of the Cloudflare Turnstile widget (launch.json turnstileSiteKey); set, every
// lead form and the chat's last step carry the robot check (app.js), and the CSP lets its host into script-src and frame-src
export const ROBOT = LAUNCH ? String(LAUNCH_CFG.turnstileSiteKey || '').trim() : '';
if (ROBOT && !/^[\w-]{10,64}$/.test(ROBOT)) throw new Error(`launch.json turnstileSiteKey "${ROBOT}" is not a site key`);
// the map library's own folder on the site (build.mjs copies it there from vendor, each file checked by its sha256)
export const LEAFLET = 'assets/v4/leaflet-1.9.4';
export const FONT = { head: 'assets/fonts/belleza-latin.woff2' };   // same: hashed names
export const VER = { v: '' };
// speed fix 4 (2026-10-19): the fonts are self-hosted (@font-face rules built into site.css by build.mjs + a preload of the first heading font, both in the head markup, PRF-006).
// the file:// swap to the Google Fonts sheet is removed; no page names fonts.googleapis.com or fonts.gstatic.com (proof/console-clean.test.mjs). A page opened from disk shows the fallback fonts.

// the number's one source is phone.mjs; lib re-exports the forms the pages use
import { PHONE, TEL, SMS, PHONE_LD } from './phone.mjs';
export { PHONE, TEL, SMS, PHONE_LD };
export const EMAIL = need('email');
export const HOURS = need('hours');
export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// placeholders (binding default DEF-03): quiet muted text in one style, never a bright {{token}} chip (v4.1 brief 3)
// every placeholder written is recorded: a launch build that wrote one is not ready (build.mjs reports them and exits 1)
export const PH_LEFT = [];
export const ph = t => { PH_LEFT.push(String(t).replace(/<[^>]+>/g, '')); return `<span class="ph">${t}</span>`; };
export const TBC = t => ph(`${t} (to be confirmed)`);
export const FROM_SITE = LAUNCH ? '' : '<!-- from today\'s site: to be verified before launch (REQUIREMENTS D-23, D-31) -->';
// go-live 3b: the finished state of a list that holds nothing: what is (not) here right now, and the next step
export const noneBar = ({ eb, p, href, act }) => `<div class="soon-bar none" role="note"><div><p class="eyebrow">${eb}</p><p>${p}</p></div>${href ? `<a class="btn btn-ink" href="${href}">${act} ${ARROW}</a>` : ''}</div>`;
// long copy (more than about three phone lines) is left-aligned on phones even inside centred heads (v4.1 brief 11)
export const lc = s => String(s || '').replace(/<[^>]+>/g, '').length > 135 ? ' long' : '';
export const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const ARROW = '<svg class="arr" width="22" height="10" viewBox="0 0 22 10" aria-hidden="true"><path d="M0 5h20M16 1l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>';

// ---------- images from the manifest ----------
// Photos that today's site labels "AI ALTERED IMAGE" or "Digitally altered" (seen in the backup). v4.1 brief 7: cards and
// heroes show a clean frame (no comparison strip, no letterbox, no watermark); the detail page keeps the disclosure as a
// text caption under the photo (REQUIREMENTS A-03).
export const AI_ALTERED = new Set([T("lib.AI_ALTERED.s01"), T("lib.AI_ALTERED.s02")]);
const SOLANO = T("lib.SOLANO.s01");
// lead photo per listing: another frame of the same listing (250: the street front, 02; 4070: the unaltered original, 01),
// or (1703, one photo only) a crop that leaves out the baked-in "Digitally altered" corner mark (crops.mjs makes it)
export const LEAD = { ...DATA.listings.lead, [SOLANO]: `l/${SOLANO}/00c` };
export const DISCLOSE = { ...DATA.listings.disclose, [SOLANO]: 'Digitally altered image, as labelled on the listing' };
export const CROPS = { [`l/${SOLANO}/00c`]: { from: `l/${SOLANO}/00`, keep: .91 } };   // keep the top 91 % of the frame
for (const [k, c] of Object.entries(CROPS)) { const s = M[c.from]; if (s) M[k] = { w: s.w, h: Math.round(s.h * c.keep), src: Object.fromEntries(Object.entries(s.src).map(([w, p]) => [w, p.replace(/(\d\d)-(\d+)\.jpg$/, '$1c-$2.jpg')])) }; }
// a poster frame of her own golden-hour drone film (film.mjs), used as a page hero where the site's photo is not hers
// (round 1, D14: the buyer's guide aerial shows AI smearing and has no recorded source)
M['film/poster'] = { w: 1920, h: 1080, src: { 1280: 'assets/site-media/hero/hero-wide-720.jpg', 1920: 'assets/site-media/hero/hero-wide.jpg' } };
export const leadKey = l => LEAD[l.slug] || `l/${l.slug}/00`;
export function pic(r, key, alt, { sizes = '100vw', eager = false, cls = '', max = 99999, attrs = '', phone = false, phoneX = 50, phoneAspect = undefined } = {}) {
  const m = M[key]; if (!m) throw new Error(`no media for ${key}`);
  // the old alt describes the old picture; a replaced key takes the alt of its new one (the table's "why" / the city photo's alt)
  if (alt) { const na = OPEN_PHOTO[key] ? OPEN_PHOTO[key].alt : key.startsWith('n/') ? cityAlt(key.slice(2), D.neighborhoods) : ''; if (na) alt = na; }
  const ws = Object.keys(m.src).map(Number).sort((a, b) => a - b).filter(w => w <= max);
  const use = ws.length ? ws : [Math.min(...Object.keys(m.src).map(Number))];
  const top = use[use.length - 1]; const h = Math.round(m.h * top / m.w);
  const mid = use.find(w => w >= 1200) || top;
  const srcset = use.map(w => `${r}${m.src[w]} ${w}w`).join(', ');
  const img = `<img src="${r}${m.src[mid]}" srcset="${srcset}" sizes="${sizes}" width="${top}" height="${h}" alt="${esc(alt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}${cls ? ` class="${cls}"` : ''}${attrs ? ' ' + attrs : ''}>`;
  // speed fix 7: the WebP copies (slim.mjs) go first; a browser without WebP takes the JPG <img>
  // clean-up 2026-11-14: a phone held upright takes the portrait copy of a full-screen hero (now slim.mjs phoneCopy), not the
  // whole landscape frame; the picture fills its box either way, so the frame's width and height on the <img> do not matter
  const UPRIGHT = '(max-width: 599px) and (orientation: portrait)';
  // LCP on phones (2026-11-25): the copy is slim.mjs phoneCopy, cut at the hero's own object-position, for every photo hero
  const T = phone ? phoneCopy(m, FIX_MEDIA[key] || key, phoneX, phoneAspect) : null;
  const tall = T ? `<source media="${UPRIGHT}" type="image/webp" srcset="${r}${T.webp}"><source media="${UPRIGHT}" srcset="${r}${T.jpg}">` : '';
  if (!m.webp || !use.every(w => m.webp[w])) return tall ? `<picture class="pic">${tall}${img}</picture>` : img;
  return `<picture class="pic">${tall}<source type="image/webp" srcset="${use.map(w => `${r}${m.webp[w]} ${w}w`).join(', ')}" sizes="${sizes}">${img}</picture>`;
}
export const src = (r, key, w) => { const m = M[key]; const ws = Object.keys(m.src).map(Number).sort((a, b) => a - b); const pick = ws.find(x => x >= w) || ws[ws.length - 1]; return `${r}${m.src[pick]}`; };
// an image inside a masked frame: the frame uncovers and the photo settles (DESIGN 7); data-par drifts it with the scroll
export const frame = (r, key, alt, o = {}) => `<div class="frame${o.fcls ? ' ' + o.fcls : ''}" data-r="img"${o.par ? ` data-par="${o.par}"` : ''}>${pic(r, key, alt, o)}</div>`;

// ---------- cities ----------
// the city and valley list lives in places.mjs (one source); lib re-exports it
export * from './places.mjs';
import { CITY, NEARBY, VALLEYS, shownValleys, FIXTURE, valleyIndex, numWord, Cap, nCities, nValleys } from './places.mjs';
import { CITY_PHOTO, creditText, cityAlt } from './city-photos.mjs';
import { OPEN_PHOTO, KEEP_LP } from './open-photos.mjs';
import { megaCols } from './layout-count.mjs';
import { inlineCredit, creditsMain, shownKeys, CREDITS_FILE } from './photo-credits.mjs';
// a used lp-cdn key that is not on the KEEP list and has no open-photo row (a city: no photo row) is DROPPED from the release.
// Its manifest entry is deleted here, so a slot that still names it stops the build ("no media for ...") instead of showing an empty box;
// each slot kind has its own whole form: a typographic blog post, a plain step, a text-only card, the relief still for a city, no strip.
export const DROPPED = Object.entries(M).filter(([k, v]) => /^[abgmn]\//.test(k) && /lp-cdn\.com/.test(v.from || '') && !KEEP_LP.includes(k) && !OPEN_PHOTO[k]
  && !(k.startsWith('n/') && CITY_PHOTO[k.slice(2)] && !CITY_PHOTO[k.slice(2)].default)).map(([k]) => k);
for (const k of DROPPED) delete M[k];
// the strip shows only badges that are kept (none now: research/badges.md); a kept badge needs its index in D.awards kept stable, so it is built when one is
if (!KEEP_LP.some((k) => k.startsWith('a/'))) D.awards = [];
else throw new Error('a kept badge: awardsStrip must map a/N to D.awards[N] before one is kept');
for (const b of D.blog) if (!b.typo && !M[`b/${b.slug}`]) b.typo = true;   // a post whose hero was dropped is the typographic form (no picture box)
const DEFAULT_CITY = new Set(Object.entries(CITY_PHOTO).filter(([, e]) => e.default).map(([s]) => s));
// a fixture city's own page files are the borrowed city's (seo-pages.mjs seoFile), only in a fixture build
export const FIX_BORROW = {}, FIX_MEDIA = {};   // FIX_MEDIA: a fixture key -> the key whose phone copy it uses (fx.phone)
if (FIXTURE) {
  const fx = JSON.parse(fs.readFileSync(path.resolve(FIXTURE), 'utf8'));
  // a test city borrows another city's guide data and pictures, under its own slug and name (fx.borrow: { testville: 'a city' })
  Object.assign(FIX_BORROW, fx.borrow || {});
  for (const [s, from] of Object.entries(fx.borrow || {})) {
    if (D.neighborhoods.some(x => x.slug === s)) throw new Error(`fixture: neighborhood "${s}" exists`);
    const n = D.neighborhoods.find(x => x.slug === from); if (!n) throw new Error(`fixture: no neighborhood "${from}" to borrow`);
    D.neighborhoods.push({ ...structuredClone(n), slug: s, name: CITY[s].name });
    for (const k of Object.keys(M)) if (k === `n/${from}` || k === `r/${from}`) { const nk = k.replace(from, s); if (M[nk]) throw new Error(`fixture: media "${nk}" exists`); M[nk] = M[k]; }
    // its own picture (fx.photo: { testville: '<media key>' }), so no page shows one photo twice (the D07 guard stays on)
    const ph = fx.photo?.[s]; if (ph) { if (!M[ph]) throw new Error(`fixture: no media "${ph}"`); M[`n/${s}`] = M[ph]; FIX_MEDIA[`n/${s}`] = fx.phone?.[s] || ph; }
  }
}
export const heroKey = s => s === T("lib.heroKey.s01") ? T("lib.heroKey.s02") : s === T("lib.heroKey.s03") ? T("lib.heroKey.s04") : `n/${s}`;
export const heroAlt = s => { const n = D.neighborhoods.find(x => x.slug === s); return s === T("lib.n.s01") ? T("lib.n.s02") : s === T("lib.n.s03") ? T("lib.n.s04") : (cityAlt(s, D.neighborhoods) || (n?.hero.alt ?? CITY_PHOTO[s]?.alt)); };
// clean-up 2026-11-14 (head's ruling 1): the front of a home she sold stands for its city only while that home is among the
// listings shown; without it the city's tile and menu picture are its relief still (build.mjs adds M['r/<city>']), alt with it
// a default city (city-photos.mjs: no usable photo) is drawn as the relief too, so its picture is never a missing key
const frontHidden = s => DEFAULT_CITY.has(s) || (heroKey(s).startsWith('l/') && !D.listings.some(l => heroKey(s).startsWith(`l/${l.slug}/`)));
export const RELIEF_ALT = s => `Relief of the land around ${CITY[s].name}, drawn from elevation data, with the city marked`;
export const cityPicKey = s => frontHidden(s) ? `r/${s}` : heroKey(s);
export const cityPicAlt = s => frontHidden(s) ? RELIEF_ALT(s) : heroAlt(s);

// ---------- navigation ----------
// v5 (owner 2026-10-18): four pages hold what nine used to. Buy = the buyer's guide and the calculator; Sell = the
// seller's guide, the home value request (#value) and the cash offer (#cash); About = her story, the team (#team), every
// testimonial (#reviews) and her credentials. ROUTES is the one place these paths live.
// Owner decision 2026-10-23 (decisions log): the home valuation and the mortgage calculator are real pages again, at the
// addresses her live site ranks with (/home-valuation/, /mortgage-calculator/); Sell keeps the request form, Buy and Home
// keep the calculator, and every "Home valuation" / "Mortgage calculator" link points at the page.
export const ROUTES = { buy: 'buy/', calc: 'mortgage-calculator/', sell: 'sell/', value: 'home-valuation/', cash: 'sell/#cash', sguide: 'sell/#guide', about: 'about/', team: 'about/#approach', reviews: 'about/#reviews' };
// UX-006 (C04): the header key and the tab bar jump to a form on the page itself only when the page has that element (read from
// the page's own body); a page without one links to a page that has the form: the page's keyTo (a city's home value page), else the hub
const keyHref = (r, sec, body, keyTo) => {
  const has = id => body.includes(`id="${id}"`);
  if (sec === ROUTES.buy) return has('looking') ? '#looking' : has('ask') ? '#ask' : r + 'contact-us/';
  return has('value') ? '#value' : r + (keyTo || ROUTES.value);
};
// A (FIXES.md line 35): the always-on key of the header and the phone bar. On /buy/ it is the buyer's own question to
// the agent (the page's #looking form), never the seller's home value; elsewhere it is the home value, on the page when it has the form.
const hdrKey = (r, sec, href) => (sec === ROUTES.buy ? [href, T("lib.hdrKey.s01"), T("lib.hdrKey.s02")] : [href, 'Home value', 'Value my home']);
// A (decision 6): the footer's licence lines end with the fair housing words
const EHO = ' · Equal Housing Opportunity';
const MEGA = {
  buy: { t: 'Buy', h: ROUTES.buy, note: T("lib.MEGA.note") + numWord(nCities()) + ' communities.', img: ['g/buy-1', D.buyersGuide.images[1]?.alt || ''],
    links: [['Buyer’s guide', ROUTES.buy, 'Ten steps, research to closing'], ['First-time buyers', 'first-time-home-buyer/', 'CalHFA help and first costs'], ...(D.listings.length ? [['Properties', 'properties/', 'Her listings and recent sales']] : []), ...(MOD('calculator') ? [['Mortgage calculator', ROUTES.calc, 'Estimate a monthly payment']] : []), ['Neighborhoods', 'neighborhoods/', `${Cap(numWord(nCities()))} cities, ${numWord(nValleys())} valleys`]] },
  sell: { t: 'Sell', h: ROUTES.sell, note: 'Start with what your home is worth today, then follow a plan built around your goals and your timeline.', img: ['g/sell-1', D.sellersGuide.images[1]?.alt || ''],
    links: [['Home valuation', ROUTES.value, 'A market analysis, not a guess'], ['Seller’s guide', ROUTES.sguide, 'Eight steps to a confident sale'], ['Cash offer', ROUTES.cash, 'A simple, as-is sale']] },
  about: { t: 'About', h: ROUTES.about, note: T("lib.MEGA.note_2"), img: ['m/portraitPinkStand', T("lib.MEGA.s01")],
    links: [[T("lib.MEGA.s02"), ROUTES.about, 'Her story and approach'], ['Her approach', ROUTES.team, 'Strategy, trust and results'], ...(D.testimonials.length ? [['Testimonials', ROUTES.reviews, 'Clients in their own words']] : []), ['Contact', 'contact-us/', 'Call, email or write']] },   // no review shown, no Testimonials link (head's ruling 2, 2026-11-14)
};
// C38 C39 (WAI-ARIA): aria-current="page" only on a link to the page itself; the link of the section the page sits in carries "true"
let CUR_FILE = '';
const curAttr = (sec, h) => { const here = CUR_FILE.replace(/index\.html$/, ''); return h === here ? ' aria-current="page"' : sec && sec === h ? ' aria-current="true"' : ''; };
function megaPanel(r, id, m, sec) {
  return `<div class="mega" id="mega-${id}" data-panel>
      <div class="mega-in${M[m.img[0]] ? '' : ' no-media'}">
        <div class="mega-copy"><p class="eyebrow">${m.t}</p><p class="mega-note">${m.note}</p><a class="tlink" href="${r}contact-us/">${T("lib.megaPanel.s01", ARROW)}</a></div>
        <ul class="mega-links">${m.links.map(([t, h, d], i) => `<li><a href="${r}${h}" data-key="${i}"${curAttr(sec, h)}><span class="ml-t">${t}</span><span class="ml-d">${d}</span></a></li>`).join('')}</ul>
        ${M[m.img[0]] ? `<div class="mega-media">${pic(r, m.img[0], m.img[1], { sizes: '30vw', max: 1200 })}</div>` : ''}
      </div>
    </div>`;
}
function hoodPanel(r, sec) {
  return `<div class="mega mega-hoods" id="mega-hoods" data-panel>
      <div class="mega-in">
        <div class="mega-copy"><p class="eyebrow">Neighborhoods</p><p class="mega-note">${T("lib.hoodPanel.s01", Cap(numWord(nCities())), numWord(nValleys()), D.listings.length ? ', the area’s numbers and her homes there.' : ' and the area’s numbers.')}</p><a class="tlink" href="${r}neighborhoods/">All neighborhoods ${ARROW}</a></div>
        <div class="mega-cols" style="--cols:${megaCols(shownValleys().length)}">${shownValleys().map(({ name: v }, i) => `<div><p class="mc-v"><span>0${i + 1}</span>${v}</p><ul>${Object.entries(CITY).filter(([, c]) => c.v === v).map(([s, c]) => `<li><a href="${r}neighborhoods/${s}/" data-key="${s}"${curAttr(sec, `neighborhoods/${s}/`)}>${c.name}</a></li>`).join('')}</ul></div>`).join('')}</div>
        <div class="mega-media mega-stack">${Object.keys(CITY).map((s, i) => pic(r, cityPicKey(s), '', { sizes: '30vw', max: 800, attrs: `data-key="${s}"${i ? '' : ' data-on'}` })).join('')}</div>
      </div>
    </div>`;
}
const FMENU = [
  ['Home', '', D.listings.length ? [['Properties', 'properties/']] : []],   // A (decision 2): no empty listings surface
  ['Buy', ROUTES.buy, [['Buyer’s guide', ROUTES.buy], ['First-time buyers', 'first-time-home-buyer/'], ...(MOD('calculator') ? [['Mortgage calculator', ROUTES.calc]] : [])]],   // B (P2-G1#7)
  ['Sell', ROUTES.sell, [['Home valuation', ROUTES.value], ['Seller’s guide', ROUTES.sguide], ['Cash offer', ROUTES.cash]]],
  ['Neighborhoods', 'neighborhoods/', Object.entries(CITY).map(([s, c]) => [c.name, `neighborhoods/${s}/`])],
  [T("lib.FMENU.s01"), ROUTES.about, [['Her approach', ROUTES.team], ...(D.testimonials.length ? [['Testimonials', ROUTES.reviews]] : [])]],
  ['Journal', 'blog/', []],
  ['Contact', 'contact-us/', []],
];
const SOCIAL = [['Instagram', need('social.instagram')], ['Facebook', need('social.facebook')], ['YouTube', need('social.youtube')], ['TikTok', need('social.tiktok')]];
const ICON = {
  Instagram: '<rect x="3.5" y="3.5" width="17" height="17" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none"/>',
  Facebook: '<path d="M13.4 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.6-1.5h1.6V4.3a21 21 0 0 0-2.3-.1c-2.3 0-3.9 1.4-3.9 4v2.2H8v3h2.4V21" fill="currentColor" stroke="none"/>',
  YouTube: '<rect x="2.5" y="5.5" width="19" height="13" rx="3.5"/><path d="M10 9.1v5.8l5-2.9z" fill="currentColor" stroke="none"/>',
  TikTok: '<path d="M13.6 3.5v11a3.2 3.2 0 1 1-3.2-3.2"/><path d="M13.6 3.5c.4 2.4 2 4 4.6 4.2"/>',
};
const PHONE_ICO = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.6 3.5h2.6l1.3 4-1.8 1.3a11 11 0 0 0 6.5 6.5l1.3-1.8 4 1.3v2.6a1.6 1.6 0 0 1-1.7 1.6A16 16 0 0 1 5 5.2a1.6 1.6 0 0 1 1.6-1.7z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
const socialIcons = cls => `<ul class="${cls}">${SOCIAL.map(([a, h]) => `<li><a href="${h}" rel="noopener" aria-label="${a}" title="${a}"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">${ICON[a]}</svg></a></li>`).join('')}</ul>`;
const logoSet = (r, k) => [...Object.entries(M[k].small || {}), ['480', M[k].src[480]]].map(([w, p]) => `${r}${p} ${w}w`).join(', ');
// LCP on phones (2026-11-25): the logo goes as lossless WebP (slim.mjs m.webpSet), the PNG stays for a browser without it
const logoPic = (r, k, sizes, img) => M[k].webpSet && Object.keys(M[k].webpSet).length ? `<picture class="pic"><source type="image/webp" srcset="${Object.entries(M[k].webpSet).map(([w, p]) => `${r}${p} ${w}w`).join(', ')}" sizes="${sizes}">${img}</picture>` : img;
const LOGO_SIZES = '(max-width: 599px) 124px, (max-width: 1199px) 86px, 138px';
const logoImgs = r => `${logoPic(r, 'm/logoLight', LOGO_SIZES, `${T("lib.logoImgs.s01", r, M['m/logoLight'].src[480], logoSet(r, 'm/logoLight'), LOGO_SIZES, Math.round(M['m/logoLight'].h * 480 / M['m/logoLight'].w))}`)}${logoPic(r, 'm/logoDark', LOGO_SIZES, `<img class="logo-d" src="${r}${M['m/logoDark'].src[480]}" srcset="${logoSet(r, 'm/logoDark')}" sizes="${LOGO_SIZES}" width="480" height="${Math.round(M['m/logoDark'].h * 480 / M['m/logoDark'].w)}" alt="" aria-hidden="true">`)}`;
const roll = t => `<span class="roll" data-t="${t}"><span>${t}</span></span>`;

function header(r, sec, over, key) {
  const top = (t, h) => `<li><a class="nl" href="${r}${h}"${curAttr(sec, h)}>${roll(t)}</a></li>`;
  const mega = (id, t, h, panel) => `<li class="has-mega"><a class="nl" href="${r}${h}" data-mega="${id}" aria-expanded="false" aria-controls="mega-${id}">${roll(t)}<svg class="chev" width="9" height="6" viewBox="0 0 9 6" aria-hidden="true"><path d="M1 1l3.5 3.5L8 1" fill="none" stroke="currentColor" stroke-width="1.2"/></svg></a>${panel}</li>`;
  // round 2b D02: one header on every page; on phones: menu left, logo centred, a call ICON only (owner 2026-10-18; desktop shows a call button)
  return `<header class="hdr${over ? ' over' : ''}" data-hdr>
  <div class="hdr-bar">
    <a class="hdr-logo" href="${r || './'}">${logoImgs(r)}</a>
    <nav class="hdr-nav" aria-label="Main"><ul>
      ${D.listings.length ? top('Properties', 'properties/') : ''}
      ${mega('buy', 'Buy', ROUTES.buy, megaPanel(r, 'buy', MEGA.buy, sec))}
      ${mega('sell', 'Sell', ROUTES.sell, megaPanel(r, 'sell', MEGA.sell, sec))}
      ${mega('hoods', 'Neighborhoods', 'neighborhoods/', hoodPanel(r, sec))}
      ${mega('about', 'About', ROUTES.about, megaPanel(r, 'about', MEGA.about, sec))}
      ${top('Journal', 'blog/')}
    </ul></nav>
    <div class="hdr-end"><a class="hdr-val" href="${hdrKey(r, sec, key)[0]}">${hdrKey(r, sec, key)[2]}</a><a class="hdr-tel" href="${TEL}" aria-label="Call ${PHONE}">${PHONE_ICO}<span class="hdr-tel-n">${PHONE}</span><span class="hdr-tel-s" aria-hidden="true">Call</span></a><a class="hdr-call" href="${TEL}" aria-label="Call now, ${PHONE}">${PHONE_ICO}<span class="sr-only">Call now</span></a><a class="menu-btn" href="#menu" aria-controls="menu" aria-expanded="false" data-menu><span class="mb-lbl">Menu</span><span class="mb-ico" aria-hidden="true"><i></i><i></i></span></a></div>
  </div>
  ${brokerLine() ? `<p class="lic hdr-lic">${esc(brokerLine())}</p>` : ''}
</header>
<div class="fmenu" id="menu" data-fmenu data-lenis-prevent>
  <div class="fm-media">${pic(r, 'm/portraitPinkSeated', '', { sizes: '(max-width: 900px) 100vw, 38vw', max: 1600 })}<p class="fm-cap"><span class="eyebrow">${T("lib.mega.s01")}</span><span>Founder &amp; CEO, Real Estate Advisor</span></p></div>
  <div class="fm-body">
    <div class="fm-top"><a class="hdr-logo" href="${r || './'}" tabindex="-1">${logoImgs(r)}</a><a class="fm-close" href="#" data-close><span>Close</span><span class="mb-ico x" aria-hidden="true"><i></i><i></i></span></a></div>
    <nav aria-label="Menu"><ol class="fm-list">${FMENU.map(([t, h, kids], i) => `<li class="fm-i"><a class="fm-l" href="${r}${h || ''}"${curAttr(sec, h)}><span class="fm-n">0${i + 1}</span><span class="fm-t">${t}</span></a>${kids.length ? `<ul class="fm-sub">${kids.map(([a, b]) => `<li><a href="${r}${b}">${a}</a></li>`).join('')}</ul>` : ''}</li>`).join('')}</ol></nav>
    <div class="fm-foot">
      <div class="fm-c"><p class="eyebrow">Call or text</p><a class="fm-v" href="${TEL}">${PHONE}</a></div>
      <div class="fm-c"><p class="eyebrow">Email</p><a class="fm-v" href="mailto:${EMAIL}">${EMAIL}</a></div>
      <div class="fm-c"><p class="eyebrow">Follow</p>${socialIcons('soc soc-dark')}</div>
      <div class="fm-c fm-motion"><p class="eyebrow">Display</p><button class="fm-m" type="button" data-motion-switch aria-pressed="true">Motion <b>on</b></button></div>
    </div>
  </div>
</div>`;
}

// v4.1 footer, the "back cover" (owner 2026-10-18; round 1 D01/D19): a quiet light stone section after the page's one
// closing band, which carries the page's only button. No invitation line, no pills. It opens on a 12-column grid: the
// contact block (plain underlined Call / Email links) in cols 1-4 and, in cols 5-12, the three link groups and Follow as
// one 4-column set; under both, "The three valleys" index (phones: one line of three valley links). Bottom: the signature,
// a big "the site" wordmark with a brass contour line through it, then one thin bar with the licence line, the
// fair-housing and privacy line, and the one design-sample line.
const WORD_LINE = '<svg class="ftr-word-line" viewBox="0 0 1200 60" preserveAspectRatio="none" aria-hidden="true"><path d="M0 38 C 120 18, 230 52, 360 34 S 600 10, 720 30 S 960 56, 1080 26 S 1170 30, 1200 22" fill="none" stroke="currentColor" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>';
// the four guides (seo-pages/PLAN.md) as the footer's "Guides" group, desktop and phone
export const GUIDES = [['What an agent costs', 'how-much-does-a-real-estate-agent-cost/'], ['Sell without an agent', 'sell-your-house-without-an-agent/'], ['First-time buyers', 'first-time-home-buyer/'], ['Relocating', 'relocating/']];
function footer(r) {
  const col = (t, cls, links) => `<nav class="fcol ${cls}" aria-label="${t}"><p class="fcol-h">${t}</p><ul>${links.map(([a, h]) => `<li><a class="ul" href="${r}${h}">${a}</a></li>`).join('')}</ul></nav>`;
  const valleys = shownValleys().map(({ name: v }, i) => `<div class="fv"><p class="fv-h"><span>0${i + 1}</span>${v}</p><ul>${Object.entries(CITY).filter(([, c]) => c.v === v).map(([s, c]) => `<li><a class="ul" href="${r}neighborhoods/${s}/">${c.name}</a></li>`).join('')}</ul></div>`).join('');
  // v5 phone footer (owner: "doesn't seem like a phone footer"; modelled on the client's, about one screen): the invitation with
  // Call (full width), Text and Email; two short link columns (.ftr-pcols); the three valleys on one line; the wordmark;
  // one small legal line (.ftr-pbar). The desktop parts (.ftr-grid, .ftr-bar) are hidden there, and the reverse.
  const pl = (links) => `<ul>${links.map(([a, h]) => `<li><a href="${r}${h}">${a}</a></li>`).join('')}</ul>`;
  return `<footer class="ftr">
  <div class="wrap">
    <div class="ftr-invite"><p class="fi-h">Questions? <em>${T("lib.pl.s04")}</em></p><p class="fi-b"><a class="fi-call" href="${TEL}">${PHONE_ICO}<span>Call ${PHONE}</span></a><a class="fi-o" href="${SMS}"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v10.5H9.5L5 19.5V16H4z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg><span>Text</span></a><a class="fi-o" href="mailto:${EMAIL}"><svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.5"/></svg><span>Email</span></a></p></div>
    <div class="ftr-pcols"><nav aria-label="Buy and sell"><p class="fcol-h">Buy &amp; sell</p>${pl([...(D.listings.length ? [['Properties', 'properties/']] : []), ['Buy', ROUTES.buy], ['Sell', ROUTES.sell], ['Home value', ROUTES.value], ...(MOD('calculator') ? [['Mortgage calculator', ROUTES.calc]] : [])])}</nav>${T("lib.pl.s05")}<p class="fcol-h">${T("lib.pl.s06")}</p>${pl([['About', ROUTES.about], ['Neighborhoods', 'neighborhoods/'], ['Journal', 'blog/'], ['Contact', 'contact-us/']])}</nav><nav class="fp-g" aria-label="Guides"><p class="fcol-h">Guides</p>${pl(GUIDES)}</nav></div>
    <div class="ftr-grid">
      <dl class="ftr-contact">
        <div><dt>Call</dt><dd><a class="ftr-tel" href="${TEL}">${PHONE}</a></dd></div>
        <div><dt>Email</dt><dd><a href="mailto:${EMAIL}">${EMAIL}</a></dd></div>
        <div><dt>Hours</dt><dd>${HOURS}</dd></div>
        ${addressLine() ? `<div class="ftr-office"><dt>Office</dt><dd><address class="ftr-addr">${esc(addressLine())}</address></dd></div>` : ''}
      </dl>
      <div class="ftr-links">
        ${col('Buy &amp; sell', 'fc-a', [...(D.listings.length ? [['All properties', 'properties/']] : []), ['Buy', ROUTES.buy], ['Sell', ROUTES.sell], ['Home value', ROUTES.value], ...(MOD('calculator') ? [['Mortgage calculator', ROUTES.calc]] : [])])}
        ${col(T("lib.pl.s01"), 'fc-b', [['About', ROUTES.about], ['Neighborhoods', 'neighborhoods/'], ['Journal', 'blog/'], ['Contact', 'contact-us/']])}
        ${col('Guides', 'fc-g', GUIDES)}
        <div class="fcol fc-d"><p class="fcol-h">Follow</p>${socialIcons('soc')}</div>
      </div>
      <nav class="ftr-valleys" aria-label="The ${numWord(nValleys())} valleys"><p class="fcol-h">The ${numWord(nValleys())} valleys</p><div class="fv-row">${valleys}</div></nav>
    </div>
    <nav class="ftr-vline" aria-label="The ${numWord(nValleys())} valleys, short"><p>${shownValleys().map(({ name: v }, i) => `<a href="${r}neighborhoods/#valley-${i + 1}">${v}</a>`).join('<span aria-hidden="true">·</span>')}</p></nav>
  </div>
  <div class="ftr-sign" aria-hidden="true"><p class="ftr-word">${WORD_LINE}<span>Valley</span><em>to</em><span>Valley</span></p></div>
  ${brokerLine() ? `<p class="wrap lic ftr-broker">${esc(brokerLine())}</p>` : ''}
  <div class="wrap ftr-bar">
    <p class="fb-a"><span>${T("lib.pl.s07")}</span> <span aria-hidden="true">·</span> <a class="ul" href="${r}privacy/">Privacy</a>${LAUNCH ? ' <span aria-hidden="true">·</span> <button type="button" class="ck-open" data-ck-open>Cookie settings</button>' : ''}</p>
    <p class="fb-lic">${licenceLine() ? esc(licenceLine()) + ' · <span class="nw">' + esc(EHO.replace(/^ · /, '')) + '</span>' : ph(T("lib.pl.s02"))}</p>
${LAUNCH ? '' : `    <p class="fb-b">${ph(T("lib.pl.s03"))}</p>`}
    <!-- relief map and contour data: elevation tiles (USGS 3DEP, SRTM and others); full credits in CREDITS.md -->
    <p class="fb-c"><a class="ftr-top" href="#main">Back to top <span aria-hidden="true">↑</span></a></p>
  </div>
  <p class="wrap ftr-pbar"><span class="lg">${T("lib.pl.s08")}</span><span class="lg-d"> · </span><span class="lg"><a href="${r}privacy/">Privacy</a></span>${LAUNCH ? '<span class="lg-d"> · </span><span class="lg"><button type="button" class="ck-open" data-ck-open>Cookie settings</button></span>' : ''}${(!LAUNCH ? [ph('Licence and broker lines to be confirmed · Design sample')] : licenceLine() ? (licenceLine() + EHO).split(' · ').map(esc) : [ph('Licence and broker lines to be confirmed')]).map(x => `<span class="lg-d"> · </span><span class="lg">${x}</span>`).join('')}</p>
  <p class="wrap ftr-credit">Powered by ${T("lib.pl.s09")}<img src="${r}assets/brand/omnikom-mark.webp" width="18" height="20" alt="Omnikom" decoding="async"><span aria-hidden="true">Omnikom</span></a></p>
</footer>`;
}

// the phone's bottom action bar (v4.1 brief "Phone: an app"; round 1 D02: a quiet ink tab bar, never a solid brass
// block): Call, Text, Home value. v5 (owner: "like the client's"): quiet icons, small sentence-case labels, the key action
// (Home value) always in brass; on screen from the first screen, as the client's; it steps aside only while the menu is open or
// a form's fields are on screen (app.js). The page keeps the bar's height free below the footer (body padding), so the
// last line of every page is reachable above it.
const pbar = (r, sec, key) => `<nav class="pbar" aria-label="Quick actions" data-pbar>
  <a class="pbar-a" href="${TEL}">${PHONE_ICO}<span>Call</span></a>
  <a class="pbar-a" href="${SMS}"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v10.5H9.5L5 19.5V16H4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg><span>Text</span></a>
${LAUNCH && MOD('chat') ? `  <button type="button" class="pbar-a" data-chat-open data-chat-src="${r}${V.chat}" aria-haspopup="dialog">${CAL_ICO}<span>Plan a call</span></button>\n` : ''}  <a class="pbar-a pbar-key" href="${hdrKey(r, sec, key)[0]}"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">${sec === ROUTES.buy ? '<rect x="3" y="5.5" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.4"/>' : '<path d="M3.5 11.5 12 4l8.5 7.5M6 9.5V20h12V9.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>'}</svg><span>${hdrKey(r, sec, key)[1]}</span></a>
</nav>`;

// ---------- stacked sections (DESIGN 7 "glide") ----------
// A section marked data-pin (full-bleed photo or dark band) or data-sheet (a content section) stays put while the
// sections after it slide up over it like stacked sheets. Each run of marked sections plus the first unmarked one after
// them is wrapped in <div class="stack">, so the pinning ends with the run. CSS does the work (position: sticky).
export function stackify(html) {
  const re = /<(section|article|script|p|dialog)\b[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g;
  const toks = []; let last = 0, m;
  while ((m = re.exec(html))) { if (m.index > last) toks.push({ t: html.slice(last, m.index) }); toks.push({ t: m[0], el: !m[0].startsWith('<!--'), mark: /^<section\b[^>]*\sdata-(pin|sheet)\b/.test(m[0]), sec: /^<section\b/.test(m[0]) }); last = re.lastIndex; }
  if (last < html.length) toks.push({ t: html.slice(last) });
  let out = '', i = 0;
  while (i < toks.length) {
    if (!toks[i].mark) { out += toks[i].t; i++; continue; }
    let j = i, buf = '', open = true;
    while (j < toks.length && open) { buf += toks[j].t; if (toks[j].sec && !toks[j].mark) open = false; j++; }
    out += `<div class="stack">${buf}</div>`; i = j;
  }
  return out;
}

// ---------- sealed sections (TPL-004/006/007) ----------
// A region whose words differ from page to page of a family (a city's lede, its prose, its fact grid) is marked in the generator
// with data-seal="name". Here, on the finished body, the mark becomes data-section="name" data-fact="name.sha256"
// data-value="<sha256 of the region's text>": the text is read as a checker reads it (tags dropped, the named entities
// below decoded, whitespace folded, NFC), so a gate can re-hash it and a page's skeleton is the same on every page.
const SEAL_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…' };
const sealText = (h) => h.replace(/<[^>]+>/g, '').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (SEAL_ENT[e.toLowerCase()] ?? m)).replace(/\s+/g, ' ').trim().normalize('NFC');
export function seal(html) {
  let out = '', at = 0, m;
  const open = /<([a-zA-Z][\w-]*)\b([^>]*?)\sdata-seal="([\w.-]+)"([^>]*)>/g;
  while ((m = open.exec(html))) {
    const tag = m[1], from = m.index + m[0].length, scan = new RegExp('<(/?)' + tag + '\\b[^>]*?(/?)>', 'gi'); scan.lastIndex = from;
    let depth = 1, s, end = -1;
    while ((s = scan.exec(html))) { if (s[1]) depth--; else if (!s[2]) depth++; if (!depth) { end = s.index; break; } }
    if (end < 0) throw new Error('seal(): no closing </' + tag + '> for data-seal="' + m[3] + '"');
    const sha = createHash('sha256').update(sealText(html.slice(from, end)), 'utf8').digest('hex');
    out += html.slice(at, m.index) + '<' + tag + m[2] + ' data-section="' + m[3] + '" data-fact="' + m[3] + '.sha256" data-value="' + sha + '"' + m[4] + '>'; at = from;
  }
  return out + html.slice(at);
}

// ---------- page writer ----------
// round 2 D20: the "no motion code" check runs at the load event (app.js is deferred, so it has run by then), not after
// a 4 s timer, so a slow phone keeps its motion.
// LCP on phones (head 19:30, 2026-11-25): app.js (73 KB) is no longer a deferred tag. PSI counts every byte asked for before
// the largest paint, so the head script asks for it just after the first paint (a frame, then a task; at 1.5 s in a tab that
// paints nothing; at the load event at the latest) from <link rel="the site">. Settled states when it cannot load (onerror)
// or the link is missing; the script still runs before the load event in the normal case, since it is asked for before it.
// Motion modes. The sample's own switch (badge, localStorage 'the site', or ?motion=on|off) overrides the OS setting:
// motion-on = full motion even with Windows "Animation effects" off; motion-off = settled states. Default: ON for this private sample (owner 2026-10-18).
const HEAD_JS = `(function(d){var h=d.documentElement,q=location.search,p=null;h.classList.add('js');try{if(sessionStorage.getItem('${PFX}-cur')){h.classList.add('cur-in');sessionStorage.removeItem('${PFX}-cur')}}catch(e){}var m=q.match(/[?&]motion=(on|off)/);try{if(m)localStorage.setItem('${PFX}-motion',m[1]);p=localStorage.getItem('${PFX}-motion')}catch(e){p=m&&m[1]}var rm=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;if(!p)p=rm?'off':'on';if(p==='on')h.classList.add('motion-on');if(p==='off')h.classList.add('motion-off');var on=p==='on'||(p!=='off'&&!rm);var st=(navigator.webdriver&&q.indexOf('motion')<0)||!on||q.indexOf('static')>=0;h.classList.add(st?'static':'motion');if(!st&&window.CSSViewTransitionRule){h.classList.add('vt');var s=d.createElement('style');s.textContent='@view-transition{navigation:auto}::view-transition-old(root),::view-transition-new(root){animation-duration:.42s}';d.head.appendChild(s)}var ok=function(){h.classList.remove('motion','cur-in');h.classList.add('static')},go=function(){if(go.d)return;go.d=1;var l=d.querySelector('link[rel="${PFX}-app"]');if(!l){ok();return}var s=d.createElement('script');s.src=l.getAttribute('href');s.onerror=ok;d.body.appendChild(s)},arm=function(){setTimeout(go,1500);var i=d.querySelector('img[fetchpriority="high"]'),f=function(){setTimeout(go,0)},w=function(){if(i.complete)f();else{i.addEventListener('load',f);i.addEventListener('error',f)}};if(!i){f();return}try{new PerformanceObserver(function(l,o){var e=l.getEntries();for(var k=0;k<e.length;k++)if(e[k].element===i){o.disconnect();f();return}}).observe({type:'largest-contentful-paint',buffered:true})}catch(x){w()}};if(d.readyState==='loading')d.addEventListener('DOMContentLoaded',arm);else arm();addEventListener('load',function(){if(!d.querySelector('img[fetchpriority="high"]'))go()})})(document);`;
export const written = [];
// ---------- round 2b D07: every page gets its own pictures ----------
// An image's identity is its source in the backup (media.json "from"), so two manifest keys of one photo count as one.
// The closing band picks its photo from a pool of her own wide frames (a hash of the page file sets the order), skipping
// any photo already on the page and the previous page's band. A build-time guard throws if a photo repeats within a page
// or a hero photo (img[data-h]) repeats across pages; REG keeps the hero and band of every page for the build report.
export const BAND_POOL = ['m/videoPoster', T("lib.BAND_POOL.s01"), T("lib.BAND_POOL.s02"), T("lib.BAND_POOL.s03"), T("lib.BAND_POOL.s04"), T("lib.BAND_POOL.s05"), T("lib.BAND_POOL.s06"), T("lib.BAND_POOL.s07"), T("lib.BAND_POOL.s08"), 'g/sell-4', 'm/team2'];
// reset() runs at the start of every pages() pass; it also restarts the consent ids, so a second pass in one build (the
// --stills branch) writes the same HTML as the first and no page's <lastmod> moves for nothing
export const REG = { heroes: new Map(), rows: [], lastBand: null, reset() { this.heroes.clear(); this.rows.length = 0; this.lastBand = null; consentN = 0; PH_LEFT.length = 0; NOINDEX.clear(); } };
let BYPATH = null;
export const keyOf = p => { if (!BYPATH) { BYPATH = new Map(); for (const [k, m] of Object.entries(M)) for (const s of Object.values(m.src || {})) BYPATH.set(s, k); } return BYPATH.get(String(p).replace(/^(\.\.\/)+/, '').split('?')[0]) || null; };
export const identOf = p => { const k = keyOf(p); return k ? (M[k].from || k) : String(p).replace(/^(\.\.\/)+/, '').split('?')[0]; };
// a deliberate second crop of the same photo (the single-photo property layout) carries data-crop and is not counted
const imgSrcs = h => [...h.matchAll(/<img\b[^>]*>/g)].map(m => m[0]).filter(t => !/\sdata-crop\b/.test(t)).map(t => (t.match(/\ssrc="([^"]+)"/) || [])[1]).filter(Boolean);
const hash = s => { let x = 2166136261; for (const c of s) { x ^= c.charCodeAt(0); x = Math.imul(x, 16777619) >>> 0; } return x; };
// C22 C23: a city page names its own city's photo (own); with none usable it takes a neutral photo of the pool, never another city's
function pickBand(file, body, own = '') {
  const have = new Set(imgSrcs(body).map(identOf)), pool = own ? BAND_POOL.filter(k => !k.startsWith('n/')) : BAND_POOL, n = pool.length, h = hash(file);
  if (own && M[own] && !have.has(M[own].from || own)) return own;
  for (let i = 0; i < n; i++) { const k = pool[(h + i) % n]; if (M[k] && !have.has(M[k].from || k) && k !== REG.lastBand) return k; }
  throw new Error(`no closing-band photo left for ${file}`);
}
function guard(file, body) {
  const ids = imgSrcs(body).map(identOf), seen = new Map();
  ids.forEach((id, i) => { if (seen.has(id)) throw new Error(`D07 guard: one photo twice on ${file}: ${keyOf(imgSrcs(body)[i]) || id}`); seen.set(id, i); });
  const heroTag = (body.match(/<img\b[^>]*\bdata-h\b[^>]*>/) || [])[0];
  const hero = heroTag ? (heroTag.match(/\ssrc="([^"]+)"/) || [])[1] : null;
  if (hero) { const id = identOf(hero); if (REG.heroes.has(id)) throw new Error(`D07 guard: hero photo ${keyOf(hero) || id} on ${file} is already the hero of ${REG.heroes.get(id)}`); REG.heroes.set(id, file); }
  const bandTag = (body.match(/<section class="cta-band[^"]*"[\s\S]*?<\/section>/) || [])[0] || '';
  const band = (bandTag.match(/<img\b[^>]*?\ssrc="([^"]+)"/) || bandTag.match(/\sposter="([^"]+)"/) || [])[1];
  REG.rows.push({ file, hero: hero ? (keyOf(hero) || hero) : '(typographic)', band: band ? (keyOf(band) || band.replace(/^(\.\.\/)+/, '')) : '(none)' });
  if (band) REG.lastBand = keyOf(band);
}
// close: the page's one closing band (v4.1 brief 2). Default: the shared photo band, unless the page already ends with its
// own (a .cta-band in main, or close: false for a page whose last section is its closing band).
// Site check 2026-10-22 (root causes C01 C03 C05 C06 C15 + no OG tags): every page gets a canonical URL, Open Graph and
// Twitter tags, and ONE JSON-LD @graph (organization, website, web page, breadcrumb from the visible trail, the page's own
// nodes) with stable @ids, escaped for a <script>. SITE_ORIGIN sets the domain (default: the preview); SITE_INDEX=1 drops
// the preview's noindex at launch.
export const ORIGIN = (process.env.SITE_ORIGIN || need('origin')).replace(/\/+$/, '');
export const INDEXABLE = process.env.SITE_INDEX === '1';
export const urlOf = file => `${ORIGIN}/${file.replace(/(^|\/)index\.html$/, '$1')}`;
// head decision 11:39 (C11): the agent worksFor her BROKER, as the footer shows it; the brand node is not her employer
const worksForOf = () => { const b = BROKER(); return b ? { worksFor: { '@type': 'Organization', '@id': `${ORIGIN}/#broker`, name: b.name, identifier: { '@type': 'PropertyValue', propertyID: 'CA DRE', value: b.no } } } : {}; };
const ORG_ID = `${ORIGIN}/#organization`, SITE_ID = `${ORIGIN}/#website`, PERSON_ID = `${T("lib.ORG_ID.s01", ORIGIN)}`;
const JSON_UNSAFE = new RegExp('[<>&' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');
const safeJson = o => JSON.stringify(o).replace(JSON_UNSAFE, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const plain = s => String(s).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&rsquo;|&lsquo;/g, "'").replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
// The visible breadcrumb trail (crumbs()), so the BreadcrumbList mirrors what the visitor sees, with item URLs.
function trailOf(body, canonical) {
  const nav = (body.match(/<nav class="crumbs[^"]*" aria-label="Breadcrumb"><ol>([\s\S]*?)<\/ol><\/nav>/) || [])[1];
  if (!nav) return null;
  return [...nav.matchAll(/<li( aria-current="page")?>([\s\S]*?)<\/li>/g)].map(([, cur, inner], i) => {
    const href = (inner.match(/href="([^"]+)"/) || [])[1];
    return { '@type': 'ListItem', position: i + 1, name: plain(inner), item: cur ? canonical : new URL(href, canonical).href };
  });
}
// CP1 (2026-11-25): her licence number for the JSON-LD credential is read from the one line the footer prints
// (launch.json facts.agentLine), never typed a second time; programmatic-check G3 compares it with the built footer. The
// licence type is the DRE public look-up's (read 2026-11-24: "License Type: SALESPERSON"). Preview builds: none.
// her own line and her broker's line are TWO values, launch.json
// facts.agentLine and facts.brokerLine. licenceLine is made from them (the footer bar, llms.txt and launch-check read it); the header,
// the footer wordmark, /contact-us/, every consent block and the legal pages print them through these helpers (10140.6(b)(1), 2773(a)(3)).
// the licence lines of the footer: made from identity.licence (person, prefix, numbers) in the launch view; a pack without those numbers keeps the written lines of launch.json facts
export const agentLine = () => (LAUNCH && ID.licence?.agent ? `${ID.person.full}, ${ID.licence.prefix}${ID.licence.agent}` : FACT('agentLine'));
export const brokerLine = () => (LAUNCH && ID.licence?.broker?.number ? `${ID.licence.broker.name}, ${ID.licence.prefix}${ID.licence.broker.number}` : FACT('brokerLine'));
export const licenceLine = () => [agentLine(), brokerLine()].filter(Boolean).join(' · ');
export const licBoth = () => (agentLine() && brokerLine() ? `${esc(agentLine())} · ${esc(brokerLine())}` : '');
// the office address is ONE value, launch.json facts.address {street, city, region, postal}.
// The footer, /contact-us/ and the schema node read it only through these three; a missing or partial address prints nothing.
export const addressOf = () => { const a = LAUNCH ? LAUNCH_CFG.facts?.address : null; const f = k => (typeof a?.[k] === 'string' ? a[k].trim() : ''); const o = { street: f('street'), city: f('city'), region: f('region'), postal: f('postal') }; return Object.values(o).every(Boolean) ? o : null; };
export const addressLine = () => { const a = addressOf(); return a ? `${a.street}, ${a.city}, ${a.region} ${a.postal}` : ''; };
export const addressLd = () => { const a = addressOf(); return a ? { address: { '@type': 'PostalAddress', streetAddress: a.street, addressLocality: a.city, addressRegion: a.region, postalCode: a.postal, addressCountry: 'US' } } : {}; };
// the broker of the footer line (its second part, "<name>, <licence label><8 digits>"), read from the same fact, never typed twice
export const BROKER = () => { const m = brokerLine().match(new RegExp('^([^·]+?), ' + escRe(ID.licence.prefix) + '(\\d{' + ID.licence.digits + '})\\b')); return m ? { name: m[1].trim(), no: m[2] } : null; };
export const LICENCE_NO = () => (agentLine().match(new RegExp('^' + escRe(ID.person.full) + ', ' + escRe(ID.licence.prefix) + '(\\d{' + ID.licence.digits + '})\\b')) || [])[1] || '';
// 2: FAQPage from the Q&A the page already shows (an accordion question that ends in "?" with its answer), only when
// 2 or more are visible; the JSON-LD question and answer are the visible text, never written separately. proof/faq-jsonld.test.mjs
export function faqNode(body, canonical) {
  const qa = [], spans = [...body.matchAll(/class="faq"/g)].map(x => [x.index, body.indexOf('</details></div>', x.index)]);   // a .faq block ends at its last </details></div>
  for (const m of body.matchAll(/<details\b([^>]*)>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)) {
    if (!/class="art-faq[ "]/.test(m[1]) && !spans.some(([a, b]) => m.index > a && m.index < b)) continue;
    const q = faqText(m[2]), a = faqText(m[3]);
    if (q.endsWith('?') && a) qa.push({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } });
  }
  // every H2 that ends in "?" with the paragraph after it is a question too, when the page has 2 or more of them
  const hq = h2Questions(body);
  if (hq.length >= 2) for (const { q, a } of hq) if (!qa.some(x => x.name === q)) qa.push({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } });
  return qa.length >= 2 ? { '@type': 'FAQPage', '@id': `${canonical}#faq`, mainEntity: qa } : null;
}
export function graphOf({ file, title, desc, ld, body, canonical, image }) {
  // SCH-007 / typed Organization and RealEstateAgent, with the opening hours of the HOURS constant; the address is
  // added only when the client confirms it (clients/the agent & the client/REQUESTS.md).
  // CP1: areaServed names her 11 cities (the same list as the home page's RealEstateAgent block)
  const org = { '@type': ['Organization', 'RealEstateAgent'], '@id': ORG_ID, name: T("lib.org.name"), url: `${ORIGIN}/`, telephone: PHONE_LD, email: EMAIL, logo: `${ORIGIN}/${M['m/logoDark'].src[480]}`, sameAs: SOCIAL.map(([, h]) => h), areaServed: Object.values(CITY).map(c => ({ '@type': 'City', name: `${c.name}, CA` })), openingHoursSpecification: openingHoursOf(HOURS), ...addressLd() };
  // CP1: the agent on every page, with her licence as a credential once the launch build has its number
  const lic = LICENCE_NO();
  const person = { '@type': 'Person', '@id': PERSON_ID, name: T("lib.person.name"), url: `${ORIGIN}/about/`, ...worksForOf(), ...(lic ? { hasCredential: { '@type': 'EducationalOccupationalCredential', credentialCategory: 'license', name: 'California real estate salesperson license', identifier: lic, recognizedBy: { '@type': 'GovernmentOrganization', name: 'California Department of Real Estate', url: T("lib.person.url") } } } : {}) };
  const site = { '@type': 'WebSite', '@id': SITE_ID, url: `${ORIGIN}/`, name: T("lib.site.name"), publisher: { '@id': ORG_ID }, inLanguage: 'en-US' };
  const webpage = { '@type': 'WebPage', '@id': `${canonical}#webpage`, url: canonical, name: title, description: desc, isPartOf: { '@id': SITE_ID }, inLanguage: 'en-US', ...(image ? { primaryImageOfPage: { '@type': 'ImageObject', url: image } } : {}) };
  const nodes = [org, site, webpage, person];
  const trail = trailOf(body, canonical);
  if (trail) { nodes.push({ '@type': 'BreadcrumbList', '@id': `${canonical}#breadcrumb`, itemListElement: trail }); webpage.breadcrumb = { '@id': `${canonical}#breadcrumb` }; }
  const faqN = faqNode(body, canonical);
  if (faqN) { nodes.push(faqN); }
  for (const o of ld) {
    const { '@context': _, ...n } = o;
    if (n['@type'] === 'BreadcrumbList') { if (!trail) nodes.push({ ...n, '@id': `${canonical}#breadcrumb` }); continue; }
    if (n['@type'] === 'RealEstateAgent') { const { '@type': _t, ...rest } = n; Object.assign(org, rest, { '@id': ORG_ID, url: `${ORIGIN}/` }); webpage.about = { '@id': ORG_ID }; continue; }
    if (n['@type'] === 'WebPage') { const { '@type': _t, ...rest } = n; Object.assign(webpage, rest); continue; }   // B (P2-H#3): the page's own dateModified
    if (n['@type'] === 'Person') { const { '@type': _t, ...rest } = n; Object.assign(person, rest, { '@id': PERSON_ID, url: `${ORIGIN}/about/`, ...worksForOf() }); if (!BROKER()) delete person.worksFor; webpage.mainEntity = { '@id': PERSON_ID }; continue; }   // CP1: one Person node per page
    const id = `${canonical}#primary`;
    if (n['@type'] === 'BlogPosting' || n['@type'] === 'Article') {   // B: the guides' Article gets the same author and publisher
      // head 12:49: a page whose author is the Organization (the 2 rewritten posts) keeps the site's own Organization node as author
      Object.assign(n, { author: n.author && n.author['@type'] === 'Organization' ? { '@type': 'Organization', '@id': ORG_ID, name: T("lib.id.name"), url: `${ORIGIN}/` } : { '@type': 'Person', '@id': PERSON_ID, name: T("lib.id.name_2"), url: `${ORIGIN}/about/` }, publisher: { '@id': ORG_ID }, mainEntityOfPage: { '@id': `${canonical}#webpage` }, dateModified: n.dateModified || n.datePublished, ...(image && !n.image ? { image } : {}) });
    }
    nodes.push({ ...n, '@id': id });
    webpage.mainEntity = webpage.mainEntity || { '@id': id };
  }
  return { '@context': 'https://schema.org', '@graph': nodes };
}
// go-live 3b: a page whose list is empty (no listings, no articles) is built noindex and left out of the sitemap
export const NOINDEX = new Set();
// the credit of every open photo a page shows (a table key or a city photo), once, at the foot of the page's main;
// a city hero keeps its own line under the picture, so a credit already on the page is not printed twice
const CREDITED = { ...Object.fromEntries(Object.entries(CITY_PHOTO).filter(([, e]) => !e.default && e.url).map(([s, e]) => ['n/' + s, e])), ...OPEN_PHOTO };
// release fix 2: a page names inline only the photos it shows large (photo-credits.mjs); every small picture is credited once, on /photo-credits/ (photoCreditsPage, called by build.mjs)
export const SHOWN_PHOTO = new Set();
export const picCredits = (html, r) => inlineCredit(html, r, CREDITED);
export const photoCreditsPage = () => page({
  file: CREDITS_FILE, noindex: true,
  title: T("lib.photoCreditsPage.title"),
  desc: T("lib.photoCreditsPage.desc"),
  main: (r) => creditsMain(r, [...SHOWN_PHOTO].sort(), CREDITED),
});
export function page({ file, title, desc, sec = '', over = false, main, ld = [], leaflet = false, map3d = false, bodyClass = '', close = true, notFound = false, ogImage = '', noindex = false, wholeTitle = false, keyTo = '', dates = false, band = '' }) {
  if (noindex) NOINDEX.add(file);
  CUR_FILE = file;
  // notFound (IDX-004): the 404 page is served at any URL depth, so its links are root-absolute; it is always noindex and has no canonical
  const depth = file.split('/').length - 1; const r = notFound ? '/' : '../'.repeat(depth);
  // wholeTitle (2026-11-14, the search check): an article's title is her own headline, whole; it is never cut to fit 60
  // (a search engine shortens a long one on its own page; a title we cut ourselves read "…" everywhere)
  if (title.length > 60 && !wholeTitle) throw new Error(`title > 60 (${title.length}): ${title}`);
  if (desc.length > 165) throw new Error(`description > 165 (${desc.length}): ${file}`);
  let body = typeof main === 'function' ? main(r) : main;
  if (dates) body = dateFacts(body);
  if (close && !/class="cta-band/.test(body)) body += '\n' + ctaBand(r);
  if (body.includes('<!--BANDPIC-->')) body = body.replace('<!--BANDPIC-->', pic(r, pickBand(file, body, band), ''));
  body = body.replace(/<(h[1-3])\b([^>]*)>([\s\S]*?)<\/\1>/g, (m, t, a, inner) => `<${t}${a}>${curly(inner)}</${t}>`).replace(/(<blockquote class="(?:art-quote|pullquote)[^"]*">)([\s\S]*?)(<\/blockquote>)/g, (m, a, inner, z) => a + curly(inner) + z);
  if (!notFound) guard(file, body);
  const canonical = urlOf(file);
  const key = keyHref(r, sec, body, keyTo);
  // C46: an article with no hero names its share image (a 1200 px or wider photo) in ogImage; the first body image may be a 700 px headshot
  const firstImg = ogImage ? `${r}${ogImage}` : (body.match(/<img\b[^>]*?\ssrc="([^"]+)"/) || [])[1];
  const image = new URL(firstImg ||`${r}${M['m/logoLight'].src[480]}`, canonical).href;
  // C25: a page whose primary node is an Article or a BlogPosting is og:type article, with its content dates
  const artNode = ld.find(o => o['@type'] === 'BlogPosting' || o['@type'] === 'Article');
  const ogType = artNode ? 'article' : 'website';
  const artMeta = artNode ? `<meta property="article:published_time" content="${esc(artNode.datePublished || '')}">
<meta property="article:modified_time" content="${esc(artNode.dateModified || artNode.datePublished || '')}">
` : '';
  // C16: the journal's RSS feed is advertised on the journal and on every post
  const feedLink = /^blog\/(index\.html|[^/]+\/index\.html)$/.test(file) && !noindex ? `${T("lib.feedLink.s01", ORIGIN)}
` : '';
  const html = `<!doctype html>
<html lang="en-US"${FIXTURE ? ' data-fixture="${PFX}-areas"' : ''}${LOOK_ATTR}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${INDEXABLE && !notFound && !noindex ? '<meta name="robots" content="index, follow, max-image-preview:large">' : INDEXABLE && noindex ? '<meta name="robots" content="noindex, follow">' : '<meta name="robots" content="noindex, nofollow">'}
${notFound ? '' : `<link rel="canonical" href="${esc(canonical)}">
`}<meta property="og:type" content="${ogType}">
${T("lib.html.s01")}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
${notFound ? '' : `<meta property="og:url" content="${esc(canonical)}">
`}<meta property="og:image" content="${esc(image)}">
<meta property="og:locale" content="en_US">
${artMeta}<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="${THEME}">
${feedLink}<link rel="icon" href="${r}assets/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${r}assets/apple-touch-icon.png">
<script>${HEAD_JS}</script>
<link data-selffont rel="preload" as="font" type="font/woff2" crossorigin href="${r}${FONT.head}">
<link rel="stylesheet" href="${r}${V.css}">
${notFound ? '' : `<script type="application/ld+json">${safeJson(graphOf({ file, title, desc, ld, body, canonical, image }))}</script>
`}</head>
<body class="${[over ? 'has-over' : '', bodyClass].filter(Boolean).join(' ')}"${map3d ? ` data-map3d="${r}${V.map}"` : ''}${leaflet ? ` data-leaflet="${r}${LEAFLET}/"` : ''}>
<a class="skip" href="#main">Skip to content</a>
${header(r, sec, over, key)}
<main id="main">
${seal(stackify(body))}
</main>
${footer(r).replace('<footer class="ftr">', (m) => m + '\n<!--PIC-CREDITS-->')}
${pbar(r, sec, key)}
${ckChat(r)}
<p class="${PFX}-toast" role="status" aria-live="polite"></p>
<div class="curtain" aria-hidden="true"><div class="curtain-mark">${logoPic(r, 'm/logoLight', '160px', `<img src="${r}${M['m/logoLight'].src[480]}" srcset="${logoSet(r, 'm/logoLight')}" sizes="160px" width="160" height="${Math.round(M['m/logoLight'].h * 160 / M['m/logoLight'].w)}" alt="">`)}</div></div>
<link rel="${PFX}-app" href="${r}${V.app}">
</body>
</html>
`;
  const out = path.join(SITE, file); fs.mkdirSync(path.dirname(out), { recursive: true }); if (file !== CREDITS_FILE) for (const k of shownKeys(html)) SHOWN_PHOTO.add(k);
  fs.writeFileSync(out, html.replace('<!--PIC-CREDITS-->', () => (file === CREDITS_FILE ? '' : picCredits(html, r)))); if (!notFound) written.push(file);
}

// , live build only: the cookie banner (two equal choices; app.js shows it only while no choice is kept,
// so a repeat visitor never sees it flash) and the booking chat's tiny launcher with its settings (cities from CITY, the
// consent wording, the site's phone, the booking address); the chat's own code (src/chat.js) loads on the first open.
// The banner says what the browser listing of 2026-11-24 found: no third-party request, no cookie, a few settings kept.
// A (decision 7, 2026-11-25): and the one exception, Cloudflare Turnstile, which loads when a form or the chat starts.
// M339: the phone bar's Plan a call is a booked call (a calendar with a tick), not a second speech bubble beside Text
const CAL_ICO = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5.5" width="16" height="14.5" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M9.5 15l2 2 3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CHAT_ICO = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H10l-6 4z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>';
function ckChat(r) {
  if (!LAUNCH) return '';
  const cfg = { cities: Object.values(CITY).map(c => c.name), consent: FACT('consentText'), phone: PHONE, tel: TEL, privacy: `${r}privacy/`, booking: BOOKING, pick: BOOKING ? { label: 'Pick a time', title: T("lib.cfg.title"), intro: 'Pick a time for a call now, or call her.' } : undefined, robot: ROBOT };   // the words ship only with a booking address
  return `<section class="ck" data-ck-box hidden aria-label="Cookie choice"><p class="ck-t">No advertising or tracking cookies. A page visit loads nothing from another company${ROBOT ? `; Cloudflare Turnstile loads only when you start a form${MOD('chat') ? ' or the chat' : ''}, to check that you are not a robot` : ''}. A few settings, such as this choice, stay in your browser.${BOOKING ? T("lib.cfg.s01") : ''} <a class="ul" href="${r}privacy/">Privacy notice</a></p><div class="ck-b"><button type="button" class="btn btn-ink" data-ck-choice="all">Accept all</button><button type="button" class="btn btn-ink" data-ck-choice="necessary">Necessary only</button></div></section>${MOD('chat') ? `
<button type="button" class="chat-l" data-chat-open data-chat-src="${r}${V.chat}" aria-haspopup="dialog">${CHAT_ICO}<span>Plan a call</span></button>
<script type="application/json" data-chat-cfg>${safeJson(cfg)}</script>` : ROBOT ? `
<script type="application/json" data-site-cfg>${safeJson({ robot: ROBOT })}</script>` : ''}`;
}

// ---------- shared components ----------
// CNT-010 (C21): a day-precision date in a page's text is a fact element, never bare text: <time data-fact="date.<kind>"
// data-value="YYYY-MM-DD" datetime="YYYY-MM-DD">. The value is the date as the page prints it (the content date, a source's read date, a
// post's own date), never the build clock. A date already inside a <time> element is left as it is (the page's own "Updated" line).
const DATE_TXT = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?(?: |&nbsp;|\u00a0)(\d{1,2}), (\d{4})\b/g;
const MON_IDX = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export function dateFacts(html) {
  let inTime = 0;
  return html.split(/(<[^>]*>)/).map(t => {
    if (t.startsWith('<')) { if (/^<time\b/i.test(t)) inTime++; else if (/^<\/time\b/i.test(t)) inTime = Math.max(0, inTime - 1); return t; }
    if (inTime) return t;
    return t.replace(DATE_TXT, (m, mo, dd, yy, at) => {
      const iso = `${yy}-${String(MON_IDX.indexOf(mo.slice(0, 3).toLowerCase()) + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
      const before = t.slice(0, at), kind = /\bread\s*$/.test(before) ? 'source-read' : new RegExp('\\(' + escRe(ID.person.first) + ',\\s*$').test(before) ? 'post-published' : 'text';
      return `<time data-fact="date.${kind}" data-value="${iso}" datetime="${iso}">${m}</time>`;
    });
  }).join('');
}
export const crumbs = (r, items, cls = '') => `<nav class="crumbs${cls ? ' ' + cls : ''}" aria-label="Breadcrumb"><ol>${items.map(([t, h], i) => i === items.length - 1 ? `<li aria-current="page">${t}</li>` : `<li><a href="${r}${h}">${t}</a></li>`).join('')}</ol></nav>`;
export const crumbLd = items => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: items.map(([t], i) => ({ '@type': 'ListItem', position: i + 1, name: t })) });
// round 2 D02: a consent checkbox with the lawyer's wording to come as a 12 px muted helper line under it
// PRV-028: the privacy notice is linked at the point of collection; `r` is the page's relative root
let consentN = 0;
// A11-003: the checkbox points at its wording (aria-describedby) so a screen reader announces what is agreed to; ids stay unique per page
// launch: the approved wording (launch.json facts.consentText) in a span the form script sends as the lead's consentText
export const consent = r => { const id = `consent-w-${++consentN}`; return `<div class="consent-f"><label class="cbox"><input type="checkbox" name="consent" aria-required="true" aria-describedby="${id}"><span>Consent</span></label><p class="consent" id="${id}">${FACT('consentText') ? `<span data-consent-text>${esc(FACT('consentText'))}</span>` : TBC('Consent wording from the lawyer')} <a class="ul" href="${r}privacy/">Privacy notice</a>${agentLine() ? `<span class="lic consent-lic">${esc(agentLine())}</span>` : ''}</p></div>`; };
// round 2b D15: the "nothing was sent" note is a small fixed sample toast outside the form (app.js), never inside it;
// nothing is sent (buttons are type="button", forms never submit). Launch: a live form says what happened in its own
// status line (app.js sendLead), and carries a honeypot field people never see.
export const status = () => LAUNCH ? '<p class="form-status" data-status role="status" aria-live="polite" hidden></p>' : '';
export const honeypot = () => LAUNCH ? '<div class="hp" aria-hidden="true"><label>Leave this field empty <input name="hp" tabindex="-1" autocomplete="off"></label></div>' : '';
// the form's attribute: a sample form in the preview, a lead form (flow name) in the launch build
export const formAttr = flow => LAUNCH ? `data-lead="${flow}" data-fail="Not sent. Please call ${PHONE} or try again."` : 'data-sample';
export const faq = items => `<div class="faq">${items.map(([q, a], i) => `<details${i === 0 ? ' open' : ''}><summary>${q}</summary><div class="ans">${a}</div></details>`).join('')}</div>`;
export const eyebrow = (t, n) => `<p class="eyebrow"${n ? '' : ''}>${n ? `<span class="eb-n">${n}</span>` : ''}${t}</p>`;

export const money = s => +String(s || '').replace(/[^\d]/g, '') || 0;
export const stCls = l => l.status === 'Sold' ? 'sold' : l.status === 'Coming Soon' ? 'soon' : 'sale';
// round 2 D06: the price leads the address (DESIGN 6); the city line never wraps (ZIP in its own nowrap span). D26: an
// active or coming-soon card adds "Ask about this home" (the showing form on its page; no personal data in the URL).
// round 2b D10: each figure is bound to its unit with a no-break space, so facts wrap between items, never inside one
export const nb = s => esc(s).replace(/ /g, '&nbsp;');
export const listingFacts = l => [`${l.beds} bd`, `${l.baths} ba`, (l.living || '').replace(' Sq.Ft.', ' sq ft')].filter(x => x && !/^(undefined|null) /.test(x)).map(nb).join('<span aria-hidden="true"> · </span>');
// round 2b D18: cls "lead" is the catalogue's first active home, a full-width 16:9 band (price in Bodoni, one outline link)
// links: false (a city page, VE-W1 draft a) drops the card's "View home" and "Ask about this home" lines; the whole card stays the link
export const listingCard = (r, l, { sizes = '(max-width: 599px) 50vw, (max-width: 1100px) 50vw, 33vw', eager = false, attrs = true, cls = '', links = true } = {}) => {
  const st = stCls(l), lead = /\blead\b/.test(cls);
  const data = attrs ? ` data-status="${st}" data-city="${esc(l.city)}" data-price="${money(l.price)}" data-beds="${+l.beds || 0}" data-date="${l.dateSold ? new Date(l.dateSold).getTime() : 9e12}"` : '';
  const lk = leadKey(l), alt = LEAD[l.slug] ? `Front of ${l.street}, ${l.city}` : (l.cardAlt || `Front of ${l.street}, ${l.city}`);
  return `<article class="lcard${cls ? ' ' + cls : ''}"${data}>
  <a class="lcard-link" href="${r}properties/${l.slug}/">
    <div class="lcard-img">${pic(r, lk, alt, { sizes: lead ? '100vw' : sizes, eager, max: lead ? 2400 : 1600 })}<span class="tag tag-${st}">${esc(l.status)}</span></div>
    <div class="lcard-body"><p class="lcard-city">${esc(l.city)}, CA <span class="nw">${esc(l.zip)}</span></p><p class="lcard-price">${esc(l.price)}</p><h3>${esc(l.street)}</h3><ul class="lcard-facts">${listingFacts(l).split('<span aria-hidden="true"> · </span>').map(x => `<li>${x}</li>`).join('')}</ul>${l.dateSold ? `<p class="lcard-sold">Sold ${esc(l.dateSold)}</p>` : ''}${links ? `<div class="${lead ? 'btn btn-ghost-light' : 'tlink'} lcard-go">${lead ? 'View property' : 'View home'} ${ARROW}</div>` : ''}</div>
  </a>${links && st !== 'sold' ? `<a class="tlink lcard-ask" href="${r}properties/${l.slug}/#sf-h">Ask about this home</a>` : ''}
</article>`;
};

// one quote at a time, crossfading (DESIGN 6); every quote is in the HTML so it reads without JS
// clean-up 2026-11-14 (head's ruling 2): no testimonial cleared for the site -> nothing; the pages leave the whole band and
// every link to it out (the line that stood here promised, in her name, to put visitors in touch with past clients)
export const quoteSlider = (r, items, { id = 'tq' } = {}) => !items.length ? '' : `${FROM_SITE}
<div class="quotes" data-quotes id="${id}">
  <div class="q-track" role="region" aria-label="Client testimonials" aria-roledescription="carousel" tabindex="0">${items.map((t, i) => `<figure class="q-slide${i === 0 ? ' is-on' : ''}${t.text.length > 600 ? ' q-xl' : t.text.length > 340 ? ' q-l' : ''}" aria-roledescription="slide" aria-label="${i + 1} of ${items.length}"><blockquote><p>${esc(t.text)}</p></blockquote><figcaption><span class="q-rule" aria-hidden="true"></span>${esc(t.name)}</figcaption></figure>`).join('')}</div>
  <div class="q-ctrl"><button class="circ" type="button" data-prev aria-label="Previous testimonial"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M11 3L5 9l6 6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg></button><span class="q-count" data-count aria-live="polite"><b>01</b> / ${String(items.length).padStart(2, '0')}</span><button class="circ" type="button" data-next aria-label="Next testimonial"><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M7 3l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg></button><button class="circ q-play" type="button" data-qplay aria-pressed="false" aria-label="Pause the testimonials" hidden><span class="qp-ico" aria-hidden="true"><i></i><i></i></span></button></div>
</div>`;

// stats: numerals count up once (DESIGN 6). The visible text is always the final figure.
// v4.1 brief 6: the figures her live homepage shows today (capture 2026-10-18, scratchpad/compare/lp-live-screen2.png),
// with her labels; data.json (extracted 2026-10-17 from the backup) carries older figures. Still to be verified.
const LIVE_STATS = { 'in Closed Sales': '$12M+', 'Families Successfully Served': '47+', 'Years of Combined Experience': '12+', 'Agency in the Local Market': 'Top 5', 'In the nation per NAR rankings': 'Top 0.7%' };
// launch: shown only when launch.json show.stats is true (the client has confirmed each figure), then without the caption;
// an empty list writes nothing (build.mjs leaves the whole band out)
export const statsBand = () => !D.stats.length ? '' : `${LAUNCH ? '' : `<!-- from her live homepage, seen 2026-10-18: to be verified before launch (REQUIREMENTS D-23, D-31) -->
`}<dl class="stats" data-r="stagger">${D.stats.map(s => { const v = LIVE_STATS[s.label] || s.value; return `<div class="stat"><dt>${esc(s.label)}</dt><dd data-count="${esc(v)}">${esc(v)}</dd></div>`; }).join('')}</dl>${LAUNCH ? '' : `
<p class="stats-cap">${ph('From her live site, to be verified before launch')}</p>`}`;

// round 2b D06: one designed credentials system: every badge recoloured once to a single ink as a transparent PNG
// (media.mjs inkBadges, an asset, not a CSS filter), one 72 px box, and a name under each. Badge 3 has no alt text on
// her site; the badge itself reads "Certified Expert Listing Agent" around "CELA", so that is its name here.
const AWARD_NAME = { 3: 'Certified Expert Listing Agent (CELA)' };
// v5 (owner 2026-10-18): the credentials are one strip that moves continuously left (app.js, transform only), its edges
// fading under a mask; it pauses on hover or focus and follows a drag or a swipe. With motion off (or no JS) it is a
// still, centred row that scrolls sideways. One component wherever credentials appear (Home, About).
// go-live 3b: no credential cleared -> nothing (build.mjs leaves the whole credentials section out)
export const awardsStrip = r => !D.awards.length ? '' : `${FROM_SITE}
<div class="aw-strip" data-marquee role="region" aria-label="Accolades and credentials" tabindex="0"><ul class="awards">${D.awards.map((a, i) => { const m = M[`a/${i}`], name = a.alt || AWARD_NAME[i]; if (!m?.src?.[320]) throw new Error(`no badge image for a/${i}`); if (!name) throw new Error(`badge a/${i} has no name`); const h = 64, w = Math.round(h * m.w / m.h);   /* v5.2 (owner): her badges in their own colours */ return `<li><span class="aw-i"><img src="${r}${m.src[320]}" srcset="${[...Object.entries(m.small || {}), ['320', m.src[320]]].map(([sw, p]) => `${r}${p} ${sw}w`).join(', ')}" sizes="(max-width: 599px) ${Math.round(52 * m.w / m.h)}px, ${w}px" width="${w}" height="${h}" alt="" loading="lazy" draggable="false"></span><span class="aw-n">${esc(name)}</span></li>`; }).join('')}</ul></div>`;

// full-bleed photo with a centred caps statement (DESIGN 6 "CTA band")
// primary: the band's one button, the page's last call to action; the footer below is a quiet back cover with no buttons
// (round 1 D01). Every contact-form destination is labelled "Talk to the agent" (D24; Contact page: "Get my home valuation").
// round 2b D07: no shared default photo; without a key, page() picks one from BAND_POOL for this page (<!--BANDPIC-->)
export const ctaBand = (r, { h = 'Let’s build your next chapter together', p = T("lib.ctaBand.s01"), key = null, alt = '', eb = 'Next step', primary = null } = {}) => `<section class="cta-band" aria-labelledby="cta-h">
  <div class="cta-media" data-par="0.14">${key ? pic(r, key, alt) : '<!--BANDPIC-->'}</div>
  <div class="cta-in">${eb ? `<p class="eyebrow">${eb}</p>` : ''}<h2 id="cta-h" data-r="lines">${h}</h2>${p ? `<p class="cta-p${lc(p)}" data-r="up">${p}</p>` : ''}<div class="actions center" data-r="up">${primary || `<a class="btn btn-paper" href="${r}contact-us/">${T("lib.ctaBand.s02", ARROW)}</a>`}</div></div>
</section>`;

export const agentCard = (r, { compact = false } = {}) => `<div class="agent${compact ? ' compact' : ''}">
  ${pic(r, 'm/headshot', T("lib.agentCard.s01"), { sizes: '120px', max: 700 })}
  <div><p class="agent-name">${T("lib.agentCard.s02")}</p><p class="agent-role">${T("lib.agentCard.s03")}</p><p class="agent-lines"><a href="${TEL}">${PHONE}</a><br><a href="mailto:${EMAIL}">${EMAIL}</a></p></div>
</div>`;

// page hero on a full-bleed photo: breadcrumb at the top, eyebrow and title in caps at the foot (inner pages)
// round 2 D09: every content page opens on her own photo or film (at least 46vh); aerial: a shorter band of her drone
// film with the contour motif drawn over it (cash offer, testimonials, journal)
// on a phone the trail shows its last link only ("‹ Buy"); a label under it that says the same word again is hidden there
// (.eb-dup, style.css; the head's ruling of 2026-11-14 on Mortgage calculator and Home valuation). The laptop shows both.
const ebDup = (crumbsHtml, eb) => { const m = /<li><a [^>]*>([^<]*)<\/a><\/li><li aria-current="page">/.exec(crumbsHtml || ''); return m && eb && m[1].trim().toLowerCase() === String(eb).trim().toLowerCase() ? ' eb-dup' : ''; };
export const photoHero = (r, { key, alt, crumbsHtml, eb = '', h1, lede = '', ledeSeal = '', tall = false, aerial = false, short = false, extra = '', pos = '' }) => `<section class="phero${tall ? ' tall' : ''}${aerial ? ' aerial' : ''}${short ? ' short' : ''}${crumbsHtml ? ' has-crumbs' : ''}" aria-labelledby="h1" data-pin>
  <div class="phero-media" data-par="0.18">${pic(r, key, alt, { eager: true, phone: true, phoneX: pos ? parseFloat(pos) : 50, phoneAspect: short ? 1 : undefined, attrs: `data-h${pos ? ` style="object-position:${pos}"` : ''}` })}</div>${aerial ? '<span class="phero-contour" aria-hidden="true"></span>' : ''}
  ${crumbsHtml ? `<div class="phero-top wrap">${crumbsHtml}</div>` : ''}
  <div class="phero-in wrap">
    ${eb ? `<p class="eyebrow on-dark${ebDup(crumbsHtml, eb)}">${eb}</p>` : ''}
    <h1 id="h1" class="phero-h" data-r="hero">${h1}</h1>
    ${lede ? `<p class="phero-lede" data-r="up"${ledeSeal ? ` data-seal="${ledeSeal}"` : ''}>${lede}</p>` : ''}${extra}
  </div>
</section>`;
// plain page head (no photo): big caps title on paper with the contour motif
export const plainHead = (r, { crumbsHtml, eb = '', h1, lede = '', ledeSeal = '', extra = '' }) => `<section class="ihead" aria-labelledby="h1">
  <div class="wrap">${crumbsHtml || ''}${eb ? `<p class="eyebrow${ebDup(crumbsHtml, eb)}">${eb}</p>` : ''}<h1 id="h1" class="ihead-h" data-r="hero">${h1}</h1>${lede ? `<p class="ihead-lede" data-r="up"${ledeSeal ? ` data-seal="${ledeSeal}"` : ''}>${lede}</p>` : ''}${extra}</div>
</section>`;
