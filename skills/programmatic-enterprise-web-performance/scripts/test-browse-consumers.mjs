// Usage: node test-browse-consumers.mjs [--scripts <dir>]
// BROWSE-LIKE-A-PERSON B3G: three readers meet the files the browse lanes now write.
// (1) the ads row is found by summary.advertisers[].role, not by the name "client" (lib-board.mjs, report-live.mjs); (2) research reads captures/related
// as related searches, apart from autocomplete; (3) a competitor named in approved/competitors.json is typed by that name in the ads library (work-lane.mjs).
// Fakes and temp files only: no browser, no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href + "?" + Math.random());
let fails = 0;
const t = async (name, fn) => { try { await fn(); console.log("ok   " + name); } catch (e) { fails++; console.log("FAIL " + name + ": " + e.message); } };
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + " expected " + JSON.stringify(b) + " got " + JSON.stringify(a)); };
const code = (f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "b3g-"));
const put = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === "string" ? o : JSON.stringify(o)); };

const LIBS = ["google-transparency", "meta-ad-library"];
const names = ["tern test realty", ...[1, 2, 3, 4, 5].map((i) => "rival " + i + " realty")];
const adsDoc = (clientName) => ({ rows: names.flatMap((n) => LIBS.map((library) => ({ advertiser: n, library, role: n === clientName ? "client" : "competitor" }))),
  summary: { advertisers: names.map((n) => ({ advertiser: n, role: n === clientName ? "client" : "competitor", running: false })) } });

await t("R1 lib-board: the ads row finds the client by role when the advertiser carries its real name", async () => {
  const lib = await imp("lib-board.mjs"), contract = JSON.parse(fs.readFileSync(path.join(dir, "client-board-contract.json"), "utf8"));
  const d = tmp(); put(path.join(d, "research", "ads.json"), adsDoc("tern test realty"));
  const r = lib.buildCoverage({ pewp: d, contract }).rows.find((x) => x.id === "ads");
  eq(r.state, "OK", JSON.stringify(r)); eq(/client read in both/.test(r.detail), true, r.detail);
});
await t("R2 lib-board: the old advertiser named client is still read", async () => {
  const lib = await imp("lib-board.mjs"), contract = JSON.parse(fs.readFileSync(path.join(dir, "client-board-contract.json"), "utf8"));
  const d = tmp(), old = { rows: ["client", "r1", "r2", "r3", "r4", "r5"].flatMap((n) => LIBS.map((library) => ({ advertiser: n, library }))), summary: { advertisers: ["client", "r1", "r2", "r3", "r4", "r5"].map((n) => ({ advertiser: n, running: false })) } };
  put(path.join(d, "research", "ads.json"), old);
  const r = lib.buildCoverage({ pewp: d, contract }).rows.find((x) => x.id === "ads");
  eq(r.state, "OK", JSON.stringify(r));
});
await t("R3 report-live: the ads lines find the client row through the shared role lookup", async () => {
  const lib = await imp("lib-board.mjs");
  eq(typeof lib.clientAdvertiser, "function");
  const list = adsDoc("tern test realty").summary.advertisers;
  eq(lib.clientAdvertiser(list)?.advertiser, "tern test realty");
  eq(lib.clientAdvertiser([{ advertiser: "client" }, { advertiser: "x", role: "competitor" }])?.advertiser, "client");
  eq(lib.clientAdvertiser([{ advertiser: "x", role: "competitor" }]), undefined);
  const src = code("report-live.mjs");
  eq(/x\.advertiser === "client"/.test(src), false, "report-live.mjs still looks up the name client");
});
await t("R4 research reads captures/related as related searches, apart from autocomplete", async () => {
  const R = await imp("research.mjs"), d = tmp();
  eq(typeof R.readRelated, "function");
  const cap = { seed: "homes in sampleton", engine: "bing", kind: "related-searches", capturedAt: new Date().toISOString(), browser: "read from the results page", language: "en", location: { requested: null, footer: "no place in the seed" }, method: "typed-then-results", related: ["sampleton homes for sale", "sampleton realtors", "sampleton realtors"] };
  put(path.join(d, "captures", "related", "homes-in-sampleton.bing.json"), cap);
  put(path.join(d, "captures", "related", "bad.bing.json"), { seed: "x", engine: "bing", capturedAt: new Date().toISOString(), related: [] });
  fs.mkdirSync(path.join(d, "research"), { recursive: true });
  const ctx = { pewp: d, rdir: path.join(d, "research"), market: { country: "US", language: "en" }, business: {} };
  const r = await R.readRelated(ctx);
  eq(r.rows.map((x) => [x.seed, x.related, x.position, x.engine]), [["homes in sampleton", "sampleton homes for sale", 1, "bing"], ["homes in sampleton", "sampleton realtors", 2, "bing"]]);
  eq(r.rejected.length, 1); eq(r.files, 2);
  eq(fs.existsSync(path.join(d, "research", "related.json")), true); eq(fs.existsSync(path.join(d, "research", "autocomplete.json")), false);
  const src = code("research.mjs"); eq(/if \(fs\.existsSync\(path\.join\(ctx\.pewp, "captures", "related"\)\)\) S\.related = await step\("related searches", \(\) => readRelated\(ctx\)/.test(src), true, "run() does not read related");
});
await t("R5 work-lane: a competitor named in approved/competitors.json is typed by that name; a bare host keeps the host label", async () => {
  const W = await imp("work-lane.mjs"), S = await imp("lib-phrase-sheet.mjs"), d = tmp();
  const BIZ = { name: "Tern Test Realty", kind: "real-estate-agent", vocabulary: ["homes", "condos"], competitors: ["https://www.rival-one.example/", "rival-two.example"], audience: "buyers and sellers", locations: [{ ["service" + "Area"]: ["Sampleton, CA"] }] };
  S.writeSheet(d, S.buildSheet(S.intakeFromBusiness(BIZ), S.loadTemplates(), [])); S.markOk(d);
  put(path.join(d, "business.json"), BIZ);
  put(path.join(d, "approved", "competitors.json"), { rows: [{ name: "Rival One Realty", domain: "rival-one.example" }, { name: "No Domain Co" }] });
  const a = W.adsAdvertisers(d);
  eq(a.map((x) => x.phrase), ["Tern Test Realty", "Rival One Realty", "rival two"]);
  eq(a.map((x) => x.nameFrom), ["business", "prep", "host"]);
});
await t("R6 the ads lines are rendered by an exported function: client row by role, half-read, and not-known lines", async () => {
  const lib = await imp("lib-board.mjs");
  eq(typeof lib.adsLines, "function");
  const adv = [{ advertiser: "tern test realty", role: "client", librariesRead: ["google-transparency"], librariesNotRead: ["meta-ad-library"] }, { advertiser: "rival 1 realty", role: "competitor" }];
  const half = lib.adsLines({ summary: { advertisers: adv, advertisersRunning: 1, advertisersChecked: 2, competitorsRunning: 1, clientRunning: null } });
  eq(half[0], "- 1 of 2 advertisers are running ads; the business itself: no ads found in Google's ad library; Meta's ad library: not read; competitors running: 1");
  const full = lib.adsLines({ summary: { advertisers: adv, advertisersRunning: 0, advertisersChecked: 2, competitorsRunning: 0, clientRunning: false, advertisersNotKnown: 2 } });
  eq(full, ["- 0 of 2 advertisers are running ads; the business itself is not running ads; competitors running: 0", "- Not known: 2 advertisers whose ad library page could not be read or tied to the business (not counted above, and not \"no ads\")"]);
  eq(/lines: adsLines \}/.test(code("report-live.mjs")), true, "report-live.mjs does not use adsLines");
});
await t("R7 research.md prints the related searches step with its rows and rejects", async () => {
  const R = await imp("research.mjs");
  const ctx = { pewp: tmp(), business: { name: "Tern Test Realty", domain: "tern.example", market: { country: "US" } }, market: { country: "US", language: "en" } };
  const S = { related: { status: "ok", files: 2, rejected: [{ file: "bad.bing.json" }], rows: [{ seed: "homes in sampleton", related: "sampleton realtors", position: 1, engine: "bing" }, { seed: "homes in sampleton", related: "sampleton homes for sale", position: 2, engine: "bing" }] } };
  const md = R.reportMd(ctx, S, { clusters: [] }, [], null);
  eq(/Related searches \(2 from 2 capture files, 1 rejected\)/.test(md), true, "no related heading line");
  eq(/homes in sampleton: sampleton realtors; sampleton homes for sale/.test(md), true, "no related rows");
  const none = R.reportMd(ctx, {}, { clusters: [] }, [], null);
  eq(/Related searches/.test(none), false, "prints related with no step");
});
console.log(fails ? "FAILED " + fails : "ALL OK"); process.exit(fails ? 1 : 0);
