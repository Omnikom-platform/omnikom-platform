// Tests for work-lane.mjs (AUDIT-MINUTES): Bing suggestions asked from the page, content-checked, the first 429 or robot page stops the host, nothing Google, every unread source has a BLOCKED line. Stubs only: no browser, no network.
import path from "node:path";
import { pathToFileURL } from "node:url";
const W = await import(process.env.WORK_LANE_UNDER_TEST ? pathToFileURL(process.env.WORK_LANE_UNDER_TEST).href : new URL("./work-lane.mjs", import.meta.url).href);
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const ok = (seed) => ({ status: 200, text: JSON.stringify([seed, [seed + " ca", seed + " ne"]]) });
const nap = async () => {};

await t("suggestions: a good answer is kept, an answer for another query is set aside with its reason", async () => {
  const urls = [];
  const r = await W.suggestViaPage({ seeds: ["homes in fremont", "realtor union city"], sleep: nap, evalFn: async (u) => { urls.push(u); return u.includes("union") ? { status: 200, text: JSON.stringify(["cheap flights", ["cheap flights x"]]) } : ok("homes in fremont"); } });
  eq(r.rows.length, 1); eq(r.set.length, 1); eq(/blocked/.test(r.set[0].why), true);
  eq(urls.every((u) => u.startsWith("https://www.bing.com/")), true, "only Bing");
});
await t("the first 429 stops the host: no later seed is asked", async () => {
  let asked = 0;
  const r = await W.suggestViaPage({ seeds: ["a one", "b two", "c three"], sleep: nap, evalFn: async () => { asked++; return asked === 1 ? ok("a one") : { status: 429, text: "" }; } });
  eq(asked, 2); eq(r.stops.length, 1); eq(r.stops[0].reason, "HTTP 429"); eq(r.set.length, 2);
});
await t("a robot page that answers 200 stops the host", async () => {
  const r = await W.suggestViaPage({ seeds: ["a one", "b two"], sleep: nap, evalFn: async () => ({ status: 200, text: "<html>unusual traffic from your network</html>" }) });
  eq(r.stops[0].reason, "a robot page"); eq(r.set.length, 2);
});
await t("a seed after the lane's deadline is not asked", async () => {
  let asked = 0;
  const r = await W.suggestViaPage({ seeds: ["a one"], sleep: nap, deadline: 5, now: () => 10, evalFn: async () => { asked++; return ok("a one"); } });
  eq(asked, 0); eq(r.set[0].why, "the lane's time ended");
});
await t("every source with no reader has a BLOCKED line with what unblocks it; none is a Google page", () => {
  eq(W.NO_READER.length >= 7, true);
  for (const [what, why, unb] of W.NO_READER) { const l = W.blockedLine(what, why, unb); eq(/^BLOCKED: .+ \| unblocks: .+/.test(l), true, what); eq(/google/i.test(l), false, what); }
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
