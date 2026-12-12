// lib-index-lines.mjs -- the report lines of the "Pages in the search index" block (NETR2B, owner's data owner 17:33).
// The sitemap declared count is the number we trust (read from the site itself). The Bing site: count comes from a datacenter exit and is
// degraded: it is only ever printed with the word degraded, never as a clean figure. nTxt formats a number or "not shown".
export function indexLines(d, nTxt) {
  const y = (d && d.summary) || {}, g = y.google || {}, b = y.bing || {};
  const declared = [b.declaredUrls, g.declaredUrls].find((v) => typeof v === "number" && v >= 0);
  const L = [declared != null ? `- The site's sitemap declares ${nTxt(declared)} pages (the figure to use; read from the site itself)` : "- The site's sitemap was not read, so no page count is given"];
  L.push(`- Google lists ${nTxt(g.indexedCount)} pages for the site (the engine's own count)`);
  L.push(b.indexedCount == null ? "- Bing: count not shown (degraded from a datacenter exit)" : `- Bing shows ${nTxt(b.indexedCount)} pages, degraded: counted from a datacenter exit, not a clean figure`);
  L.push(`- ${y.servicesListed ?? 0} of ${y.servicesChecked ?? 0} services have a listed page${(y.servicesMissing || []).length ? ` (none for: ${y.servicesMissing.join(", ")})` : ""}`);
  return L;
}
