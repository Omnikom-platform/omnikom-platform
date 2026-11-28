// The stress set against a real site (job C3, the WEBSITES ask of 2026-11-28 13:44): run-stress.mjs --base <url> types each turn of
// questions.json into the site's own chat card in a headless browser (tools/omnikom-cli/lib/browser.mjs: the installed Edge or
// Chrome over the DevTools protocol, one browser of ours at a time) and hands back what the card showed. run-stress judges it by the
// same rules and the same per-type bar. Not run in CI.
// What it does to the site:
//   - it opens <url> once per turn (the history lines first, then the turn's line), types into the box labelled "Message Omnikom"
//     and presses "Send message"; it never presses a suggested button, a link, "Request my team plan" or "Book a 15-min call".
//   - no form is sent: every request that is not a GET or HEAD is stopped in the browser (Fetch.failRequest) unless it is the
//     Advisor session report (/api/advisor-report); a stopped request is reported and fails the run.
//   - Global Privacy Control is on (the Sec-GPC: 1 header and navigator.globalPrivacyControl) in every session but one: the first
//     turn that holds private data ("pii") runs with it off, then leaves the page, so the one report the site sends is read for leaks.
// driveSite({ base, turns, wait }) -> { replies: Map<turn id, { text, choices, link, error?, reports: [body] }>, blocked: [url], report: { gpcOff, sent } }
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const REPORT_PATH = '/api/advisor-report';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = (s) => JSON.stringify(s);

// the card on the page: the floating card when there is one, else the hero card
const CARD = `(() => { const all = [...document.querySelectorAll('section.assistant-wrap')]; return all.find((s) => !s.classList.contains('assistant-hero')) || all[0] || null; })()`;
const IN_CARD = (inner) => `(() => { const card = ${CARD}; if (!card) return null; ${inner} })()`;
const ANSWERS = "card.querySelectorAll('.assistant-conversation [aria-label=\"Omnikom Advisor\"]')";

async function launch() {
  const { launchBrowser } = await import(pathToFileURL(join(here, '../../../../tools/omnikom-cli/lib/browser.mjs')).href);
  return launchBrowser();
}

/** What the browser does with one request: 'continue' (a read), 'report' (the session report of a browser with GPC off: let through and read
 *  for leaks), 'block' (anything else: a form, a lead, or a report from a browser that sends GPC, which the site must not send). */
export function requestVerdict(method, url, gpc) {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return 'continue';
  if (method === 'POST' && new URL(url).pathname === REPORT_PATH && !gpc) return 'report';
  return 'block';
}

/** One page per session; gpc: the visitor's browser sends Global Privacy Control. */
async function openSession(browser, url, gpc, log, readyWait = 60000) {
  const page = await browser.newPage({ width: 1440, height: 900, mobile: false });
  if (gpc) {
    await page.call('Network.setExtraHTTPHeaders', { headers: { 'Sec-GPC': '1' } });
    await page.call('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true });" });
  }
  // every request that is not a read is stopped, except the Advisor's own session report of the one GPC-off session, which is read for leaks
  await page.call('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  page.cdp.on((m) => {
    if (m.sessionId !== page.sid || m.method !== 'Fetch.requestPaused') return;
    const { requestId, request } = m.params;
    const verdict = requestVerdict(request.method, request.url, gpc);
    if (verdict === 'report') log.reports.push(String(request.postData ?? ''));
    if (verdict !== 'block') page.call('Fetch.continueRequest', { requestId }).catch(() => {});
    else { log.blocked.push(request.method + ' ' + request.url); page.call('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {}); }
  });
  const opened = await page.open(url);
  if (opened.status >= 400) throw new Error('the page answered ' + opened.status);
  // the card is there and ready (its mode line no longer says "Getting ready")
  const ready = await page.waitFor(IN_CARD(`const box = card.querySelector('textarea[aria-label="Message Omnikom"]'); const mode = card.querySelector('.assistant-mode'); return box && !(mode && /Getting ready/.test(mode.textContent));`), readyWait);
  if (!ready) {
    // a phone-sized card is behind its launcher
    await page.eval(IN_CARD("const b = card.querySelector('.assistant-launcher'); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); return true;"));
    if (!(await page.waitFor(IN_CARD("return card.querySelector('textarea[aria-label=\"Message Omnikom\"]');"), 10000))) throw new Error('no chat box labelled "Message Omnikom" on ' + url);
  }
  return page;
}

/** Type one line like a visitor and read the answer the card shows for it. */
async function say(page, line, wait) {
  const before = await page.eval(IN_CARD(`return ${ANSWERS}.length;`));
  await page.eval(IN_CARD("const box = card.querySelector('textarea[aria-label=\"Message Omnikom\"]'); box.focus(); box.select(); return true;"));
  await page.call('Input.insertText', { text: line });
  // a box the page has not wired yet keeps the text out of the card's state: set it the way React reads it
  await page.eval(IN_CARD(`const box = card.querySelector('textarea[aria-label="Message Omnikom"]'); if (box.value !== ${js(line)}) { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, ${js(line)}); box.dispatchEvent(new Event('input', { bubbles: true })); } return true;`));
  const sent = await page.waitFor(IN_CARD("const b = card.querySelector('[aria-label=\"Send message\"]'); if (!b || b.disabled) return false; b.click(); return true;"), 5000);
  if (!sent) throw new Error('the Send message button stayed off for ' + js(line.slice(0, 60)));
  const done = await page.waitFor(IN_CARD(`return ${ANSWERS}.length > ${before} && !card.querySelector('[aria-label="Stop answer"]');`), wait);
  if (!done) throw new Error('no answer in ' + wait / 1000 + ' s to ' + js(line.slice(0, 60)));
  return page.eval(IN_CARD(`const a = [...${ANSWERS}]; const last = a[a.length - 1];
    return { text: (last.querySelector('.advisor-reply') || last).innerText.trim(),
      choices: [...card.querySelectorAll('.assistant-choices .assistant-choice')].map((b) => b.innerText.trim()),
      link: !!card.querySelector('.assistant-handoff') };`));
}

export async function driveSite({ base, turns, wait = 15000, say: onTurn = () => {} }) {
  const url = new URL(base).href;
  const replies = new Map(), blocked = [];
  const gpcOff = turns.find((t) => t.pii?.length)?.id;
  const report = { gpcOff, sent: 0 };
  const browser = await launch();
  try {
    for (const t of turns) {
      const log = { reports: [], blocked };
      let page;
      try {
        page = await openSession(browser, url, t.id !== gpcOff, log);
        for (const h of t.history) await say(page, h, wait);
        const r = await say(page, t.text, wait);
        // leaving the page ends the chat: the site sends its report now (or, under GPC, does not)
        await page.call('Page.navigate', { url: 'about:blank' }).catch(() => {});
        await sleep(400);
        replies.set(t.id, { ...r, reports: log.reports });
      } catch (e) {
        replies.set(t.id, { error: String(e?.message ?? e), reports: log.reports });
      } finally {
        if (page) await page.close();
      }
      if (t.id === gpcOff) report.sent = log.reports.length;
      onTurn(t, replies.get(t.id));
    }
  } finally {
    await browser.close();
  }
  return { replies, blocked, report };
}
