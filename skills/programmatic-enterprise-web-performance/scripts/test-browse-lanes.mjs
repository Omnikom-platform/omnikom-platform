// Usage: node test-browse-lanes.mjs [--scripts <dir>]
// BROWSE-LIKE-A-PERSON B3B: the request lane and the work lane reach an engine by its NAME (reachEngine) and type each phrase (typeQuery); the phrases come
// from the phrase sheet after "sheet ok" (sheetPhrases); no script of these two loads a built link on an engine. Fakes only: no browser, no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
const R = await imp("request-lane.mjs"), W = await imp("work-lane.mjs"), S = await imp("lib-phrase-sheet.mjs");
let fails = 0, n = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const code = (f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
const SA = "service" + "Area";
const BIZ = { name: "Tern Test Realty", credentials: { brokerage: "Tern Test" }, kind: "real-estate-agent", vocabulary: ["homes", "condos"], audience: "buyers and sellers", locations: [{ [SA]: ["Sampleton, CA", "Exampleville, CA"] }] };
// a run folder: with a sheet; ok = marked "sheet ok"
function run({ sheet = true, ok = true } = {}) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "blanes-"));
  fs.mkdirSync(path.join(d, "approved"), { recursive: true });
  fs.writeFileSync(path.join(d, "approved", "seeds.json"), JSON.stringify({ queries: ["decoy seed from the old file"] }));
  if (sheet) { S.writeSheet(d, S.buildSheet(S.intakeFromBusiness(BIZ), S.loadTemplates(), [])); if (ok) S.markOk(d); }
  return d;
}
const phrases = (d, e) => S.sheetPhrases(d, e).map((l) => l.phrase);

await t("L1 request lane: no built engine link or engine constant is left in the file", () => {
  for (const k of ["BING", "GSQ", "GWS", "ADS"]) eq(typeof R[k], "undefined", k);
  const hits = code("request-lane.mjs").match(/https?:\/\/[^"'\s]*(bing|google)\.|osjson|seeds\.json/g) || [];
  eq(hits, ["https://www.bing."]);   // NETR2: the one request master proved (EXEMPT in lib-browse-guard.mjs)
});
await t("L2 request lane: with no phrase sheet, or no 'sheet ok', the engine parts BLOCK", () => {
  let m1 = "", m2 = "";
  try { R.engineParts({ pewp: run({ sheet: false }), only: ["suggest", "ads", "maps"] }); } catch (e) { m1 = e.message; }
  try { R.engineParts({ pewp: run({ ok: false }), only: ["suggest", "ads", "maps"] }); } catch (e) { m2 = e.message; }
  eq(/^BLOCKED: no phrase sheet/.test(m1), true, m1); eq(/^WAIT: sheet not ok/.test(m2), true, m2);
});
await t("L3 request lane: with 'sheet ok' the engine parts leave exactly the sheet's phrases to the browser lanes, none from approved/seeds.json, none asked by request", () => {
  const d = run(), p = R.engineParts({ pewp: d, only: ["suggest", "ads", "maps"] });
  eq(p.suggest.left.filter((x) => x.engine === "bing").map((x) => x.phrase), phrases(d, "bing"));
  eq(p.suggest.left.filter((x) => x.engine === "google").map((x) => x.phrase), phrases(d, "google"));
  eq(p.ads.left.map((x) => x.phrase), phrases(d, "adstransparency"));
  eq(p.maps, undefined);   // NETR2: Bing Maps is asked by request, not left to a browser lane
  eq(phrases(d, "bing").length > 0 && phrases(d, "google").length > 0, true);
  eq([p.suggest.asked, p.suggest.wrote, p.ads.asked], [0, 0, 0]);
  eq(JSON.stringify(p).includes("decoy seed"), false);
  eq(p.suggest.left.every((x) => x.lane === "work" || x.lane === "desktop"), true);
});
await t("L4 work lane: no built engine link, no osjson, no seeds file; it takes reachEngine and typeQuery from the shared module", () => {
  const s = code("work-lane.mjs");
  eq(s.match(/https?:\/\/[^"'\s]*(bing|google)\.|osjson|seeds\.json/g) || [], []);
  eq(/reachEngine/.test(s) && /typeQuery/.test(s) && /lib-reach-engine\.mjs/.test(s) && /sheetPhrases/.test(s), true);
});
await t("L5 work lane: the phrases are the sheet's bing phrases after 'sheet ok'; before it the reader BLOCKS", () => {
  const d = run();
  eq(W.sheetBingPhrases(d), phrases(d, "bing"));
  let m = ""; try { W.sheetBingPhrases(run({ ok: false })); } catch (e) { m = e.message; }
  eq(/^WAIT: sheet not ok/.test(m), true, m);
});
const fake = () => { const log = []; return { log, conn: { send: async (method, p) => { log.push({ method, p }); return {}; } } }; };
const stubs = (extra = {}) => {
  const calls = [];
  return { calls, reach: async (c, e) => { calls.push(["reach", e]); return { ok: true, host: "www.bing.com" }; }, type: async (c, q) => { calls.push(["type", q]); return { ok: true, matched: true, boxValue: q }; },
    read: async () => ({ text: "results", list: [] }), sleep: async () => {}, ...extra };
};
await t("L6 work lane: every phrase is reached by name 'bing' then typed as given; a result list for the phrase is kept, never a navigate", async () => {
  const f = fake(), s = stubs({ read: async () => ({ text: "ok", list: ["homes in sampleton ca", "homes in sampleton price"] }) });
  const r = await W.suggestByTyping({ conn: f.conn, engine: "bing", phrases: ["homes in sampleton"], ...s });
  eq(s.calls, [["reach", "bing"], ["type", "homes in sampleton"]]);
  eq(r.rows.length, 1); eq(r.rows[0].seed, "homes in sampleton");
  eq(f.log.filter((x) => x.method === "Page.navigate").length, 0);
});
await t("L7 work lane: a box that did not hold the phrase, or a list for another query, is set aside with its reason", async () => {
  const s = stubs({ type: async (c, q) => ({ ok: true, matched: !/second/.test(q), boxValue: q }), read: async () => ({ text: "x", list: ["cheap flights"] }) });
  const r = await W.suggestByTyping({ conn: fake().conn, engine: "bing", phrases: ["first homes", "second homes"], ...s });
  eq(r.rows.length, 0); eq(r.set.length, 2); eq(/box/.test(r.set[1].why), true, r.set[1].why); eq(/blocked/.test(r.set[0].why), true, r.set[0].why);
});
await t("L8 work lane: a robot page stops the host, no later phrase is typed", async () => {
  const s = stubs({ read: async () => ({ text: "unusual traffic from your network", list: [] }) });
  const r = await W.suggestByTyping({ conn: fake().conn, engine: "bing", phrases: ["a homes", "b homes", "c homes"], ...s });
  eq(s.calls.filter((c) => c[0] === "type").length, 1); eq(r.stops.length, 1); eq(r.set.length, 3);
});
await t("L9 work lane: a phrase after the lane's deadline is not typed", async () => {
  const s = stubs();
  const r = await W.suggestByTyping({ conn: fake().conn, engine: "bing", phrases: ["a homes"], deadline: 5, now: () => 10, ...s });
  eq(s.calls, []); eq(r.set[0].why, "the lane's time ended");
});
await t("L10 the repo guard: no row of request-lane.mjs or work-lane.mjs is left in PENDING", () => {
  const src = fs.readFileSync(path.join(dir, "test-browse-like-person.mjs"), "utf8");
  eq(src.split("\n").filter((l) => /"file":"scripts\/(request|work)-lane\.mjs"/.test(l)).length, 0);
});
console.log("\n" + (n - fails) + "/" + n + " passed");
process.exit(fails ? 1 : 0);
