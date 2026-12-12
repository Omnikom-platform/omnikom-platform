// lib-wall-clear.mjs — the owner's sanctioned robot-check recovery (2026-12-01: "robot checks recovered via hard-reload + checkbox").
// Each pass: if a checkbox frame is present, give it a trusted click (up to maxClicks) BEFORE reloading — a reload would blow away a checkbox that just rendered;
// only hard-reload when no checkbox is showing. NEVER solve an image grid (a true wall: stop and record). Pure orchestration — every browser action is injected,
// so it is unit-tested with no browser (test-wall-clear.mjs). Measured 2026-12-02: ChatGPT's Cloudflare challenge on a datacenter exit IP shows NO checkbox at all
// (title "Just a moment...", zero iframes for 24s) — that returns {wall:'no-checkbox'}, the IP-reputation wall, not something a click can fix.
// io: { look()->bool walled, imagePresent()->bool, boxOf()->{x,y,w,h}|null, reload()->void, clickXY(x,y)->void, sleep()->void,
//       status?()->number|null (the main document HTTP status, read from the CDP Network domain), restart?()->void (close the tab and reopen the url) }
// owner 2026-12-02: a 429/403/503 gets the hard refresh, and if that does not clear it the tab is restarted; nothing writes a 24 h stop.
// returns { cleared, reloads, clicks, restarts, wall? } — wall is 'image-challenge' | 'no-checkbox' | 'robot-check' | 'throttled' (HTTP 429/403/503 that survived refresh+restart).
export async function clearWall(io, { maxReloads = 3, maxClicks = 2, maxRestarts = 1 } = {}) {
  const { look, imagePresent, boxOf, reload, clickXY, sleep = async () => {}, status, restart } = io;
  const THROTTLE = new Set([429, 403, 503]);
  const throttled = async () => (status ? THROTTLE.has(Number(await status())) : false);
  let totalReloads = 0, totalClicks = 0, restarts = 0;
  for (;;) {                                                                       // one pass per tab; a restart opens a fresh tab and resets the per-tab budget
    let reloads = 0, clicks = 0, sawBox = false, sawCheck = false, outcome = null;
    for (;;) {
      const thr = await throttled();
      const lk = await look(); if (lk) sawCheck = true;                                                  // the page is classed by what it shows: the check text, not the status alone
      if (!lk && !thr) { outcome = { cleared: true }; break; }                               // clean: neither the challenge text nor a throttle status
      if (await imagePresent()) { outcome = { cleared: false, wall: 'image-challenge' }; break; } // never solve a grid; checked on every pass, a 429 sorry page included (WALL-GRID-DETECT)
      const b = (thr && !lk) ? null : await boxOf();                                                     // a bare 429/403/503 has no checkbox: refresh; a 429 that shows the check gets the click first
      if (b) sawBox = true;
      if (b && clicks < maxClicks) { await clickXY(b.x + Math.min(30, b.w * 0.12), b.y + b.h / 2); clicks++; totalClicks++; await sleep(); continue; } // click a present checkbox first
      if (reloads < maxReloads) { await reload(); reloads++; totalReloads++; await sleep(); continue; }   // else hard-refresh ("429 gets the hard refresh")
      outcome = { cleared: false, wall: sawBox ? 'robot-check' : (thr ? 'throttled' : 'no-checkbox') };
      break;
    }
    if (outcome.cleared) return { cleared: true, reloads: totalReloads, clicks: totalClicks, restarts };
    if (outcome.wall === 'image-challenge') return { cleared: false, reloads: totalReloads, clicks: totalClicks, restarts, wall: outcome.wall }; // a grid stops at once: no tab restart either
    if (restart && !sawCheck && restarts < maxRestarts) { await restart(); restarts++; await sleep(); continue; }     // "and if that doesn't work the tab restarts"
    return { cleared: false, reloads: totalReloads, clicks: totalClicks, restarts, wall: outcome.wall };
  }
}
