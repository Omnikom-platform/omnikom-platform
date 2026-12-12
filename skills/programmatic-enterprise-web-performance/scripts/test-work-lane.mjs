// Tests for work-lane.mjs (AUDIT-MINUTES): every unread source has a BLOCKED line (the typed Bing suggestions are tested in test-browse-lanes.mjs). Stubs only: no browser, no network.
import path from "node:path";
import { pathToFileURL } from "node:url";
const W = await import(process.env.WORK_LANE_UNDER_TEST ? pathToFileURL(process.env.WORK_LANE_UNDER_TEST).href : new URL("./work-lane.mjs", import.meta.url).href);
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const nap = async () => {};

await t("every source with no reader has a BLOCKED line with what unblocks it; none is a Google page", () => {
  eq(W.NO_READER.length >= 7, true);
  for (const [what, why, unb] of W.NO_READER) { const l = W.blockedLine(what, why, unb); eq(/^BLOCKED: .+ \| unblocks: .+/.test(l), true, what); eq(/google/i.test(l), false, what); }
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
