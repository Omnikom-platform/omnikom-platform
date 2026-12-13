// lib-human-pointer.mjs — a mouse move and click that look like a hand, for the one sanctioned robot-checkbox tick (CLAUDE.md rule 4).
// A click with no mouseMoved before it (a "teleport") is the worst reCAPTCHA signal (owner 2026-12-13, CAPTCHA-1). Pure: every CDP action is injected.
//   io = { moveXY(x,y), pressXY(x,y), releaseXY(x,y) }   (CDP Input.dispatchMouseEvent mouseMoved / mousePressed / mouseReleased)
//   humanMove(io, { from?, to, rand?, sleep? })  quadratic Bezier from -> a point a little PAST `to`, 14-21 mouseMoved points with varied timing,
//                                                then a settle back onto `to`. `from` defaults to the last place this io's pointer was (else the viewport centre).
//   humanClick(io, { to, rand?, sleep? })        humanMove, a dwell, then press and release at `to`.
// Not a captcha solver: it only moves the pointer the way a person does before the one click the owner allows (a checkbox). Never used on an image grid.
const cursors = new WeakMap();                        // io -> last known pointer position
const CENTRE = { x: 650, y: 450 };                    // centre of the 1300 x 900 window us-browser-reader opens
const defaultSleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r1 = (v) => Math.round(v * 10) / 10;
const smooth = (t) => t * t * (3 - 2 * t);            // slow start and end, quick middle, like a hand
// per-step wait in ms: 6-20 in the middle, slower near the two ends
const stepMs = (i, N, rand) => (6 + rand() * 14) * (1 + 1.5 * (1 - Math.sin(Math.PI * i / N)));

/** the last place the pointer of this io was left (a copy), or the viewport centre */
export function cursorOf(io) { return { ...(cursors.get(io) || CENTRE) }; }

export async function humanMove(io, { from, to, rand = Math.random, sleep = defaultSleep } = {}) {
  const start = from || cursorOf(io);
  const dx = to.x - start.x, dy = to.y - start.y, dist = Math.hypot(dx, dy);
  const ux = dist ? dx / dist : 1, uy = dist ? dy / dist : 0;
  const over = 4 + rand() * 6;                                                            // px past the target, along the approach axis
  const end = { x: to.x + ux * over, y: to.y + uy * over };
  const bend = (0.08 + rand() * 0.17) * dist * (rand() < 0.5 ? -1 : 1);                  // control point off the straight line: a curve, never a ruler line
  const ctrl = { x: (start.x + end.x) / 2 - uy * bend, y: (start.y + end.y) / 2 + ux * bend };
  const N = 14 + Math.floor(rand() * 8);
  for (let i = 1; i <= N; i++) {
    const t = smooth(i / N), u = 1 - t;
    await io.moveXY(r1(u * u * start.x + 2 * u * t * ctrl.x + t * t * end.x), r1(u * u * start.y + 2 * u * t * ctrl.y + t * t * end.y));
    if (i < N) await sleep(stepMs(i, N, rand));
  }
  await sleep(40 + rand() * 60);                                                          // the hand notices it went too far
  await io.moveXY(to.x, to.y);                                                            // and settles back onto the target
  cursors.set(io, { x: to.x, y: to.y });
}

export async function humanClick(io, { to, rand = Math.random, sleep = defaultSleep } = {}) {
  await humanMove(io, { from: cursorOf(io), to, rand, sleep });
  await sleep(60 + rand() * 90);                                                          // dwell on the target before the press
  await io.pressXY(to.x, to.y);
  await sleep(40 + rand() * 50);                                                          // a real press lasts a few tens of ms
  await io.releaseXY(to.x, to.y);
}
