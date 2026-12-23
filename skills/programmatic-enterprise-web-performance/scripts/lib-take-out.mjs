// lib-take-out.mjs: what both model steps (audit-writer.mjs, judge.mjs) do after the model's last return with a sentence that was refused (HEAD 2026-12-23): nothing flagged is
// printed. An optional one is taken out; a required one (verdict, title, lede) is asked for once more, that sentence alone; still flagged, the program's own plain line stands there.
import { PLAIN_TOPIC } from "./analysis-shape.mjs";
import { CHART_KINDS } from "./client-copy-charts.mjs";

export const REQUIRED = /^\$\.(?:verdict|sections\[\d+\]\.(?:title|lede))$/;
const FIGURE = /\{\{[^{}]+#[^{}]+\}\}|\{place:[^{}]+\}/;
export const copyOf = (o) => JSON.parse(JSON.stringify(o));
const upper = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const filesIn = (s) => [...String(s).matchAll(/\{\{([^{}#]+)#/g)].map((m) => m[1]);
export const setAt = (o, at, v) => { const keys = at.slice(2).split(/[.[\]]+/).filter(Boolean), last = keys.pop(); keys.reduce((x, k) => x[k], o)[last] = v; };
export const sentenceAt = (o, at) => at.slice(2).split(/[.[\]]+/).filter(Boolean).reduce((x, k) => x?.[k], o);
export const oncePrompt = (at, sentence, why, places, wrote = "You wrote a client report from the gathered files of this folder. A second reader refused one sentence of it.") => ["ONE SENTENCE AGAIN", wrote, "Place in the report: " + at, "The sentence: " + sentence, "Why: " + why,
  "Write that one sentence again, in English. Every figure and name stays a {{file#path}} pointer. It says how the business stands only with one of these marks:", places || "(no mark: no place is on the list, so write no words on where the business stands)", "Answer with the sentence alone: no quotes, no JSON, no other word."].join("\n") + "\n";

/** The answer with no flagged sentence: { answer, mine } (mine: where the program's own line stands), or null when a place must be filled and nothing holds a figure for it.
 *  plain ({ verdict, lede(topic) }): the program's own words for a verdict, a lede or a section's only point when no line with a figure is left to stand there. */
export function takeOut(answer, bad, places, plain = null) {
  const a = copyOf(answer), gone = bad.map((b) => b.at), mine = [], drop = new Set();   // drop: the sections with nothing true left to say
  const hit = (at) => gone.some((g) => g === at || g.startsWith(at + ".") || g.startsWith(at + "["));
  const keep = (l, at) => (Array.isArray(l) ? l.filter((_, i) => !hit(at + "[" + i + "]")) : l);
  const sections = (answer.sections || []).map((s, i) => ({ s, at: "$.sections[" + i + "]" }));
  // the lines that passed, sentences first (the gate and the reader took them as they stand), then a number card read as one line
  const passed = [...sections.flatMap(({ s, at }) => s.points.map((v, j) => [at + ".points[" + j + "]", v])), ...(answer.back || []).map((v, i) => ["$.back[" + i + "]", v]), ...(answer.numbers || []).map((n, i) => ["$.numbers[" + i + "]", String(n.label).includes(n.value) ? upper(n.label) : upper(n.label + ": " + n.value)])]
    .filter(([at, v]) => !hit(at) && FIGURE.test(v)).map(([, v]) => v);
  const mark = places.rows.find((r) => !r.stale && r.place === null) || places.rows.find((r) => !r.stale), place = mark ? "What we saw: {place:" + mark.id + "}" : null;
  const stand = (min, max, files = null, list = passed, ok = () => true) => list.find((v) => v.length >= min && v.length <= max && (!files || filesIn(v).some((f) => files.includes(f))) && ok(v)) || null;
  const free = (v) => !a.sections.some((x, i) => !drop.has(i) && (x.lede === v || x.points.includes(v)));   // sections share a page: a line that stands in one is not put in a second time
  // WRITER-TRUTH: a verdict or a lede is the strongest fact held: what costs the business most comes first (phone speed, pages missing, reviews), then any other line
  const rank = (v) => { const i = [/phone|load|seconds|speed|slow|[#.]ms\b/i, /no page|new page|missing|ha(s|ve) no\b/i, /review/i].findIndex((r) => r.test(v)); return i < 0 ? 3 : i; };
  const strongest = [...passed].sort((x, y) => rank(x) - rank(y));
  const own = (at, v) => { mine.push(at); return v; };

  a.have = keep(a.have, "$.have");
  if (a.charts) a.charts = keep(a.charts, "$.charts");
  a.numbers = keep(a.numbers, "$.numbers");
  if (!a.numbers.length) return null;
  a.back = keep(a.back, "$.back");
  if (!a.back.length) { const v = stand(1, 200); if (!v) return null; a.back = [own("$.back[0]", v)]; }
  a.plan = keep(a.plan, "$.plan");
  if (!a.plan.length) { const why = stand(1, 200, filesIn(answer.plan[0].why)); if (!why) return null; a.plan = [{ fix: answer.plan[0].fix, why: own("$.plan[0].why", why) }]; }
  for (const [i, { s, at }] of sections.entries()) {
    const t = a.sections[i], about = filesIn([s.lede, ...s.points].join(" ")), local = ["search", "local"].includes(s.topic);
    t.points = keep(t.points, at + ".points");
    if (t.table && hit(at + ".table.columns")) delete t.table;
    if (t.table && (t.table.columns || []).some((_, j) => hit(at + ".table.columns[" + j + "]"))) delete t.table;   // a refused heading: the table says nothing without it
    if (t.table) { t.table.rows = keep(t.table.rows, at + ".table.rows"); if (!t.table.rows.length) delete t.table; }
    if (!t.points.length) { const v = stand(1, 200, about, passed, free) || (local && place && free(place) && place) || plain?.lede(s.topic); if (!v) { drop.add(i); continue; } t.points = [own(at + ".points[0]", v)]; }
    if (hit(at + ".title")) t.title = own(at + ".title", upper(PLAIN_TOPIC[s.topic]));
    if (hit(at + ".lede")) {
      // a point of its own moves up, so that it is not printed twice; else another line that passed about the same files
      const j = t.points.length > 1 ? t.points.findIndex((v) => FIGURE.test(v) && v.length >= 20 && v.length <= 200) : -1;
      const v = j >= 0 ? t.points.splice(j, 1)[0] : stand(20, 200, about, strongest, free) || (local && place && free(place) && place) || plain?.lede(s.topic);
      if (!v) { drop.add(i); continue; }
      t.lede = own(at + ".lede", v);
    }
  }
  // the report's headline speaks to the client: never a line that is a rival's number alone
  if (hit("$.verdict")) { const v = stand(20, 140, null, strongest, (x) => /\byou(r)?\b/i.test(x)) || place || plain?.verdict; if (!v) return null; a.verdict = own("$.verdict", v); }
  // a section nothing true is left for goes whole, with its charts (no rival read: no word on what rivals do); the paths after it move up
  const dropped = [...drop].map((i) => sections[i].s.topic);
  if (drop.size) {
    a.sections = a.sections.filter((_, i) => !drop.has(i));
    if (!a.sections.length) return null;
    if (a.charts) a.charts = a.charts.filter((c) => !dropped.includes(CHART_KINDS[c.kind]));
  }
  const moved = mine.flatMap((at) => { const m = /^\$\.sections\[(\d+)\](.*)$/.exec(at); if (!m) return [at]; return drop.has(+m[1]) ? [] : ["$.sections[" + (m[1] - [...drop].filter((i) => i < m[1]).length) + "]" + m[2]]; });
  return { answer: a, mine: moved, dropped };
}

