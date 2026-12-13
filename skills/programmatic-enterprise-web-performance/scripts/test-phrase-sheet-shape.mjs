// PHRASE-SHEET-FIX: the sheet of a real-estate agent with one long offer sentence: no offer as a query, {service} only service nouns, places are not audiences, AI rows filled
// with the texts ai-oneshot would lock. Run: node test-phrase-sheet-shape.mjs   (a copy of scripts/ may run it: MUT_DIR names the copy)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const dir = process.env.MUT_DIR || path.dirname(fileURLToPath(import.meta.url));
const imp = (f) => import(pathToFileURL(path.join(dir, f)).href);
const L = await imp("lib-phrase-sheet.mjs"), A = await imp("lib-ai-intents.mjs");
const BIZ = { name: "Marlowe Quill", kind: "real-estate-agent", offer: "I help first-time home buyers and sellers across the East Bay find the right home and sell it for the best price with a calm plan",
  audience: "Home buyers and sellers, Fremont, Hayward, Newark, real estate agents looking for a brokerage, a mentor", market: { country: "US", language: "en" },
  vocabulary: ["real estate agent", "home buying", "selling", "east bay", "broker"], competitors: [], credentials: {},
  locations: [{ name: "Fremont, CA", address: "1 Main St, Fremont, CA 94538", serviceArea: ["Fremont, CA", "Hayward, CA", "Newark, CA", "Union City, CA"] }], rankTracking: { locations: [] } };
const results = [], check = (n, ok, d = "") => { results.push(ok); console.log((ok ? "ok   " : "FAIL ") + n + (ok ? "" : " :: " + String(d).slice(0, 300))); };
const b = { ...BIZ, audiences: L.splitAudiences(BIZ.audience) }; b.prep = L.prepOf(b);
const run = fs.mkdtempSync(path.join(os.tmpdir(), "pss-"));
const { sheet } = await L.buildRunSheet(run, b);
const rows = sheet.lines, of = (e) => rows.filter((l) => l.engine === e);
const QUERY = ["google", "bing", "maps", "bingmaps", "trends"];
const queries = rows.filter((l) => QUERY.includes(l.engine));
check("R1: no search line holds the offer text or any of its words run", !queries.some((l) => l.phrase.toLowerCase().includes("first-time") || l.phrase.toLowerCase().includes(BIZ.offer.slice(0, 20).toLowerCase())), queries.map((l) => l.phrase).join("|"));
check("R1: no search line is over 8 words", queries.every((l) => l.phrase.split(" ").length <= 8), queries.find((l) => l.phrase.split(" ").length > 8)?.phrase);
check("R1: no template uses {offer}", !Object.values(L.loadTemplates().templates).flat().some((t) => /\{offer\}/.test(t.text)));
const svc = new Set(queries.filter((l) => l.vars.service).map((l) => l.vars.service.value));
check("R2: {service} lines use only 'real estate agent' and 'broker'", svc.size === 2 && svc.has("real estate agent") && svc.has("broker"), [...svc].join("|"));
check("R2: no 'selling near', 'east bay near' or 'home buying near' line", !queries.some((l) => /^(selling|east bay|home buying) /i.test(l.phrase)), "");
const pr = b.prep;
check("R3: prep audiences hold no place", !pr.audiences.some((a) => /^(fremont|hayward|newark|union city)$/i.test(a.label)), JSON.stringify(pr.audiences));
check("R3: prep audiences keep buyers, the agent audience and the mentor", pr.audiences.length === 3 && /buyers/i.test(pr.audiences[0].label), JSON.stringify(pr.audiences));
check("R3: prep services = the vocabulary words that are service nouns", JSON.stringify(pr.services) === JSON.stringify(["real estate agent", "broker"]), JSON.stringify(pr.services));
const withServices = L.prepOf({ ...b, services: ["home buying", "selling a home"] });
check("R3: an answers 'services' list wins for the prep", JSON.stringify(withServices.services) === JSON.stringify(["home buying", "selling a home"]), JSON.stringify(withServices.services));
check("R3: company = credentials.brokerage when given", L.prepOf({ ...b, credentials: { brokerage: "Tern Hollow Brokerage" } }).company === "Tern Hollow Brokerage");
check("R3: with no brokerage the company stays empty (never invented) and the sheet says MISSING", pr.company === "" && sheet.missing.some((m) => m.var === "brokerage"), pr.company);
const noPlace = rows.filter((l) => l.audience && /^(fremont|hayward|newark|union city)$/i.test(l.audience));
check("R3: no line has a place as its audience", noPlace.length === 0);
// R4: the AI rows are what ai-oneshot's build makes (aiLines over intakeOf, the places as ai-oneshot writes them)
const { knownPlaces } = await imp("research-lib.mjs");
const seen = [...(b.rankTracking?.locations || []), ...b.locations.flatMap((l) => [l.name, ...(l.serviceArea || [])])].map((x) => String(x || "").replace(/,\s*[A-Za-z]{2}$/, "").trim().toLowerCase());
const at = (p) => { const i = seen.indexOf(p.city.toLowerCase()); return i < 0 ? seen.length : i; };
const places = knownPlaces(b).sort((x, y) => at(x) - at(y)).map((p) => ({ full: [p.city, p.state, "United States"].filter(Boolean).join(", ") }));
const want = A.aiLines(A.intakeOf(b, places), { chatgpt: 8 }).lines.filter((l) => l.kind === "ai-question").map((l) => l.phrase);
check("R4: no Perplexity row (owner ruling M332; test-research guard)", of("perplexity").length === 0);
for (const e of ["chatgpt", "gemini", "claude"]) {
  const got = of(e).filter((l) => l.kind === "ai-question").map((l) => l.phrase);
  check("R4: " + e + " has AI rows equal to ai-oneshot's questions (" + got.length + ")", got.length > 0 && JSON.stringify(got) === JSON.stringify(want), got.slice(0, 2).join("|") + " vs " + want.slice(0, 2).join("|"));
  check("R4: " + e + " has its follow-up row", of(e).some((l) => l.kind === "ai-follow-up"));
  check("R4: " + e + " rows never hold the offer sentence", !of(e).some((l) => l.phrase.includes("first-time")));
}
check("R4: the long offer is listed as DROPPED, not asked", sheet.dropped.some((d) => /offer as a question/.test(d.phrase)), JSON.stringify(sheet.dropped.slice(0, 2)));
check("R5: sheet format kept (tsv columns, hash, COUNT footer)", /^engine\tkind\ttemplate\taudience\tplace\tphrase\tvars\n/.test(fs.readFileSync(path.join(run, "phrases.tsv"), "utf8")) && /# COUNT chatgpt \d+ of 10/.test(fs.readFileSync(path.join(run, "phrases.tsv"), "utf8")) && L.sheetHash(run).length === 64);
check("R5: the written sheet is readable and ok-able (sources pass)", (() => { try { L.markOk(run); return true; } catch (e) { console.log(e.message.slice(0, 300)); return false; } })());
if (results.includes(false)) { console.log("RED"); process.exit(1); } console.log("GREEN " + results.length);
