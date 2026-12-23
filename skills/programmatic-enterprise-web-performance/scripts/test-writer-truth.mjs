// Test of REPORT-ONE-PASS writer-truth (HEAD 2026-12-23): the report says only what was counted. Invented firms in two trades; no model, no network.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const load = (f) => import(pathToFileURL(path.join(here, f)).href);
const C = await load("lib-writer-check.mjs"), T = await load("lib-take-out.mjs"), S = await load("lib-second-reader.mjs");
let failed = 0;
const ok = (name, fn) => { try { if (!fn()) throw new Error("not true"); console.log("ok " + name); } catch (e) { failed++; console.log("FAIL " + name + ": " + String(e.message).slice(0, 200)); } };
const put = (dir, file, json) => { const p = path.join(dir, file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, JSON.stringify(json)); };
const profile = { generatedAt: "2026-12-23T00:00:00Z", stations: [{ id: "rivals", steps: [{ id: "competitors", bucket: "gathered", jsonFiles: ["research/competitors.json"] }] }, { id: "demand", steps: [{ id: "trends", bucket: "gathered", jsonFiles: ["research/demand.json"] }] }] };

for (const [trade, offer, good, bare] of [["plumbing", "drain and plumbing repair", "drain repair oakton", "repair near oakton"], ["cleaning", "window cleaning", "window cleaning oakton", "cleaning near oakton"]]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "writer-truth-"));
  put(dir, "approved/business.json", { offer: trade === "cleaning" ? "window washing" : offer, kind: "local firm", vocabulary: trade === "cleaning" ? ["window"] : ["drain", "plumbing"] });
  put(dir, "research/demand.json", { rows: [{ phrase: good, searches: 40 }, { phrase: good + " cost" }, { phrase: trade === "cleaning" ? "cleaning near oakton" : bare, searches: 9 }], count: 5 });
  const P = (p) => "{{research/demand.json#" + p + "}}";
  const run = (answer) => C.truthLines({ pewp: dir, answer }).join("\n");
  ok(trade + " 1: buyers type a search with no count is refused", () => /\$\.back\[0\]: .*no count/.test(run({ back: ["Buyers type " + P("rows[1].phrase") + " and find no page."] })));
  ok(trade + " 1: words between the buyers and the typing change nothing (the first untouched PDF, 2026-12-23)", () => /no count/.test(run({ back: ["Buyers in your town type phrases such as " + P("rows[1].phrase") + "."] })));
  ok(trade + ": one address is no 'different addresses'; two are", () => { put(dir, "local/n.json", { one: 1, two: 2 }); const f = (k) => run({ back: ["Your site holds {{local/n.json#" + k + "}} different addresses."] }); return /no difference/.test(f("one")) && !/no difference/.test(f("two")); });
  ok(trade + " 1: a counted search passes", () => !/no count/.test(run({ back: ["Buyers type " + P("rows[0].phrase") + " and find no page."] })));
  ok(trade + " 2: a search without the trade is refused in a sentence and a table", () => { const l = run({ back: ["You have no page for " + P("rows[2].phrase") + " yet."], sections: [{ table: { columns: ["Search"], rows: [[P("rows[2].phrase")]] } }] }); return /\$\.back\[0\]: .*trade/.test(l) && /\$\.sections\[0\]\.table\.rows\[0\]\[0\]: .*trade/.test(l); });
  ok(trade + " 2: a search with the trade passes", () => !/trade/.test(run({ back: ["You have no page for " + P("rows[0].phrase") + " yet."] })));
  ok(trade + " 5: the same number twice in a card or a line is refused", () => { const l = run({ numbers: [{ value: P("count"), label: "pages a buyer can open: " + P("count") }], back: ["You have " + P("count") + " pages of " + P("count") + "."] }); return /\$\.numbers\[0\]: .*twice/.test(l) && /\$\.back\[0\]: .*twice/.test(l); });
  ok(trade + " 1, 2: checkWriter carries these refusals", () => C.checkWriter({ pewp: dir, profile, answer: { back: ["Buyers type " + P("rows[1].phrase") + " and find no page."] } }).lines.some((x) => /no count/.test(x)));
  ok(trade + " end check 9: what was looked at is no finding", () => /no finding/.test(run({ back: ["The checks looked at how your home page loads, " + P("count") + " times."] })));
  ok(trade + " end check 10: a zero is nothing you already have", () => { put(dir, "research/zero.json", { n: 0 }); return /zero/.test(run({ have: [{ value: "{{research/zero.json#n}}", text: "guides on your site" }] })); });
}
const places = { rows: [] };
const answer = { verdict: "Refused.", numbers: [{ value: "{{a.json#n}}", label: "x" }], back: ["You have {{a.json#guides}} guides.", "Your home page takes {{a.json#ms}} to show on a phone."], plan: [{ fix: "f", why: "x {{a.json#n}}" }], sections: [{ topic: "site", title: "Your site", lede: "Your site has {{a.json#guides}} guides on it today.", points: ["Your site holds {{a.json#guides}} guides for a buyer."] }] };
ok("4: the fallback verdict is the strongest fact held, not the first line", () => /on a phone/.test(T.takeOut(answer, [{ at: "$.verdict" }], places).answer.verdict));
ok("7: the second reader is told a finding about the site is no standing", () => { const q = S.readerPrompt("Invented Co", [{ n: 1, text: "x" }]); return /needs a new page on your site/.test(q) && /finding about the site/.test(q) && /is a standing/.test(q); });
process.exit(failed ? 1 : 0);
