// STAFF-VOCAB: classify fills an empty vocabulary itself (offer, kind, prep services, the site's own words), each word marked with its source, and asks nobody;
// research-gsc is SKIPPED (exit 4, "SKIPPED: <reason>") when the staff answered No to Search Console at intake. Invented business only; a fake Search Console on loopback; nothing leaves the machine.
// Usage: node test-staff-vocab.mjs [--no-mutants]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as lib from "./lib-pipeline.mjs";
import { toRows } from "./lib-run-writer.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "staff-vocab-"));
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 700) });
const w = (p, o) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof o === "string" ? o : JSON.stringify(o, null, 1)); };
const rj = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const run = (script, args, env = {}) => new Promise((resolve) => {
  const c = spawn(process.execPath, [path.join(here, script), ...args], { env: { ...process.env, ...env }, timeout: 60000 });
  let out = "", err = "";
  c.stdout.on("data", (d) => { out += d; }); c.stderr.on("data", (d) => { err += d; });
  c.on("close", (code) => resolve({ code, out, err }));
});
const lastLine = (s) => String(s || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).at(-1) || "";

// the shape of a real intake output (invented values): no vocabulary key, offer and kind set, prep.services empty
const biz = (over = {}) => ({
  name: "Harbor Lane Realty", domain: "harborlane.test", kind: "real-estate-agent", position: "position.json", industry: "real-estate-agent",
  offer: "Home buying and selling in Brookfield and the Marlow Valley, with mortgage guidance for first-time buyers",
  audience: "Home buyers and sellers in Brookfield", audiences: ["Home buyers", "sellers in Brookfield"], market: { country: "US", language: "en" },
  locations: [{ name: "Brookfield, CA", address: null }, { name: "Marlow Valley, CA", address: null }],
  goals: ["leads", "calls"], competitors: [], brand: { constraints: [] }, existing: { site: "https://harborlane.test/", searchConsole: false, businessProfile: null, socials: [] },
  launchState: "live", prep: { company: "", audiences: [{ label: "Home buyers", buy: "buy a home", sell: "sell a home" }], services: [] },
  provenance: { name: "owner", domain: "site", kind: "owner", offer: "owner", audience: "owner", goals: "owner", competitors: "owner", "brand.constraints": "owner" }, ...over });
// a client folder: site-checks/<host>/.pewp/business.json and, when asked, a finished snapshot of its home page
function client(tag, b, { home = null } = {}) {
  const root = path.join(tmp, tag, "site-checks", "harborlane.test"), pewp = path.join(root, ".pewp");
  w(path.join(pewp, "business.json"), b);
  if (home) {
    const snap = path.join(root, "snapshots", "2026-12-01");
    w(path.join(snap, "_site.json"), { finishedAt: "2026-12-01T10:00:00Z", pages: [{ url: "https://harborlane.test/", slug: "home" }] });
    w(path.join(snap, "pages", "home", "head.html"), home.head);
    w(path.join(snap, "pages", "home", "body.html"), home.body);
  }
  return { root, pewp, biz: () => rj(path.join(pewp, "business.json")), def: () => fs.readFileSync(path.join(pewp, "business-definition.md"), "utf8") };
}
const classify = (c) => run("classify-business.mjs", ["https://harborlane.test/", "--pewp", c.pewp]);
const HOME = { head: "<html><head><title>Harbor Lane Realty | Staging and open houses</title><meta name=\"description\" content=\"Open houses, staging advice and condo tours\"></head>", body: "<body><h1>Open houses and condo tours</h1><h2>Staging your home before it sells</h2><p>Zebra quartz harbor.</p></body></html>" };
const STOP = new Set(["the", "and", "with", "for", "in", "of", "a", "to", "your", "before", "it"]);
const names = ["harbor", "lane", "realty", "brookfield", "marlow", "valley"];

try {
  // A: Cara's shape, no vocabulary, a snapshot with a home page
  const a = client("a", biz(), { home: HOME }), ra = await classify(a);
  const ba = a.biz(), va = ba.vocabulary;
  check("A: classify exits 0 (not 3) when vocabulary is missing and fills it itself", ra.code === 0, `exit ${ra.code} ${ra.out.slice(-300)}`);
  check("A: business.json gets a non-empty array of unique lower-case strings", Array.isArray(va) && va.length > 0 && new Set(va).size === va.length && va.every((x) => typeof x === "string" && x === x.toLowerCase()), JSON.stringify(va));
  check("A: provenance.vocabulary is 'derived' and vocabularySource marks each word offer|kind|site|prep", ba.provenance?.vocabulary === "derived" && va && va.every((x) => ["offer", "kind", "site", "prep"].includes(ba.vocabularySource?.[x])), JSON.stringify([ba.provenance?.vocabulary, ba.vocabularySource]));
  check("A: words come from the offer, the kind and the site", va && ["offer", "kind", "site"].every((s) => va.some((x) => ba.vocabularySource?.[x] === s)), JSON.stringify(ba.vocabularySource));
  const da = a.def();
  check("A: business-definition.md lists each word with its source and has no 'Not ready for approval'", va && va.every((x) => da.includes(x + " (" + ba.vocabularySource?.[x] + ")")) && !/Not ready for approval/.test(da) && /READY/.test(ra.out), da.slice(-500));
  // B: only those sources; stop words, the business's name and its places are dropped; at most 25
  const text = [ba.offer, ba.kind.replace(/-/g, " "), HOME.head, HOME.body].join(" ").toLowerCase();
  check("B: every word is in the offer, the kind or the site; none is a stop word, the business's name or a place", va && va.every((x) => x.split(" ").every((p) => text.includes(p) && !STOP.has(p) && !names.includes(p))), JSON.stringify(va));
  check("B: a word found nowhere (a TEST word not given) never appears; a word only in the page text outside title/headings is not taken", va && !va.includes("zebra") && !va.includes("quartz") && va.includes("staging"), JSON.stringify(va));
  const long = client("b-long", biz({ offer: Array.from({ length: 60 }, (_, i) => "service" + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26))).join(" ") }), { home: HOME }); await classify(long);
  check("B: at most 25 words", long.biz().vocabulary?.length > 0 && long.biz().vocabulary.length <= 25, String(long.biz().vocabulary?.length));
  const pr = client("b-prep", biz({ prep: { company: "", audiences: [], services: ["condo tours", "open houses"] } })); await classify(pr);
  check("B: prep services are taken with source 'prep'", pr.biz().vocabularySource?.["condo tours"] === "prep" || pr.biz().vocabularySource?.["condo"] === "prep", JSON.stringify(pr.biz().vocabularySource));
  // C: an owner vocabulary is kept as it is
  const c = client("c", biz({ vocabulary: ["staging", "listing"], provenance: { ...biz().provenance, vocabulary: "owner" } }), { home: HOME }), rc = await classify(c);
  check("C: an owner vocabulary is kept as it is, not re-derived (no source map, provenance owner)", rc.code === 0 && JSON.stringify(c.biz().vocabulary) === JSON.stringify(["staging", "listing"]) && c.biz().provenance.vocabulary === "owner" && c.biz().vocabularySource === undefined, `${rc.code} ${JSON.stringify(c.biz().vocabulary)}`);
  // D: other owner fields still block
  const d = client("d", biz({ kind: "" }), { home: HOME }), rd = await classify(d);
  check("D: kind missing still exits 3 with NEEDS-INPUT", rd.code === 3 && /NEEDS-INPUT classify: .*kind missing/.test(rd.out), `${rd.code} ${rd.out.slice(-200)}`);
  // E: no snapshot: offer and kind alone
  const e = client("e", biz()), re = await classify(e), be = e.biz();
  check("E: no snapshot: exit 0, words from the offer and the kind alone", re.code === 0 && be.vocabulary?.length > 0 && Object.values(be.vocabularySource || {}).every((s) => s === "offer" || s === "kind"), `${re.code} ${JSON.stringify(be.vocabularySource)}`);
  check("nothing under site-checks was written but the client's own business.json and business-definition.md", fs.readdirSync(a.pewp).every((f) => ["business.json", "business-definition.md"].includes(f)), fs.readdirSync(a.pewp).join());

  // V1 (VOCABFIX): intake then classify, twice in a row, with the vocabulary delegated (the head answers for the owner with the derived words): classify never ends NEEDS-INPUT for it
  const ownerAns = (b) => Object.fromEntries(["name", "kind", "offer", "audience", "goals", "competitors", "brand.constraints", "market.country", "market.language", "locations", "launchState", "existing.site", "existing.searchConsole", "existing.businessProfile", "existing.socials"].map((f) => [f, { value: f.split(".").reduce((x, k) => x?.[k], b), answeredBy: "owner" }]));
  const intake = (c) => run("intake.mjs", ["https://harborlane.test/", "--cwd", path.dirname(path.dirname(path.dirname(c.pewp))), "--refresh"]);
  for (const [tag, deleg] of [["v1-plain", false], ["v1-deleg", true]]) {
    const b0 = biz(), cl = client(tag, b0), provs = [], codes = [];
    const ans = ownerAns(b0); if (deleg) ans.vocabulary = { value: ["staging", "open houses"], answeredBy: { by: "head of operations", delegatedBy: "owner", at: "2026-12-13T02:00:00Z" } };
    w(path.join(cl.pewp, "intake-answers.json"), ans);
    let lastOut = "";
    for (let i = 0; i < 2; i++) { const ri = await intake(cl); const rc = await classify(cl); codes.push(ri.code + "/" + rc.code); if (ri.code !== 0) lastOut = "INTAKE " + ri.out.slice(0, 600); provs.push(cl.biz().provenance?.vocabulary); if (ri.code === 0) lastOut = rc.out; }
    check("V1 " + tag + ": intake then classify twice: the second classify exits 0, not NEEDS-INPUT for vocabulary", codes[1] === "0/0" && !/vocabulary not answered/.test(lastOut), codes.join(" ") + " " + lastOut.slice(-250));
    check("V1 " + tag + ": provenance.vocabulary is the one accepted value both times (" + (deleg ? "delegated" : "derived") + ")", provs[0] === provs[1] && provs[0] === (deleg ? "delegated" : "derived"), JSON.stringify(provs));
  }
  // V3 (VOCABFIX): a delegated vocabulary whose record says from "derived" (the head signed the old single-word list) is re-derived as phrases and stamped derived; a typed one is kept
  const oldList = ["real estate agent", "home", "buying", "selling", "north", "bay", "broker", "years", "backed", "keel", "real"];
  const dBiz = (from) => biz({ offer: "Home buying and selling in Port Alder and the North Bay with a broker of 35+ years, backed by Keel Real Estate Services", vocabulary: oldList, vocabularySource: Object.fromEntries(oldList.map((x) => [x, "offer"])),
    delegations: { vocabulary: { by: "head of operations", delegatedBy: "owner", at: "2026-12-13T02:52:56.504Z", ...(from ? { from } : {}) } }, provenance: { ...biz().provenance, vocabulary: "delegated" } });
  const v3 = client("v3", dBiz("derived")), r3 = await classify(v3), b3 = v3.biz();
  check("V3: delegated from 'derived': vocabulary holds 'north bay' and none of north/bay/years/backed/real alone; classify exit 0", r3.code === 0 && b3.vocabulary.includes("north bay") && !b3.vocabulary.some((x) => ["north", "bay", "years", "backed", "real"].includes(x)), r3.code + " " + JSON.stringify(b3.vocabulary));
  check("V3: stamped derived with a source for each word, the stale delegation record gone", b3.provenance.vocabulary === "derived" && b3.vocabulary.every((x) => b3.vocabularySource?.[x]) && !b3.delegations?.vocabulary, JSON.stringify([b3.provenance.vocabulary, b3.delegations]));
  const v3b = client("v3b", dBiz(null)), r3b = await classify(v3b), b3b = v3b.biz();
  check("V3: a delegation with no from 'derived' (a person typed the words) is kept as it is", r3b.code === 0 && JSON.stringify(b3b.vocabulary) === JSON.stringify(oldList) && b3b.provenance.vocabulary === "delegated", r3b.code + " " + JSON.stringify([b3b.vocabulary, b3b.provenance.vocabulary]));
  // V2 (VOCABFIX): the derived words are phrases, no filler
  const { deriveVocabulary } = await import("./classify-business.mjs");
  const dv = deriveVocabulary({ name: "Harbor Lane Realty", domain: "harborlane.test", kind: "real-estate-agent", locations: [{ name: "Port Alder, CA" }], offer: "Home buying and selling in Port Alder and the North Bay with a broker of 35+ years, backed by Keel Real Estate Services" }).vocabulary;
  check("V2: a phrase stays one item (north bay) and its words are not items alone", dv.includes("north bay") && !dv.includes("north") && !dv.includes("bay"), JSON.stringify(dv));
  check("V2: no filler or leftover single words (years, backed, real), no place", dv.every((x) => !["years", "backed", "real", "port", "alder", "services"].includes(x)) && !dv.some((x) => /\bport alder\b/.test(x)), JSON.stringify(dv));
  check("V2: real estate and home buying are kept as phrases; every item is in the source text", dv.includes("real estate agent") && dv.includes("home buying") && dv.every((x) => ("home buying and selling in port alder and the north bay with a broker of 35+ years, backed by keel real estate services real estate agent").includes(x)), JSON.stringify(dv));

  // F: research-gsc with the staff answer No
  let hits = 0;
  const srv = http.createServer((q, s) => { hits++; s.setHeader("content-type", "application/json"); s.end(JSON.stringify({ siteEntry: [] })); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const tok = path.join(tmp, "gsc-token.json"); w(tok, { access_token: "TEST-TOKEN", expiry_date: Date.now() + 3600000 });
  const genv = { GSC_API_BASE: `http://127.0.0.1:${srv.address().port}`, GSC_TOKEN_FILE: tok };
  const gscRun = (tag, sc) => { const b = biz(); if (sc === "missing") delete b.existing.searchConsole; else b.existing.searchConsole = sc; const cl = client(tag, b); return run("research-gsc.mjs", ["https://harborlane.test/", "--cwd", path.join(tmp, tag)], genv).then((r) => ({ ...r, cl })); };
  const f1 = await gscRun("f1", false), fl = lastLine(f1.out || f1.err);
  check("F: searchConsole false: the last line is 'SKIPPED: ' with the reason (the staff answered No at intake), exit 4", f1.code === 4 && /^SKIPPED: .*staff answered No to Search Console at intake/.test(fl), `exit ${f1.code} ${f1.out} ${f1.err}`);
  check("F: no API call was made (fake Search Console hit count 0)", hits === 0, "hits " + hits);
  const oc = lib.stepOutcome({ id: "search-console" }, { code: f1.code, lastLine: [lastLine(f1.err), lastLine(f1.out)].filter(Boolean), output: f1.out + f1.err });
  const row = toRows({ id: "search-console" }, { state: lib.outcomeState(oc), skippedBy: "script", line: oc.line });
  check("F: the runner records SKIPPED by script", lib.outcomeState(oc) === "SKIPPED" && row.state === "skipped" && row.skipReason === "script", JSON.stringify([oc, row]));
  const f2 = await gscRun("f2", true), h2 = hits;
  check("F: searchConsole true: the old path is unchanged (asks the API, WAITING for the property, exit 3)", h2 > 0 && f2.code === 3 && /^NEEDS-INPUT search-console:/m.test(f2.out), `hits ${h2} exit ${f2.code} ${f2.out}`);
  const f3 = await gscRun("f3", "missing");
  check("F: searchConsole missing: the old path is unchanged (asks the API)", hits > h2 && f3.code === 3, `hits ${hits} exit ${f3.code} ${f3.out}`);
  srv.close();
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
const bad = results.filter((r) => !r.ok);
for (const r of results) console.log((r.ok ? "ok " : "NOT OK ") + r.name + (r.ok ? "" : " :: " + r.detail));
console.log(`${results.length - bad.length} of ${results.length} passed`);
process.exit(bad.length ? 1 : 0);
