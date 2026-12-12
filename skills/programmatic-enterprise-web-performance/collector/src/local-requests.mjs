// local-requests.mjs -- the two OmniFrame network requests for the local pack, loaded only when called (bing-local.mjs imports the engine).
// googleLocal: Google Maps tbm=map&pb= with the point in the pb. bingLocal: Bing's overlaybfpr local list. Wired into mapsGrid (sources-extra.mjs).
export const localRequests = {
  google: async (...a) => (await import('./google-local.mjs')).googleLocal(...a),
  bing: async (...a) => (await import('./bing-local.mjs')).bingLocal(...a),
};
