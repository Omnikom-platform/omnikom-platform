// client-copy-charts.mjs: the four charts of part 10 of the audit writer's playbook, drawn as inline svg from run data that the writer step has resolved and checked.
// drawChart(spec, { page, lead }) returns { html, rows, min, max, key? } or null (no items: no chart, never an empty frame). spec = { kind, title, items: [{ label, value, labelSrc, valueSrc, you?, other?, otherSrc?, note?, noteSrc?, cells? }], notes?, heads? };
// every src is { file, where, value, measured } (the row of the writer's sheet). rows are the sheet rows of the copy (8 columns: page, the text it stands in, printed, file, where in the file,
// value there, measured, kind): one for every printed label and every printed value, so that the gate "numbers" finds each number of a chart in a printed cell of its page.
// demand and rivals are a ranked ladder, a ruled row for each bar, the longest first: the name over its bar, the figure at its end, and at the right what else is known of the row (note: "No page";
// cells under heads: the other columns of the section's table, printed by the caller). ai is one dot for each answer (bars above 24 answers). map is a field of equal tiles, the town in the middle:
// black in the first three, grey lower down, crossed out not shown, each with its words, and the count of each beside it (key, html); a list when the spots are no such field.
// A ladder and the dots fill the height the page gives them, between min and max (points). Lime marks the client's own bar or dots and nothing else.
// A chart holds only svg shapes and text, no picture and no link (the gate "pictures" refuses more). Reads nothing, writes nothing, draws what it is given and invents no number.
export const CHART_KINDS = { map: "local", rivals: "rivals", demand: "demand", ai: "assistants" };   // kind: the topic that must be gathered, with a section, for the chart
/** The least and the greatest height of a row, in points: lead, the first section of its page; next, one after it. */
export const PITCH = { ladder: { lead: [34, 66], next: [31, 44] }, ai: { lead: [42, 60], next: [40, 50] } };

const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (v) => { const n = Number(String(v).replace(/,/g, "")); return Number.isFinite(n) && n > 0 ? n : 0; };
const STATES = ["In the first three", "Listed lower down", "Not shown"];
const STATE = (v) => { const n = Number(v); return n >= 1 && n <= 3 ? STATES[0] : n > 3 ? STATES[1] : STATES[2]; };
const FILL = { you: "#A8D41A", other: "#8B8D91", ink: "#15161B", soft: "#BDBBB3" }, DOTS = 24, PX = 0.75, GAP = 5, TILE = { w: 122, h: 84 }, FIELD = { w: 3 * TILE.w + 2 * GAP, h: 3 * TILE.h + 2 * GAP };   // the map's field, in px
const WAY = { north: [0, -1], "north-east": [0.707, -0.707], east: [1, 0], "south-east": [0.707, 0.707], south: [0, 1], "south-west": [-0.707, 0.707], west: [-1, 0], "north-west": [-0.707, -0.707] };
const r2 = (n) => Math.round(n * 100) / 100;

/** A text on lines of at most chars letters, the lines about as long as each other. */
const breakAt = (t, chars) => {
  const words = t.split(" "), k = Math.ceil(t.length / chars), out = [];
  for (let i = 0, line = ""; i < words.length; i++) { line = line ? line + " " + words[i] : words[i]; const next = words[i + 1]; if (!next || (out.length < k - 1 && line.length >= t.length / k) || (line + " " + next).length > chars) { out.push(line); line = ""; } }
  return out;
};
/** The height over the first row of a chart, in px: its title, and the heads of its columns, over the rule. */
const colOf = (heads) => (heads.length === 1 ? 22 : heads.length === 2 ? 16 : 12.5);   // the width of a further column, in shares of the drawing, and the letters a line of its head holds
const headHigh = (title, heads) => 10 + Math.max(breakAt(title, 66).length * 18, Math.max(0, ...(heads || []).map((h) => breakAt(h, colOf(heads)).length)) * 13 + 3);
/** The least and the greatest height a chart takes, in points (the page builder packs its pages with it). n: its rows. */
export function chartHigh({ kind, title = "", n, heads = [], field = true }, lead) {
  if (kind === "map") { const h = Math.round((field ? FIELD.h + 2 : 58 + Math.ceil(n / 2) * 32) * PX); return [h, h]; }
  const [a, b] = PITCH[kind === "ai" ? "ai" : "ladder"][lead ? "lead" : "next"], top = headHigh(String(title), heads) * PX;
  return [top + n * a, top + n * b].map(Math.round);
}

/** The spots of the map as a field of 3 by 3 with the town in the middle: [[column, row]] from 0 to 2, or null when a label holds no direction, two spots share a tile or one lies further out. */
export function fieldOf(labels) {
  const at = labels.map((l) => { if (l === "Middle of town") return [0, 0]; const m = /^([\d.]+) (?:km|miles?) (north|south|east|west|north-east|north-west|south-east|south-west)$/.exec(l); return m ? WAY[m[2]].map((k) => k * Number(m[1])) : null; });
  if (at.length < 3 || at.some((p) => !p)) return null;
  const step = Math.min(...at.flat().map(Math.abs).filter((v) => v > 0.05));
  const cells = at.map(([x, y]) => [Math.round(x / step), Math.round(y / step)]);
  if (cells.flat().some((v) => Math.abs(v) > 1) || new Set(cells.map(String)).size !== cells.length) return null;
  return cells.map(([x, y]) => [x + 1, y + 1]);
}

export function drawChart(spec, { page, lead = false }) {
  let items = Array.isArray(spec?.items) ? spec.items.filter((x) => x && x.labelSrc && x.valueSrc) : [];
  if (!items.length) return null;
  const kind = spec.kind;
  if (!CHART_KINDS[kind]) return null;
  if (kind === "rivals" || kind === "demand") items = items.map((it, i) => [it, i]).sort((a, b) => num(b[0].value) - num(a[0].value) || a[1] - b[1]).map(([it]) => it);
  const title = String(spec.title || ""), rows = [], body = [], heads = spec.heads || [], n = items.length;
  const cell = (src, printed, stands, what) => rows.push([page, stands, printed, src.file, src.where, src.value, src.measured || "", what]);
  const put = (x, y, t, cls = "", anchor = "", fill = "") => body.push(`<text${cls ? ' class="' + cls + '"' : ""} x="${x}" y="${y}"${anchor ? ' text-anchor="' + anchor + '"' : ""}${fill ? ' style="fill:' + fill + '"' : ""}>${esc(t)}</text>`);
  const svg = (size, inner) => `<svg class="chart" data-chart="${spec.kind}" ${size} role="img"><title>${esc(title)}</title>${inner}</svg>`;

  if (kind === "map") {
    const field = fieldOf(items.map((it) => String(it.label))), counts = STATES.map((s) => items.filter((it) => STATE(it.value) === s).length);
    const mark = (x, y, w, h, st) => {
      body.push(`<rect class="spot" x="${x}" y="${y}" width="${w}" height="${h}" fill="${st === STATES[0] ? FILL.ink : st === STATES[1] ? FILL.soft : "none"}"${st === STATES[2] ? ' stroke="' + FILL.other + '" stroke-width="1.2"' : ""}/>`);
      if (st === STATES[2] && field) body.push(`<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y + h}" stroke="${FILL.soft}" stroke-width="1.2"/><line x1="${x + w}" y1="${y}" x2="${x}" y2="${y + h}" stroke="${FILL.soft}" stroke-width="1.2"/>`);
    };
    // the title, what was searched and where and when it was read: beside the field, over the count of each state; over a list
    const side = field ? FIELD.w + 27 : 0, notes = Array.isArray(spec.notes) ? spec.notes : [];
    breakAt(title, field ? 40 : 90).forEach((t, i) => put(side, 12 + i * 18, t, "ct"));
    notes.forEach((t, i) => { put(side, 30 + i * 16, t, "cs"); cell(items[0].valueSrc, t, title, "chart note"); });
    items.forEach((it, i) => {
      const st = STATE(it.value);
      if (field) {
        const x = field[i][0] * (TILE.w + GAP), y = field[i][1] * (TILE.h + GAP), fill = st === STATES[0] ? "#fff" : "";
        mark(x, y, TILE.w, TILE.h, st);
        const name = it.label.length > 14 ? breakAt(it.label, 12) : [it.label];
        name.forEach((t, k) => put(x + 9, y + TILE.h - 28 - (name.length - 1 - k) * 16, t, "cb", "", fill)); put(x + 9, y + TILE.h - 11, st, "cs", "", fill);
      } else {
        const right = i % 2, y = 24 + notes.length * 16 + Math.floor(i / 2) * 32;
        mark(right ? "52%" : 1, y, 14, 14, st);
        put(right ? "56%" : "4%", y + 12, it.label); put(right ? "100%" : "48%", y + 12, st, "cs", "end");
      }
      cell(it.labelSrc, it.label, title, "chart label"); cell(it.valueSrc, st, title + ": " + it.label, "chart value");
    });
    // the result of the map as numbers: how many spots stand in each state
    const key = field ? '<ul class="key">' + counts.map((c, k) => { cell({ ...items[0].valueSrc, where: "the " + n + " spots of the map", value: String(c) }, String(c), title + ": " + STATES[k], "chart count"); return '<li><i class="s' + k + '"></i><span>' + STATES[k] + "</span><b>" + c + "</b></li>"; }).join("") + "</ul>" : "";
    const high = field ? FIELD.h : 24 + notes.length * 16 + Math.ceil(n / 2) * 32, m = Math.round((high + 2) * PX);
    return { html: svg(`width="${field ? FIELD.w : "100%"}" height="${high}"`, body.join("")), rows, key, field: Boolean(field), min: m, max: m };
  }

  const top = headHigh(title, heads), COL = colOf(heads), right = 100 - COL * heads.length, noted = items.some((it) => it.note);
  // a place in the frame: a share f of the height under the head (top), plus px
  const at = (f, px) => [r2(f * 100) + "%", r2(top * (1 - f) + px)];
  const text = (x, dx, f, px, t, cls = "", anchor = "") => { const [y, dy] = at(f, px); body.push(`<text${cls ? ' class="' + cls + '"' : ""} x="${x}"${dx ? ' dx="' + r2(dx) + '"' : ""} y="${y}" dy="${dy}"${anchor ? ' text-anchor="' + anchor + '"' : ""}>${esc(t)}</text>`); };
  const rule = (f, w, stroke) => { const [y, dy] = at(f, 0); body.push(`<line x1="0" x2="100%" y1="${y}" y2="${y}" transform="translate(0 ${dy})" stroke="${stroke}" stroke-width="${w}"/>`); };
  const lines = breakAt(title, 66);
  lines.forEach((h, i) => put(0, top - 9 - (lines.length - 1 - i) * 18, h, "ct"));
  heads.forEach((h, k) => { const hs = breakAt(h, COL); hs.forEach((t, i) => put(r2(right + COL * (k + 1)) + "%", top - 9 - (hs.length - 1 - i) * 13, t, "ch", "end")); });
  rule(0, 2, FILL.ink);
  for (let i = 1; i <= n; i++) rule(i / n, 1, FILL.soft);

  if (kind === "ai") {
    const most = Math.max(1, ...items.flatMap((it) => [num(it.value), num(it.other)])), whole = most <= DOTS && items.every((it) => [it.value, it.other].every((v) => Number.isInteger(Number(String(v).replace(/,/g, "")))));
    const from = 38, step = Math.min(3.1, 54 / Math.max(1, most - 1));   // in shares of the width
    items.forEach((it, i) => {
      const f = (i + 0.5) / n, stands = title + ": " + it.label;
      text(0, 0, f, 5, it.label, "cb"); cell(it.labelSrc, it.label, title, "chart label");
      [["names you", it.value, it.valueSrc, FILL.you, stands], ["names others", it.other, it.otherSrc, FILL.other, stands + ", other businesses"]].forEach(([says, v, src, fill, where], k) => {
        const px = k ? 12 : -11, [cy, dy] = at(f, px), c = num(v);
        text("20%", 0, f, px + 4, says, "cs");
        if (whole) for (let d = 0; d < c; d++) body.push(`<circle cx="${r2(from + d * step)}%" cy="${cy}" r="6" transform="translate(0 ${dy})" fill="${fill}"/>`);
        else if (c > 0) body.push(`<rect class="bar" x="${from - 0.8}%" y="${cy}" width="${r2((c / most) * 54)}%" height="12" transform="translate(0 ${r2(dy - 6)})" fill="${fill}"/>`);
        text("100%", 0, f, px + 5, v, "cb", "end");
        if (src) cell(src, v, where, "chart value");
      });
    });
  } else {
    const most = Math.max(1, ...items.map((it) => num(it.value))), room = right - (heads.length ? 14 : noted ? 27 : 14);   // room: how far the longest bar goes, in shares of the width; its figure stands after it
    items.forEach((it, i) => {
      const mid = (i + 0.5) / n, stands = title + ": " + it.label, w = r2((num(it.value) / most) * room), [y, dy] = at(mid, 10);
      // the bar is as thick as the row allows (--b), its middle on one line with its figure and with the cells at the right; the name stands over it
      text(0, 0, mid, 3, it.label, it.you ? "cb up" : "up"); cell(it.labelSrc, it.label, title, "chart label");
      if (w > 0) body.push(`<rect class="bar" x="0" y="${y}" width="${w}%" style="transform:translateY(calc(${dy}px - var(--b) / 2))" fill="${it.you ? FILL.you : FILL.other}"/>`);
      text(w + "%", 9, mid, lead ? 21 : 17, it.value, lead ? "cn" : "cm"); cell(it.valueSrc, it.value, stands, "chart value");
      if (it.note) { text("100%", 0, mid, 15, it.note, it.noteOn ? "cb" : "", "end"); cell(it.noteSrc, it.note, stands, "chart note"); }
      (it.cells || []).forEach((c, k) => text(r2(right + COL * (k + 1)) + "%", 0, mid, 17, c, it.you ? "cm cy" : "cm", "end"));
    });
  }
  const [min, max] = chartHigh({ kind, title, n, heads }, lead);
  return { html: svg(`width="100%" height="100%" style="--b:clamp(11px, calc((100cqh - ${top}px) / ${n} - 36px), ${lead ? 32 : 16}px)"`, body.join("")), rows, min, max };
}
