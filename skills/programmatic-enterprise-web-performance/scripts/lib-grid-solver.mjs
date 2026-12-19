// lib-grid-solver.mjs — PURE, dependency-free reCAPTCHA image-grid solver loop (CAPTCHA-2).
// All I/O and perception are INJECTED so this runs/tests offline. The live wiring (CDP io + a headless `claude -p`
// vision classify, authenticated by the terminal login — no API key) lives in grid-solve.mjs; unit tests inject fakes.
// Runs the WHOLE multi-round loop in ONE process so the ~2-min challenge token never expires across an external
// round-trip (the measured slice-2 constraint: a human/remote loop is too slow, the mechanics themselves are fine).
//
// solveGrid({ io, classify, budget }) -> { cleared, rounds, reason }
//   io.readGrid()  -> { open, walled, expired?, prompt, grid, nTiles, button:'VERIFY'|'SKIP',
//                       tiles:[{x,y,selected}], buttonCenter:{x,y} }
//   io.capture()   -> Promise<Buffer>            (png of the current grid)
//   io.click(x,y)  -> Promise<void>              (human-paced pointer click at absolute viewport coords)
//   io.sleep(ms)   -> Promise<void>
//   classify(png, prompt, grid) -> { tiles:number[] (0-based row-major matches), action:'verify'|'skip'|'none' }
//
// The loop is unified for both challenge kinds:
//   - dynamic ("click verify once there are none left"): clicking a match swaps in a new image; we re-capture and
//     re-classify until a round finds no new match, then press VERIFY.
//   - one-shot ("select all ... if none click skip"): classify all matches, click them, next round finds nothing
//     new (all selected) -> press VERIFY; or no match at all -> press SKIP.
export async function solveGrid({ io, classify, budget } = {}) {
  const { maxRounds = 20, maxMs = 120000 } = budget || {};
  const settleMs = 1400, reloadMs = 1100;
  const start = Date.now();
  let rounds = 0;
  let clickedAny = false;

  while (true) {
    if (Date.now() - start > maxMs) return { cleared: false, rounds, reason: "timeout" };
    if (rounds >= maxRounds) return { cleared: false, rounds, reason: "maxRounds" };

    const g = await io.readGrid();
    if (!g.open) return { cleared: !g.walled, rounds, reason: g.walled ? "closed-still-walled" : "solved" };
    if (g.expired) return { cleared: false, rounds, reason: "expired" };

    rounds++;
    const png = await io.capture();
    const res = (await classify(png, g.prompt, g.grid)) || { tiles: [], action: "none" };
    const matches = Array.isArray(res.tiles) ? res.tiles : [];
    const toClick = matches.filter((i) => g.tiles[i] && !g.tiles[i].selected);

    if (toClick.length === 0) {
      // nothing new to select this round -> commit with the button (VERIFY, or SKIP when nothing was ever picked)
      await io.click(g.buttonCenter.x, g.buttonCenter.y);
      await io.sleep(settleMs);
      const g2 = await io.readGrid();
      if (!g2.open) return { cleared: !g2.walled, rounds, reason: g2.walled ? "verify-still-walled" : "solved" };
      if (g2.expired) return { cleared: false, rounds, reason: "expired" };
      clickedAny = false; // a fresh challenge replaced the old one; keep going
      continue;
    }

    for (const i of toClick) { await io.click(g.tiles[i].x, g.tiles[i].y); clickedAny = true; }
    await io.sleep(reloadMs); // dynamic grids swap tile images after a click; let them load before re-reading
  }
}
