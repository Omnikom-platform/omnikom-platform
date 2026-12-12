// Usage: node test-ai-oneshot-intents.mjs [--scripts <dir>] [--no-mutants] [--mutant <text>] [--json]
// Test of the AI questions built from the prep (job PHRASES-FROM-PREP, P-C), THROUGH THE COMMAND on an INVENTED run on disk: a recruiting-hub agent (her own site talks mostly about joining her team),
// 2 places, a brokerage, a second audience (agents to recruit), 3 competitors, one of them a teammate. Cases: (1) buy and sell for each place, before the second audience; (2) no question text from the
// vocabulary; (3) the dropped lines listed with a reason; (4) the follow-up names the company, and with no company: MISSING and a follow-up without it; (5) research/ai-oneshot.json holds whyListed, missing,
// knownFor, rating, weighs and newestSourceDate per engine and place, "not known" for an UNKNOWN; (6) the report text and the page plan read them; (7) the names listed instead are marked.
// No network (netguard-import.mjs), no browser. The mutants break one rule at a time in a copy of the scripts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const scriptsDir = path.resolve(argv.includes("--scripts") ? argv[argv.indexOf("--scripts") + 1] : here);
const HOST = "dana-quill-homes.test", SITE = "https://" + HOST + "/";
const BIZ = { name: "Dana Quill Homes", domain: HOST, kind: "real-estate-agent", market: { country: "US", language: "en" },
  locations: [{ name: "Pine Hollow", address: "1 Elm St", serviceArea: ["Pine Hollow, CA", "Cedar Falls, CA"] }],
  vocabulary: ["zzvocab joining our team page", "zzvocab luxury"],
  competitors: ["ivy-finch-homes.test", "Orla Pike"],
  related: [{ relation: "teammate", name: "Lee Marsh" }, { relation: "brokerage", name: "Northgate Realty Group" }],
  prep: { company: "Northgate Realty Group", audiences: [{ label: "home buyers and sellers", buy: "buy a home", sell: "sell my home" }, { label: "agents to recruit", ask: "join a real estate team" }], services: ["probate sales", "relocation help"] } };
const reply = (qs) => ["## Part 1: your recommendations", ...qs.flatMap((q, i) => ["### Q" + (i + 1), "| Rank | Name | Company | Why you recommend them | Source |", "|---|---|---|---|---|",
  "| 1 | Ivy Finch | Finch Homes | local | https://ivy-finch-homes.test/ |", "| 2 | Lee Marsh | Northgate Realty Group | team lead | https://northgate.test/lee |", "| 3 | Tom Vale | Vale Realty | fast | https://vale-realty.test/ |", ""]),
  "## Part 2: where you look", "### Pine Hollow, CA, United States", "| Rank | Website | Full web address | What |", "|---|---|---|---|", "| 1 | Zeta Listings | https://zeta-listings.test/ | reviews |", "",
  "## Part 3: how you answered", "| Item | Your answer |", "|---|---|", "| Searched the web for this reply, or answered from memory | Searched |", "| The place you understood each city to be | Pine Hollow, CA, United States |",
  "| Date of the newest source you used | 2026-11-30 |", "| The three things that weigh most when you recommend one real estate agent over another | reviews, local sales, response time |", "| Anything you assumed | UNKNOWN |"].join("\n");
const follow = (miss) => ["## About this business", "| Item | What you know | Source |", "|---|---|---|", "| Do you know this business | YES | https://x.test/ |", "| What they do | Sell homes | https://x.test/ |",
  "| Company they belong to | Northgate Realty Group | https://x.test/ |", "| Rating and number of reviews, and on which site | 4.9 from 41 reviews on Zeta Listings | https://zeta-listings.test/ |", "| What they are known for | **Recruiting** agents | https://x.test/ |",
  "| Would you recommend them to someone looking for a real estate agent in Pine Hollow (YES, NO or NOT SURE), and why | YES | |", "| Why they were, or were not, in your recommendations above | Listed second because of the reviews | https://x.test/ |",
  "| What is missing or unclear about them online that would make you more likely to recommend them | " + miss + " | |", "", "## Where they appear", "| Rank | Site | Full web address | What it says |", "|---|---|---|---|", "| 1 | Zeta | https://zeta-listings.test/ | profile |"].join("\n");

async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("ai-intents"), home = path.join(tmp, "home");
  fs.mkdirSync(home);
  const run = runner(dir, home, path.join(tmp, "net.log"));
  const lib = await import(pathToFileURL(path.join(dir, "lib-ai-intents.mjs")).href + "?t=" + Date.now()).catch((e) => ({ err: String(e) }));
  let n = 0;
  const world = (biz) => { const cwd = path.join(tmp, "w" + n++), pewp = path.join(cwd, "site-checks", HOST, ".pewp"); W(path.join(pewp, "business.json"), biz); return { cwd, pewp }; };
  const cmd = (w, c, ...rest) => run("ai-oneshot.mjs", [c, SITE, ...rest, "--cwd", w.cwd]);
  const jr = (p) => (fs.existsSync(p) ? J(p) : null);
  try {
    const A = world(BIZ), pf = path.join(A.pewp, "research", "ai-oneshot-prompt.json");
    const b = await cmd(A, "build", "--max-questions", "6"), doc = jr(pf) || {}, qs = doc.questions || [], last = (f) => qs.map((q, i) => (f(q) ? i : -1)).filter((i) => i >= 0).pop() ?? -1;
    const P1 = "Pine Hollow, CA, United States", P2 = "Cedar Falls, CA, United States", has = (w, pl) => qs.some((q) => q.place === pl && q.intent === w);
    const firstAud = qs.findIndex((q) => q.intent === "audience");
    check("case 1: buy and sell questions exist for each place, before the second audience's", b.code === 0 && has("buy", P1) && has("buy", P2) && has("sell", P1) && has("sell", P2) && last((q) => q.intent === "sell") < (firstAud < 0 ? 99 : firstAud) && /buy a home/.test(qs[0]?.text || ""), b.out.slice(0, 300) + " | " + JSON.stringify(qs.map((q) => q.text)));
    check("case 2: no question text comes from the vocabulary (it holds zzvocab words; the vocabulary may name the business, never choose the intent)", qs.length > 0 && !qs.some((q) => /zzvocab/i.test(q.text)) && !/zzvocab/i.test(doc.text1 || ""), JSON.stringify(qs.map((q) => q.text)));
    const dl = doc.dropped?.lines || [];
    check("case 3: the lines cut by the cap are listed with their reason (DROPPED <phrase> (over the cap ...)) and shown by build", dl.length > 0 && dl.every((x) => /^DROPPED .+ \(over the cap of \d+ for /.test(x)) && /DROPPED/.test(b.out), JSON.stringify(dl.slice(0, 2)) + " | " + b.out.slice(0, 200));
    const t2 = doc.text2 || "";
    const B = world({ ...BIZ, prep: { ...BIZ.prep, company: undefined } }), bb = await cmd(B, "build", "--max-questions", "6"), d2 = jr(path.join(B.pewp, "research", "ai-oneshot-prompt.json")) || {};
    check("case 4: the follow-up names the company; with no company the build says MISSING company and the follow-up goes without it", t2.includes("Northgate Realty Group") && bb.code === 0 && (d2.dropped?.missing || []).some((x) => /^MISSING company/.test(x)) && !!d2.text2 && !/Northgate|with undefined/.test(d2.text2), t2.slice(0, 200) + " | " + JSON.stringify(d2.dropped?.missing));
    // the saved replies: the lock is the built prompt; one reply and one follow-up for chatgpt, the follow-up leaves "missing" UNKNOWN for gemini
    const ld = path.join(A.pewp, "captures", "ai-oneshot"), at = "2026-12-01T10:00:00.000Z";
    W(path.join(ld, "prompt-lock.json"), { ...doc, lockedAt: at, by: "test" });
    W(path.join(ld, "chatgpt-1.json"), { engine: "chatgpt", answerText: reply(qs), capturedAt: at, promptHash: doc.promptHash });
    W(path.join(ld, "chatgpt-2.json"), { engine: "chatgpt", answerText: follow("A page about recruiting, https://x.test/ and more reviews"), capturedAt: at, promptHash: doc.promptHash });
    W(path.join(ld, "gemini-1.json"), { engine: "gemini", answerText: reply(qs), capturedAt: at, promptHash: doc.promptHash });
    W(path.join(ld, "gemini-2.json"), { engine: "gemini", answerText: follow("UNKNOWN"), capturedAt: at, promptHash: doc.promptHash });
    const c = await cmd(A, "count"), o = jr(path.join(A.pewp, "research", "ai-oneshot.json")) || {};
    const eg = (o.engines || []).find((e) => e.engine === "chatgpt") || {}, gm = (o.engines || []).find((e) => e.engine === "gemini") || {}, f1 = (eg.facts || [])[0] || {}, g1 = (gm.facts || [])[0] || {};
    const ok5 = ["whyListed", "missing", "knownFor", "rating", "weighs", "newestSourceDate"].every((k) => typeof f1[k] === "string" && f1[k].length > 0);
    check("case 5: research/ai-oneshot.json holds whyListed, missing, knownFor, rating, weighs and newestSourceDate per engine and place, clean (no address, no markup), and 'not known' for an UNKNOWN", c.code === 0 && (eg.facts || []).length === 2 && ok5 && !/https?:|\*/.test(JSON.stringify(eg.facts)) && f1.knownFor === "Recruiting agents" && f1.newestSourceDate === "2026-11-30" && g1.missing === "not known", c.out.slice(0, 300) + " | " + JSON.stringify(eg.facts));
    const rl = lib.reasonLines ? lib.reasonLines(o).join("\n") : "", pa = lib.planAdds ? lib.planAdds(o) : [];
    const repSrc = fs.readFileSync(path.join(dir, "report-live.mjs"), "utf8"), planSrc = fs.readFileSync(path.join(dir, "plan-site.mjs"), "utf8");
    check("case 6: the report text says why the client is or is not recommended in plain words (not known kept) and the page plan turns each 'missing' into a page or a fact to add; report-live and plan-site call them", /Why ChatGPT does or does not recommend the business: Listed second because of the reviews/.test(rl) && /Gemini says is missing about the business online: not known/.test(rl) && pa.length === 1 && /^page or fact to add: A page about recruiting/.test(pa[0]) && /reasonLines\(o\)/.test(repSrc) && /planAdds\(aiDoc\)/.test(planSrc), rl.slice(0, 400) + " | " + JSON.stringify(pa));
    const im = Object.fromEntries((o.insteadMarked || []).map((x) => [x.name, x.mark]));
    check("case 7: the names listed instead are marked: Ivy Finch known competitor, Tom Vale new, Lee Marsh (teammate) related; with no competitor list every name is new, with the reason", im["Ivy Finch"] === "known competitor" && im["Tom Vale"] === "new" && im["Lee Marsh"] === "related" && lib.markInstead && lib.markInstead([{ name: "Tom Vale", urls: [] }], { competitors: [] })[0].reason === "the prep has no competitor list", JSON.stringify(o.insteadMarked));
    check("case 8: Perplexity is not an engine of the AI questions and has no label (not asked live, M332)", Array.isArray(lib.ENGINES) && !lib.ENGINES.includes("perplexity") && !/perplexity/i.test(fs.readFileSync(path.join(dir, "lib-ai-intents.mjs"), "utf8").replace(/^\s*\/\/.*$/gm, "")), JSON.stringify(lib.ENGINES));
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "c1 the prep's sell questions left out", patches: [{ file: "ai-oneshot.mjs", from: 'filter((l) => l.kind === "ai-question")', to: 'filter((l) => l.kind === "ai-question" && l.cls !== "sell")' }], expect: [/^case 1:/] },
  { name: "c2 the company dropped from the follow-up", patches: [{ file: "ai-oneshot.mjs", from: 'COMPANY: company ? ', to: 'COMPANY: false ? ' }], expect: [/^case 4:/] },
  { name: "c3 a dropped line left unlisted", patches: [{ file: "lib-ai-intents.mjs", from: 'dropped.push("DROPPED " + phrase', to: 'void ("DROPPED " + phrase' }], expect: [/^case 3:/] },
  { name: "c4 the competitor mark removed", patches: [{ file: "lib-ai-intents.mjs", from: 'return { ...x, mark: "known competitor"', to: 'return { ...x, mark: "new"' }], expect: [/^case 7:/] },
];
process.exitCode = await main({ label: "AI QUESTIONS FROM THE PREP", scenarios, MUTANTS, scriptsDir, argv });
