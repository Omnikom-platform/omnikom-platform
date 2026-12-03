// us-browser-fallback.mjs -- the datacenter -> US real-Edge reader fallback decision, factored out of sources.mjs so it is
// PURE (zero imports) and unit-tested with no browser (scripts/test-us-fallback.mjs). sources.mjs's serpViaUsBrowser and the
// browserJob serp branch call these; the capture shape (serp.organic/footer/...) is unchanged.
//
// usReaderToFb(r): map a us-browser-reader read() result to the fallback's own shape.
//   robot wall            -> { robot: true }
//   a status wall that the recovery ladder ran on and could not clear (HTTP 429/403/503; readWithRecovery sets blocked:true,
//     robot:false) -> { blocked: true, wall } with wall from recovered.wall ('throttled' | 'no-checkbox' | ...), else 'status'.
//     Without this a surviving 503 fell through as empty organic and the row kept the DATACENTER reason -- the AUDIT Gather
//     tile then showed a datacenter BLOCK, not the US reader's real wall (CLAUDE.md rule 4: BLOCKED for this run, no cooldown).
//   otherwise             -> { serp: {...}, footerCity }
export function usReaderToFb(r) {
  if (!r) return { error: 'no reader result' };
  if (r.robot) return { robot: true };
  if (r.blocked) return { blocked: true, wall: (r.recovered && r.recovered.wall) || 'status' };
  const organic = (r.rows || []).map((row, i) => ({ position: i + 1, url: row.url, title: row.title }));
  return { serp: { organic, footer: r.footer || '', paa: [], relatedSearches: [], resultStats: '', aiOverview: { present: false, text: '', sources: [] } }, footerCity: r.footerCity };
}

// usSerpFallback(fb, r): decide the SERP row after the datacenter path was walled and we read through the US real-Edge reader.
// fb = usReaderToFb(...) result; r = the datacenter result, kept as the base when both paths are walled.
// Returns { r, via } to apply, or null to keep the datacenter result unchanged (the reader cleared but found no organic).
export function usSerpFallback(fb, r) {
  if (fb && fb.serp && (fb.serp.organic || []).length)
    return { r: { status: 200, result: 'PASS', serp: fb.serp, names: fb.serp.organic.map(o => o.title), diag: r && r.diag }, via: 'us-browser-reader' };
  if (fb && fb.robot)
    return { r: { ...(r || {}), result: 'BLOCK', diag: { reason: 'robot wall on both the datacenter path and the US real-Edge reader' } }, via: 'us-browser-reader' };
  if (fb && fb.blocked)
    return { r: { ...(r || {}), result: 'BLOCK', diag: { reason: 'the US real-Edge reader was walled too (' + (fb.wall || 'status') + '): the recovery ladder ran and the wall held -- BLOCKED for this run only, no cooldown (CLAUDE.md rule 4)' } }, via: 'us-browser-reader' };
  return null;
}
