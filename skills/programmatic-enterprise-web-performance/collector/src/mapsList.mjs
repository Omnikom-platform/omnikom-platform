// mapsList.mjs — Google Maps list-first reader, ported from LeadForge maps_list.py (owner's method, M370).
// A real browser loads /maps/search, scrolls div[role="feed"] to the end, and reads the cards from the DOM.
// Pure parsers below are browser-free and unit-tested; EXTRACT_JS + scrollFeed run in the page (the source half).

import { reachEngine, reachedConn, typeQuery } from '../../scripts/lib-reach-engine.mjs';
export function zoomForCellKm(km) { if (km <= 1.5) return 16; if (km <= 3) return 15; if (km <= 6) return 14; return 13; }

// NETR1 (owner 2026-12-12 16:52): master's address of a located grid read, back as it was; the grid reads each point at its own place.
export function searchUrl(query, lat, lng, zoom) {
  const q = (query || '').trim().replace(/ /g, '+');
  if (lat != null && lng != null) return 'https://www.google.com/maps/search/' + q + '/@' + lat + ',' + lng + ',' + (zoom || 14) + 'z?hl=en&gl=us';
  return 'https://www.google.com/maps/search/' + q + '?hl=en&gl=us';
}

// BROWSE-LIKE-A-PERSON: Google Maps is reached by its name through the start page and the plain phrase is typed in its own box (no search link).
export async function searchMaps(conn, query, opts = {}) {
  const reached = await reachEngine(conn, 'maps', opts);
  if (!reached.ok) return { ok: false, blocked: reached.blocked };
  const c = reachedConn(reached, conn);
  return { ...(await typeQuery(c, String(query || '').trim(), opts)), conn: c };
}

const CID_RE = /!1s0x[0-9a-f]+:(0x[0-9a-f]+)/;
const LATLNG_RE = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/;
const RATING_RE = /^(\d(?:\.\d)?)\s*\(?([\d,]+)?\)?$/;
const OPEN_RE = /^(open|closed|opens)\b/i;

export function unwrapWebsite(raw) {
  if (!raw) return null;
  try { const u = new URL(raw); if (u.hostname.endsWith('google.com') && u.pathname === '/url') { const q = u.searchParams.get('q'); return q ? decodeURIComponent(q) : null; } } catch {}
  return raw;
}
export function parseRating(lines) { for (const ln of lines) { const m = RATING_RE.exec(ln.trim()); if (m) return { rating: m[1], reviewCount: m[2] || null }; } return { rating: null, reviewCount: null }; }
export function parseCategoryStreet(lines) { for (const ln of lines) { if (!ln.includes('·') || OPEN_RE.test(ln)) continue; const segs = ln.split('·').map(s => s.trim()).filter(Boolean); if (!segs.length) continue; return { category: segs[0], street: segs.length > 1 ? segs[segs.length - 1] : null }; } return { category: null, street: null }; }
export function parseOpenAndPhone(lines) { for (const ln of lines) { if (!OPEN_RE.test(ln)) continue; const segs = ln.split('·').map(s => s.trim()).filter(Boolean); if (!segs.length) return { openState: null, phone: null }; let phone = null; if (segs.length > 1) { const last = segs[segs.length - 1]; if ([...last].filter(c => c >= '0' && c <= '9').length >= 6) phone = last; } return { openState: segs[0], phone }; } return { openState: null, phone: null }; }
export function cidFromHref(href) { const m = CID_RE.exec(href || ''); if (!m) return null; try { return BigInt(m[1]).toString(); } catch { return null; } }

export function parseCard(raw) {
  const name = (raw.name || '').trim(); if (!name) return null;
  const href = raw.href || '';
  const ll = LATLNG_RE.exec(href);
  const lines = raw.lines || [];
  const { rating, reviewCount } = parseRating(lines);
  const { category, street } = parseCategoryStreet(lines);
  const { openState, phone } = parseOpenAndPhone(lines);
  return { name, href, cid: cidFromHref(href), lat: ll ? parseFloat(ll[1]) : null, lng: ll ? parseFloat(ll[2]) : null, rating, reviewCount, category, street, openState, phone, website: unwrapWebsite(raw.website) };
}
export function cardToData(parsed, locality, country) {
  const street = parsed.street;
  const address = (street && locality) ? street + ', ' + locality : (street || null);
  return { name: parsed.name, placeId: null, cid: parsed.cid, phone: parsed.phone, website: parsed.website, rating: parsed.rating, reviewCount: parsed.reviewCount, category: parsed.category, categories: parsed.category ? [parsed.category] : [], address, city: locality || null, country: country || null, lat: parsed.lat, lng: parsed.lng, openState: parsed.openState, link: parsed.href, listOnly: true };
}

// Runs in the page: div[role="feed"] a.hfpxzc -> {name, href, website, lines}. Same shape the parsers expect.
export const EXTRACT_JS = `() => {
  const abs = (el) => { const raw = el ? el.getAttribute('href') : null; if (!raw) return null; try { return new URL(raw, location.href).href; } catch (e) { return raw; } };
  const out = [];
  for (const a of document.querySelectorAll('div[role="feed"] a.hfpxzc')) {
    const card = a.closest('div[jsaction]') || a.parentElement;
    const txt = card ? card.innerText : '';
    const web = card ? card.querySelector('a[data-value="Website"]') : null;
    const lines = txt.split('\n').map(s => s.trim()).filter(Boolean);
    out.push({ name: a.getAttribute('aria-label'), href: abs(a) || '', website: abs(web), lines });
  }
  return out;
}`;
