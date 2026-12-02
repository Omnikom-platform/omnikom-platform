// The index tier's site-none rule, kept in its own light module so it is testable offline:
// importing collect.mjs pulls the browser closure (patchright); this module pulls nothing heavy.
//
// With no client site (site: none) there is no site to search, so collect must NOT call
// indexCoverage. The tier is marked skipped (no site) in the snapshot output, carrying no count,
// so a client with no website can never read as "0 pages indexed". With a real site this returns
// null, and collect falls through to indexCoverage.
export function indexSkipMarker(clientDomain) {
  return clientDomain
    ? null
    : { type: 'index', engine: 'bing', domain: '', at: Date.now(), skipped: 'no site' };
}
