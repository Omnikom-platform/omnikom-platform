// GATHER-FILTER (owner M386: "the amount of data needed to be collected per type of data"): the ONE family -> collector-lane map.
// A family is one row of scripts/client-board-contract.json (key = row id; scripts/test-gather-filter.mjs case 8 keeps the two
// and the collect-<family> pipeline steps one list). Data only: the sizing functions are pure. Read by
// scripts/capture-collect.mjs (--only) and collect.mjs (the lane filter). Rows with no lane here are not collector families:
// bing, ai (own steps), competitors, speed, authority, site-phrases.
//   row      the contract row id
//   seams    the collect.mjs sources that feed the row's count
//   lanes    the collect() lanes the filter turns ON; every other lane never starts
//   entries  the collector entry files the adapter runs, in order
//   captures where its rows land under {pewp}
//   unit     what --target <n> counts
//   fixed    set where no cap reaches the seams: --target is refused and this is what the run asks
//   floor(p) the amount the contract floor asks for, p = { services, cities, social } (lists); 0 = no cap
//   target(n) that amount as the child's cap argument (seedLimit or mapsMax)
//   gap      what these seams cannot reach of the row's floor (printed by the adapter, never hidden)
const AMRIT = 'collect-amrit.mjs';
const count = (a) => (Array.isArray(a) ? a.length : 0);
const seedCap = (n) => ({ seedLimit: n });

export const FAMILIES = {
  demand: { row: 'demand', seams: ['autocomplete (google + bing)', 'serp (results-page questions and related searches)'], lanes: ['autocomplete', 'serp'], entries: [AMRIT],
    captures: ['captures/autocomplete', 'captures/serp'], unit: 'seed searches',
    floor: (p) => Math.max(Math.ceil(150 / 10), count(p.services)),   // 150 distinct at 10 Google suggestions a seed, and at least one seed per service
    target: seedCap, gap: 'Bing related keywords come from demand-bing and Search Console queries from search-console, not from this collector' },
  serp: { row: 'serp', seams: ['serp (google results page per seed)'], lanes: ['serp'], entries: [AMRIT],
    captures: ['captures/serp'], unit: 'results pages',
    floor: (p) => Math.min(count(p.services) * count(p.cities), 20),   // every service in each city, up to 20 per run
    target: seedCap },
  maps: { row: 'maps', seams: ['mapsGrid'], lanes: ['maps'], entries: ['collect-maps.mjs'],
    captures: ['captures/local/grid'], unit: 'grid captures',
    floor: (p) => (count(p.services) && count(p.cities) ? count(p.services) * count(p.cities) + 3 * 3 : 0),   // each service at each city centre + a 3x3 grid on the main city
    target: (n) => ({ mapsMax: n || 200 }) },
  reviews: { row: 'reviews', seams: ['reputation (google, bbb, yelp)', 'directories (citations)'], lanes: ['reputation', 'directories'], entries: [AMRIT, 'collect-directories.mjs'],
    captures: ['captures/reputation', 'captures/local/citations.json'], unit: 'rated subjects',
    fixed: 'every review site for the client and every directory in rules/citation-sources.json',
    floor: () => 6, target: seedCap, gap: 'the floor is 6 subjects (client and top 5 competitors); the reputation seam reads the client only, so competitor ratings are NOT collected' },
  trends: { row: 'trends', seams: ['trends'], lanes: ['trends'], entries: [AMRIT],
    captures: ['captures/trends'], unit: 'services',
    floor: (p) => count(p.services), target: seedCap, gap: 'related and rising queries are NOT collected: the trends seam reads the region rows only' },
  social: { row: 'social', seams: ['social'], lanes: ['social'], entries: [AMRIT],
    captures: ['captures/social'], unit: 'profiles',
    floor: (p) => count(p.social), target: seedCap },
  ads: { row: 'ads', seams: ['ads (google transparency, meta ad library)'], lanes: ['ads'], entries: [AMRIT],
    captures: ['captures/ads'], unit: 'advertisers',
    fixed: 'every ad library for the client',
    floor: () => 6, target: seedCap, gap: 'the floor is the client and the top 5 competitors; the ads seam reads the client only, so competitor ads are NOT collected' },
  index: { row: 'index', seams: ['indexCoverage (sitemap + Bing site:)'], lanes: ['index'], entries: [AMRIT],
    captures: ['captures/index'], unit: 'engines with a site: count',
    fixed: 'every index count of the client domain',
    floor: () => 2, target: seedCap, gap: 'the seam reads the Bing site: count and the sitemap; a Google site: count and the per-service checks are NOT collected' },
};
