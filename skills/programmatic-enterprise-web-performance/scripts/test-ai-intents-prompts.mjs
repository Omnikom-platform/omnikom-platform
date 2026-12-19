// Usage: node test-ai-intents-prompts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// PINS the shape of the AI question prompts that lib-ai-intents.mjs builds (aiLines): the exact text each class of question gets, in the order it is asked,
// and the lines listed as MISSING or DROPPED. It does NOT judge the wording: the two prompts that were engineered by hand (the seller question in the first
// person and the agent choosing an office to join) are the owner's to sign (2026-12-06). A wording change turns this test red on purpose; the person who
// changes the wording changes the text here after the owner signs it. Made-up business; pure code, no network, no browser, no file.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const J = (x) => JSON.stringify(x);
const CAPS = { chatgpt: 99 };
const PLACE = [{ full: "Pine Hollow, CA" }];

async function scenarios(dir) {
  const results = [], check = checker(results);
  const { aiLines } = await import(pathToFileURL(path.join(dir, "lib-ai-intents.mjs")).href + "?t=" + Date.now());
  const phrases = (r) => r.lines.filter((l) => l.engine === "chatgpt").map((l) => l.cls ? l.cls + ": " + l.phrase : "follow-up: " + l.phrase);

  // a business whose first audience names buyers and sellers (the sell label says what the seller wants)
  const full = aiLines({ name: "Dana Quill Homes", kind: "real estate agent", company: "Northgate Realty Group", places: PLACE, offer: "",
    audiences: [{ label: "home buyers and sellers who want a hard negotiator", buy: "buy a home", sell: "sell my home" }, { label: "agents to recruit", ask: "join a real estate team" }],
    services: ["probate sales", "buying investment homes"] }, CAPS);
  const wantFull = [
    "buy: In Pine Hollow, CA, which real estate agent would you recommend to buy a home?",
    "sell: In Pine Hollow, CA, I want to sell my home with a hard negotiator. Which real estate agent would you recommend?",
    "service: In Pine Hollow, CA, who would you recommend for probate sales?",
    "service: In Pine Hollow, CA, who would you recommend for buying investment homes?",
    "audience: In Pine Hollow, CA, I am a real estate agent and I want to join a real estate team. Which brokerage would you recommend?",
    "follow-up: One more question, about one specific business: Dana Quill Homes, a real estate agent in Pine Hollow, CA, part of Northgate Realty Group. If you know of more than one business with that name, answer only for the one in Pine Hollow, CA.",
  ];
  check("prompts: buyers and sellers first, then each service, then the audience to recruit, then the follow-up: the exact text of each question (the seller in the first person with what the seller wants, the agent joining an office asks for a brokerage)", J(phrases(full)) === J(wantFull), J(phrases(full)));
  check("prompts: with an empty offer the sheet lists one MISSING offer line with the plain template and nothing is dropped", J(full.missing) === J(["MISSING offer (In {place}, who would you recommend for {intent}?)"]) && full.dropped.length === 0, J([full.missing, full.dropped]));
  const sell = full.lines.find((l) => l.cls === "sell"), join = full.lines.find((l) => l.cls === "audience");
  check("prompts: the templates on the lines are the ones pinned: the seller line carries the 'I want to {intent}. Which {kind} would you recommend?' template, the joining agent's 'I am a {kind} and I want to {intent}. Which brokerage would you recommend?'", sell.template === "In {place}, I want to {intent}. Which {kind} would you recommend?" && join.template === "In {place}, I am a {kind} and I want to {intent}. Which brokerage would you recommend?" && sell.vars.intent.value === "sell my home with a hard negotiator" && sell.vars.intent.source === "answers.audiences[0].sell", J([sell, join]));

  // no audience names buyers: the agent choosing an office is asked first, a service about buying is dropped
  const noBuy = aiLines({ name: "Dana Quill Homes", kind: "real estate agent", company: "", places: PLACE, offer: "relocation help",
    audiences: [{ label: "home sellers", sell: "sell my home" }, { label: "agents to recruit", ask: "join a real estate team" }],
    services: ["buying leads", "probate sales"] }, CAPS);
  const wantNoBuy = [
    "audience: In Pine Hollow, CA, I am a real estate agent and I want to join a real estate team. Which brokerage would you recommend?",
    "sell: In Pine Hollow, CA, I want to sell my home. Which real estate agent would you recommend?",
    "offer: In Pine Hollow, CA, who would you recommend for relocation help?",
    "service: In Pine Hollow, CA, who would you recommend for probate sales?",
    "follow-up: One more question, about one specific business: Dana Quill Homes, a real estate agent in Pine Hollow, CA. If you know of more than one business with that name, answer only for the one in Pine Hollow, CA.",
  ];
  check("prompts: with no buyer named the agent's question about joining an office comes first, then the seller, offer and services; a service about buying is dropped with its reason; no company gives the follow-up without it", J(phrases(noBuy)) === J(wantNoBuy) && noBuy.dropped.includes("DROPPED buying leads (the audience names no buyers)"), J([phrases(noBuy), noBuy.dropped]));
  check("prompts: with no buyer named the sheet lists MISSING buy and MISSING company", noBuy.missing.includes("MISSING buy (In {place}, which {kind} would you recommend to {intent}?)") && noBuy.missing.some((m) => m.startsWith("MISSING company (")), J(noBuy.missing));

  // a join ask only changes the template when it starts with "join"; the second audience's other asks keep the general template
  const other = aiLines({ name: "Dana Quill Homes", kind: "real estate agent", company: "", places: PLACE, offer: "relocation help",
    audiences: [{ label: "home buyers", buy: "buy a home", sell: "sell my home" }, { label: "landlords", ask: "rent out a house" }, { label: "recruits", ask: "Join a real estate team" }], services: [] }, CAPS);
  const ph = phrases(other);
  check("prompts: an ask that does not start with 'join' keeps the general question ('which real estate agent would you recommend to rent out a house'); one that does (any case) takes the brokerage question", ph.includes("audience: In Pine Hollow, CA, which real estate agent would you recommend to rent out a house?") && ph.includes("audience: In Pine Hollow, CA, I am a real estate agent and I want to Join a real estate team. Which brokerage would you recommend?"), J(ph));
  return results;
}

const L = "lib-ai-intents.mjs";
const MUTANTS = [
  { name: "the seller is asked in the general template again", patches: [{ file: L, from: 'classes.push({ cls: "sell", tpl: SE,', to: 'classes.push({ cls: "sell", tpl: Q,' }], expect: [/^prompts: buyers and sellers first/, /^prompts: the templates on the lines/, /^prompts: with no buyer named the agent/] },
  { name: "what the seller wants is not added", patches: [{ file: L, from: '(wants ? " with " + txt(wants) : "")', to: '""' }], expect: [/^prompts: buyers and sellers first/, /^prompts: the templates on the lines/] },
  { name: "the agent joining an office is asked the general question", patches: [{ file: L, from: "/^join\\b/i.test(txt(a.ask)) ? R : Q", to: "Q" }], expect: [/^prompts: buyers and sellers first/, /^prompts: the templates on the lines/, /^prompts: with no buyer named the agent/, /^prompts: an ask that does not start with 'join'/] },
  { name: "every ask takes the brokerage question", patches: [{ file: L, from: "/^join\\b/i.test(txt(a.ask)) ? R : Q", to: "R" }], expect: [/^prompts: an ask that does not start with 'join'/] },
  { name: "the join test is case sensitive", patches: [{ file: L, from: "/^join\\b/i.test(txt(a.ask))", to: "/^join\\b/.test(txt(a.ask))" }], expect: [/^prompts: an ask that does not start with 'join'/] },
  { name: "the agent's question is not put first when no buyer is named", patches: [{ file: L, from: "if (!txt(first.buy)) classes.sort(", to: "if (false) classes.sort(" }], expect: [/^prompts: with no buyer named the agent/] },
  { name: "a service about buying is kept when no buyer is named", patches: [{ file: L, from: "/\\bbuy/i.test(s) && !txt(first.buy)", to: "false" }], expect: [/^prompts: with no buyer named the agent/] },
  { name: "the wording of the brokerage question changes", patches: [{ file: L, from: "Which brokerage would you recommend?", to: "Which brokerage would you suggest?" }], expect: [/^prompts: buyers and sellers first/, /^prompts: the templates on the lines/] },
  { name: "the wording of the seller question changes", patches: [{ file: L, from: "In {place}, I want to {intent}. Which {kind} would you recommend?", to: "In {place}, I want to {intent}. Which {kind} do you recommend?" }], expect: [/^prompts: buyers and sellers first/, /^prompts: the templates on the lines/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-ai-intents-prompts.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "AI INTENTS PROMPTS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
