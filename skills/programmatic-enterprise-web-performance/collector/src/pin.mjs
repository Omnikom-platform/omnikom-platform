// pin.mjs -- COLLECT-FIT PIN: a local serp / bing-serp query is typed with the place ("<phrase> City, ST"), and a row is PASS only when the page is for what was typed.
// Pure (no imports). Owner words: HEAD 2026-12-13 08:47 and OMNIFRAME 08:49 (pin by query text, never a built URL; the gate must require the query actually ran).
export const STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming' };
const esc = (t) => String(t).replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
const abbrOf = (state) => { const s = String(state || '').trim(); if (STATES[s.toUpperCase()]) return s.toUpperCase(); const hit = Object.entries(STATES).find(([, n]) => n.toLowerCase() === s.toLowerCase()); return hit ? hit[0] : ''; };

// what is typed for one seed s = { query, city, state }: no city (a national phrase) = the phrase alone; a city with no state = an error, never a bare query
export function typedQueryOf(s) {
  const query = String((s && s.query) || '').trim();
  const city = String((s && s.city) || '').trim();
  if (!city) return { typed: query };
  const ab = abbrOf(s.state);
  if (!ab) return { error: 'no state to pin for "' + city + '"' };
  const tail = new RegExp('\\b' + esc(city) + ',?\\s+(' + ab + '|' + esc(STATES[ab]) + ')\\s*$', 'i');
  if (tail.test(query)) return { typed: query };
  const endCity = new RegExp('\\b' + esc(city) + '$', 'i');   // the phrase already ends with the city: only the state is added
  return { typed: endCity.test(query) ? query + ', ' + ab : query + ' ' + city + ', ' + ab };
}

// applyFit(rec): a PASS record of a serp / bing-serp job that fails the judge becomes an ERROR row with its reason (the rows stay in the record for the log)
export function applyFit(rec) {
  if (!rec || rec.result !== 'PASS') return rec;
  const f = pageFitsQuery(rec);
  return f.ok ? rec : { ...rec, result: 'ERROR', error: f.reason };
}

const START_PAGE = /^\s*(search\s*[-|]\s*microsoft bing|bing|google|microsoft bing)\s*(;\s*bing)?\s*$/i;
const stateRe = (ab) => new RegExp('(,\\s*' + ab + '\\b|\\s' + ab + '\\s|\\s' + ab + '$|' + esc(STATES[ab]) + ')');   // ", CA" " CA " "California"; the abbreviation is case-sensitive

// pageFitsQuery(rec): { ok, reason }. rec = the record of a serp or bing-serp job { results, serp, city, state, typed, boxHeld }.
// ok only when the engine box held the typed query AND a result names the city AND a result names the state.
export function pageFitsQuery(rec) {
  if (!rec) return { ok: false, reason: 'query not run' };
  const titles = [...(rec.results || []), ...(((rec.serp && rec.serp.organic) || []).flatMap((o) => [o.title, o.url]))].map((t) => String(t || ''));
  if (rec.boxHeld !== true) return { ok: false, reason: 'query not run' };
  if (!titles.length || titles.every((t) => START_PAGE.test(t))) return { ok: false, reason: 'query not run' };
  const city = String(rec.city || '').trim();
  if (!city) return { ok: true, reason: '' };
  const ab = abbrOf(rec.state) || (abbrOf(city) && abbrOf(city));
  if (!ab) return { ok: false, reason: 'no state to pin' };
  const cityRe = new RegExp('(^|[^a-z0-9])' + esc(city).replace(/\s+/g, '[\\s-]+') + '([^a-z0-9]|$)', 'i');
  const cityNamed = abbrOf(city) && !rec.state ? true : titles.some((t) => cityRe.test(t));
  const stateNamed = titles.some((t) => stateRe(ab).test(t));
  return cityNamed && stateNamed ? { ok: true, reason: '' } : { ok: false, reason: 'off-place' };
}
