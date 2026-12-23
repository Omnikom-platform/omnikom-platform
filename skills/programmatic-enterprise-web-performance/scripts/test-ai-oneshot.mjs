// Usage: node test-ai-oneshot.mjs [--no-mutants] [--mutant <text>] [--json]
// Test of ai-oneshot.mjs THROUGH THE COMMAND on an INVENTED run on disk (an invented business, invented replies): the one prompt names every place with
// its state and country and never the business; a US place without a state stops the build; the box check passes the same words and refuses one changed
// word; a reply is saved only after BOX OK, the follow-up only after message 1, never twice, never under a changed prompt; the count reads a markdown
// reply, a plain-text reply cut half way, a reply that ignored the layout and a reply about another place, and writes the files import-ai.mjs counts.
// No network (netguard-import.mjs), no browser, no clipboard (the texts go in by --file). The mutants break one rule at a time in a copy of the scripts.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runner, walk, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = "https://sample-valley-realty.test/", HOST = "sample-valley-realty.test";
const P1 = "Sampleville, CA, United States", P2 = "Testburg, CA, United States";
const BIZ = { name: "Sample Valley Realty", domain: HOST, phone: "(555) 010-2000", kind: "real estate agent", market: { country: "US", language: "en" },
  locations: [{ name: "Sampleville, CA", address: "1 Main St, Sampleville, CA 90000", serviceArea: ["Sampleville, CA", "Testburg, CA"] }],
  vocabulary: ["homes for sale", "real estate agent", "sell my house", "home valuation"], prep: { company: "Beta Realty", audiences: [{ label: "buyers", buy: "buy a home", sell: "sell a home" }], services: ["homes for sale", "sell my house"] }, related: [{ relation: "brokerage", name: "Beta Realty", domain: "beta-realty.test" }] };

// ---------------------------------------------------------------- invented replies
const row = (r, name, co, why, url) => `| ${r} | ${name} | ${co} | ${why} | ${url} |`;
const table = (rows) => ["| Rank | Name | Company | Why you recommend them | Source |", "|---|---|---|---|---|", ...rows].join("\n");
const others = (i) => table([row(1, `Alpha Homes ${i}`, "Alpha Group", "many recent sales nearby", `https://alpha-homes.test/q${i}`), row(2, "Beta Realty", "Beta Realty", "strong reviews", "https://beta-realty.test/")]);
const sitesTable = "| Rank | Website | Full web address | What you take from it |\n|---|---|---|---|\n| 1 | Zeta Listings | https://zeta-listings.test/ | agent reviews |";
const part2 = `## Part 2: where you look\n\n### ${P1}\n${sitesTable}\n\n### ${P2}\n${sitesTable}`;
const part3 = (place) => ["## Part 3: how you answered", "| Item | Your answer |", "|---|---|", "| Searched the web for this reply, or answered from memory | Searched the web |", `| The place you understood each city to be (city, state, country) | ${place} |`,
  "| Date of the newest source you used | 2026-11-01 |", "| The three things that weigh most when you recommend one real estate agent over another | reviews, recent sales, local knowledge |", "| Anything you assumed | nothing |"].join("\n");
// in the layout: the business second for Q1 (its company cell carries a legal ending); Q2 holds a longer name that only CONTAINS the business's name
const CHATGPT = ["## Part 1: your recommendations",
  "### Q1", table([row(1, "Alpha Homes 1", "Alpha Group", "many recent sales nearby", "https://alpha-homes.test/q1"), row(2, "Ann Sample", "Sample Valley Realty LLC", "local and well reviewed", "https://www.sample-valley-realty.test/about")]),
  "### Q2", table([row(1, "Resample Valley Realty Partners", "Resample Group", "large team", "https://resample.test/"), row(2, "Beta Realty", "Beta Realty", "strong reviews", "https://beta-realty.test/")]),
  ...[3, 4, 5, 6, 7, 8].flatMap((i) => [`### Q${i}`, others(i)]), part2, part3(`${P1}; ${P2}`)].join("\n\n");
// copied from the page by hand as plain text: cells apart by runs of spaces, the header row GLUED to the first row, cut after question 4; no Part 3
const plain = (i) => [`Q${i}`, `Rank    Name    Company    Why    Source1    Alpha Homes ${i}    Alpha Group    many recent sales    https://alpha-homes.test/q${i}`, "2    Gamma Estates    Gamma Estates    local office    https://gamma-estates.test/"].join("\n");
const PLAIN = ["Part 1: your recommendations", ...[1, 2, 3, 4].map(plain)].join("\n\n");
// ignored the layout: lists in prose under the headings
const PROSE = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => `### Q${i}\n1. Alpha Homes ${i} - a well known local team with many sales\n2. Beta Realty - strong reviews from recent clients`).join("\n\n");
// in the layout, but for same-named places elsewhere
const GEMINI = ["## Part 1: your recommendations", ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => [`### Q${i}`, others(i)]), part2, part3("Sampleville, Ontario, Canada; Testburg, Texas, United States")].join("\n\n");
const BYNAME = ["## About this business", "| Item | What you know | Source (full web address) |", "|---|---|---|",
  "| Do you know this business (YES, NO or NOT SURE) | YES | https://www.sample-valley-realty.test/ |", "| What they do | Helps people buy and sell homes | UNKNOWN |", "| Areas they serve | Sampleville and Testburg | UNKNOWN |",
  "| Company they belong to | Sample Valley Realty | UNKNOWN |", "| Address | 1 Main St, Sampleville, CA | UNKNOWN |", "| Phone | 555-010-2000 | UNKNOWN |", "| Website | https://other-site.test | UNKNOWN |",
  "| Rating and number of reviews, and on which site | 4.8 from 30 reviews on Zeta Listings | https://zeta-listings.test/svr |", "| What they are known for | Local knowledge | UNKNOWN |",
  `| Would you recommend them to someone looking for a real estate agent in ${P1} (YES, NO or NOT SURE), and why | YES, good reviews | UNKNOWN |`, "| Why they were, or were not, in your recommendations above | Listed second for Sampleville | UNKNOWN |",
  "| What is missing or unclear about them online that would make you more likely to recommend them | More recent reviews | UNKNOWN |", "", "## Where they appear", "| Rank | Site | Full web address | What it says |", "|---|---|---|---|",
  "| 1 | Zeta Listings | https://zeta-listings.test/svr | profile with reviews |", "| 2 | Own site | https://www.sample-valley-realty.test/ | services and contact |"].join("\n");

// ---------------------------------------------------------------- scenarios
async function scenarios(dir) {
  const results = [], check = checker(results), tmp = mkTmp("ai-oneshot"), home = path.join(tmp, "home");
  fs.mkdirSync(home);
  const run = runner(dir, home, path.join(tmp, "net.log"));
  let n = 0;
  const world = (biz) => { const cwd = path.join(tmp, `w${n++}`), pewp = path.join(cwd, "site-checks", HOST, ".pewp"); W(path.join(pewp, "business.json"), biz); return { cwd, pewp }; };
  const cmd = (w, c, ...rest) => run("ai-oneshot.mjs", [c, SITE, ...rest, "--cwd", w.cwd]);
  const jr = (p) => (fs.existsSync(p) ? J(p) : null), d = (r) => `exit ${r.code} | ${r.out.slice(0, 500)}`;
  const boxF = path.join(tmp, "box.txt"), ansF = path.join(tmp, "reply.txt");
  try {
    const A = world(BIZ), pf = path.join(A.pewp, "research", "ai-oneshot-prompt.json"), saved = (f) => path.join(A.pewp, "captures", "ai-oneshot", f), cap = (f) => path.join(A.pewp, "captures", "ai", f);
    const b1 = await cmd(A, "build"), doc = jr(pf) || {}, qs = doc.questions || [], text1 = doc.text1 || "", text2 = doc.text2 || "";
    check("case 1a: build writes one prompt of 8 questions, 4 for each place, and every question names its place with state and country", b1.code === 0 && qs.length === 8 && qs.every((q) => q.text.includes(P1) || q.text.includes(P2)) && qs.filter((q) => q.text.includes(P1)).length === 4 && text1.includes("Q8. "), `${d(b1)} | ${JSON.stringify(qs.map((q) => q.text))}`);
    check("case 1b: message 1 never holds the business's name or address; the follow-up holds the name and the home place", !!text1 && !/sample valley realty/i.test(text1) && !text1.includes(HOST) && text2.includes("Sample Valley Realty") && text2.includes(P1) && !/\{\{/.test(text1 + text2), text1.slice(0, 300));
    const b2 = await cmd(A, "build");
    check("case 1c: a second build with nothing changed leaves the file as it was", b2.code === 0 && /unchanged/.test(b2.out) && jr(pf)?.generatedAt === doc.generatedAt, d(b2));
    const rd = path.dirname(pf), fs3 = [pf, path.join(rd, "ai-oneshot-1.txt"), path.join(rd, "ai-oneshot-2.txt")], oldT = new Date("2020-01-01T00:00:00Z");
    for (const p of fs3) fs.utimesSync(p, oldT, oldT);
    const before = Date.now() - 2000, b3 = await cmd(A, "build");
    check("case 1d: an unchanged build still marks the prompt and both text files as this run's (modified time now), content and generatedAt kept", b3.code === 0 && /unchanged/.test(b3.out) && jr(pf)?.generatedAt === doc.generatedAt && fs3.every((p) => fs.existsSync(p) && fs.statSync(p).mtimeMs >= before), d(b3) + " | " + fs3.map((p) => fs.existsSync(p) && fs.statSync(p).mtime.toISOString()).join(" "));

    const B = world({ ...BIZ, locations: [{ name: "Sampleville", address: "1 Main St", serviceArea: ["Sampleville"] }] }), bb = await cmd(B, "build");
    check("case 2: a place in the United States without its state stops the build (exit 3) and no prompt is written", bb.code === 3 && /state/.test(bb.out) && !fs.existsSync(path.join(B.pewp, "research", "ai-oneshot-prompt.json")), d(bb));
    // the intake writes reach into business.json; a run with no position.json still asks a business that sells in the whole country with the country
    for (const reach of ["country", "online"]) {
      const R = world({ ...BIZ, locations: [], reach }), br = await cmd(R, "build"), rdoc = jr(path.join(R.pewp, "research", "ai-oneshot-prompt.json")) || {};
      check(`case 2b: a business whose reach is ${reach} (business.json) and that names no place is asked with the country`, br.code === 0 && rdoc.placesNamed === "country" && (rdoc.questions || []).length > 0, d(br));
    }
    const L = world({ ...BIZ, locations: [], reach: "local" }), bl = await cmd(L, "build");
    check("case 2c: a local business that names no place is still blocked (exit 3)", bl.code === 3 && /names no place/.test(bl.out), d(bl));
    const C = world({ ...BIZ, prep: { ...BIZ.prep, services: ["homes for sale", "sample valley realty homes"] } }), bc = await cmd(C, "build");
    check("case 3: the business's own name inside message 1 is refused (exit 1) and no prompt is written", bc.code === 1 && /own name/.test(bc.out) && !fs.existsSync(path.join(C.pewp, "research", "ai-oneshot-prompt.json")), d(bc));

    const save = async (w, engine, m, text, ...flags) => { W(ansF, text); return cmd(w, "save", engine, String(m), "--file", ansF, ...flags); };
    const ask = async (w, engine, m, text, ...flags) => { W(boxF, m === 1 ? text1 : text2); const bx = await cmd(w, "box", engine, String(m), "--file", boxF); return { bx, sv: await save(w, engine, m, text, ...flags) }; };
    const lk = await cmd(A, "lock", "--by", "the head of operations (test)");
    const s0 = await save(A, "chatgpt", 1, CHATGPT);
    check("case 5a: a reply cannot be saved before the box was checked", lk.code === 0 && s0.code === 1 && /box was not checked/.test(s0.out) && !fs.existsSync(saved("chatgpt-1.json")), `${d(lk)} || ${d(s0)}`);
    W(boxF, text2);
    const f0 = await cmd(A, "box", "chatgpt", "2", "--file", boxF);
    check("case 5b: the follow-up is refused until message 1 is saved", f0.code === 1 && /message 1 is not saved/.test(f0.out), d(f0));
    W(boxF, text1.replace("recommendations", "suggestions"));
    const x1 = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    check("case 4a: one changed word in the box is BOX DIFFERS (exit 1)", x1.code === 1 && /BOX DIFFERS/.test(x1.out), d(x1));
    W(boxF, text1.replace(/\n/g, "\r\n").replace(/ /g, "  "));
    const x2 = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    check("case 4b: the same words with other line ends and doubled spaces are BOX OK", x2.code === 0 && /BOX OK/.test(x2.out), d(x2));
    W(boxF, text1.replace(/^- /gm, "•"));
    const x3 = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    {
    // synthetic long multi-line prompt: list lines, blank lines, numbered lines; the editor drops the "- " marks
    const longT = ["Intro line for the long prompt", "", "- first list line about homes", "- second list line about condos", "", "1. numbered line one", "2. numbered line two", "", "Closing line here"].join("\n");
    const dropped = longT.replace(/^- /gm, "").replace(/\n\n/g, "\n");
    const lkF = path.join(A.pewp, "captures", "ai-oneshot", "prompt-lock.json"), lkDoc = jr(lkF), keep1 = lkDoc?.text1;
    if (lkDoc) { lkDoc.text1 = longT; W(lkF, lkDoc); }
    W(boxF, dropped);
    const x4 = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    check("case 4f: a long multi-line text whose list dashes the editor dropped (and blank lines merged) is BOX OK", x4.code === 0 && /BOX OK/.test(x4.out), d(x4));
    W(boxF, dropped.replace("condos", "flats"));
    const x5 = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    W(boxF, dropped.replace("second list line about condos\n", ""));
    const x6 = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    check("case 4g: with dropped dashes, one changed word and one missing line are still BOX DIFFERS", x5.code === 1 && /BOX DIFFERS/.test(x5.out) && x6.code === 1 && /BOX DIFFERS/.test(x6.out), d(x5) + " || " + d(x6));
    if (lkDoc) { lkDoc.text1 = keep1; W(lkF, lkDoc); }
    W(boxF, text1); await cmd(A, "box", "chatgpt", "1", "--file", boxF);   // the box record is back to the locked text's own OK
    }
    check("case 4c: a rich editor that shows the text's list marks as bullets glued to the next word holds the same words: BOX OK", x3.code === 0 && /BOX OK/.test(x3.out) && /^- /m.test(text1), d(x3));
    W(boxF, text1.replace(/^- /gm, ""));
    const x4 = await cmd(A, "box", "chatgpt", "1", "--file", boxF), listWords = text1.split(/\s+/).filter((w) => w && !/^[-•◦▪‣–]$/.test(w)).length;
    check("case 4d: a rich editor that drops the lone '-' of each list line holds the same words: BOX OK, and the count in the message leaves the lone marks out", x4.code === 0 && /BOX OK/.test(x4.out) && x4.out.includes(`(${listWords} words)`) && /^- /m.test(text1), d(x4));
    W(boxF, text1.replace(/^- /gm, "").replace("recommendations", ""));
    const x5 = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    W(boxF, text1.replace(/^- /gm, "") + "\nextra");
    const x6 = await cmd(A, "box", "chatgpt", "1", "--file", boxF);
    check("case 4e: with the lone list marks dropped, a missing word and an added word are still BOX DIFFERS (exit 1)", x5.code === 1 && /BOX DIFFERS/.test(x5.out) && x6.code === 1 && /BOX DIFFERS/.test(x6.out) && text1.includes("recommendations"), `${d(x5)} || ${d(x6)}`);
    W(boxF, text1); await cmd(A, "box", "chatgpt", "1", "--file", boxF);   // the last box check on file is the OK one again
    const s1 = await save(A, "chatgpt", 1, CHATGPT), on = jr(saved("chatgpt-1.json"));
    check("case 5c: after BOX OK the reply is saved whole, with the prompt's hash and the hash of the text it answers", s1.code === 0 && on?.answerText === CHATGPT && on.promptHash === doc.promptHash && on.textHash === doc.hash1 && /questions found: 8 of 8/.test(s1.out), d(s1));
    const s2 = await save(A, "chatgpt", 1, `${CHATGPT}\nmore`);
    check("case 5d: a saved reply is never overwritten (never a re-ask)", s2.code === 1 && /already saved/.test(s2.out) && jr(saved("chatgpt-1.json"))?.answerText === CHATGPT, d(s2));
    const D = world(BIZ);
    await cmd(D, "build"); await cmd(D, "lock", "--by", "test");
    W(path.join(D.pewp, "business.json"), { ...BIZ, prep: { ...BIZ.prep, services: ["homes for sale", "condos for sale"] } }); W(boxF, text1);
    const d1 = await cmd(D, "box", "chatgpt", "1", "--file", boxF);
    check("case 5e: a prompt that would now be built differently from the locked one stops the sitting", d1.code === 1 && /differs from the locked one/.test(d1.out), d(d1));

    const OW = world(BIZ);
    await cmd(OW, "build"); await cmd(OW, "lock", "--by", "test");
    const o1 = await save(OW, "gemini", 1, GEMINI, "--owner-pasted", "--signed-in"), oj = jr(path.join(OW.pewp, "captures", "ai-oneshot", "gemini-1.json"));
    check("case 5f: a reply the owner pasted by hand is saved without a box check, and the file says who pasted", o1.code === 0 && oj?.pasted === "by the owner, by hand" && on?.pasted === "clipboard, box checked", d(o1));

    const a2 = await ask(A, "chatgpt", 2, BYNAME), ag = await ask(A, "gemini", 1, PLAIN, "--signed-in");
    const PR = world(BIZ);   // the reply that ignored the layout, in a run of its own
    await cmd(PR, "build"); await cmd(PR, "lock", "--by", "test");
    const ap = await ask(PR, "gemini", 1, PROSE, "--signed-in");
    const allSaved = [a2, ag, ap].every((x) => x.bx.code === 0 && x.sv.code === 0);
    W(cap("chatgpt-1.json"), { engine: "chatgpt", type: "buyer", question: "homes for sale", capturedAt: new Date(Date.now() - 3600000).toISOString(), browser: "owner's Edge", answerText: "An older reply to a search phrase.", named: false, competitorsNamed: [], citedSources: [] });
    const c0 = await cmd(A, "count");
    check("case 8a: older replies to other questions stop the count until they are retired, and nothing is counted with them", allSaved && c0.code === 1 && /--retire-old/.test(c0.out) && !fs.existsSync(path.join(A.pewp, "research", "ai-oneshot.json")), `${[a2, ag, ap].map((x) => `${x.bx.code}/${x.sv.code}`).join(" ")} | ${d(c0)} | ${d(ag.sv)}`);
    const c1 = await cmd(A, "count", "--retire-old"), res = jr(path.join(A.pewp, "research", "ai-oneshot.json")) || {};
    check("case 8b: with --retire-old the older file is moved unchanged to captures/ai-retired and the count runs", c1.code === 0 && jr(path.join(A.pewp, "captures", "ai-retired", "chatgpt-1.json"))?.question === "homes for sale" && !fs.existsSync(cap("chatgpt-1.json")), d(c1));
    const E = Object.fromEntries((res.engines || []).map((e) => [e.engine, e])), cls = (e) => JSON.stringify(E[e]?.classes ?? null), capFiles = fs.existsSync(path.join(A.pewp, "captures", "ai")) ? fs.readdirSync(path.join(A.pewp, "captures", "ai")) : [];
    check("case 6a: a reply in the layout is counted per question: the business listed once, at rank 2; a longer name that only contains its name is another business", cls("chatgpt") === JSON.stringify({ listed: 1, "not listed": 7 }) && E.chatgpt.questions[0].rank === 2 && E.chatgpt.questions[1].status === "not listed" && E.chatgpt.placeStated === true, cls("chatgpt"));
    const q2 = jr(cap("chatgpt-oneshot-q2.json")) || {};
    check("case 6f: a business the owner declared related (the brokerage) is never listed instead: not in the question's file, not in the totals, named apart", JSON.stringify(q2.competitorsNamed) === JSON.stringify(["Resample Valley Realty Partners"]) && JSON.stringify(E.chatgpt.questions[1].related) === JSON.stringify(["Beta Realty"]) && !(res.instead || []).some((x) => x.name === "Beta Realty") && (res.instead || []).some((x) => x.name === "Alpha Homes 1"), `${JSON.stringify(q2.competitorsNamed)} | ${JSON.stringify(res.instead).slice(0, 300)}`);
    check("case 6b: a reply copied by hand as plain text, its header glued to the first row, cut after question 4: both rows of a list are read, 4 counted, 4 not reached", cls("gemini") === JSON.stringify({ "not listed": 4, "not reached": 4 }) && capFiles.filter((x) => x.startsWith("gemini-oneshot-q")).length === 4 && E.gemini.questions[0].rows.length === 2 && E.gemini.questions[0].rows[0].name === "Alpha Homes 1" && E.gemini.questions[0].rows[0].rank === 1, `${cls("gemini")} | ${JSON.stringify(E.gemini?.questions?.[0]?.rows)}`);
    const pc = await cmd(PR, "count"), pres = jr(path.join(PR.pewp, "research", "ai-oneshot.json")) || {}, pg1 = (pres.engines || []).find((e) => e.engine === "gemini"), pcap = path.join(PR.pewp, "captures", "ai"), pfiles = fs.existsSync(pcap) ? fs.readdirSync(pcap) : [];
    check("case 6c: a reply that ignored the layout is not counted (layout not followed), never not listed", pc.code === 0 && JSON.stringify(pg1?.classes) === JSON.stringify({ "layout not followed": 8 }) && !pfiles.some((x) => x.startsWith("gemini-oneshot-q")), `${d(pc)} | ${JSON.stringify(pg1?.classes)} | ${pfiles.join(" ")}`);
    const oc = await cmd(OW, "count"), ores = jr(path.join(OW.pewp, "research", "ai-oneshot.json")) || {}, og = (ores.engines || []).find((e) => e.engine === "gemini"), ocap = path.join(OW.pewp, "captures", "ai"), ofiles = fs.existsSync(ocap) ? fs.readdirSync(ocap) : [];
    check("case 6d: a reply about same-named places elsewhere is out of every count", oc.code === 0 && JSON.stringify(og?.classes) === JSON.stringify({ "other place": 8 }) && !ofiles.some((x) => x.startsWith("gemini-oneshot-q")), `${d(oc)} | ${JSON.stringify(og?.classes)} | ${ofiles.join(" ")}`);
    const im = await run("import-ai.mjs", [SITE, "--cwd", A.cwd]), ai = jr(path.join(A.pewp, "research", "ai-answers.json")) || {}, sum = ai.summary || {}, eng = (e) => (sum.engines || []).find((x) => x.engine === e) || {}, why = (e) => (sum.blockedEngines || []).find((x) => x.engine === e)?.reason || "";
    const pim = await run("import-ai.mjs", [SITE, "--cwd", PR.cwd]), pai = jr(path.join(PR.pewp, "research", "ai-answers.json")) || {}, pwhy = (pai.summary?.blockedEngines || []).find((x) => x.engine === "gemini")?.reason || "";
    check("case 6e: import-ai.mjs reads the files as before: chatgpt 8 answers and 1 naming the business (the follow-up by name is never among them), gemini 4 and 0, a reply that ignored the layout not read with the reason, nothing rejected, no disagreement",
      im.code === 0 && eng("chatgpt").questions === 8 && eng("chatgpt").named === 1 && !capFiles.some((x) => /-name\.json$/.test(x)) && eng("gemini").questions === 4 && eng("gemini").named === 0 && pim.code === 0 && /layout not followed/.test(pwhy) && (ai.rejected || []).length === 0 && (sum.disagreements || []).length === 0, `${d(im)} | ${JSON.stringify(sum).slice(0, 400)}`);
    const bn = E.chatgpt?.byName || {};
    check("case 7: asked by name: the assistant knows the business, its phone is right against our file, its website is wrong, two pages are named", bn.known === "YES" && bn.phone === "right" && bn.website === "wrong" && (bn.appears || []).length === 2 && Object.keys(bn.fields || {}).length === 12, JSON.stringify(bn).slice(0, 400));
    // the live report on the same files (a world without a business file, as test-ai-notread.mjs runs it)
    const R = { cwd: path.join(tmp, "wr") }, rpewp = path.join(R.cwd, "site-checks", HOST, ".pewp"), sd = path.join(R.cwd, "site-checks", HOST, "snapshots", "2026-10-24");
    fs.cpSync(path.join(A.pewp, "research"), path.join(rpewp, "research"), { recursive: true }); fs.cpSync(path.join(A.pewp, "captures"), path.join(rpewp, "captures"), { recursive: true });
    const pg = { measuredAt: "2026-10-24T10:00:00Z", vitals: { lcpMs: 1500, cls: 0.01, tbtMs: 100 }, totals: { bytes: 1024000, requests: 20 }, page: { canonical: SITE, metaDescription: "d", h1Count: 1, structuredData: [{ ok: true, types: ["WebPage"] }], og: { "og:title": "t" }, robotsMeta: [] } };
    W(path.join(sd, "_site.json"), { finishedAt: "2026-10-24T10:00:00Z", runs: 1, stoppedEarly: null, machineLoad: null, pages: [{ url: SITE, slug: "home", status: 200 }] });
    W(path.join(sd, "site/robots.json"), { status: 200, groups: [{ agents: ["*"], rules: [] }] }); W(path.join(sd, "site/sitemaps.json"), { urlCount: 3 }); W(path.join(sd, "site/probes.json"), { notFound: { finalStatus: 404 } });
    W(path.join(sd, "pages", "home", "browser-mobile.json"), { url: SITE, ...pg }); W(path.join(sd, "pages", "home", "response.json"), { headers: {} });
    const rr = await run("report-live.mjs", [SITE, "--cwd", R.cwd, "--snapshot", sd], { env: { GSC_TOKEN_FILE: "", GSC_SERVICE_ACCOUNT_FILE: "", GSC_SERVICE_ACCOUNT_JSON_B64: "", GOOGLE_SERVICE_ACCOUNT_JSON: "" } });
    const rf = path.join(rpewp, "report.md"), sec = ((fs.existsSync(rf) ? fs.readFileSync(rf, "utf8") : "").split("### AI answers")[1] || "").split("\n### ")[0], rl = sec.split("\n").filter((l) => l.startsWith("- "));
    const want = ['- chatgpt: the business is in 1 of 8 lists of recommendations (place 2 for "In Sampleville, CA, United States, which real estate agent would you recommend to buy a home?")', "- gemini: the business is in 0 of 4 lists of recommendations; not counted: 4 not reached", 
      "- Asked about the business by name: chatgpt knows it (phone right, website wrong, would recommend it: YES)", "- The business's own site is among the sources the assistants name"];
    const R2 = { cwd: path.join(tmp, "wr2") };   // the same report on the run whose one reply ignored the layout
    fs.cpSync(R.cwd, R2.cwd, { recursive: true });
    for (const sub of ["research", "captures"]) { const to = path.join(R2.cwd, "site-checks", HOST, ".pewp", sub); fs.rmSync(to, { recursive: true, force: true }); fs.cpSync(path.join(PR.pewp, sub), to, { recursive: true }); }
    const rr2 = await run("report-live.mjs", [SITE, "--cwd", R2.cwd, "--snapshot", path.join(R2.cwd, "site-checks", HOST, "snapshots", "2026-10-24")], { env: { GSC_TOKEN_FILE: "", GSC_SERVICE_ACCOUNT_FILE: "", GSC_SERVICE_ACCOUNT_JSON_B64: "", GOOGLE_SERVICE_ACCOUNT_JSON: "" } });
    const rf2 = path.join(R2.cwd, "site-checks", HOST, ".pewp", "report.md"), none2 = (fs.existsSync(rf2) ? fs.readFileSync(rf2, "utf8") : "").split("\n").includes("- gemini: no list was counted: 8 layout not followed");
    check("case 9: the live report prints the one-prompt run in its own words: lists of recommendations per assistant, what was not counted, the follow-up by name apart; never 'answers name the business'", rr.code === 0 && rr2.code === 0 && none2 && want.every((x) => rl.includes(x)) && !rl.some((l) => /answers name the business|named in \d+ of/.test(l)) && rl.some((l) => l.startsWith("- Listed most often instead: ") && !l.includes("Beta Realty")), `exit ${rr.code} | ${JSON.stringify(rl)}`);
    // ---- case 18h: a stray <engine>-check.json left in captures/ai-oneshot/ by the old ask-assistants.mjs human check (owner 2026-11-22 11:43) is not a reply: count, lock and blocked do not trip over it
    const CKW = world(BIZ), ckd = path.join(CKW.pewp, "captures", "ai-oneshot"), rec18 = (engine) => ({ engine, host: engine + ".test", shownAt: new Date().toISOString(), stage: "load", rang: true, answered: true, waitedSeconds: 10, secondShowing: false });
    await cmd(CKW, "build"); const lk1 = await cmd(CKW, "lock", "--by", "test");
    W(path.join(ckd, "chatgpt-check.json"), rec18("chatgpt")); W(path.join(ckd, "gemini-check.json"), rec18("gemini")); W(path.join(A.pewp, "captures", "ai-oneshot", "chatgpt-check.json"), rec18("chatgpt"));
    const bk = await cmd(CKW, "blocked", "gemini", "--reason", "sign-in wall");
    W(path.join(CKW.pewp, "business.json"), { ...BIZ, name: "Sample Valley Realty Group" });   // a changed prompt: a new lock is refused only when REPLY files answer the old one
    const lb = await cmd(CKW, "build"), lk2 = await cmd(CKW, "lock", "--by", "test");
    const cc2 = await cmd(A, "count"), res2 = jr(path.join(A.pewp, "research", "ai-oneshot.json")) || {};
    check("case 18h: with a <engine>-check.json in the folder: blocked is written, a changed prompt is locked again (a check file is not a reply), and count gives the same engines as without it",
      lk1.code === 0 && bk.code === 0 && fs.existsSync(path.join(ckd, "gemini-blocked.json")) && lb.code === 0 && lk2.code === 0 && cc2.code === 0 && JSON.stringify(res2.engines) === JSON.stringify(res.engines) && (res2.engines || []).length > 0, [lk1, bk, lb, lk2, cc2].map(d).join(" || "));
    // ---- case 18i: a check file is not a reply, so the changed prompt is locked in the SAME folder (no dated sitting folder; the lock file holds the new prompt's hash)
    const dirsIn = (dd) => (fs.existsSync(dd) ? fs.readdirSync(dd, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : ["(folder missing)"]);
    check("case 18i: with only a <engine>-check.json beside the lock, a changed prompt is locked in the same folder: no dated sitting folder, and prompt-lock.json holds the new prompt's hash", dirsIn(ckd).length === 0 && !!jr(path.join(CKW.pewp, "research", "ai-oneshot-prompt.json"))?.promptHash && jr(path.join(ckd, "prompt-lock.json"))?.promptHash === jr(path.join(CKW.pewp, "research", "ai-oneshot-prompt.json"))?.promptHash, JSON.stringify([dirsIn(ckd), jr(path.join(ckd, "prompt-lock.json"))?.promptHash, jr(path.join(CKW.pewp, "research", "ai-oneshot-prompt.json"))?.promptHash]));
    // ---- case 20 (AB-9): the steps ai-prompt and ai-lock of pipeline.json run these commands; asked.json (ai-ask-engine.mjs's record of a run) is not a reply
    const PM = JSON.parse(fs.readFileSync(path.join(here, "..", "pipeline.json"), "utf8")), argAfter = (id, flag) => { const a = PM.steps.find((s) => s.id === id)?.args || []; return a[a.indexOf(flag) + 1] ?? ""; };
    const byText = argAfter("ai-lock", "--by");   // the manifest's own text: what the run says about who froze the texts
    const LK = world(BIZ), lkf = path.join(LK.pewp, "captures", "ai-oneshot", "prompt-lock.json"), pfl = path.join(LK.pewp, "research", "ai-oneshot-prompt.json");
    const lb20 = await cmd(LK, "build"), ll1 = await cmd(LK, "lock", "--by", byText), lj1 = jr(lkf) || {};
    check("case 20a: build, then lock with the manifest's own --by text: exit 0, the lock holds that text and the hash of the built prompt", byText.length > 40 && !/\u2014/.test(byText) && lb20.code === 0 && ll1.code === 0 && lj1.by === byText && !!lj1.promptHash && lj1.promptHash === jr(pfl)?.promptHash, `by "${byText}" | ${d(lb20)} | ${d(ll1)}`);
    await ask(LK, "chatgpt", 1, CHATGPT);   // a reply on file for this prompt
    const ll2 = await cmd(LK, "lock", "--by", byText), lj2 = jr(lkf) || {};
    check("case 20b: a second lock of the same, unchanged prompt (the step run again) is NOT refused: exit 0, the hashes and the text are as before and the reply on file stays (it writes the lock again, with a new time)", ll2.code === 0 && lj2.promptHash === lj1.promptHash && lj2.hash1 === lj1.hash1 && lj2.hash2 === lj1.hash2 && lj2.by === byText && Date.parse(lj2.lockedAt) >= Date.parse(lj1.lockedAt) && fs.existsSync(path.join(LK.pewp, "captures", "ai-oneshot", "chatgpt-1.json")), d(ll2));
    const cnt20a = await cmd(LK, "count"), eng20a = jr(path.join(LK.pewp, "research", "ai-oneshot.json"))?.engines;
    const askedDoc = { step: "ai-ask", at: new Date().toISOString(), outcomes: { chatgpt: "read", gemini: "blocked (sign-in wall)" } };
    W(path.join(LK.pewp, "captures", "ai-oneshot", "asked.json"), askedDoc);
    const cnt20b = await cmd(LK, "count"), eng20b = jr(path.join(LK.pewp, "research", "ai-oneshot.json"))?.engines;   // the same engines with asked.json beside the replies
    const blk20 = await cmd(LK, "blocked", "gemini", "--reason", "sign-in wall"), lkA = await cmd(LK, "lock", "--by", byText);
    const AK = world(BIZ), akd = path.join(AK.pewp, "captures", "ai-oneshot");
    await cmd(AK, "build"); await cmd(AK, "lock", "--by", byText); W(path.join(akd, "asked.json"), askedDoc);
    W(path.join(AK.pewp, "business.json"), { ...BIZ, name: "Sample Valley Realty Group" });   // a changed prompt: a new lock is refused only when REPLY files answer the old one
    const akb = await cmd(AK, "build"), akl = await cmd(AK, "lock", "--by", byText);
    check("case 20c: with asked.json in the folder: count gives the same engines as without it, blocked and a second lock still work, and a changed prompt is locked again (asked.json is not a reply)", cnt20a.code === 0 && cnt20b.code === 0 && blk20.code === 0 && lkA.code === 0 && JSON.stringify(eng20b) === JSON.stringify(eng20a) && (eng20a || []).length > 0 && akb.code === 0 && akl.code === 0, [cnt20a, blk20, lkA, cnt20b, akb, akl].map(d).join(" || "));
    check("case 20d: with only asked.json beside the lock, a changed prompt is locked in the same folder: no dated sitting folder, and prompt-lock.json holds the new prompt's hash", dirsIn(akd).length === 0 && !!jr(path.join(AK.pewp, "research", "ai-oneshot-prompt.json"))?.promptHash && jr(path.join(akd, "prompt-lock.json"))?.promptHash === jr(path.join(AK.pewp, "research", "ai-oneshot-prompt.json"))?.promptHash, JSON.stringify([dirsIn(akd), jr(path.join(akd, "prompt-lock.json"))?.promptHash, jr(path.join(AK.pewp, "research", "ai-oneshot-prompt.json"))?.promptHash]));
    // ---- case 23 (AI-CITATIONS): a second sitting has its own folder; the first sitting's files stay flat, byte for byte
    const SG = world(BIZ), sgd = path.join(SG.pewp, "captures", "ai-oneshot"), today = new Date().toISOString().slice(0, 10);
    const hashes = () => Object.fromEntries(fs.readdirSync(sgd, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => [e.name, fs.readFileSync(path.join(sgd, e.name), "utf8")]));
    await cmd(SG, "build"); await cmd(SG, "lock", "--by", "sitting one"); await ask(SG, "chatgpt", 1, CHATGPT);
    const flat1 = hashes();
    W(path.join(SG.pewp, "business.json"), { ...BIZ, name: "Sample Valley Realty Group" });   // a changed prompt: the second sitting
    const sb = await cmd(SG, "build"), sl2 = await cmd(SG, "lock", "--by", "sitting two"), t1b = (jr(path.join(SG.pewp, "research", "ai-oneshot-prompt.json")) || {}).text1 || "";
    W(boxF, t1b); const sx = await cmd(SG, "box", "chatgpt", "1", "--file", boxF), ss = await save(SG, "chatgpt", 1, GEMINI);
    const day = path.join(sgd, today), flat2 = hashes();
    check("case 23a: a new prompt after replies on file is a new sitting (exit 0, not refused): its lock and its reply are in captures/ai-oneshot/<today>/ and every first-sitting file is byte-identical",
      sb.code === 0 && sl2.code === 0 && sx.code === 0 && ss.code === 0 && fs.existsSync(path.join(day, "prompt-lock.json")) && fs.existsSync(path.join(day, "chatgpt-1.json")) && JSON.stringify(flat1) === JSON.stringify(flat2) && !!flat1["chatgpt-1.json"] && !!flat1["prompt-lock.json"] && jr(path.join(day, "prompt-lock.json"))?.by === "sitting two" && jr(path.join(sgd, "prompt-lock.json"))?.by === "sitting one", [sb, sl2, sx, ss].map(d).join(" || "));
    const sc = await cmd(SG, "count", "--retire-old"), sres = jr(path.join(SG.pewp, "research", "ai-oneshot.json")) || {};
    check("case 23b: count reads the current sitting: research/ai-oneshot.json holds the second prompt's hash and the first sitting's reply is still there", sc.code === 0 && sres.promptHash === jr(path.join(day, "prompt-lock.json"))?.promptHash && sres.promptHash !== jr(path.join(sgd, "prompt-lock.json"))?.promptHash && fs.existsSync(path.join(sgd, "chatgpt-1.json")), d(sc));
    W(path.join(SG.pewp, "business.json"), { ...BIZ, name: "Sample Valley Realty Partners" });
    const s3b = await cmd(SG, "build"), s3 = await cmd(SG, "lock", "--by", "sitting three");
    check("case 23c: a third prompt on the same day, with replies on file for the second, is refused (exit 1) and nothing in either sitting changes", s3b.code === 0 && s3.code === 1 && /same day/.test(s3.out) && JSON.stringify(hashes()) === JSON.stringify(flat2) && jr(path.join(day, "prompt-lock.json"))?.by === "sitting two", d(s3));
    // ---- case 24 (AI-CITATIONS): import-ai keeps a dated point per newest answer; a second import never replaces the first, and a different point for a date is refused
    const PT = world(BIZ), ptd = path.join(PT.pewp, "research", "ai-points"), ptc = path.join(PT.pewp, "captures", "ai");
    const cap24 = (n, at, named, src) => ({ engine: "chatgpt", type: "buyer", question: "who would you recommend in Sampleville, CA, United States", capturedAt: at, browser: "test browser", signedIn: false, promptHash: "p" + n, answerText: named ? "Sample Valley Realty is a good choice" : "Alpha Homes is a good choice", named, competitorsNamed: ["Alpha Homes"], citedSources: [src] });
    W(path.join(ptc, "chatgpt-1.json"), cap24(1, "2026-11-25T10:00:00Z", true, "https://alpha-homes.test/a"));
    const p1 = await run("import-ai.mjs", [SITE, "--cwd", PT.cwd]), f1 = path.join(ptd, "2026-11-25.json"), b1p = fs.existsSync(f1) ? fs.readFileSync(f1, "utf8") : "";
    W(path.join(ptc, "chatgpt-2.json"), cap24(2, "2026-12-05T10:00:00Z", false, "https://zeta-listings.test/z"));
    const p2 = await run("import-ai.mjs", [SITE, "--cwd", PT.cwd]), f2 = path.join(ptd, "2026-12-05.json"), b2p = fs.existsSync(f2) ? fs.readFileSync(f2, "utf8") : "", pj2 = b2p ? JSON.parse(b2p) : {};
    check("case 24a: the first import writes research/ai-points/<day of the newest answer>.json; a second import with a newer answer writes a second point and the first stays byte-identical", p1.code === 0 && !!b1p && p2.code === 0 && !!b2p && fs.existsSync(f1) && fs.readFileSync(f1, "utf8") === b1p && fs.readdirSync(ptd).length === 2 && JSON.parse(b1p).promptHash === "p1" && pj2.promptHash === "p2" && JSON.parse(b1p).engines?.[0]?.named === 1 && pj2.engines?.[0]?.questions === 2 && pj2.engines?.[0]?.citedDomains?.length === 2, [p1, p2].map(d).join(" || "));
    const m2 = fs.existsSync(f2) ? fs.statSync(f2).mtimeMs : -1;
    const p3 = await run("import-ai.mjs", [SITE, "--cwd", PT.cwd]);
    check("case 24b: the same content again is no write: exit 0, the point's bytes and its time are as they were", p3.code === 0 && /unchanged/.test(p3.out) && !!b2p && fs.existsSync(f2) && fs.readFileSync(f2, "utf8") === b2p && fs.statSync(f2).mtimeMs === m2, d(p3));
    W(path.join(ptc, "chatgpt-2.json"), cap24(2, "2026-12-05T10:00:00Z", true, "https://zeta-listings.test/z"));   // another answer for the same day
    const p4 = await run("import-ai.mjs", [SITE, "--cwd", PT.cwd]);
    check("case 24c: a different point for a date that has one is REFUSED (exit 1, 'point-differs') and the point on file is byte-identical", p4.code === 1 && /REFUSED: point-differs/.test(p4.out) && !!b2p && fs.existsSync(f2) && fs.readFileSync(f2, "utf8") === b2p && fs.existsSync(f1) && fs.readFileSync(f1, "utf8") === b1p, d(p4));
    // ---- case 10: two assistants (copilot left on 2026-11-22; Perplexity leaves the paste form, owner's pick M332)
    const three = await Promise.all([cmd(A, "box", "copilot", "1", "--file", boxF), cmd(A, "blocked", "copilot", "--reason", "sign-in wall"), cmd(A, "save", "nobody", "1", "--file", boxF)]);
    const listed = three.map((r) => (/the assistant is one of ([a-z, ]+)/.exec(r.out) || [])[1]);
    check("case 10: the assistants a new run asks are two: chatgpt, gemini; copilot is refused (exit 2) with exactly that list, by box and by blocked, as any other name is", three.every((r) => r.code === 2) && listed.every((l) => l === "chatgpt, gemini") && !fs.existsSync(path.join(A.pewp, "captures", "ai-oneshot", "copilot-blocked.json")), three.map((r) => d(r)).join(" || "));
    // ---- case 21: Perplexity left the paste form (its terms bar a manual process too); count writes one gap line for it, with the stand-in RT-A
    const QUOTE = "or engage in any manual process to do the same", AT = "perplexity-terms.txt:97";
    const tree = (w) => walk(w.cwd).map((p) => `${path.relative(w.cwd, p)} ${fs.statSync(p).size} ${fs.statSync(p).mtimeMs}`).sort().join("\n");
    const PX = world(BIZ);
    await cmd(PX, "build"); await cmd(PX, "lock", "--by", "test"); W(boxF, text1); W(ansF, CHATGPT);
    const noShell = path.join(tmp, "empty-path");   // clip is run with no PowerShell to be found, so a clip that is not refused cannot touch the machine's clipboard
    fs.mkdirSync(noShell);
    const noPs = Object.fromEntries([...Object.keys(process.env).filter((k) => k.toUpperCase() === "PATH"), "PATH"].map((k) => [k, noShell]));
    const was = tree(PX);
    const px = [
      ["clip", await run("ai-oneshot.mjs", ["clip", SITE, "perplexity", "1", "--cwd", PX.cwd], { env: noPs })],
      ["box", await cmd(PX, "box", "perplexity", "1", "--file", boxF)],
      ["save", await cmd(PX, "save", "perplexity", "1", "--file", ansF)],
      ["save --owner-pasted", await cmd(PX, "save", "perplexity", "1", "--file", ansF, "--owner-pasted")],
      ["blocked", await cmd(PX, "blocked", "perplexity", "--reason", "sign-in wall")],
    ];
    for (const [verb, r] of px) check(`case 21a: ${verb} for perplexity is REFUSED (exit 1) with one line that quotes the terms and names the line of the file`, r.code === 1 && r.out.trim().split("\n").length === 1 && r.out.startsWith("REFUSED: ") && r.out.includes(QUOTE) && r.out.includes(AT), d(r));
    check("case 21a: after clip, box, save and blocked for perplexity no file is written or changed", tree(PX) === was, tree(PX));
    const g0 = await cmd(PX, "count");
    check("case 21b: with no reply and no blocked assistant on file the count is still BLOCKED: the gap line is not a sitting", g0.code === 3 && /no reply and no blocked assistant/.test(g0.out) && !fs.existsSync(path.join(PX.pewp, "research", "ai-oneshot.json")), d(g0));
    await ask(PX, "chatgpt", 1, CHATGPT); await ask(PX, "gemini", 1, PLAIN, "--signed-in");
    const old = path.join(PX.pewp, "captures", "ai-oneshot", "perplexity-1.json");   // a reply saved before Perplexity left, under the same locked prompt
    W(old, { engine: "perplexity", message: 1, promptHash: doc.promptHash, textHash: doc.hash1, capturedAt: new Date().toISOString(), signedIn: true, answerText: CHATGPT.replaceAll("Alpha Homes", "Omega Homes") });
    const oldText = fs.readFileSync(old, "utf8");
    const g1 = await cmd(PX, "count"), gres = jr(path.join(PX.pewp, "research", "ai-oneshot.json")) || {}, ge = gres.engines || [], gap = ge.filter((e) => e.engine === "perplexity");
    check("case 21c: with chatgpt and gemini on file the count is OK: 2 read assistants and exactly one gap line for perplexity, with the terms line as its reason and the stand-in RT-A", g1.code === 0 && JSON.stringify(ge.filter((e) => e.status === "read").map((e) => e.engine)) === JSON.stringify(["chatgpt", "gemini"]) && ge.length === 3 && gap.length === 1 && gap[0].status === "gap" && gap[0].standIn === "RT-A" && String(gap[0].reason).includes(QUOTE) && String(gap[0].reason).includes(AT) && g1.out.split("\n").filter((l) => /^\s*perplexity: gap/.test(l)).length === 1, `${d(g1)} | ${JSON.stringify(gap)}`);
    const gcap = path.join(PX.pewp, "captures", "ai"), gfiles = fs.existsSync(gcap) ? fs.readdirSync(gcap) : [];
    check("case 21d: a perplexity reply already on file is not counted (no file in captures/ai, none of its names in any total) and is left where it is", !gfiles.some((x) => x.startsWith("perplexity")) && gfiles.length > 0 && !JSON.stringify(gres).includes("Omega Homes") && fs.existsSync(old) && fs.readFileSync(old, "utf8") === oldText, `${gfiles.join(" ")} | ${JSON.stringify(gres.instead).slice(0, 300)}`);

    // ---- adopt (AI-SAVED-EVIDENCE): saved replies become asked.json, dated by their own capturedAt
    const NOW = "2026-12-07T12:00:00.000Z", crypto = await import("node:crypto"), shaF = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    const nw = async () => { const w = world(BIZ); await cmd(w, "build"); await cmd(w, "lock", "--by", "test"); return w; };
    const adir = (w) => path.join(w.pewp, "captures", "ai-oneshot");
    const rep = (w, engine, m, at, mtime) => { const p = path.join(adir(w), engine + "-" + m + ".json"); W(p, { engine, message: m, promptHash: doc.promptHash, textHash: m === 1 ? doc.hash1 : doc.hash2, capturedAt: at, signedIn: false, answerText: CHATGPT }); const t = new Date(mtime || Date.parse(at) + 60000); fs.utimesSync(p, t, t); return p; };
    const four = (w, at = ["2026-11-25T12:00:00.000Z", "2026-11-25T12:02:00.000Z", "2026-11-25T12:03:00.000Z", "2026-11-25T12:05:00.000Z"]) => { rep(w, "chatgpt", 1, at[0]); rep(w, "chatgpt", 2, at[1]); rep(w, "gemini", 1, at[2]); rep(w, "gemini", 2, at[3]); };
    const adopt = (w) => cmd(w, "adopt", "--now", NOW), asked = (w) => jr(path.join(adir(w), "asked.json"));
    const dirHash = (w) => fs.readdirSync(adir(w)).filter((x) => !x.startsWith("asked.json")).map((x) => x + " " + shaF(path.join(adir(w), x)) + " " + fs.statSync(path.join(adir(w), x)).mtimeMs).join("\n");
    const W1 = await nw(); four(W1); const h1 = dirHash(W1), r22a = await adopt(W1), k = asked(W1) || {};
    check("case 22a: 2 assistants x 2 replies adopt (exit 0): asked.json holds askedAt = the first capturedAt, lastAt, adoptedAt = now, from 'saved replies', missing []; no reply file changed (sha256, mtime)", r22a.code === 0 && k.askedAt === "2026-11-25T12:00:00.000Z" && k.lastAt === "2026-11-25T12:05:00.000Z" && k.adoptedAt === NOW && k.from === "saved replies" && JSON.stringify(k.missing) === "[]" && dirHash(W1) === h1, d(r22a) + " | " + JSON.stringify(k));
    const W2 = await nw(); four(W2); const bad = jr(path.join(adir(W2), "gemini-2.json")); W(path.join(adir(W2), "gemini-2.json"), { ...bad, promptHash: "0".repeat(64) }); const r22b = await adopt(W2);
    check("case 22b: one reply under another prompt than the lock is refused (exit 1) and no asked.json is written", r22b.code === 1 && !fs.existsSync(path.join(adir(W2), "asked.json")), d(r22b));
    const W3 = await nw(); rep(W3, "chatgpt", 1, "2026-11-25T12:00:00.000Z"); const r22c1 = await adopt(W3);
    check("case 22c: an assistant with neither a first reply nor a blocked record is refused (exit 1) and named", r22c1.code === 1 && /gemini/.test(r22c1.out) && !fs.existsSync(path.join(adir(W3), "asked.json")), d(r22c1));
    rep(W3, "gemini", 1, "2026-11-25T12:03:00.000Z"); const r22c2 = await adopt(W3), k3 = asked(W3) || {};
    check("case 22c: second replies missing only: exit 0, missing lists them", r22c2.code === 0 && JSON.stringify(k3.missing) === JSON.stringify(["chatgpt-2", "gemini-2"]), d(r22c2) + " | " + JSON.stringify(k3));
    const W3b = await nw(); rep(W3b, "chatgpt", 1, "2026-11-25T12:00:00.000Z"); W(path.join(adir(W3b), "gemini-blocked.json"), { engine: "gemini", blocked: "sign-in wall", capturedAt: "2026-11-25T12:10:00.000Z", promptHash: doc.promptHash }); const r22c3 = await adopt(W3b), k3b = asked(W3b) || {};
    check("case 22c: an assistant recorded as blocked is adopted as blocked (exit 0, no missing reply named for it)", r22c3.code === 0 && !(k3b.missing || []).some((x) => /^gemini/.test(x)) && k3b.lastAt === "2026-11-25T12:10:00.000Z", d(r22c3) + " | " + JSON.stringify(k3b));
    const W4 = await nw(); four(W4); const akp = path.join(adir(W4), "asked.json"); W(akp, { askedAt: "2026-10-01T00:00:00.000Z", from: "a real ask" }); const s4 = shaF(akp), r22d1 = await adopt(W4);
    check("case 22d: an asked.json already there is kept: exit 1, the word kept, its sha256 unchanged", r22d1.code === 1 && /kept/.test(r22d1.out) && shaF(akp) === s4, d(r22d1));
    fs.rmSync(akp); W(akp + ".tmp-1", "half"); const r22d2 = await adopt(W4);
    check("case 22d: a leftover asked.json.tmp-<pid> is not evidence: adopt still writes asked.json, and the leftover stays", r22d2.code === 0 && asked(W4)?.from === "saved replies" && fs.readFileSync(akp + ".tmp-1", "utf8") === "half", d(r22d2));
    const W5 = await nw(); four(W5, ["2026-11-25T12:00:00", "2026-11-25T12:02:00.000Z", "2026-11-25T12:03:00.000Z", "2026-11-25T12:05:00.000Z"]); const r22e1 = await adopt(W5);
    check("case 22e: a capturedAt with no zone is refused (reply-undated, exit 1)", r22e1.code === 1 && /reply-undated/.test(r22e1.out) && !fs.existsSync(path.join(adir(W5), "asked.json")), d(r22e1));
    const W5b = await nw(); four(W5b, ["2026-11-25T14:00:00.000+02:00", "2026-11-25T12:02:00.000Z", "2026-11-25T12:03:00.000Z", "2026-11-25T12:05:00.000Z"]); const r22e2 = await adopt(W5b);
    check("case 22e: a +02:00 zone is accepted, and askedAt is that instant in Z", r22e2.code === 0 && asked(W5b)?.askedAt === "2026-11-25T12:00:00.000Z", d(r22e2));
    const W6 = await nw(); four(W6); rep(W6, "gemini", 2, "2026-12-07T12:00:02.001Z", "2026-12-08T00:00:00.000Z"); rep(W6, "chatgpt", 1, "2026-12-07T11:59:00.000Z", "2026-12-08T00:00:00.000Z"); const r22f1 = await adopt(W6);
    check("case 22f: a capturedAt 2.001 s after now is refused (reply-future, exit 1)", r22f1.code === 1 && /reply-future/.test(r22f1.out), d(r22f1));
    const W6b = await nw(); rep(W6b, "chatgpt", 1, "2026-12-07T11:59:00.000Z"); rep(W6b, "gemini", 1, "2026-12-07T12:00:02.000Z"); const r22f2 = await adopt(W6b);
    check("case 22f: a capturedAt exactly 2 s after now passes", r22f2.code === 0, d(r22f2));
    const W7 = await nw(); four(W7); rep(W7, "gemini", 2, "2026-11-25T12:00:00.000Z", "2026-11-25T11:59:57.000Z"); const r22g1 = await adopt(W7);
    check("case 22g: a capturedAt 3 s later than its file's mtime is refused (reply-after-file, exit 1)", r22g1.code === 1 && /reply-after-file/.test(r22g1.out), d(r22g1));
    const W7b = await nw(); four(W7b); rep(W7b, "gemini", 2, "2026-11-25T12:00:00.000Z", "2026-11-25T11:59:59.000Z"); const r22g2 = await adopt(W7b);
    check("case 22g: 1 s later than its file passes", r22g2.code === 0, d(r22g2));
    const span = async (last) => { const w = await nw(); four(w); rep(w, "gemini", 2, last); return adopt(w); };
    const [h2, h3, h4, h5] = [await span("2026-11-27T12:00:00.000Z"), await span("2026-11-26T12:00:00.000Z"), await span("2026-11-26T12:00:00.001Z"), await span("2026-11-25T12:00:00.000Z")];
    check("case 22h: replies 2 days apart are refused (not one sitting); exactly 24 h passes; 24 h and 1 ms is refused", h2.code === 1 && /not one sitting/.test(h2.out) && h3.code === 0 && h4.code === 1 && /not one sitting/.test(h4.out) && h5.code === 0, [h2, h3, h4, h5].map(d).join(" // "));
    const rc = await cmd(W1, "count"), cres = jr(path.join(W1.pewp, "research", "ai-oneshot.json")) || {};
    check("case 22i: after adopt and count, research/ai-oneshot.json askedOn = the first capturedAt's day (what the report prints)", rc.code === 0 && cres.askedOn === "2026-11-25", d(rc) + " | " + cres.askedOn);
  } catch (e) {
    check("the test ran to its end", false, e.stack || e);
  }
  rmTmp(tmp);
  return results;
}

const one = (name, from, to, ...expect) => ({ name, patches: [{ file: "ai-oneshot.mjs", from, to }], expect });
const MUTANTS = [
  one("a check record is read as a reply", '/-[12]\\.json$/.test(x)', '/-[a-z0-9]+\\.json$/.test(x)', /^case 18i:/),
  one("asked.json is read as a reply", '/-[12]\\.json$/.test(x)', '/(-[12]|asked)\\.json$/.test(x)', /^case 20d:/),
  one("copilot is back among the assistants", 'const ENGINES = ["chatgpt", "gemini"];', 'const ENGINES = ["chatgpt", "copilot", "gemini"];', /^case 10:/),
  // the questions are made by lib-ai-intents.mjs (S template, line 17), not by ai-oneshot.mjs any more
  { name: "a service question loses its place", patches: [{ file: "lib-ai-intents.mjs", from: 'const S = "In {place}, who would you recommend for {intent}?";', to: 'const S = "Who would you recommend for {intent}?";' }], expect: [/^case 1a:/] },
  one("a US place without a state passes", "if (us && !p.state) throw new Blocked(", "if (false) throw new Blocked(", /^case 2:/),
  one("the name scan of message 1 is off", "if (leak) throw new Refused(", "if (false) throw new Refused(", /^case 3:/),
  one("the box check accepts any text", "const at = firstDiff(boxWords(want), boxWords(got));", "const at = -1;", /^case 4a:/),
  one("a lone list mark counts as a word of the box check", "const boxWords = (s) => words(s).filter((w) => !/^[-•◦▪‣–]$/.test(w));", "const boxWords = (s) => words(s);", /^case 4d:/),
  one("the box check ignores every word that is one character", "!/^[-•◦▪‣–]$/.test(w)", "!/^.$/.test(w)", /^case 4d:/),
  one("a bullet shown for a list mark is a difference", 'String(s).replace(/[•◦▪‣]/g, " - ")', "String(s)", /^case 4c:/),
  one("a reply is saved without a box check", "if (!boxOk) throw new Refused(", "if (false) throw new Refused(", /^case 5a:/),
  one("the follow-up goes before message 1 is saved", "if (n === 2 && !saved1) throw new Refused(", "if (false) throw new Refused(", /^case 5b:/),
  one("a second save overwrites the reply", "if (fs.existsSync(out)) throw new Refused(`${engine} message", "if (false) throw new Refused(`${engine} message", /^case 5d:/),
  one("a changed prompt is still used", "if (cur.promptHash !== lock.promptHash) throw new Refused(", "if (false) throw new Refused(", /^case 5e:/),
  one("the business is matched inside a longer word", "h.includes(` ${n} `)", "h.includes(n)", /^case 6a:/),
  one("a reply that ignored the layout counts as not listed", 'blk.hasText ? "layout not followed" : "no list"', '"not listed"', /^case 6c:/),
  one("a reply about another place is counted", "const wrongPlace = stated && !placeOk(place, placeSaid);", "const wrongPlace = false;", /^case 6d:/),
  one("a header glued to the first row loses that row", "(c && headRe.test(c[0]) ? unglue(c) : c)", "(c && headRe.test(c[0]) ? null : c)", /^case 6b:/),
  one("a related business is listed instead", "real.filter((r) => r !== mine && !isRelated(r)).map((r) => r.name))]", "real.filter((r) => r !== mine).map((r) => r.name))]", /^case 6f:/),
  one("the owner's own paste is not recorded", 'pasted: a.has("owner-pasted") ? "by the owner, by hand" : "clipboard, box checked"', 'pasted: "clipboard, box checked"', /^case 5f:/),
  { name: "the live report ignores the one-prompt run", patches: [{ file: "report-live.mjs", from: "if (one) return one;", to: "if (false) return one;" }], expect: [/^case 9:/] },
  one("perplexity is taken by clip, box and save again", "  refuseOut(engine);\n  if (!ENGINES.includes(engine)) throw new Usage(`the assistant is one of ${ENGINES.join(\", \")}`);\n  if (n !== 1", "  if (n !== 1", /^case 21a:/),
  one("perplexity is taken by blocked again", "  refuseOut(engine);\n  if (!ENGINES.includes(engine)) throw new Usage(`the assistant is one of ${ENGINES.join(\", \")}`);\n  if (!reason)", "  if (!reason)", /^case 21a:/),
  one("the refusal does not name the terms line", "is not asked by hand or by script: ${OUT[engine]}", "is not asked by hand or by script", /^case 21a:/),
  one("the gap line is not written", "engines: [...engines, ...GAPS]", "engines", /^case 21c:/),
  one("the gap line is not printed", "...GAPS.map(line), ", "", /^case 21c:/),
  one("perplexity is counted again", 'const ENGINES = ["chatgpt", "gemini"];', 'const ENGINES = ["chatgpt", "perplexity", "gemini"];', /^case 21d:/),
  one("older answers are counted with the new", "if (old.length && !retire) throw new Refused(", "if (false) throw new Refused(", /^case 8a:/),
  one("a kept check may be overwritten", "if (fs.existsSync(out)) throw new Refused(\"asked.json is already there", "if (false) throw new Refused(\"asked.json is already there", /^case 22d:/),
  one("a kept check of another prompt is adopted", "if (r.j?.promptHash !== lock.promptHash) throw new Refused(`${r.x} answers", "if (false) throw new Refused(`${r.x} answers", /^case 22b:/),
  one("a kept check may lack the business", "if (!got.includes(names[0]) && !got.includes(blockedName)) throw new Refused(", "if (false) throw new Refused(", /^case 22c:/),
  one("a zone-less date is taken", "(Z|[+-]\\d{2}:\\d{2})$/.test(v)", "(Z|[+-]\\d{2}:\\d{2})?$/.test(v)", /^case 22e:/),
  one("a date in the future is taken", "if (ts[i] - now > SLACK) throw new Refused(", "if (false) throw new Refused(", /^case 22f:/),
  one("a date after its file is taken", "if (ts[i] - r.mtimeMs > SLACK) throw new Refused(", "if (false) throw new Refused(", /^case 22g:/),
  one("a spread over a day is taken", "if (last - first > 86400000) throw new Refused(", "if (false) throw new Refused(", /^case 22h:/),
  one("asked at is the last reply", "askedAt: isoOf(first)", "askedAt: isoOf(last)", /^case 22a:/),
  one("sitting ignored", "f = F(ctx, next);", "void next;", /^case 23a:/),
  { name: "point overwritten", patches: [{ file: "import-ai.mjs", from: 'if (!isDeepStrictEqual(was, point)) throw new Refused(`point-differs: ${file} already holds a different point for ${point.date}: a point is never replaced`);\n    return { file, state: "unchanged" };', to: 'fs.writeFileSync(file, JSON.stringify(point, null, 1) + "\\n");\n    return { file, state: "written" };' }], expect: [/^case 24c:/] },
];

process.exit(await main({ label: "AI ONESHOT", scenarios, MUTANTS, scriptsDir: here, argv: process.argv.slice(2) }));
