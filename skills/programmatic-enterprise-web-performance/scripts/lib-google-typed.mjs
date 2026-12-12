// lib-google-typed.mjs -- every Google read in a browser works like a person (owner 2026-12-12 02:23): open google.com, type the query
// one key event per character at a person's pace, pause, press Enter, check that the results box holds the typed query, and page by the
// page's own Next link. Google is reached like a person (lib-reach-engine.mjs reachEngine: the start page, the word google typed, the result picked by its host); no code navigates to an engine link or a built google.com/search URL (the Maps tbm=map&pb= plain request is exempt: see test-google-typed-guard.mjs).
// Pure of any browser library: conn is a raw-CDP shaped { send(method, params) }; rand and sleep are injected so the tests are exact.
import { reachEngine } from './lib-reach-engine.mjs';

export const HOME = 'https://www.google.com/?hl=en&gl=us';   // kept only for vantage.mjs and read.mjs (their own rows); googleTyped never navigates to it
export const BOX_SEL = 'textarea[name=q], input[name=q]';
export const KEY_MIN_MS = 90, KEY_MAX_MS = 220, PAUSE_MIN_MS = 400, PAUSE_MAX_MS = 1200;

const realSleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const keyDelay = (rand) => KEY_MIN_MS + rand() * (KEY_MAX_MS - KEY_MIN_MS);
export const enterPause = (rand) => PAUSE_MIN_MS + rand() * (PAUSE_MAX_MS - PAUSE_MIN_MS);

// expressions the page evaluates (exported so a fake page can recognise them)
export const EXPR_BOX = '(function(){var e=document.querySelector(' + JSON.stringify(BOX_SEL) + ');if(!e)return null;var r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()';
export const EXPR_RESULTS = '(function(){var e=document.querySelector(' + JSON.stringify(BOX_SEL) + ');return {path:location.pathname,value:e?e.value:null};})()';
export const EXPR_NEXT = '(function(){var e=document.querySelector("#pnnext");if(!e)return null;var r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()';
export const EXPR_HTML = 'document.documentElement.outerHTML';

async function evalValue(conn, expression) {
  try { const r = await conn.send('Runtime.evaluate', { expression, returnByValue: true }); return r && r.result ? r.result.value : null; }
  catch { return null; }
}
async function waitValue(conn, expression, ok, ms, sleep) {
  for (let t = 0; t <= ms; t += 400) { const v = await evalValue(conn, expression); if (ok(v)) return v; await sleep(400); }
  return null;
}
async function click(conn, p) {
  await conn.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 });
  await conn.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 });
}
// one character = one keyDown (with its text) and one keyUp, no char event: Chrome inserts the text on keyDown with text AND on a char event, so both doubled every character. Never Input.insertText, never a value set by script.
export async function typeKey(conn, ch) {
  await conn.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, text: ch, unmodifiedText: ch });
  await conn.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch });
}
export async function pressEnter(conn) {
  const k = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await conn.send('Input.dispatchKeyEvent', { ...k, type: 'keyDown', text: '\r' });
  await conn.send('Input.dispatchKeyEvent', { ...k, type: 'keyUp' });
}

// googleTyped(conn, query, opts) -> { html, boxValue, matched, pages }. matched is false when the results box does not hold the typed query
// (trimmed): the caller then fails the read with error=query-mismatch and keeps no rows. pages > 1 clicks the page's own #pnnext.
// opts: { rand, sleep, pages = 1, settleMs = 2500, resultsMs = 15000, afterMs = 3000 (results settle), atHome = false (the page already shows google.com) }
export async function googleTyped(conn, query, opts = {}) {
  const { rand = Math.random, sleep = realSleep, pages = 1, settleMs = 2500, resultsMs = 15000, afterMs = 3000, atHome = false } = opts;
  const want = String(query).trim();
  if (!atHome) {   // the start page, the word google typed in its box, the result picked by its host
    const rr = await reachEngine(conn, 'google', { rand, sleep, settleMs });
    if (!rr.ok) return { html: await evalValue(conn, EXPR_HTML) || '', boxValue: null, matched: false, pages: 0, noBox: true, blocked: rr.blocked };
  }
  await sleep(settleMs);
  const box = await waitValue(conn, EXPR_BOX, (v) => v && typeof v.x === 'number', 10000, sleep);
  if (!box) return { html: await evalValue(conn, EXPR_HTML) || '', boxValue: null, matched: false, pages: 0, noBox: true };
  await click(conn, box);
  await sleep(300 + rand() * 400);
  for (const ch of String(query)) { await typeKey(conn, ch); await sleep(keyDelay(rand)); }
  await sleep(enterPause(rand));
  await pressEnter(conn);
  const res = await waitValue(conn, EXPR_RESULTS, (v) => v && /^\/(search|sorry)/.test(String(v.path)), resultsMs, sleep);
  const boxValue = res ? res.value : null;
  await sleep(afterMs);
  let matched = boxValue != null && String(boxValue).trim() === want;
  let html = await evalValue(conn, EXPR_HTML) || '';
  let got = 1;
  while (matched && got < pages) {
    const next = await evalValue(conn, EXPR_NEXT);
    if (!next) break;
    await sleep(1500 + rand() * 1500);
    await click(conn, next);
    await sleep(settleMs);
    const r2 = await waitValue(conn, EXPR_RESULTS, (v) => v && /^\/search/.test(String(v.path)), resultsMs, sleep);
    matched = !!r2 && String(r2.value || '').trim() === want;
    if (!matched) break;
    html += '\n' + (await evalValue(conn, EXPR_HTML) || '');
    got++;
  }
  return { html, boxValue, matched, pages: got };
}
