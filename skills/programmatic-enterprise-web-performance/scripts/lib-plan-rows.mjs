// PLAN-ROWS (order: HEAD 2026-12-22; the contract with PLATFORM is format.md of that job): the plan's rows the person reads and the
// answers they give. plan-site.mjs writes plan/pages.json through this file and obeys answers/plan-answers.json; approve.mjs refuses the
// signature while a row has no answer or an answer is not used. An id is made once from what a page is FOR (client, need, town) and is
// kept in <pewp>/plan-ids.json together with what the answers changed. Node builtins only: every reader of a plan may import it.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const PAGES_FILE = "pages.json";          // in plan/
export const IDS_FILE = "plan-ids.json";         // beside plan/, never made again
export const ANSWERS_FILE = "answers/plan-answers.json"; // written by PLATFORM's screen, read here
const MAX_BYTES = 1024 * 1024, OLD_DAYS = 30;
const MAYBE = "maybe: your answer needed", SAID_NO = "you said no";
const sha256 = (x) => crypto.createHash("sha256").update(x).digest("hex");
const hex = (value, n) => sha256(JSON.stringify(value)).slice(0, n);
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };
export const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const empty = (v) => (v === undefined || v === null || v === "" ? null : v);

// ---- rev: what the person judged ----
export const revOfRow = (r, answeredNotes) => hex([r.page.address, r.page.forWhat, r.search.phrase, r.search.town, r.sells.value, r.near.value, r.win.value].map(empty).concat(answeredNotes), 12);
export const revOfLine = (l) => hex([l.search.phrase, l.search.town, l.kind].map(empty), 12);

// ---- the store beside the plan ----
export const emptyStore = () => ({ version: 1, ids: [], no: {}, notes: {}, wanted: {}, spent: [] });
export function readStore(pewp) {
  const f = path.join(pewp, IDS_FILE);
  if (!fs.existsSync(f)) return emptyStore();
  const s = read(f);
  if (!s || !Array.isArray(s.ids)) throw new Error(IDS_FILE + " cannot be read: restore it, the lasting ids are never made again");
  return { ...emptyStore(), ...s };
}
export const writeStore = (pewp, store) => fs.writeFileSync(path.join(pewp, IDS_FILE), JSON.stringify(store, null, 1) + "\n");

// Give every item { client, need, town, address, live, phrases } its id (item.id). A kept id is found by the live page's address, then by
// need and town, then by a phrase it was ever for, then by the address; the passes run over all items, so a sure match goes first.
export function assignIds(store, items, claimed = new Set()) {
  const passes = [
    (e, x) => !!x.live && e.address === x.address,
    (e, x) => e.need === x.need && e.town === x.town,
    (e, x) => x.phrases.some((p) => e.phrases.includes(p)),
    (e, x) => !!x.address && e.address === x.address,
  ];
  for (const fits of passes) {
    for (const x of items) {
      if (x.id) continue;
      const known = store.ids.filter((e) => !claimed.has(e.id));
      const e = known.find((k) => fits(k, x)); // the store is one client's: a new domain or name does not lose the ids
      if (e) { x.id = e.id; claimed.add(e.id); }
    }
  }
  for (const x of items) {
    let e = x.id ? store.ids.find((k) => k.id === x.id) : null;
    if (!e) {
      let id = "p-" + hex([x.client, x.need, x.town], 10);
      for (let n = 2; store.ids.some((k) => k.id === id); n++) id = "p-" + hex([x.client, x.need, x.town, n], 10);
      e = { id, client: x.client, need: x.need, town: x.town, address: null, phrases: [] };
      store.ids.push(e); claimed.add(id); x.id = id;
    }
    e.address = x.address ?? e.address;
    e.phrases = [...new Set([...e.phrases, ...x.phrases])];
  }
  return items;
}

// ---- the answers ----
export function readAnswers(pewp) {
  const f = path.join(pewp, ...ANSWERS_FILE.split("/"));
  if (!fs.existsSync(f)) return { present: false, sha: null, answers: [], broken: null };
  const bytes = fs.readFileSync(f), sha = sha256(bytes), bad = (why) => ({ present: true, sha, answers: [], broken: ANSWERS_FILE + " is refused whole: " + why });
  let doc; try { doc = JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")); } catch (e) { return bad("it is not complete JSON (" + e.message.replace(/\s+/g, " ") + ")"); }
  if (!doc || doc.version !== 1 || !Array.isArray(doc.answers) || doc.answers.some((a) => !a || typeof a !== "object")) return bad("it is not { version: 1, planId, answers: [...] }");
  return { present: true, sha, answers: doc.answers, broken: null };
}
const spentKey = (a) => JSON.stringify([a.id, a.rev, a.answer, a.at]);

// Each answer against the plan the person read (pages.json). An answer already used is passed over. refused: named with the reason;
// todo: what makes the plan once more ({ what: no | note | want | unsay }); yes: rows with a Yes on their rev; stale: a Yes on an old rev.
export function judgeAnswers(answers, pages, store) {
  const used = new Set(store.spent.map(spentKey)), refused = [], todo = [], stale = [], yes = new Set();
  for (const a of answers) {
    if (used.has(spentKey(a))) continue;
    const refuse = (why) => refused.push(String(a.id ?? "(an answer without an id)") + ": " + why);
    const row = (pages?.rows || []).find((r) => r.id === a.id), line = (pages?.leftOut || []).find((l) => l.id === a.id), target = row || line;
    const gone = target ? null : store.ids.find((e) => e.id === a.id); // a page of an earlier plan that new research left out
    if (!target && !(gone && a.answer !== "note")) { refuse("no page or line of this plan has this id"); continue; }
    if (!String(a.by ?? "").trim() || !String(a.at ?? "").trim()) { refuse("the name and time of the person who answered are missing"); continue; }
    if (!["yes", "no", "note"].includes(a.answer)) { refuse("the answer is not yes, no or note"); continue; }
    if (a.answer !== "yes" && !String(a.reason ?? "").trim()) { refuse("a " + a.answer + " needs a reason"); continue; }
    if (gone) { // a Yes has nothing left to hold; a No is kept for the day the page would come back
      if (a.answer === "no" && !noOf(store, a.id)) todo.push({ what: "no", a, line: { search: { phrase: gone.phrases[0] ?? null, town: gone.town } } });
      continue;
    }
    if (a.rev !== target.rev) {
      if (a.answer === "yes") stale.push(a.id); else refuse("rev " + a.rev + " is not the current one (" + target.rev + ")");
      continue;
    }
    if (row) {
      if (a.answer === "yes") yes.add(a.id);
      else if (a.answer === "no" && row.page.address === "/") refuse("the home page cannot leave the plan");
      else todo.push({ what: a.answer, a, row });
      continue;
    }
    if (line.kind === MAYBE && a.answer !== "note") todo.push({ what: a.answer === "yes" ? "want" : "no", a, line });
    else if (line.kind === SAID_NO && a.answer === "yes") todo.push({ what: "unsay", a, line });
    else refuse("a line left out as '" + line.kind + "' takes no answer of this kind");
  }
  return { refused, todo, stale, yes };
}

// the No that keeps a page out: its own, or that of the page it was joined into when the person said it (the same page in other words)
export const noOf = (store, id) => store.no[id] || Object.values(store.no).find((n) => n.joined?.includes(id)) || null;

// what the answers change in the store. joinedTo(id): the ids joined into a page of the plan the person read. links: the links of the plan the person read, to name the pages that pointed to a page that leaves.
export function useAnswers(store, todo, links = [], joinedTo = () => []) {
  for (const { what, a, row, line } of todo) {
    const id = a.id, reason = String(a.reason ?? "").trim(), said = { by: a.by, at: a.at };
    if (what === "no") {
      const address = row ? row.page.address : null;
      store.no[id] = { reason, ...said, phrase: (row || line).search.phrase, town: (row || line).search.town, address, joined: joinedTo(id), linkedFrom: address ? [...new Set(links.filter((l) => l.to === address).map((l) => l.from))] : [] };
      delete store.wanted[id];
    } else if (what === "note") (store.notes[id] ||= []).push({ text: reason, ...said });
    else if (what === "want") store.wanted[id] = said;
    else delete store.no[id];
    store.spent.push({ id, rev: a.rev, answer: a.answer, at: a.at });
  }
}

// ---- pages.json ----
const NOT_CHECKED = () => ({ value: null, reason: "not checked yet", source: null, date: null }); // the three judgments: PHRASE-WORTH fills them
const day = (s) => { const m = String(s ?? "").match(/^\d{4}-\d{2}-\d{2}/); return m ? m[0] : null; };
export function evidenceOf(sources, today) {
  const newest = new Map();
  for (const s of sources) { const d = day(s.date); if (d && !(newest.get(s.what) >= d)) newest.set(s.what, d); }
  return [...newest].sort((a, b) => a[0].localeCompare(b[0])).map(([what, date]) => ({ what, date, old: (Date.parse(today) - Date.parse(date)) / 86400000 > OLD_DAYS }));
}
// the same row but for its state; while an answer is being used, evidence that only grew old does not count either
const bare = (r, using) => JSON.stringify({ ...r, state: 0, ...(using ? { green: 0, greenWhy: 0, evidence: r.evidence.map((x) => ({ ...x, old: 0 })) } : {}) });
const same = (was, now, using) => bare(was, using) === bare(now, using);
// one row per page: { id, address, title, forWhat, phrase, town, others, evidence }, against the plan the person read (prev)
export function rowOf(page, store, prev, using = false) {
  const notes = store.notes[page.id] || [], last = notes.at(-1);
  const judged = { sells: NOT_CHECKED(), near: NOT_CHECKED(), win: NOT_CHECKED(), ...(page.judged || {}) }; // judged: what the worth check says (lib-plan-worth.mjs)
  const row = {
    id: page.id, rev: "", state: "new", page: { address: page.address, title: page.title, forWhat: page.forWhat },
    search: { phrase: empty(page.phrase), town: empty(page.town), others: page.others || [] }, ...judged, ...greenOf({ ...judged, evidence: page.evidence }),
    evidence: page.evidence || [], note: last ? { text: last.text, by: last.by, at: last.at, done: true } : null,
  };
  row.rev = revOfRow(row, notes.length);
  const was = (prev?.rows || []).find((r) => r.id === row.id);
  if (!was) return row;
  row.state = was.rev === row.rev ? "kept" : "changed";
  return same(was, row, using) ? was : row; // unchanged = byte for byte the same, so the person's Yes stays
}
const plain = {
  "no-data": "Nothing we gathered shows that people search for this", unmeasured: "No source could measure this search, and nothing else shows that people search for it",
  dropped: "Nothing we gathered shows that people search for this", rival: "It is another business's name", joined: "The same search in other words",
};
export const kindOfLeft = (kind) => (["not offered", "partner business", "not a client"].includes(kind) ? kind : kind === "rival" || kind === "audience" ? "not a client" : "no data");
export function lineOf({ id, phrase, town, kind, reason, joinedInto = null }) {
  const line = { id, rev: "", search: { phrase: empty(phrase), town: empty(town) }, kind, reason, needsAnswer: kind === MAYBE, joinedInto };
  line.rev = revOfLine(line);
  return line;
}
export const plainReason = (kind, reason) => plain[kind] || reason.charAt(0).toUpperCase() + reason.slice(1);
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const spoken = (at) => { const d = day(at); return d ? +d.slice(8) + " " + MONTHS[+d.slice(5, 7) - 1] : String(at); };
export const noReason = (no) => "You said on " + spoken(no.at) + ": " + no.reason;

// planId and madeAt stay while the rows and lines stay, so the same plan is the same bytes
export function pagesDoc(rows, leftOut, prev, madeAt = null) {
  const planId = "plan-" + hex({ rows, leftOut }, 12);
  return { version: 1, planId, madeAt: prev?.planId === planId ? prev.madeAt : madeAt || new Date().toISOString().replace(/\.\d+Z$/, "Z"), rows, leftOut };
}
export function pagesText(doc) {
  const text = JSON.stringify(doc, null, 1) + "\n";
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error("plan/pages.json would be " + Buffer.byteLength(text) + " bytes, above 1 MB: the plan is too large for the screen and is not cut");
  return text;
}
export const readPages = (dir) => read(path.join(dir, PAGES_FILE));

// green (agreed with PLATFORM 11:59 PM): the screen only reads it. It speaks of the judgments, never of an answer, and is not in rev.
export function greenOf({ sells, near, win, evidence }) {
  const unchecked = (j) => j.value === null && (!j.reason || j.reason === "not checked yet");
  const why = unchecked(sells) ? "Not checked yet: whether the client sells this"
    : sells.value !== "yes" ? "Not sure that the client sells this"
    : unchecked(near) ? "Not checked yet: how near the person is to hiring"
    : !["now", "choosing"].includes(near.value) ? "The person is only learning, not choosing yet"
    : unchecked(win) ? "Not checked yet: whether the client can win it"
    : win.value === null || win.value === "unknown" ? "Not known whether the client can win it"
    : !["open", "narrow"].includes(win.value) ? "Hard to win: strong sites hold the first page"
    : !(evidence || []).some((e) => e.old === false) ? "The proof is old" : null;
  return { green: why === null, greenWhy: why };
}

// ---- what plan-site.mjs does with all of it ----
// Before the plan: the answers are read against the plan the person judged and used. blocked: nothing may be written.
export function openPlan(pewp) {
  const planDir = path.join(pewp, "plan"), answers = readAnswers(pewp);
  let store; try { store = readStore(pewp); } catch (e) { return { blocked: e.message, refused: [] }; }
  if (answers.broken) return { blocked: answers.broken, refused: [] };
  const prev = readPages(planDir), judged = judgeAnswers(answers.answers, prev, store);
  if (judged.refused.length) return { blocked: judged.refused.length + " answer(s) refused, the first: " + judged.refused[0], refused: judged.refused };
  useAnswers(store, judged.todo, read(path.join(planDir, "sitemap.json"))?.links || [], (id) => (prev?.leftOut || []).filter((l) => l.joinedInto === id).map((l) => l.id));
  return { blocked: null, store, prev, stale: judged.stale, using: judged.todo.length > 0, claimed: new Set() };
}
// the groups a Yes on a maybe asks for: they are planned like a signed row
export function wantedGroups(plan, groups) {
  const phrases = new Set(plan.store.ids.filter((e) => plan.store.wanted[e.id]).flatMap((e) => e.phrases));
  return groups.filter((g) => phrases.has(norm(g.primaryQuery))).map((g) => g.id);
}
export const saidNo = (plan, id) => !!noOf(plan.store, id);
export const noText = (plan, id) => noReason(noOf(plan.store, id));
// the addresses a No took out of the plan, each with its reason: an AI question that was to improve such a page is left out with it.
// left: [{ paths, reason }] of the groups that left in this plan (an address can differ from the one the person read)
export const refusedAt = (plan, left) => new Map([...Object.values(plan.store.no).filter((n) => n.address).map((n) => [n.address, noReason(n)]), ...left.flatMap((x) => x.paths.map((p) => [p, x.reason]))]);
// Two pages can want one address, and the second gets a number. It keeps the number when the first one leaves: its row does not change.
export function heldAddress(plan, id, want) {
  const was = (plan.prev?.rows || []).find((r) => r.id === id)?.page.address, base = want.replace(/\/$/, "");
  return was && was.startsWith(base + "-") && /^\d+\/$/.test(was.slice(base.length + 1)) ? was : null;
}
// The chosen groups get their ids (pages first), then those the person said No to leave chosen.pages, with every group joined into them.
// itemOf(group) -> { group, need, town, address, live, phrases }
export function sortOut(plan, chosen, groups, itemOf) {
  const byId = new Map(groups.map((g) => [g.id, g]));
  const items = (list) => assignIds(plan.store, list.map((x) => ({ ...itemOf(byId.get(x.id) || x), id: null })), plan.claimed);
  const pages = items(chosen.pages), joined = items(chosen.merged), left = items(chosen.leftOut);
  const rowId = new Map([...pages, ...joined, ...left].map((x) => [x.group, x.id]));
  const out = new Map(); // group id -> the reason of the No
  for (const x of [...pages, ...joined, ...left]) if (saidNo(plan, x.id)) out.set(x.group, noText(plan, x.id));
  for (const m of chosen.merged) if (out.has(m.into)) out.set(m.id, out.get(m.into));
  const asLeft = (g) => ({ id: g, phrase: byId.get(g)?.primaryQuery, kind: "you-said-no", reason: out.get(g) });
  chosen.pages = chosen.pages.filter((g) => !out.has(g.id));
  chosen.merged = chosen.merged.filter((m) => !out.has(m.id));
  chosen.leftOut = [...chosen.leftOut.filter((x) => !out.has(x.id)), ...[...out.keys()].map(asLeft)];
  return rowId;
}
// a page with no search group (home, the areas hub, a prompt page)
export const supportId = (plan, need, address, phrase = null) => assignIds(plan.store, [{ need, town: null, address, live: false, phrases: phrase ? [norm(phrase)] : [] }], plan.claimed)[0].id;

// rows: one per page of the plan; lines: what was left out and joined, plus every No
export function buildPages(plan, { pages, leftOut, merged, rowId, townOf, today, madeAt = null }) {
  const rows = pages.map((p) => rowOf({ ...p, evidence: evidenceOf(p.sources || [], today) }, plan.store, plan.prev, plan.using));
  const seen = new Set([...rows.map((r) => r.id), ...Object.keys(plan.store.no)]), lines = [];
  const add = (x, kind, reason, joinedInto) => {
    const id = rowId.get(x.id);
    if (!id || seen.has(id) || x.kind === "you-said-no") return;
    seen.add(id); lines.push(lineOf({ id, phrase: x.phrase, town: townOf(x.id), kind, reason, joinedInto }));
  };
  for (const x of leftOut) add(x, kindOfLeft(x.kind), plainReason(x.kind, x.reason), null);
  for (const m of merged) add(m, "joined", plain.joined, rowId.get(m.into) || null);
  for (const [id, no] of Object.entries(plan.store.no)) lines.push(lineOf({ id, phrase: no.phrase, town: no.town, kind: SAID_NO, reason: noReason(no) }));
  return pagesDoc(rows, lines, plan.prev, madeAt);
}
export function noteText(plan, id) {
  const notes = plan.store.notes[id] || [];
  return notes.length ? ["", "## The client's note on this page", "", ...notes.map((n) => "- " + n.text + " (" + n.by + ", " + spoken(n.at) + ")"), ""].join("\n") : "";
}
// plan/summary.md names what the answers changed besides the rows: the pages that left, the links to them and the menu
export function summaryLines(plan) {
  const gone = Object.values(plan.store.no).filter((n) => n.address).map((n) => "- " + n.address + ": " + noReason(n) + ". It is gone from the menu" + (n.linkedFrom.length ? " and from the links of " + n.linkedFrom.join(", ") : ""));
  return gone.length ? ["Left the plan after your answers:", ...gone, ""] : [];
}

// ---- the wall before the signature (approve.mjs) ----
// No answers file and none ever used: the client signs as before (PLATFORM's screen is not in use for him).
// problems stop every signature: an answer refused or not used yet, a file that cannot be read. open is what a person has not judged yet: it stops
// a person's signature; a draft signature (approve.mjs --draft) passes it and is recorded as DRAFT_WORDS.
export const DRAFT_WORDS = "draft: by rule";
export function signingProblems(pewp, planDir) {
  let store, answers;
  try { store = readStore(pewp); answers = readAnswers(pewp); } catch (e) { return { sha: null, problems: [e.message], open: [] }; }
  if (!answers.present) return { sha: null, problems: store.spent.length ? [ANSWERS_FILE + " is missing, and answers from it were used in this plan"] : [], open: [] };
  if (answers.broken) return { sha: answers.sha, problems: [answers.broken], open: [] };
  const pages = readPages(planDir);
  if (!pages) return { sha: answers.sha, problems: ["plan/" + PAGES_FILE + " is missing or cannot be read (run plan-site.mjs)"], open: [] };
  const judged = judgeAnswers(answers.answers, pages, store), problems = [...judged.refused], open = [], waiting = new Set(judged.todo.map((t) => t.a.id));
  for (const t of judged.todo) problems.push(t.a.id + ": the answer '" + t.a.answer + "' is not used yet (run page-plan again)");
  for (const r of pages.rows) {
    if (!judged.yes.has(r.id) && !waiting.has(r.id)) open.push(r.id + " " + r.page.address + ": no answer that fits the row as it is now");
    if (r.note && !r.note.done) problems.push(r.id + " " + r.page.address + ": its note is not done");
  }
  for (const l of pages.leftOut) if (l.needsAnswer && !waiting.has(l.id)) open.push(l.id + " " + l.search.phrase + ": no answer that fits the maybe");
  return { sha: answers.sha, problems, open };
}
