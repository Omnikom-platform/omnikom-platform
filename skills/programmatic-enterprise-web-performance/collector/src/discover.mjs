// Competitors = the domains ranking in organic results (google + bing), minus the client and the big platforms, by frequency.
const SKIP = /(^|\.)(google|bing|facebook|instagram|youtube|yelp|linkedin|pinterest|twitter|x|tiktok|wikipedia|maps)\./;
export function discoverCompetitors(browserResults, clientDomain, max = 10) {
  const client = (clientDomain || '').replace(/^www\./, '').toLowerCase();
  const tally = {};
  for (const r of (browserResults || [])) for (const o of ((r.serp && r.serp.organic) || [])) {
    try {
      const h = new URL(o.url).hostname.replace(/^www\./, '').toLowerCase();
      if (!h || h === client || SKIP.test('.' + h)) continue;
      tally[h] = (tally[h] || 0) + 1;
    } catch { /* skip unparseable */ }
  }
  return Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([h]) => h).slice(0, max);
}
