// transport.mjs — the ONE network transport for the collector, with antidetect swap-on-catch.
//
// Every non-browser network fetch goes through request(). On a bot-catch (HTTP 429/403, or a
// robot / challenge / block body signature) OR a thrown error on the first exit, request() retries
// ONCE on another live US exit and surfaces the swap ({ swapped, exit, prevExit, caught }). This is
// the owner's B-RULING swap-and-continue: a caught lane moves to a fresh IP, it never sinks the run.
//
// read.mjs / patchright stay behind the SAME contract via swapOnCatch(): collect.mjs's browser lanes
// call it so an exit-level BLOCK / throw swaps to another live exit exactly like the HTTP path.
//
// Dependency note: got-scraping is imported LAZILY inside httpSend so this module — and the stubbed
// forced-catch unit test that injects its own `send` — imports with no node_modules present. The
// production install provides got-scraping 4.2.2 (collector/package.json). net.mjs is dependency-free.

import { ensureBridgeFor } from './net.mjs';

// Bot-catch signatures (kept in sync with read.mjs's wall regexes).
const ROBOT = /unusual traffic|before you continue|i'?m not a robot|are you a robot|our systems have detected|detected unusual/i;
const BLOCK = /datadome|access to this page has been denied|press & hold|request (could not be satisfied|blocked)|been blocked|enable javascript and cookies|access denied/i;
const CHALLENGE = /just a moment|attention required|checking your browser|verifying you are human|verify you are human/i;

// A network response is a bot-catch when the host throttled (429), refused (403), or served a wall page.
export function isBotCatch({ status, body = '' } = {}) {
  if (status === 429) return '429';
  if (status === 403) return '403';
  const head = typeof body === 'string' ? body.slice(0, 4000) : '';
  if (ROBOT.test(head)) return 'robot';
  if (BLOCK.test(head)) return 'block';
  if (CHALLENGE.test(head)) return 'challenge';
  return null;
}

// Live-exit registry: collect.mjs sets this once after ensureExits(), so every fetchDirect call can
// swap onto a verified-live US lane without threading `exits` through every source function.
let LIVE_EXITS = ['us'];
export function setLiveExits(exits) { LIVE_EXITS = (Array.isArray(exits) && exits.length) ? [...new Set(exits)] : ['us']; return LIVE_EXITS; }
export function liveExits() { return [...LIVE_EXITS]; }

// ---- the one swap-on-catch core (transport-agnostic; `send` is the network leaf) ----
// send: async ({ url, egress, timeout, headers }) => { status, body, bytes }
export async function request({ url, exits, timeout = 25000, headers = {}, send } = {}) {
  const leaf = send || httpSend;
  const order = [...new Set((Array.isArray(exits) && exits.length) ? exits : liveExits())];
  const first = order[0] || 'us';
  const alt = order.find((e) => e !== first) || null;

  let r, caught, threw = null;
  try { r = await leaf({ url, egress: first, timeout, headers }); caught = isBotCatch(r); }
  catch (e) { threw = e; caught = 'throw:' + String((e && e.message) || e).slice(0, 80); }

  if (!caught) return { ...r, exit: first, swapped: false, caught: null };

  // swap-on-catch: retry ONCE on another live exit, surface the swap
  if (!alt) {
    if (threw) throw threw;                                  // nowhere to swap and the leaf threw: surface it
    return { ...r, exit: first, swapped: false, caught };     // single live exit: report the catch honestly
  }
  const r2 = await leaf({ url, egress: alt, timeout, headers });
  return { ...r2, exit: alt, swapped: true, caught, prevExit: first };
}

// swapOnCatch — the SAME contract for a job that returns a {status, result} record (read.mjs / patchright)
// or throws. job(egress) => record. A catch is: the job throws, isBotCatch(record) hits, or result==='BLOCK'.
// On a clean pass the record is returned untouched; on a swap the alt record carries { swapped, swapExit, swapCaught }.
// opts.swapOnWall = false (stage 2 browser reads): a wall (result BLOCK, 429/403, a challenge page) is NOT moved to another exit; the job ends as a wall after
// the reader's own one recovery. Only a throw or a result of ERROR (ECONNRESET, socks failure, timeout) swaps.
export async function swapOnCatch(job, egress, exits = liveExits(), ctx = null, { swapOnWall = true } = {}) {
  const order = [...new Set((Array.isArray(exits) && exits.length) ? exits : [egress])];
  const alt = order.find((e) => e !== egress) || null;
  const caughtOf = (rec) => (!swapOnWall ? (rec && rec.result === 'ERROR' ? 'error' : null) : rec && (rec.result === 'BLOCK' ? 'block' : isBotCatch({ status: rec.status, body: rec.head || '' })));

  let rec, threw = null;
  try { rec = await job(egress); } catch (e) { threw = e; }
  const caught = threw ? ('throw:' + String((threw && threw.message) || threw).slice(0, 80)) : caughtOf(rec);
  if (!caught) return rec;

  if (!alt) {
    if (threw) return { error: String((threw && threw.message) || threw).slice(0, 160), status: 'ERROR', ctx, swapped: false, swapCaught: caught, at: Date.now() };
    return rec;
  }
  try {
    const rec2 = await job(alt);
    return { ...(rec2 || {}), swapped: true, swapExit: alt, swapCaught: caught };
  } catch (e2) {
    return { error: String((e2 && e2.message) || e2).slice(0, 160), status: 'ERROR', ctx, swapped: true, swapExit: alt, swapCaught: caught, at: Date.now() };
  }
}

// ---- production network leaf: got-scraping over a per-exit HTTP bridge ----
export async function httpSend({ url, egress = 'us', timeout = 25000, headers = {} }) {
  const { gotScraping } = await import('got-scraping');        // lazy: keeps this module importable without node_modules
  const proxyUrl = await ensureBridgeFor(egress);              // fail-closed: the exit must be a live US lane
  const r = await gotScraping({
    url, proxyUrl, throwHttpErrors: false, timeout: { request: timeout }, headers,
    headerGeneratorOptions: { browsers: [{ name: 'chrome' }], devices: ['desktop'], operatingSystems: ['windows'], locales: ['en-US'] },
  });
  return { status: r.statusCode, body: r.body, bytes: r.body.length };
}
