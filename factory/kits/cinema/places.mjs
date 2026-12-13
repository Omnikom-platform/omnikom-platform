import { T } from './pack.mjs';
// her cities and valleys, ONE list. Per-city facts live in the CITY row (name, valley, map point,
// census place code), per-valley facts in the VALLEYS row. lib.mjs, launch-check, programmatic-check and market-data read
// it from here; no other file types the list. No side effects but the proof fixture below, so any script can import it.
import fs from 'node:fs';
import path from 'node:path';

import { PACK_DIR } from './pack.mjs';
const PLACES = JSON.parse(fs.readFileSync(path.join(PACK_DIR, 'places.json'), 'utf8'));   // CITY, VALLEYS and NEARBY: the client's places are pack data
export const CITY = PLACES.CITY;
// one row per valley, in her order. name = the heading; say = the name inside a sentence; region = the wider area
// the titles name; nearbyHomes = its chapter on the map also counts her homes in NEARBY places of that valley (today only a valley does).
// style = the valley's own style key (the v<style> class of its tiles, the v-<style> class of
// its pins; a pin's CHAPTER is its data-ch, build.mjs). It stays with the NAME, never with the position, so a valley inserted in her order moves no other valley's look. A new valley takes
// the next free key. A row without one (a proof fixture) gets its position. A valley with no city yet is held: no list, chapter or count shows it.
export const VALLEYS = PLACES.VALLEYS;
// the valleys that have at least one city row, in her order: every list, chapter and count reads these (a held valley shows nowhere)
export const shownValleys = () => VALLEYS.filter(v => Object.values(CITY).some(c => c.v === v.name));
export const valleyStyle = v => { const i = VALLEYS.findIndex(x => x.name === v); return VALLEYS[i]?.style ?? i; };
// the map's chapters read these rows (one chapter per row, in this order). view = the 3D camera's composition for
// the chapter (az = bearing from the target to the camera, 0 north and 90 east; pitch below the horizon; fov; shift along the view,
// km; fr = the lit radius, km); the distance is fitted to the cities and the panel by the map, so a row gives the angle only.
// color = the light of its cities. A row without them (a proof fixture) gets the defaults below.
export const DEFAULT_VIEW = { az: 200, pitch: 56, fov: 34, shift: 4, fr: 40 }, DEFAULT_COLOR = '#E7C891';
export const chapterViews = () => shownValleys().map(v => ({ name: v.name, color: v.color || DEFAULT_COLOR, view: { ...DEFAULT_VIEW, ...(v.view || {}) } }));
export const valleyIndex = v => VALLEYS.findIndex(x => x.name === v);
// places a listing names that are not among her cities, each with the valley its listing is grouped
// under. VALLEY_OF reads CITY, then NEARBY, and throws on anything else: a new listing place is added here, never guessed.
// (Roseville, a city, Merced, Turlock and Ceres read "a valley" as the old default gave them; a city and a city are her cities now.)
export const NEARBY = PLACES.NEARBY;
export const VALLEY_OF = c => { const v = Object.values(CITY).find(x => x.name === c)?.v ?? (Object.hasOwn(NEARBY, c) ? NEARBY[c] : null); if (!v) throw new Error(`VALLEY_OF: "${c}" is in neither CITY nor NEARBY (lib.mjs): add it to one`); return v; };
// R16: a city counts only as a whole word of the slug (an "s" may follow: "elk-groves-library"), so multi-word slugs match and
// "dubliners" is not a city; the neighbourhood names after it keep their posts' city
export const POST_CITY = (slug, list = CITY) => (Object.keys(list).find(c => new RegExp(`(^|-)${c}s?(-|$)`).test(slug)) || (/storefront|main-street|ruby-hill/.test(slug) ? T("places.POST_CITY.s01") : /hacienda/.test(slug) ? T("places.POST_CITY.s02") : /willow-glen|lincoln-avenue/.test(slug) ? T("places.POST_CITY.s03") : null));
// city photos: her neighbourhood photo, or (a city, a city) the front of a home she sold there
// every count of her cities or valleys and every typed list of valleys comes from CITY and
// VALLEYS through these, so a city or valley added to the list changes every page that names the count or the list
const NUMW = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'twenty-one', 'twenty-two', 'twenty-three', 'twenty-four', 'twenty-five', 'twenty-six', 'twenty-seven', 'twenty-eight', 'twenty-nine', 'thirty'];
export const numWord = n => NUMW[n] ?? String(n);
export const Cap = s => s.charAt(0).toUpperCase() + s.slice(1);
export const nCities = () => Object.keys(CITY).length, nValleys = () => shownValleys().length;
export const joinWords = (a, and = 'and') => (a.length > 1 ? `${a.slice(0, -1).join(', ')} ${and} ${a[a.length - 1]}` : a[0] ?? '');
export const valleySay = (and = 'and') => joinWords(shownValleys().map(v => v.say), and);
// her reach sentence (data.json approach, "Geographic Reach", the {{reach}} mark): counts and valley list from the rows above
export const reachSay = () => `Serves ${numWord(nCities())} cities across ${numWord(nValleys())} valleys: ${valleySay()}.`;
// the neighborhoods hub description (lib.mjs page() stops at 165 characters): the full sentence names every valley; a list too long
// for it says the count instead ("across six valleys"), so any valley added to VALLEYS still builds
export const hubDesc = ({ n, first, last, says }) => {
  const head = `${T("places.head.s01", n, first, last)}`;
  const full = `${head}${joinWords(says)}.`;
  return full.length <= 165 ? full : `${head}${numWord(says.length)} valleys.`;
};
export const regionSay = (and = 'and') => joinWords([...new Set(shownValleys().map(v => v.region))], and);

// a PROOF build may add a test city and valley from a file (env CINEMA_AREAS_FIXTURE). It only adds: a
// name or slug she already has throws. launch-check refuses any folder built with it (the env is set, or a page carries the fixture mark), so it never ships.
export const FIXTURE = process.env.CINEMA_AREAS_FIXTURE || '';
// the slugs and valley names a proof fixture appended: they are not hers, so the claims check leaves them out of every rank and count
export const FIX_CITIES = new Set(), FIX_VALLEYS = new Set();
if (FIXTURE) {
  const fx = JSON.parse(fs.readFileSync(path.resolve(FIXTURE), 'utf8'));
  for (const v of fx.valleys || []) { if (VALLEYS.some(x => x.name === v.name)) throw new Error(`fixture: valley "${v.name}" exists`); VALLEYS.push(v); FIX_VALLEYS.add(v.name); }
  for (const [s, c] of Object.entries(fx.cities || {})) {
    if (CITY[s] || Object.values(CITY).some(x => x.name === c.name) || Object.hasOwn(NEARBY, c.name)) throw new Error(`fixture: city "${s}" / "${c.name}" exists`);
    if (valleyIndex(c.v) < 0) throw new Error(`fixture: city "${s}" names no valley in VALLEYS`);
    CITY[s] = c; FIX_CITIES.add(s);
  }
}
