// Usage: node audit-writer.mjs <url or profile:slug> [--cwd DIR] [--model sonnet] [--effort high] [--timeout-min 15]
// The audit writer (playbook audit-writer-playbook.md): ONE headless Claude (claude -p through lib-model.mjs ask, the Claude login of the beta, never an API key) reads the files the run
// gathered and writes the client copy's words as JSON in the shape of audit-writer-brief.md: the analysis (analysis-shape.mjs) plus a list of charts. lib-writer-check.mjs checks the answer:
// every claim holds a pointer and every pointer resolves to a gathered file (T1 to T5), 5 to 8 pages, no gap word, a chart only for a gathered kind with its section, every chart value a pointer.
//   {pewp}/writer.json          the answer with every pointer replaced by its value ({} after a failed run: an older answer is overwritten, never left)
//   {pewp}/writer.sheet.json    where each value came from (one row per pointer, the rows of the numbers sheet and of the chart rows)
//   {pewp}/writer.answer.json   the answer with its pointers (analysis-copy.mjs fills each from its row of the sheet; it prints from these three files when writer.json holds an answer)
//   {pewp}/writer/run.json      model, effort, times, attempts, outcome, pages, the charts, one row per ask, the refusal lines (never the prompt's or the answer's text)
//   {pewp}/internal/withdrawn/  the older printed copies of the run (client-copy/*.html, .pdf, .tsv): moved there at every clear, so a held report leaves none to send
//   {pewp}/writer/refused.txt   only after two refusals
// The prompt is audit-writer-brief.md with {{PLAYBOOK}} (audit-writer-playbook.md), {{PEWP}}, {{FILES}} (the .json files of the GATHERED steps), {{TOPICS}}, {{CHARTS}}, {{FIXES}}, {{MINMAX}} and {{PAGES}} filled.
// Fewer gathered topics than the floor: exit 4 SKIPPED, no model call. A refused answer gets ONE more ask with its refusal lines, never a third: a second refusal is exit 3 BLOCKED.
// Then the second reader (lib-second-reader.mjs): one short question holds every free sentence. A standing (yes or not sure) or a sentence that is not English goes back to the writer once
// (one ask of its own, beside the one above). The second time, nothing flagged is printed (takeOut below): an optional sentence leaves, a required one is asked for alone and else gets the program's
// own line. Held for a person (exit 3, writer.json {}) only with no usable answer from the reader, or when too little is left to say.
// The model may only read (Read, Grep, Glob); its folder is {pewp}. Every outside thing (the model, the brief, the playbook, the clock, the output) comes in through one io object, so
// test-audit-writer.mjs asks no Claude. Exit 0 "WRITER OK: ...". Exit 2 usage. Exit 3 "BLOCKED: <what> | unblocks: <what>". Exit 4 SKIPPED.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { ask as askModel, modelRow } from "./lib-model.mjs";
import { readModels } from "./lib-pipeline.mjs";
import { locate } from "./state.mjs";
import { TOPICS, minSectionsFor, WRITER_MAX_SECTIONS, PLAIN_TOPIC, SITE_REPORT, siteGathered, writerTopicsOf, fixesProblem } from "./analysis-shape.mjs";
import { checkWriter, reportTopics, MIN_REPORT_PAGES, MAX_REPORT_PAGES, FIXED_PAGES } from "./lib-writer-check.mjs";
import { CHART_KINDS } from "./client-copy-charts.mjs";
import { buildPlaces, writePlaces, placeLines, mapPoints } from "./lib-read-area.mjs";
import { freeSentences, readerPrompt, readReply, flagged, noteInternal, noteLeft, readStamp } from "./lib-second-reader.mjs";
import { withdrawCopies } from "./client-copy-final.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.resolve(here, "..");
export const WRITER_ASK = { tools: ["Read", "Grep", "Glob"], restricted: true, supervise: true };
export const READER_ASK = { effort: "low", tools: [], supervise: true };   // the second reader reads only the sentences in its question
const READER_RETURNS = 1;
const MAX_ASKS = 2, MAX_REFUSAL_LINES = 40, MAX_ANSWER_CHARS = 20000;
const USAGE = "usage: node audit-writer.mjs <url or profile:slug> [--cwd DIR] [--model sonnet] [--effort high] [--timeout-min 15]";
const CHART_WORDS = { map: "where the business stands on Google Maps at each point around a town: title, and items with one item { \"value\": \"{place:<id>}\" }, a mark the list says may stand in a map chart; the program draws every point of that search and town", rivals: "the business against the approved rivals on one measure (text on the site, reviews, sites that link): you: true marks the business", demand: "each product and how often buyers search for it", ai: "for each engine, the answers that name the business (value) and those that name rivals instead (other)" };
const norm = (p) => String(p).replace(/\\/g, "/");
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

const stationsGathered = (profile) => (Array.isArray(profile?.stations) ? profile.stations : []).filter((st) => (Array.isArray(st?.steps) ? st.steps : []).some((sp) => sp.bucket === "gathered")).map((st) => ({ id: String(st.id), what: String(st.what || "") }));
function filesOf(profile) {
  const seen = new Set(), out = [];
  for (const st of Array.isArray(profile?.stations) ? profile.stations : []) for (const sp of Array.isArray(st?.steps) ? st.steps : []) {
    if (sp.bucket === "gathered") for (const f of Array.isArray(sp.jsonFiles) ? sp.jsonFiles : []) if (typeof f === "string" && /\.json$/i.test(f) && !seen.has(f)) { seen.add(f); out.push("- " + f + " (step " + sp.id + ")"); }
  }
  return out;
}
/** The answer text as an object: { object } or { lines }. */
function look(answer) {
  let t = String(answer).trim();
  const fence = /^```json[ \t]*\r?\n([\s\S]*?)\r?\n?```$/i.exec(t);
  if (fence) t = fence[1].trim();
  let o; try { o = JSON.parse(t); } catch { return { lines: ["the answer is not JSON (it must be the JSON object and nothing else)"] }; }
  return isObj(o) ? { object: o } : { lines: ["the answer is not a JSON object"] };
}
const fill = (brief, playbook, pewp, files, topics, fixes, charts, places) => brief.split("{{PLACES}}").join(places).split("{{PLAYBOOK}}").join(playbook).split("{{PEWP}}").join(norm(pewp)).split("{{FILES}}").join(files.length ? files.join("\n") : "(none: no gathered step left a .json file)")
  .split("{{TOPICS}}").join(topics.map((s) => "- " + s.id + ": " + s.what).join("\n")).split("{{CHARTS}}").join(charts.length ? charts.map((k) => "- " + k + ": " + CHART_WORDS[k]).join("\n") : "(none: no kind with a chart was gathered)")
  .split("{{FIXES}}").join(fixes.map((f) => "- " + f.id + ": " + f.fix + " (may rest on: " + (f.evidence || []).map((t) => PLAIN_TOPIC[t]).join(", ") + ")").join("\n"))
  .split("{{MINMAX}}").join(topics.length === 1 ? "1" : "2 to " + WRITER_MAX_SECTIONS).split("{{PAGES}}").join(MIN_REPORT_PAGES + " to " + MAX_REPORT_PAGES);

// After the writer's last return (HEAD 2026-12-23): nothing flagged is printed, and no report waits for a person over a sentence. An optional one is taken out; a required one
// (verdict, title, lede) is asked for once more, that sentence alone; still flagged, the program's own plain line stands there, made of what already holds a figure.
const REQUIRED = /^\$\.(?:verdict|sections\[\d+\]\.(?:title|lede))$/, FIGURE = /\{\{[^{}]+#[^{}]+\}\}|\{place:[^{}]+\}/;
const copyOf = (o) => JSON.parse(JSON.stringify(o));
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const filesIn = (s) => [...String(s).matchAll(/\{\{([^{}#]+)#/g)].map((m) => m[1]);
const setAt = (o, at, v) => { const keys = at.slice(2).split(/[.[\]]+/).filter(Boolean), last = keys.pop(); keys.reduce((x, k) => x[k], o)[last] = v; };
const oncePrompt = (at, sentence, why, places) => ["ONE SENTENCE AGAIN", "You wrote a client report from the gathered files of this folder. A second reader refused one sentence of it.", "Place in the report: " + at, "The sentence: " + sentence, "Why: " + why,
  "Write that one sentence again, in English. Every figure and name stays a {{file#path}} pointer. It says how the business stands only with one of these marks:", places, "Answer with the sentence alone: no quotes, no JSON, no other word."].join("\n") + "\n";

/** The answer with no flagged sentence: { answer, mine } (mine: where the program's own line stands), or null when a place must be filled and nothing holds a figure for it. */
function takeOut(answer, bad, places) {
  const a = copyOf(answer), gone = bad.map((b) => b.at), mine = [];
  const hit = (at) => gone.some((g) => g === at || g.startsWith(at + ".") || g.startsWith(at + "["));
  const keep = (l, at) => (Array.isArray(l) ? l.filter((_, i) => !hit(at + "[" + i + "]")) : l);
  const sections = (answer.sections || []).map((s, i) => ({ s, at: "$.sections[" + i + "]" }));
  // the lines that passed, sentences first (the gate and the reader took them as they stand), then a number card read as one line
  const passed = [...sections.flatMap(({ s, at }) => s.points.map((v, j) => [at + ".points[" + j + "]", v])), ...(answer.back || []).map((v, i) => ["$.back[" + i + "]", v]), ...(answer.numbers || []).map((n, i) => ["$.numbers[" + i + "]", upper(n.label + ": " + n.value)])]
    .filter(([at, v]) => !hit(at) && FIGURE.test(v)).map(([, v]) => v);
  const mark = places.rows.find((r) => !r.stale && r.place === null) || places.rows.find((r) => !r.stale), place = mark ? "What we saw: {place:" + mark.id + "}" : null;
  const stand = (min, max, files = null) => passed.find((v) => v.length >= min && v.length <= max && (!files || filesIn(v).some((f) => files.includes(f)))) || null;
  const own = (at, v) => { mine.push(at); return v; };

  a.have = keep(a.have, "$.have");
  a.charts = keep(a.charts, "$.charts");
  a.numbers = keep(a.numbers, "$.numbers");
  if (!a.numbers.length) return null;
  a.back = keep(a.back, "$.back");
  if (!a.back.length) { const v = stand(1, 200); if (!v) return null; a.back = [own("$.back[0]", v)]; }
  a.plan = keep(a.plan, "$.plan");
  if (!a.plan.length) { const why = stand(1, 200, filesIn(answer.plan[0].why)); if (!why) return null; a.plan = [{ fix: answer.plan[0].fix, why: own("$.plan[0].why", why) }]; }
  for (const [i, { s, at }] of sections.entries()) {
    const t = a.sections[i], about = filesIn([s.lede, ...s.points].join(" ")), local = ["search", "local"].includes(s.topic);
    t.points = keep(t.points, at + ".points");
    if (t.table) { t.table.rows = keep(t.table.rows, at + ".table.rows"); if (!t.table.rows.length) delete t.table; }
    if (!t.points.length) { const v = stand(1, 200, about) || (local && place); if (!v) return null; t.points = [own(at + ".points[0]", v)]; }
    if (hit(at + ".title")) t.title = own(at + ".title", upper(PLAIN_TOPIC[s.topic]));
    if (hit(at + ".lede")) {
      // a point of its own moves up, so that it is not printed twice; else another line that passed about the same files
      const j = t.points.length > 1 ? t.points.findIndex((v) => FIGURE.test(v) && v.length >= 20 && v.length <= 200) : -1;
      const v = j >= 0 ? t.points.splice(j, 1)[0] : stand(20, 200, about) || (local && place);
      if (!v) return null;
      t.lede = own(at + ".lede", v);
    }
  }
  if (hit("$.verdict")) { const v = stand(20, 140) || place; if (!v) return null; a.verdict = own("$.verdict", v); }
  return { answer: a, mine };
}

// The gate's own lines name their places ("$.sections[3].lede: ..."). Every one a sentence, a row or a card: they are taken out and the rest is checked again, at most four times.
// A line about the whole ("a gathered topic has no section") names nothing to take out: null, and the answer stays refused.
const REFUSED_AT = /^(?:shape: )?(\$\.(?:verdict|(?:back|plan|have|numbers|charts)\[\d+\][^:\s]*|sections\[\d+\]\.[^:\s]+)): /;
export function cutRefused(answer, lines, places, check) {
  let cur = answer, left = lines;
  for (let round = 0; round < 4; round++) {
    const bad = left.map((x) => x.match(REFUSED_AT)?.[1]);
    if (bad.some((at) => !at)) return null;
    let cut; try { cut = takeOut(cur, bad.map((at) => ({ at })), places); } catch { return null; }   // an answer with no usable shape
    if (!cut) return null;
    const checked = check(cut.answer);
    if (!checked.lines.length) return { answer: cut.answer, checked };
    cur = cut.answer; left = checked.lines;
  }
  return null;
}

export async function write(io, argv) {
  const out = (l) => io.log(l);
  const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const key = argv[0];
  const usage = (why) => { out((why ? why + "\n" : "") + USAGE); return 2; };
  if (!key || key.startsWith("--")) return usage("no run was named");
  const cwd = path.resolve(opt("--cwd", process.cwd()));
  const models = readModels(skillDir), row = modelRow(models, "audit-writer") || modelRow(models, "analysis-judge");
  const model = opt("--model", row?.model), effort = opt("--effort", row?.effort), minutes = Number(opt("--timeout-min", 15));
  if ((model !== undefined && (!model || String(model).startsWith("--"))) || (effort !== undefined && (!effort || String(effort).startsWith("--"))) || !(minutes > 0)) return usage("an option has no usable value");
  let loc; try { loc = locate(key, { cwd }); } catch (e) { return usage(e.message); }
  // a file is never deleted here: an older answer is overwritten with an empty object (and a missing one is written as one), so a failed or skipped run leaves no readable answer (writer/run.json says what happened)
  const pewp = loc.pewp, outputs = ["writer.json", "writer.sheet.json", "writer.answer.json"].map((f) => path.join(pewp, f)), clear = () => { for (const f of outputs) fs.writeFileSync(f, "{}\n"); for (const f of withdrawCopies(pewp)) out("NOT WITHDRAWN: an older report is open or locked, close it and delete it by hand: " + norm(path.join(pewp, "client-copy", f))); };   // also where none was before: the copy builder reads {} as a writer that ran and wrote nothing, and holds the copy
  // every stop clears an older answer too (a stop before the ask left the last run's answer for the copy to print), when the run's folder is there
  const blocked = (what, unblocks) => { if (fs.existsSync(pewp)) clear(); out("BLOCKED: " + what + " | unblocks: " + unblocks); return 3; };
  if (!model || !effort) return blocked("schemas/models.json has no model and effort for audit-writer or analysis-judge", "add the keys audit-writer and audit-writer.effort to schemas/models.json");
  const fixes = io.fixes(), fixProblem = fixesProblem(fixes);
  if (fixProblem) return blocked("client-copy/fixes.json: " + fixProblem, "give that fix an evidence list of known topics in client-copy/fixes.json");
  let profile = null; try { profile = JSON.parse(fs.readFileSync(path.join(pewp, "profile.json"), "utf8").replace(/^\uFEFF/, "")); } catch { /* none */ }
  if (!isObj(profile)) return blocked("there is no profile (" + norm(path.join(pewp, "profile.json")) + ")", "run client-profile first");

  const startedAt = new Date(io.now()).toISOString();
  const held = reportTopics(pewp, profile), gatheredStations = held.topics;
  const topicStations = [...stationsGathered(profile), { id: "reviews", what: "the ratings and review counts of the business and of its rivals" }].filter((s) => gatheredStations.includes(s.id));
  const places = buildPlaces({ pewp, today: profile.generatedAt });
  const chartKinds = Object.keys(CHART_KINDS).filter((k) => gatheredStations.includes(CHART_KINDS[k]) && (k !== "map" || places.rows.some((r) => mapPoints(places, r.id))));   // a map chart only when the list holds its points
  const asks = [], refusals = [], reader = { asks: [], returns: 0, unsure: [] };
  let outcome = "failed", pages = null, kinds = [], values = null;
  const finish = () => { fs.mkdirSync(path.join(pewp, "writer"), { recursive: true }); fs.writeFileSync(path.join(pewp, "writer", "run.json"), JSON.stringify({ model, effort, startedAt, endedAt: new Date(io.now()).toISOString(), attempts: asks.length, outcome, pages, charts: kinds, values, asks, refusals: refusals.map((l) => l.slice(0, MAX_REFUSAL_LINES)), reader }, null, 1) + "\n"); };
  if ((Array.isArray(profile.stations) ? profile.stations : []).some((st) => (Array.isArray(st?.steps) ? st.steps : []).some((sp) => sp.bucket === "gathered" && !Array.isArray(sp.jsonFiles)))) return blocked("the profile is older than the writer (it names no jsonFiles)", "run client-profile again");
  if (topicStations.length < minSectionsFor(gatheredStations)) { outcome = "skipped"; clear(); finish(); out("SKIPPED: too little was gathered for a client report (" + topicStations.length + " of the " + TOPICS.length + " kinds of source); the run stays an internal draft"); return 4; }
  clear();
  noteLeft(pewp, held.left.map((x) => PLAIN_TOPIC[x.topic] + ": " + x.why));
  const fixIds = fixes.map((f) => f.id), fixEvidence = Object.fromEntries(fixes.map((f) => [f.id, f.evidence])), fileTopics = writerTopicsOf(profile);
  writePlaces(pewp, places);   // research/places.json for the run, and the internal sheet of what was left out
  const siteFacts = siteGathered(profile) && fs.existsSync(path.join(pewp, SITE_REPORT)) ? ["- " + SITE_REPORT + " (the facts of the site, questions[0].facts and nothing else of this file: aiCrawlersBlocked, pagesWithoutCanonical, pagesWithoutDescription and the like)"] : [];
  const prompt = fill(io.brief(), io.playbook(), pewp, [...filesOf(profile), ...siteFacts], topicStations, fixes, chartKinds, placeLines(places));
  const opts = { model, effort, ...WRITER_ASK, cwd: pewp, addDirs: [pewp], timeoutMs: Math.round(minutes * 60_000) };
  const failed = (reason) => { outcome = "failed"; finish(); return blocked("the model did not answer (" + reason + ")", 'run it again; if it repeats, run "claude --version" in a terminal'); };
  const failedWith = (what, unblocks) => { outcome = "failed"; finish(); return blocked(what, unblocks); };
  let lastAnswer = "", result = null, answerObj = null;
  const refusedTxt = () => fs.writeFileSync(path.join(pewp, "writer", "refused.txt"), refusals.map((l, i) => "ask " + (i + 1) + ":\n" + l.join("\n")).join("\n\n") + "\n");
  let gateRefused = 0;   // the answers the number gate refused: two of them end the run; the second reader's one return is counted apart
  for (let n = 1; gateRefused < MAX_ASKS; n++) {
    const text = n === 1 ? prompt : prompt + "\n\nYour last answer:\n" + lastAnswer.slice(0, MAX_ANSWER_CHARS) + "\n\nYour answer was refused:\n" + refusals[refusals.length - 1].slice(0, MAX_REFUSAL_LINES).join("\n") + "\nKeep every other part as it was.\nGive the whole answer again and change only what these lines refuse.\n";
    const r = await io.ask({ ...opts, prompt: text });
    const cli = isObj(r.cli) ? r.cli : null;
    asks.push({ seconds: r.seconds, exitCode: typeof r.exitCode === "number" ? r.exitCode : null, promptChars: text.length, answerChars: 0, usage: cli?.usage ?? null, costUsd: r.costUsd });
    if (r.kind === "login") return failedWith("claude not signed in: " + String(r.said).slice(0, 160), "sign in once with claude in a terminal (run /login)");
    if (r.kind === "rate-limit") return failedWith("rate limited: " + String(r.said).slice(0, 160), "run the writer again later");
    if (r.kind === "refusal" || r.kind === "cut-off") return failedWith("the answer was not usable: " + (r.kind === "refusal" ? "it was refused" : "it was cut off"), "run the writer again");
    if (r.kind === "spawn" || r.kind === "not-found") return failed("it could not be run: " + String(r.said).slice(0, 160));
    if (r.kind === "timeout") return failed("it ran past " + minutes + " minutes");
    if (r.exitCode !== 0) return failed("it ended with code " + r.exitCode);
    if (!cli) return failed("it printed what is not the CLI's JSON");
    if (cli.is_error === true) return failed("the CLI reported an error");
    if (typeof cli.result !== "string") return failed("the CLI's JSON has no result text");
    lastAnswer = cli.result; asks[asks.length - 1].answerChars = lastAnswer.length;
    const l = look(lastAnswer);
    if (l.lines) { refusals.push(l.lines); gateRefused++; continue; }
    let c = checkWriter({ pewp, profile, answer: l.object, fixIds, fixEvidence, fileTopics, gatheredStations });
    if (c.lines.length) {
      refusals.push(c.lines); gateRefused++;
      // the last ask: the places the gate refuses are taken out like the second reader's, and what is left meets the same gate again (the untouched run of 2026-12-23: one lede cost a whole report)
      const cut = gateRefused < MAX_ASKS ? null : cutRefused(l.object, c.lines, places, (answer) => checkWriter({ pewp, profile, answer, fixIds, fixEvidence, fileTopics, gatheredStations }));
      if (!cut) continue;
      l.object = cut.answer; c = cut.checked;
    }

    // the second reader: every free sentence, no file. No usable answer from it holds the report: never passed.
    const read = async (object, checked) => {
      const sentences = freeSentences(object, checked.rows);
      const q = readerPrompt(checked.rows.find((x) => x.at === "$.business")?.value ?? "", sentences);
      let rr; try { rr = await io.ask({ ...READER_ASK, model, cwd: os.tmpdir(), timeoutMs: opts.timeoutMs, prompt: q }); } catch (e) { rr = { kind: "it failed: " + String(e?.message).slice(0, 120), exitCode: null }; }
      reader.asks.push({ seconds: rr.seconds, exitCode: typeof rr.exitCode === "number" ? rr.exitCode : null, promptChars: q.length, usage: rr.cli?.usage ?? null, costUsd: rr.costUsd });
      const reply = (!rr.kind || rr.kind === "ok") && rr.exitCode === 0 && isObj(rr.cli) && rr.cli.is_error !== true && typeof rr.cli.result === "string" ? readReply(rr.cli.result, sentences.length) : null;
      if (!reply) { outcome = "held"; finish(); noteInternal(pewp, reader.unsure); return { stop: blocked("held: the second reader gave no usable answer (" + (rr.exitCode === 0 ? "not one verdict for each sentence" : String(rr.kind || "it failed")) + "), so no sentence of this report is passed", "press Resume on the Run page to have it read again") }; }
      const bad = flagged(sentences, reply);
      for (const b of bad) if (!reader.unsure.some((u) => u.text === b.text)) reader.unsure.push({ at: b.at, text: b.text, standing: b.standing, english: b.english });
      return { bad };
    };
    const first = await read(l.object, c);
    if ("stop" in first) return first.stop;
    const bad = first.bad;
    if (!bad.length) { result = c; answerObj = l.object; break; }
    const why = (b) => (b.english !== "yes" ? "the report is English and this sentence is not" : "a second reader says this sentence says or suggests how the business stands (" + b.standing + "): say a standing only with a {place:} mark, or leave it out");
    refusals.push(bad.map((b) => b.at + ": " + why(b) + ': "' + b.text + '"'));
    if (reader.returns >= READER_RETURNS || gateRefused >= MAX_ASKS) {   // no ask is left either way: what the reader flags is taken out now
      let cur = l.object, left = bad; const mine = new Set();
      for (const b of bad.filter((x) => REQUIRED.test(x.at))) {   // once more, that sentence alone
        const p = oncePrompt(b.at, b.at.slice(2).split(/[.[\]]+/).filter(Boolean).reduce((o, k) => o?.[k], cur), why(b), placeLines(places));
        let r; try { r = await io.ask({ ...opts, prompt: p }); } catch (e) { r = { exitCode: null }; }
        const s = r.exitCode === 0 && isObj(r.cli) && r.cli.is_error !== true && typeof r.cli.result === "string" ? r.cli.result.trim() : "";
        asks.push({ seconds: r.seconds, exitCode: typeof r.exitCode === "number" ? r.exitCode : null, promptChars: p.length, answerChars: s.length, usage: r.cli?.usage ?? null, costUsd: r.costUsd });
        if (!s || /\n|^\{\s*"|^\u0060/.test(s)) continue;
        const t = copyOf(cur); setAt(t, b.at, s);
        if (!checkWriter({ pewp, profile, answer: t, fixIds, fixEvidence, fileTopics, gatheredStations }).lines.length) { cur = t; left = left.filter((x) => x !== b); }
      }
      // nothing flagged is printed: what is left is checked and read once more, and cut again for as long as the reader refuses a sentence
      for (let round = 0; round < 4 && !result; round++) {
        const cut = takeOut(cur, left, places); if (!cut) break;
        const cc = checkWriter({ pewp, profile, answer: cut.answer, fixIds, fixEvidence, fileTopics, gatheredStations });
        if (cc.lines.length) { refusals.push(cc.lines); break; }
        for (const at of cut.mine) mine.add(at);
        const again = await read(cut.answer, cc);
        if ("stop" in again) return again.stop;
        cur = cut.answer; left = again.bad.filter((x) => !mine.has(x.at));
        if (!left.length) { result = cc; answerObj = cur; }
      }
      if (result) break;
      outcome = "held"; finish(); refusedTxt(); noteInternal(pewp, reader.unsure);
      return blocked('held for a person: the second reader still refuses "' + bad[0].text + '"' + (bad.length > 1 ? " and " + (bad.length - 1) + " more" : "") + ", and too little is left without them", "read " + norm(path.join(pewp, "writer", "refused.txt")) + ", then press Resume on the Run page");
    }
    reader.returns++;
  }
  if (!result) {
    clear(); outcome = "refused"; finish();
    refusedTxt(); noteInternal(pewp, reader.unsure);
    return blocked("the writer's answer was refused twice (" + refusals[refusals.length - 1][0] + ")", "read " + norm(path.join(pewp, "writer", "refused.txt")) + ", then correct audit-writer-brief.md or the playbook");
  }
  fs.writeFileSync(outputs[0], JSON.stringify(result.checked, null, 1) + "\n");
  fs.writeFileSync(outputs[1], JSON.stringify({ rows: result.rows }, null, 1) + "\n");
  fs.writeFileSync(outputs[2], JSON.stringify(answerObj, null, 1) + "\n");   // the answer with its pointers: the copy builder fills each one from its row of writer.sheet.json
  reader.passed = readStamp(pewp);   // the copy builder prints only the three files the second reader passed
  noteInternal(pewp, reader.unsure);   // the person who reads the report before it goes out finds them on the internal sheet's first lines
  // the pages as they are printed, with their drawings: the copy builder's own count, never a second one (imported here: analysis-copy.mjs reads lib-writer-check.mjs)
  const { layOut } = await import("./analysis-copy.mjs");
  outcome = "checked"; pages = FIXED_PAGES + layOut(answerObj.sections, answerObj.charts || [], result.checked.sections).length; values = result.rows.length; kinds = (result.checked.charts || []).map((c) => c.kind);
  finish();
  out("WRITER OK: the client copy was written and checked (" + values + " values, " + pages + " pages, " + kinds.length + " charts, " + asks.length + (asks.length === 1 ? " ask)" : " asks)"));
  return 0;
}

export function realIo() {
  return {
    log: (l) => console.log(l),
    now: () => Date.now(),
    brief: () => fs.readFileSync(path.join(skillDir, "audit-writer-brief.md"), "utf8"),
    playbook: () => fs.readFileSync(path.join(skillDir, "audit-writer-playbook.md"), "utf8"),
    fixes: () => JSON.parse(fs.readFileSync(path.join(skillDir, "client-copy", "fixes.json"), "utf8")),
    ask: (o) => askModel({ ...o, now: () => Date.now() }),
  };
}

if (isMain(import.meta.url)) {
  if (process.argv.includes("--help")) { console.log(USAGE); process.exit(0); }
  process.exit(await write(realIo(), process.argv.slice(2)));
}
