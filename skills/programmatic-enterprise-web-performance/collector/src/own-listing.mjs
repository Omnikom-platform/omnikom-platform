// OWN-RANK (HEAD 2026-12-22): a listing is the client only when its NAME and a SECOND FACT of the client's record agree: phone (whole number),
// address, website or place id. One rule for the Google rank, the Bing rank and the client's own profile. One side alone is "not sure".
import path from 'node:path';
import { normName, normPhone, normAddress, domainOf, readJson } from '../../scripts/local-lib.mjs';
import { STATE_FULL, stateFull } from './profile.mjs';
import { profileRef } from './business-profile.mjs';

// The client's facts: the collector's profile, plus the addresses, declared aliases and Google profile (existing.businessProfile, a link or an id)
// of the run folder's business.json.
export function clientFacts(profile, pewpDir = null) {
  const record = (pewpDir && readJson(path.join(pewpDir, 'business.json'))) || {};
  const sources = [profile, profile.business || {}, record];
  const list = (pick) => [...new Set(sources.flatMap(pick).filter(Boolean))];
  const ref = String(record.existing?.businessProfile || profile.gbp || ''), given = profileRef(ref);   // null: not a Google profile link or id
  return {
    names: list((s) => [s.name, ...(s.aliases || [])]),
    phone: String((profile.business && profile.business.phone) || profile.phone || ''),
    addresses: list((s) => [s.address, ...(s.locations || []).map((l) => l.address)]),
    domain: domainOf(profile.domain || (profile.business && profile.business.domain)),
    placeId: (given && ref.match(/ChIJ[\w-]+/)?.[0]) || null,
    cid: given?.cid || null,
  };
}

const STATES = new Set(Object.values(STATE_FULL).map((s) => s.toLowerCase()));
const COUNTRY = /^(usa?|u\.s\.a?\.?|united states( of america)?)$/i, ZIP = /\s*\b\d{5}(-\d{4})?\b/;

function place(address) {
  const parts = String(address || '').split(',').map((s) => s.trim()).filter((p) => p && !COUNTRY.test(p))
    .join(', ').replace(/,? +([A-Z]{2})((,? +[0-9]{5}(-[0-9]{4})?)?)$/, ', $1$2').split(', ');   // "Austin TX 78701": no comma before the state
  const region = (p) => stateFull(p.replace(ZIP, '').replace(/[.]/g, '')).toLowerCase();
  const at = parts.findLastIndex((p, i) => i > 0 && STATES.has(region(p)));
  return {
    street: normAddress(parts[0]).replace(/ (ste|apt|unit) .*$/, ''),
    zip: (parts.slice(1).join(' ').match(/\b\d{5}\b/) || [])[0],
    state: at > 1 || (at > 0 && ZIP.test(parts.slice(1).join(' '))) ? region(parts[at]) : '',
    town: normAddress((at > 1 ? parts[at - 1] : at < 0 && parts.length > 1 ? parts[parts.length - 1] : '').replace(ZIP, '')),
  };
}
// The same numbered street (no suite), proven by the zip on both sides or by town and state on both; any of the three that both sides
// give and that differs refuses. In doubt the answer is no (the listing is then "not sure").
function sameAddress(a, b) {
  const x = place(a), y = place(b);
  // "100 Main St Austin, TX": no comma before the town; it is cut only when the other side names that town
  for (const [p, q] of [[x, y], [y, x]]) if (!p.town && q.town && p.street.endsWith(' ' + q.town)) { p.street = p.street.slice(0, -q.town.length - 1); p.town = q.town; }
  const differ = (k) => x[k] && y[k] && x[k] !== y[k];
  return /^\d/.test(x.street) && x.street === y.street && !['zip', 'state', 'town'].some(differ)
    && !!((x.zip && y.zip) || (x.town && y.town && x.state && y.state));
}

// Both addresses known and none of the client's is in the listing's state: a contradiction, whatever else agrees (lead's ruling, review 2).
function otherState(addresses, address) {
  const theirs = place(address).state, mine = addresses.map((a) => place(a).state).filter(Boolean);
  return !!theirs && mine.length > 0 && !mine.includes(theirs);
}

// what of one listing agrees with the client: 'name' = the whole name or an alias, also inside a longer one ("<name> - <town> office")
function agreed(listing, { names = [], phone = '', addresses = [], domain = '', placeId = null, cid = null }) {
  const title = ' ' + normName(listing.name || '') + ' ', host = domainOf(listing.website);
  return [
    names.some((n) => normName(n) && title.includes(' ' + normName(n) + ' ')) && 'name',
    normPhone(phone) && normPhone(listing.phone) === normPhone(phone) && 'phone',
    addresses.some((a) => sameAddress(a, listing.address)) && 'address',
    domain && (host === domain || host.endsWith('.' + domain)) && 'website',
    ((placeId && listing.placeId === placeId) || (cid && profileRef(listing.cid)?.cid === cid)) && 'place id',
  ].filter(Boolean);
}

// The first listing where the name and a second fact agree, in no other state, is the client (own). With none, the first listing where anything
// agrees is notSure.
export function ownListing(listings, client) {
  let notSure = null;
  for (let index = 0; index < listings.length; index++) {
    const by = agreed(listings[index], client), name = listings[index].name, away = otherState(client.addresses || [], listings[index].address);
    if (!away && by.length > 1 && by[0] === 'name') return { index, own: { name, by }, notSure: null };
    if (by.length && !notSure) notSure = { name, by, ...(away ? { why: 'the listing is in another state' } : {}) };
  }
  return { index: -1, own: null, notSure };
}
