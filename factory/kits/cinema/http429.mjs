// every the site script that calls an outside site stops at the first HTTP 429,
// also a 429 shown as a page's text (a 200 page saying "429 Too Many Requests"), and writes nothing after it. One line names the site:
//   STOP 429: <host> answered HTTP 429 (too many requests); nothing more is asked or written
// Each calling script has its proof test (proof/*-429.test.mjs, proof/city-photos.test.mjs) that feeds it a 429 from a local stub.
export const TOO_MANY = /too many requests|rate[ _-]?limit(?:ed|ing)?\b|\b(?:http|error|status)[ :]*429\b/i;
export const siteOf = (url) => { try { return new URL(String(url)).host; } catch { return String(url); } };
// a page's text is judged only when it is a page (html or plain text), and only its first 5,000 characters: a data file is never read whole here
export const pageLike = (type) => /html|text\/plain/i.test(String(type || ''));
export const says429 = (text) => TOO_MANY.test(String(text || '').slice(0, 5000));
export class Stop429 extends Error {
  constructor(url, how = 'HTTP 429') { super(`STOP 429: ${siteOf(url)} answered ${how} (too many requests); nothing more is asked or written`); this.name = 'Stop429'; this.site = siteOf(url); }
}
export const is429Error = (e) => e?.name === 'Stop429';
/** throws Stop429 when res is a 429 (the status, or a page that says so); the body of a 429 status is cancelled first (no open request) */
export async function check429(res, url) {
  if (res.status === 429) { try { await res.body?.cancel(); } catch {} throw new Stop429(url); }
  if (pageLike(res.headers?.get?.('content-type')) && says429(await res.clone().text())) throw new Stop429(url, 'HTTP ' + res.status + ' with a page that says 429');
  return res;
}
/** for a script's top level: the 429 line on stderr and exit 4; any other error is thrown on */
export function exit429(e) {
  if (!is429Error(e)) throw e;
  console.error(e.message);
  process.exit(4);
}
