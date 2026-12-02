// lib-wall-clear.mjs — the owner's sanctioned robot-check recovery (2026-12-01: "robot checks recovered via hard-reload + checkbox").
// Each pass: if a checkbox frame is present, give it a trusted click (up to maxClicks) BEFORE reloading — a reload would blow away a checkbox that just rendered;
// only hard-reload when no checkbox is showing. NEVER solve an image grid (a true wall: stop and record). Pure orchestration — every browser action is injected,
// so it is unit-tested with no browser (test-wall-clear.mjs). Measured 2026-12-02: ChatGPT's Cloudflare challenge on a datacenter exit IP shows NO checkbox at all
// (title "Just a moment...", zero iframes for 24s) — that returns {wall:'no-checkbox'}, the IP-reputation wall, not something a click can fix.
// io: { look()->bool walled, imagePresent()->bool, boxOf()->{x,y,w,h}|null, reload()->void, clickXY(x,y)->void, sleep()->void }
// returns { cleared, reloads, clicks, wall? } — wall is 'image-challenge' | 'no-checkbox' (none ever appeared) | 'robot-check' (clicked, still walled).
export async function clearWall(io, { maxReloads = 3, maxClicks = 2 } = {}) {
  const { look, imagePresent, boxOf, reload, clickXY, sleep = async () => {} } = io;
  let reloads = 0, clicks = 0, sawBox = false;
  for (;;) {
    if (!(await look())) return { cleared: true, reloads, clicks };                                   // the page cleared
    if (await imagePresent()) return { cleared: false, reloads, clicks, wall: 'image-challenge' };     // never solve a grid
    const b = await boxOf();
    if (b) sawBox = true;
    if (b && clicks < maxClicks) { await clickXY(b.x + Math.min(30, b.w * 0.12), b.y + b.h / 2); clicks++; await sleep(); continue; }  // click a present checkbox first
    if (reloads < maxReloads) { await reload(); reloads++; await sleep(); continue; }                  // else hard-reload
    return { cleared: false, reloads, clicks, wall: sawBox ? 'robot-check' : 'no-checkbox' };
  }
}
