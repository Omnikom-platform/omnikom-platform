// The core's own fixed words follow the client's country (CORE-SPELL). The rule is the feeder's: the plan's own client.country, else
// client.legal.privacy or client.legal.terms ending in "-us" means US, else unknown. The core stands alone, so the rule is copied, not imported.
const code = (v) => {
  const s = String(v && typeof v === 'object' && 'value' in v ? v.value : v || '').trim().toUpperCase();
  return ['USA', 'UNITED STATES', 'UNITED STATES OF AMERICA'].includes(s) ? 'US' : s || undefined;
};
export function countryOf(plan) {
  const c = plan && plan.client;
  const given = code(c && c.country);
  if (given) return given;
  const lg = (c && c.legal) || {};
  return [lg.privacy, lg.terms].some((t) => typeof t === 'string' && t.toLowerCase().endsWith('-us')) ? 'US' : undefined;
}

// British form -> US form (lower case; the case of the first letter is kept)
const US = { licence: 'license', licences: 'licenses', licenced: 'licensed', neighbourhood: 'neighborhood', neighbourhoods: 'neighborhoods', colour: 'color', colours: 'colors', centre: 'center', centres: 'centers', favourite: 'favorite', favourites: 'favorites', organise: 'organize', organises: 'organizes', organised: 'organized', organising: 'organizing', realise: 'realize', realises: 'realizes', realised: 'realized', realising: 'realizing', enquiry: 'inquiry', enquiries: 'inquiries', whilst: 'while' };
const RE = new RegExp('\\b(' + Object.keys(US).join('|') + ')\\b', 'gi');
const cased = (from, to) => (from === from.toUpperCase() && from.length > 1 ? to.toUpperCase() : from[0] === from[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to);

// a fixed word of the core for this plan: US spelling for a US plan, the text as it is for any other
export function localize(plan, text) {
  const t = String(text);
  return countryOf(plan) === 'US' ? t.replace(RE, (m) => cased(m, US[m.toLowerCase()])) : t;
}
