// Tests for work-lane.mjs (AUDIT-MINUTES): every unread source has a BLOCKED line (the typed Bing suggestions are tested in test-browse-lanes.mjs). Stubs only: no browser, no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const W = await import(process.env.WORK_LANE_UNDER_TEST ? pathToFileURL(process.env.WORK_LANE_UNDER_TEST).href : new URL("./work-lane.mjs", import.meta.url).href);
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const nap = async () => {};

await t("every source with no reader has a BLOCKED line with what unblocks it; none is a Google page", () => {
  eq(W.NO_READER.length >= 7, true);
  for (const [what, why, unb] of W.NO_READER) { const l = W.blockedLine(what, why, unb); eq(/^BLOCKED: .+ \| unblocks: .+/.test(l), true, what); eq(/google/i.test(l), false, what); }
});

await t("station rows: two stations of a fake run give two rows with ms, phrases and walls; a walled station shows blocked (BROWSE-TIMING2)", async () => {
  let clock = Date.parse("2026-01-01T00:00:00.000Z"); const now = () => clock, stops = [], rows = [];
  const a = await W.runStation("bing suggestions", async () => { clock += 4000; return { asked: 3, wrote: 3 }; }, { now, stops }); rows.push(a.row);
  const b = await W.runStation("google suggestions", async () => { clock += 2500; stops.push({ host: "google", reason: "a robot page" }); return { asked: 2, wrote: 0 }; }, { now, stops }); rows.push(b.row);
  eq(a.result, { asked: 3, wrote: 3 });
  eq(rows, [
    { station: "bing suggestions", phrases: 3, started: "2026-01-01T00:00:00.000Z", ended: "2026-01-01T00:00:04.000Z", ms: 4000, walls: 0, exit: 0, blocked: false },
    { station: "google suggestions", phrases: 2, started: "2026-01-01T00:00:04.000Z", ended: "2026-01-01T00:00:06.500Z", ms: 2500, walls: 1, exit: 0, blocked: true }]);
});
await t("a station that throws still leaves a row: exit 1, blocked, and the error is passed on as a result", async () => {
  let clock = 0; const x = await W.runStation("ads", async () => { clock += 10; throw new Error("tab failed"); }, { now: () => clock, stops: [] });
  eq([x.row.exit, x.row.blocked, x.row.ms, x.row.phrases], [1, true, 10, 0]); eq(x.error, "tab failed");
});
await t("the lane file written by main is the object that holds the stations list, and every typed station goes through the timer", () => {
  const src = fs.readFileSync(path.join(HERE, "work-lane.mjs"), "utf8");
  eq(/const out = \{[^\n]*stations: \[\]/.test(src) && /writeFileSync\(path\.join\(lanes, "work\.json"\), JSON\.stringify\(out/.test(src), true);
  for (const s of ["bing suggestions", "google suggestions", "ads library", "bing results"]) eq(src.includes('station("' + s + '"'), true, s);
});
for (const [station, host] of [["bing suggestions", "www.bing.com"], ["google suggestions", "www.google.com"], ["ads library", "adstransparency"]]) {
  await t("BROWSE-TMF2: " + station + " after a robot page: the row shows walls 1 and blocked, the wall is in the lane's stops once", async () => {
    const stops = []; let clock = 0;
    const x = await W.runStation(station, async () => { clock += 5; return { asked: 2, wrote: 0, rows: [], set: [], stops: [{ host, reason: "a robot page" }] }; }, { now: () => clock, stops });
    eq([x.row.walls, x.row.blocked, x.row.exit], [1, true, 0]); eq(stops.length, 1);
  });
}
await t("BROWSE-TMF2: main does not add a typed station's stops after its timer stopped", () => {
  const src = fs.readFileSync(process.env.WORK_LANE_UNDER_TEST || path.join(HERE, "work-lane.mjs"), "utf8");
  eq(/out\.stops\.push\(\.\.\.(s|g|a)\.stops\)/.test(src), false);
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
