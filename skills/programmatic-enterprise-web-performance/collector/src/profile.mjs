// The client profile is the REQUIRED input to the engine — it is never run blind. It drives seeds, geo and which sources.
// US state abbreviation -> full name, for the Google uule canonical (Google matches GeoTarget canonical names like
// "Union City,California,United States"; a 2-letter "CA" is NOT a canonical name and is ignored, so the uule must use the full name).
export const STATE_FULL = { AL:'Alabama', AK:'Alaska', AZ:'Arizona', AR:'Arkansas', CA:'California', CO:'Colorado', CT:'Connecticut', DE:'Delaware', DC:'District of Columbia', FL:'Florida', GA:'Georgia', HI:'Hawaii', ID:'Idaho', IL:'Illinois', IN:'Indiana', IA:'Iowa', KS:'Kansas', KY:'Kentucky', LA:'Louisiana', ME:'Maine', MD:'Maryland', MA:'Massachusetts', MI:'Michigan', MN:'Minnesota', MS:'Mississippi', MO:'Missouri', MT:'Montana', NE:'Nebraska', NV:'Nevada', NH:'New Hampshire', NJ:'New Jersey', NM:'New Mexico', NY:'New York', NC:'North Carolina', ND:'North Dakota', OH:'Ohio', OK:'Oklahoma', OR:'Oregon', PA:'Pennsylvania', RI:'Rhode Island', SC:'South Carolina', SD:'South Dakota', TN:'Tennessee', TX:'Texas', UT:'Utah', VT:'Vermont', VA:'Virginia', WA:'Washington', WV:'West Virginia', WI:'Wisconsin', WY:'Wyoming' };
// Expand a 2-letter state to its full name for the uule canonical; a full name or unknown value passes through unchanged.
export function stateFull(s) { const k = String(s || '').trim(); return STATE_FULL[k.toUpperCase()] || k; }
export function validateProfile(p) {
  if (!p || typeof p !== 'object') throw new Error('profile: object required');
  for (const k of ['id', 'business', 'services', 'serviceAreas']) if (!p[k]) throw new Error('profile: missing required field "' + k + '"');
  if (!p.business.name) throw new Error('profile.business.name required');
  if (!Array.isArray(p.services) || !p.services.length) throw new Error('profile.services must be a non-empty array');
  if (!Array.isArray(p.serviceAreas) || (!p.serviceAreas.length && !p.national && !p.statewide)) throw new Error('profile.serviceAreas must be a non-empty array (only a national or whole-state profile has none)');
  for (const c of p.serviceAreas) {
    if (!c.city || !c.state) throw new Error('each serviceArea needs {city,state}');
    // coordinates come from the grid plan, which a first run does not have; only the maps grid needs them and it reads that plan itself
    if (('lat' in c || 'lng' in c) && (typeof c.lat !== 'number' || typeof c.lng !== 'number')) throw new Error('serviceArea ' + c.city + ' needs numeric lat,lng (for the map pack)');
  }
  return true;
}
// PHRASES-FROM-PREP PB2D: the Google queries are the lines of the phrase sheet (nothing is made from services x places); no "sheet ok" = BLOCKED or WAIT (lib-phrase-sheet.sheetPhrases)
import { createRequire } from 'node:module';
const loadSheet = () => createRequire(import.meta.url)('../../scripts/lib-phrase-sheet.mjs');   // lazy: a run with seedsOverride never loads it
export function deriveSeeds(p, runDir) {
  if (!runDir) throw new Error('BLOCKED: no phrase sheet (the run folder is not named): build it with node scripts/phrase-sheet.mjs build <run folder>, read it, then: sheet ok');
  return loadSheet().sheetPhrases(runDir, 'google').map((l) => {
    const c = p.serviceAreas.find((a) => a.city.toLowerCase() === String(l.place || '').toLowerCase()) || p.serviceAreas[0];
    return { query: l.phrase, service: l.phrase, city: c && c.city, state: c && c.state, lat: c && c.lat, lng: c && c.lng,
      canonical: c ? c.city + ',' + stateFull(c.stateName || c.state) + ',United States' : 'United States' };
  });
}
// a review site is a name to reach (start-page box), then a plain phrase typed in the site's own box: no directory url is built
export const directoryReach = (dir, city) => ({ engine: dir.engine, query: String(dir.search || '').replace('{city}', city) });
export const SAMPLE = {
  id: 'sample-re-fremont',
  business: { name: 'Acme Realty', domain: 'example.com', phone: '', categories: ['Real estate agency'] },
  services: ['real estate agent'],
  serviceAreas: [
    { city: 'Fremont', state: 'CA', stateName: 'California', lat: 37.5485, lng: -121.9886 },
    { city: 'San Jose', state: 'CA', stateName: 'California', lat: 37.3382, lng: -121.8863 },
  ],
  competitors: ['example.com'],
  directories: [{ name: 'yelp', engine: 'yelp', search: 'real estate agents {city}', selector: 'h3 a' }],
};
