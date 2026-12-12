// business-profile.mjs -- GBP-PROFILE: the client's OWN Google Business Profile, read from public Maps pages (logged out).
// Rule (g) of the PROFILE-INPUTS talk: business.json existing.businessProfile (link or id) is read with no search; else Maps is
// searched for "name city, state". A candidate = the normalised name matches AND one of city+state in the address, phone, website,
// licence number. One = "read"; none with EVERY search read = "none"; two or more = "ambiguous" (value null, all listed; only the
// operator's profile.pick selects one); anything blocked or unread = "blocked", never "none". Never local-pack's findOurs (first
// match wins). A field not shown or not read is null. Pages, review text and photos stay in the run folder (never in git).
// Parsers and rule only: the browser is profile-reader.mjs, loaded when no reader is injected, so this runs offline.
import fs from 'node:fs';
import path from 'node:path';
import { cidFromHref, unwrapWebsite } from './mapsList.mjs';
import { STATE_FULL } from './profile.mjs';
import { normName, normPhone } from '../../scripts/local-lib.mjs';

const MAX_SEARCHES = 3, MAX_PAGES = 5, MAX_PHOTOS = 10;
const ROBOT = /unusual traffic|our systems have detected|not a robot|are you a robot|before you continue to google/i;
const DAYS = /^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;

// ---------- a small tree over serialised HTML (document.documentElement.outerHTML is well formed) ----------
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m));
export function parseHtml(html) {
  const root = { tag: '#root', attrs: {}, kids: [] }, stack = [root];
  const re = /<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/([a-z][\w:-]*)\s*>|<([a-z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|<![^>]*>|([^<]+|<)/gi;
  for (const m of String(html || '').matchAll(re)) {
    const [, , close, open, blob, text] = m, top = stack[stack.length - 1];
    if (text !== undefined) top.kids.push(decode(text));
    else if (close) { const i = stack.map((n) => n.tag).lastIndexOf(close.toLowerCase()); if (i > 0) stack.length = i; }
    else if (open) {
      const node = { tag: open.toLowerCase(), attrs: {}, kids: [] };
      for (const a of blob.matchAll(/([^\s"'=\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g)) node.attrs[a[1].toLowerCase()] = decode(a[2] ?? a[3] ?? a[4] ?? '');
      top.kids.push(node);
      if (!VOID.has(node.tag) && !blob.trimEnd().endsWith('/')) stack.push(node);
    }
  }
  return root;
}
const all = (n, ok, out = []) => { for (const k of n.kids) if (typeof k !== 'string') { if (ok(k)) out.push(k); all(k, ok, out); } return out; };
const first = (n, ok) => all(n, ok)[0] || null;
const cls = (c) => (n) => (n.attrs.class || '').split(/\s+/).includes(c);
const raw = (n, skip) => n.kids.map((k) => (typeof k === 'string' ? k : skip && skip(k) ? '' : ' ' + raw(k, skip) + ' ')).join('');
const text = (n, skip) => (n ? raw(n, skip).replace(/[\uE000-\uF8FF]/g, '').replace(/\s+/g, ' ').trim() : '') || null;
const label = (n) => n?.attrs['aria-label'] || '';
const unprefix = (n) => (n ? label(n).replace(/^[A-Za-z ]+:\s*/, '').trim() || text(n) : null);
const count = (s) => { const m = /^\(?([\d,]+)\)?(?:\s+(?:reviews?|photos?))?$/i.exec(String(s || '').trim()); return m ? +m[1].replace(/,/g, '') : null; };

// ---------- the results list ----------
export function parseSearch(html, base = null) {
  const root = parseHtml(html), feed = first(root, (n) => n.attrs.role === 'feed');
  if (!feed) return /google maps can.?t find|no results found/i.test(text(root) || '') ? { cards: [], complete: true } : null;
  const cards = all(feed, (n) => n.tag === 'a' && label(n) && (cls('hfpxzc')(n) || /\/maps\/place\//.test(n.attrs.href || ''))).map((a) => {
    const href = base ? new URL(a.attrs.href || '', base).href : (a.attrs.href || '');
    return { id: cidFromHref(href) || href, name: label(a).replace(/\s*·\s*Visited link$/i, '').trim(), href };
  });
  // a list with no row this parser knows is unread (Maps shows "can't find" for an empty one): never "none" from changed markup
  return cards.length ? { cards, complete: /reached the end of the list/i.test(text(feed) || '') } : null;
}

// ---------- the place page ----------
function reviewItems(root) {
  const out = new Map();
  for (const n of all(root, (x) => !!x.attrs['data-review-id'])) {
    const id = n.attrs['data-review-id'];
    if (out.has(id)) continue;
    const answer = first(n, cls('CDe7pd')), isAnswer = cls('CDe7pd');
    const stars = all(n, (x) => x.attrs.role === 'img').map((x) => /^\s*([1-5])\s*stars?/i.exec(label(x))).find(Boolean);
    const body = all({ kids: n.kids.filter((k) => typeof k !== 'string') }, cls('wiI7pd')).filter((w) => !answer || !all(answer, (x) => x === w).length)[0];
    if (!stars && !body) continue;
    const reply = answer ? text(first(answer, cls('wiI7pd'))) : null;
    out.set(id, { id, stars: stars ? +stars[1] : null, when: text(first(n, cls('rsqaWe'))), text: text(body), ownerAnswer: reply ? { text: reply, when: text(first(answer, cls('DZSIDd'))) } : null });
  }
  return out.size ? [...out.values()] : null;
}
export function parsePlace(html, tabs = {}) {
  const root = parseHtml(html);
  const item = (ok) => first(root, (n) => ok(n.attrs['data-item-id'] || ''));
  const address = item((i) => i === 'address'), phone = item((i) => i.startsWith('phone:')), site = item((i) => i === 'authority');
  const title = first(root, (n) => n.tag === 'h1' && cls('DUwDvf')(n)) || (address || phone || site ? first(root, (n) => n.tag === 'h1') : null);
  if (!text(title)) return null;
  const head = first(root, cls('F7nice'));
  const rating = head ? all(head, (n) => n.attrs['aria-hidden'] === 'true').map((n) => text(n)).find((s) => /^[0-5][.,]\d$/.test(s || '')) : null;
  const reviews = head ? all(head, () => true).map((n) => count(label(n))).find((v) => v !== null) ?? null : null;
  const category = text(first(root, (n) => n.tag === 'button' && /category/i.test(n.attrs.jsaction || ''))) || text(first(root, cls('DkEaL')));
  const hours = new Map();
  for (const tr of all(root, (n) => n.tag === 'tr')) {
    const cells = tr.kids.filter((k) => k.tag === 'td' || k.tag === 'th');
    const day = DAYS.exec(text(cells[0]) || '');
    const open = cells[1] ? label(cells[1]) || text(cells[1]) : null;
    if (day && open && !hours.has(day[1].toLowerCase())) hours.set(day[1].toLowerCase(), { day: text(cells[0]), hours: open.replace(/,?\s*(copy open hours|hide open hours.*)$/i, '').trim() });
  }
  const urls = all(root, (n) => n.tag === 'img' || /googleusercontent/.test(n.attrs.style || '')).map((n) => n.attrs.src || (/url\(["']?(https:[^"')]+)/.exec(n.attrs.style || '') || [])[1]);
  const photos = [...new Set(urls.filter((u) => /^https:\/\/[a-z0-9]+\.googleusercontent\.com\/(p|gps-cs[\w-]*)\//.test(u || '')))];
  const posts = all(root, (n) => !!n.attrs['data-post-id']).map((n) => ({ text: text(n, cls('post-date')), when: text(first(n, cls('post-date'))) })).filter((p) => p.text);
  const body = text(root) || '';
  return {
    name: text(title), primaryCategory: category, categories: category ? [category] : null,
    address: unprefix(address), phone: unprefix(phone), website: site ? unwrapWebsite(site.attrs.href) : null,
    hours: hours.size ? [...hours.values()] : null,
    rating: rating ? +rating.replace(',', '.') : null, reviewCount: reviews,
    photos: photos.length ? photos : null,
    photosCount: all(root, (n) => /^[\d,]+ photos$/i.test(label(n))).map((n) => count(label(n)))[0] ?? null,
    reviewItems: reviewItems(parseHtml(tabs.reviews || '')) || reviewItems(root),
    posts: posts.length ? posts : null,
    limitedView: /limited view of google maps/i.test(body), body,
  };
}

// ---------- rule (g) ----------
const STATES = Object.entries(STATE_FULL);
function cityState(s) {
  const parts = String(s || '').split(',').map((x) => x.trim());
  for (let i = parts.length - 1; i > 0; i--) {
    const st = parts[i].replace(/\b\d{5}(-\d{4})?\b/, '').trim().toLowerCase();
    const hit = STATES.find(([k, v]) => k.toLowerCase() === st || v.toLowerCase() === st);
    if (hit && parts[i - 1]) return { city: parts[i - 1], state: hit[0], stateName: hit[1] };
  }
  return null;
}
export function placesOf(biz) {
  const found = (biz.locations || []).map((l) => cityState(l.city && l.state ? l.city + ', ' + l.state : '') || cityState(l.address) || cityState(l.name) || (l.serviceArea || []).map(cityState).find(Boolean)).filter(Boolean);
  return [...new Map(found.map((p) => [(p.city + p.state).toLowerCase(), p])).values()].slice(0, MAX_SEARCHES);
}
const host = (v) => { try { return new URL(/:\/\//.test(v) ? v : 'https://' + v).hostname.replace(/^www\./, '').toLowerCase(); } catch { return null; } };
const SHARED_HOST = /(^|\.)(facebook|instagram|linkedin|google|youtube|yelp|zillow|realtor)\.com$/;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// which facts beside the name tie a listing to the client; [] = the name alone, which is no candidate
export function corroboration(place, biz) {
  const why = [];
  if (placesOf(biz).some((p) => new RegExp('(^|,)\\s*' + esc(p.city) + '\\s*,\\s*(' + p.state + '|' + p.stateName + ')\\b', 'i').test(place.address || ''))) why.push('city and state');
  const phones = [biz.phone, ...(biz.locations || []).map((l) => l.phone)].map(normPhone).filter(Boolean);
  if (phones.includes(normPhone(place.phone))) why.push('phone');
  const ours = [biz.domain, biz.existing?.site].filter(Boolean).map(host).filter((h) => h && !SHARED_HOST.test(h));
  if (place.website && ours.includes(host(place.website))) why.push('website');
  const licence = String(biz.credentials?.licenseNumber || '').trim();
  if (licence.length >= 5 && new RegExp('(^|[^0-9a-z])' + esc(licence) + '($|[^0-9a-z])', 'i').test(place.body || '')) why.push('licence number');
  return why;
}

// existing.businessProfile -> what names it; null = not a Google profile link or id (nothing else is ever fetched). No address is built from it:
// the profile is found in the results of a search typed in Maps' own box, and the card with this cid is the one (cid null = found like any listing).
export function profileRef(ref) {
  const s = String(ref || '').trim();
  const feature = /^0x[0-9a-f]+:(0x[0-9a-f]+)$/i.exec(s);
  if (feature) return { cid: BigInt(feature[1]).toString() };
  if (/^\d{8,}$/.test(s)) return { cid: s };
  if (/^ChIJ[\w-]+$/.test(s)) return { cid: null };
  let u; try { u = new URL(s); } catch { return null; }
  const google = /^((www|maps)\.)?google\.(com|[a-z]{2}|co\.[a-z]{2})$/.test(u.hostname) && (u.hostname.startsWith('maps.') || u.pathname.startsWith('/maps'));
  const short = ['maps.app.goo.gl', 'g.page', 'share.google'].includes(u.hostname) || (u.hostname === 'goo.gl' && u.pathname.startsWith('/maps'));
  if (!google && !short) return null;
  const cid = u.searchParams.get('cid') || cidFromHref(u.href);
  return { cid: /^\d{8,}$/.test(cid || '') ? cid : null };
}

// ---------- what was not read, and what the next route costs ----------
const EXPORT = { nextRoute: "the owner's Business Profile API export (local-profile.mjs reads it; UNVERIFIED against a live export)", price: "US$0 in fees and no new build; needs the client's own sign-in and Google's Business Profile API approval" };
const FIELDS = ['primaryCategory', 'address', 'phone', 'website', 'hours', 'photos', 'photosCount', 'rating', 'reviewCount', 'reviewText', 'ownerAnswers', 'posts'];
function notReadOf(p) {
  const have = { ...p, reviewText: p.reviewItems?.some((r) => r.text) || null, ownerAnswers: p.reviewItems?.some((r) => r.ownerAnswer) || null };
  const why = p.limitedView ? 'Google showed the logged-out limited view of Maps' : 'not shown on the logged-out page as read';
  return FIELDS.filter((f) => have[f] == null).map((field) => ({ field, status: 'NOT READ', why, ...EXPORT }));
}

// ---------- the read ----------
const humanPace = () => new Promise((r) => setTimeout(r, 9000 + Math.random() * 6000));   // the maps lane's pace, before every page
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export async function captureOwnProfile(pewpDir, { read = null, saveImage = null, pace = humanPace, egress = 'us' } = {}) {
  const biz = readJson(path.join(pewpDir, 'approved', 'business.json')) || readJson(path.join(pewpDir, 'business.json'));
  if (!biz) return null;
  const local = path.join(pewpDir, 'captures', 'local'), searches = [], candidates = [];
  const out = (state, extra = {}) => ({ state, at: new Date().toISOString(), searches, candidates, ...extra });
  const blocked = (reason) => out('blocked', { reason });
  try {
    if (!read) { const r = await import('./profile-reader.mjs'); read = r.readMaps; saveImage = saveImage || r.saveImage; }
    let wall = null, pages = 0;
    // one paced page; after the first wall (429 / 403 / 503 / robot check that stood) nothing more is asked in this run
    const load = async (url, kind, reach = null) => {
      if (wall) return { why: 'not asked: ' + wall };
      await pace();
      let r; try { r = await read(url, { kind, egress, ...(reach ? { reach } : {}) }); } catch (e) { return { why: 'page not read: ' + String(e.message).slice(0, 120) }; }
      pages++;
      for (const [name, html] of [[kind, r.html], ...Object.entries(r.tabs || {})]) if (html) { fs.mkdirSync(path.join(local, 'profile-pages'), { recursive: true }); fs.writeFileSync(path.join(local, 'profile-pages', pages + '-' + name + '.html'), html); }
      const list = kind === 'search' ? parseSearch(r.html, r.url) : null;
      const place = list ? null : parsePlace(r.html, r.tabs);
      if (list || place) return { list, place, url: r.url || url };
      if ([429, 403, 503].includes(r.status) || /\/sorry\//.test(r.url || '') || ROBOT.test(text(parseHtml(r.html)) || '')) { wall = 'the page was walled (status ' + (r.status ?? 'unknown') + ')'; return { why: wall }; }
      return { why: r.error ? 'page not read: ' + r.error : 'no ' + (kind === 'search' ? 'results list' : 'place') + ' on the page' };
    };
    const profileOf = async ({ place, url, id }, extra) => {
      const { body, limitedView, rating, reviewCount, photos, reviewItems: items, ...p } = place;
      const rows = photos ? photos.map((u) => ({ url: u, rights: 'unconfirmed', file: null })) : null;
      for (const [i, row] of (rows || []).slice(0, MAX_PHOTOS).entries()) {
        const file = path.join('profile-media', id.replace(/[^\w-]+/g, '_').slice(0, 40) + '-' + (i + 1) + '.jpg');
        if (saveImage && await Promise.resolve(saveImage(row.url, path.join(local, file), { egress })).catch(() => false)) row.file = 'captures/local/' + file.replace(/\\/g, '/');
      }
      const replied = (items || []).filter((x) => x.ownerAnswer).length;
      return out('read', { ...extra, ...p, id, profileUrl: url, photos: rows, reviewItems: items, notRead: notReadOf(place),
        reviews: { count: reviewCount, rating, lastReviewDate: null, ownerReplyRate: reviewCount && items?.length === reviewCount ? replied / reviewCount : null } });
    };

    const ref = biz.existing?.businessProfile;
    const given = ref ? profileRef(ref) : null;
    if (ref && !given) return blocked('existing.businessProfile is not a Google profile link or id: ' + String(ref).slice(0, 120));
    const givenCid = given && given.cid;
    const where = placesOf(biz);
    if (!biz.name || (!where.length && !ref)) return blocked('business.json gives no ' + (biz.name ? 'city and state' : 'name') + ' to search');
    const named = new Map(), unread = [];
    for (const p of where.length ? where : [null]) {
      const query = p ? biz.name + ' ' + p.city + ', ' + p.state : biz.name;
      const url = 'Maps search, typed: ' + query;   // the record names the phrase typed; no address was loaded
      const r = await load(null, 'search', { engine: 'maps', query });
      const cards = r.list ? r.list.cards : r.place ? [{ id: cidFromHref(r.url) || r.url, name: r.place.name, href: r.url, page: r }] : null;
      const why = !cards ? r.why : r.list && !r.list.complete ? 'the results list was not read to its end' : null;
      searches.push({ query, url, state: why ? 'blocked' : 'read', ...(why ? { why } : {}), results: cards ? cards.length : null });
      if (why) unread.push(query + ': ' + why);
      for (const c of cards || []) if ((normName(c.name) === normName(biz.name) || (givenCid && c.id === givenCid)) && !named.has(c.id)) named.set(c.id, c);
    }
    const found = [], nameOnly = [];
    for (const [i, c] of [...named.values()].entries()) {
      const r = c.page || (i < MAX_PAGES ? await load(c.href, 'place') : { why: 'over the cap of ' + MAX_PAGES + ' listing pages' });
      if (!r.place) { unread.push('listing ' + c.id + ': ' + r.why); continue; }
      const why = givenCid && c.id === givenCid ? ['the given link or id'] : corroboration(r.place, biz);
      if (!why.length && !r.place.address && !r.place.phone && !r.place.website) { unread.push('listing ' + c.id + ': it showed no address, phone or website to check'); continue; }
      const row = { id: c.id, name: r.place.name, address: r.place.address, phone: r.place.phone };
      if (!why.length) { nameOnly.push(row); continue; }
      candidates.push({ ...row, matchedBy: why }); found.push({ place: r.place, url: r.url, id: c.id });
    }
    const pick = biz.profile?.pick ?? biz['profile.pick'] ?? null;
    const picked = pick ? found.findIndex((f) => f.id === String(pick)) : -1;
    if (picked >= 0) return await profileOf(found[picked], { matchedBy: ['profile.pick', ...candidates[picked].matchedBy] });
    const unmet = pick ? '; profile.pick ' + pick + ' is none of the candidates' : '';
    if (found.length >= 2) return out('ambiguous', { nameOnly, reason: found.length + ' listings match: the operator picks one as profile.pick' + unmet });
    if (unread.length) return out('blocked', { nameOnly, reason: unread.join('; ').slice(0, 400) + unmet });
    if (found.length === 1) return await profileOf(found[0], { matchedBy: candidates[0].matchedBy });
    return out('none', { nameOnly, reason: 'every search was read and no listing matched the name and one more fact' });
  } catch (e) { return blocked('the profile read failed: ' + String(e.message).slice(0, 160)); }
}
