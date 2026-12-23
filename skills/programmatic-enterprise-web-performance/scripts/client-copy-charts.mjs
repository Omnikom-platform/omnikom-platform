// client-copy-charts.mjs: the four charts of part 10 of the audit writer's playbook, drawn as inline svg from run data that the writer step has resolved and checked.
// drawChart(spec, { page }) returns { html, rows } or null (no items: no chart, never an empty frame). spec = { kind, title, items: [{ label, value, labelSrc, valueSrc, you?, other?, otherSrc? }] };
// every src is { file, where, value, measured } (the row of the writer's sheet). rows are the sheet rows of the copy (8 columns: page, the text it stands in, printed, file, where in the file,
// value there, measured, kind): one for every printed label and every printed value, so that the gate "numbers" finds each number of a chart in a printed cell of its page.
// Every chart is fluid: a place in it is a share of its frame plus a fixed step, so it fills the frame the page gives it while its text keeps its size. min is the least height it needs, in points.
// demand and rivals are a ranked ladder (the longest bar first), ai is one dot for each answer (bars above 24 answers), map is the spots where they lie around the town (a list when two would touch).
// Lime marks the client's own bar or dots and nothing else.
// A chart holds only svg shapes and text, no picture and no link (the gate "pictures" refuses more). Reads nothing, writes nothing, draws what it is given and invents no number.
export const CHART_KINDS = { map: "local", rivals: "rivals", demand: "demand", ai: "assistants" };   // kind: the topic that must be gathered, with a section, for the chart

const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (v) => { const n = Number(String(v).replace(/,/g, "")); return Number.isFinite(n) && n > 0 ? n : 0; };
const STATE = (v) => { const n = Number(v); return n >= 1 && n <= 3 ? "In the first three" : n > 3 ? "Listed lower down" : "Not shown"; };
const FILL = { you: "#A8D41A", other: "#8B8D91", ink: "#15161B" }, DOTS = 24, PX = 0.75;
const WAY = { north: [0, -1], "north-east": [0.707, -0.707], east: [1, 0], "south-east": [0.707, 0.707], south: [0, 1], "south-west": [-0.707, 0.707], west: [-1, 0], "north-west": [-0.707, -0.707] };
const r2 = (n) => Math.round(n * 100) / 100;

/** A title on lines of at most chars letters, the lines about as long as each other. */
const breakAt = (t, chars) => {
  const words = t.split(" "), k = Math.ceil(t.length / chars), out = [];
  for (let i = 0, line = ""; i < words.length; i++) { line = line ? line + " " + words[i] : words[i]; const next = words[i + 1]; if (!next || (out.length < k - 1 && line.length >= t.length / k) || (line + " " + next).length > chars) { out.push(line); line = ""; } }
  return out;
};

/** The spots of the map chart where they lie: [{ x, y }] from -1 to 1 around the middle of the town, or null when a label holds no direction or two spots would touch. */
export function spotsOf(labels) {
  const at = labels.map((l) => { if (l === "Middle of town") return [0, 0]; const m = /^(\d+) km (north|south|east|west|north-east|north-west|south-east|south-west)$/.exec(l); return m ? WAY[m[2]].map((k) => k * Number(m[1])) : null; });
  if (at.length < 3 || at.some((p) => !p)) return null;
  const far = Math.max(...at.flat().map(Math.abs));
  const near = (v) => (Math.abs(Math.abs(v) - 1) < 0.12 ? Math.sign(v) : v), pts = at.map(([x, y]) => ({ x: near(x / far), y: near(y / far) }));   // a spot a hair off the row of its neighbours stands in the row
  return pts.some((a, i) => pts.some((b, j) => j > i && Math.abs(a.x - b.x) < 0.6 && Math.abs(a.y - b.y) < 0.45)) ? null : pts;
}

export function drawChart(spec, { page, big = false, chars = 90 }) {
  let items = Array.isArray(spec?.items) ? spec.items.filter((x) => x && x.labelSrc && x.valueSrc) : [];
  if (!items.length) return null;
  const kind = spec.kind;
  if (!CHART_KINDS[kind]) return null;
  if (kind === "rivals" || kind === "demand") items = items.map((it, i) => [it, i]).sort((a, b) => num(b[0].value) - num(a[0].value) || a[1] - b[1]).map(([it]) => it);
  const title = String(spec.title || ""), rows = [], body = [], heads = breakAt(title, chars);
  const cell = (src, printed, stands, what) => rows.push([page, stands, printed, src.file, src.where, src.value, src.measured || "", what]);
  let top = 14 + heads.length * 18;
  // the lines under the title: what was searched and where and when it was read (the map chart), with the sheet row they come from
  for (const t of Array.isArray(spec.notes) ? spec.notes : []) { body.push(`<text class="cs" x="0" y="${top + 4}">${esc(t)}</text>`); cell(items[0].valueSrc, t, title, "chart note"); top += 17; }
  const n = items.length;
  // a place in the frame: a share f of the height under the head (top), plus px
  const at = (f, px) => [r2(f * 100) + "%", r2(top * (1 - f) + px)];
  const text = (x, dx, f, px, t, cls = "", anchor = "") => { const [y, dy] = at(f, px); body.push(`<text${cls ? ' class="' + cls + '"' : ""} x="${x}" dx="${r2(dx)}" y="${y}" dy="${dy}"${anchor ? ' text-anchor="' + anchor + '"' : ""}>${esc(t)}</text>`); };
  let min = 0;
  const spots = kind === "map" ? spotsOf(items.map((it) => String(it.label))) : null;
  if (spots) {
    items.forEach((it, i) => {
      const stands = title + ": " + it.label, st = STATE(it.value), fx = 0.5 + spots[i].x * 0.36, f = 0.45 + spots[i].y * 0.36, [cy, dy] = at(f, 0), on = st === "In the first three", off = st === "Not shown";
      body.push(`<circle class="spot" cx="${r2(fx * 100)}%" cy="${cy}" r="${off ? 5 : 14}" transform="translate(0 ${dy})" fill="${on ? FILL.ink : "none"}" stroke="${off ? FILL.other : FILL.ink}" stroke-width="1.6"/>`);
      text(r2(fx * 100) + "%", 0, f, 34, it.label, "cb", "middle"); cell(it.labelSrc, it.label, title, "chart label");
      text(r2(fx * 100) + "%", 0, f, 50, st, "cs", "middle"); cell(it.valueSrc, st, stands, "chart value");
    });
    min = top + 3 * 92;
  } else if (kind === "map") {
    items.forEach((it, i) => {
      const stands = title + ": " + it.label, st = STATE(it.value), on = st === "In the first three", [cy, dy] = at(i / n, 12);
      text(0, 0, i / n, 17, it.label); cell(it.labelSrc, it.label, title, "chart label");
      body.push(`<circle class="spot" cx="46%" cy="${cy}" r="${st === "Not shown" ? 4 : 7}" transform="translate(0 ${dy})" fill="${on ? FILL.ink : "none"}" stroke="${st === "Not shown" ? FILL.other : FILL.ink}" stroke-width="1.6"/>`);
      text("46%", 18, i / n, 17, st); cell(it.valueSrc, st, stands, "chart value");
    });
    min = top + n * 25;
  } else if (kind === "ai") {
    const max = Math.max(1, ...items.flatMap((it) => [num(it.value), num(it.other)])), whole = items.every((it) => [it.value, it.other].every((v) => Number.isInteger(Number(String(v).replace(/,/g, "")))));
    items.forEach((it, i) => {
      const f = i / n, stands = title + ": " + it.label;
      text(0, 0, f, 16, it.label, "cb"); cell(it.labelSrc, it.label, title, "chart label");
      [["names you", it.value, it.valueSrc, FILL.you, stands], ["names others", it.other, it.otherSrc, FILL.other, stands + ", other businesses"]].forEach(([says, v, src, fill, where], k) => {
        const px = 37 + k * 21, [cy, dy] = at(f, px - 4), c = num(v);
        text(0, 0, f, px, says, "cs");
        if (max <= DOTS && whole) for (let d = 0; d < c; d++) body.push(`<circle cx="${r2((d / max) * 100)}%" cy="${cy}" r="5.6" transform="translate(${r2(92 - 124 * (d / max))} ${dy})" fill="${fill}"/>`);
        else if (c > 0) body.push(`<rect class="bar" x="0" y="${at(f, 0)[0]}" height="12" transform="translate(86 ${r2(at(f, 0)[1] + px - 11)})" style="width:calc((100% - 140px) * ${r2(c / max)})" fill="${fill}"/>`);
        const e = c / max; text(r2(e * 100) + "%", (max <= DOTS && whole ? 92 - 124 * e : 92 - 140 * e), f, px + 1, v, "cb");
        if (src) cell(src, v, where, "chart value");
      });
    });
    min = top + n * 76;
  } else {
    const max = Math.max(1, ...items.map((it) => num(it.value))), room = big ? 108 : 62;   // room: what the longest bar leaves for its figure
    items.forEach((it, i) => {
      const f = i / n, stands = title + ": " + it.label, e = num(it.value) / max, [y, dy] = at(f, 22);
      text(0, 0, f, 15, it.label, it.you ? "cb" : ""); cell(it.labelSrc, it.label, title, "chart label");
      if (e > 0) body.push(`<rect class="bar" x="0" y="${y}" transform="translate(0 ${dy})" style="width:max(2px, calc((100% - ${room}px) * ${r2(e)}));height:clamp(9px, calc((100% - ${top}px) / ${n} - 38px), ${big ? 40 : 24}px)" fill="${it.you ? FILL.you : FILL.other}"/>`);
      text(r2(e * 100) + "%", 9 - room * e, f, big ? 49 : 38, it.value, big ? "cn" : "cm"); cell(it.valueSrc, it.value, stands, "chart value");
    });
    min = top + n * (big ? 70 : 50);
  }
  const html = `<svg class="chart" data-chart="${spec.kind}" width="100%" height="100%" role="img"><title>${esc(title)}</title>${heads.map((h, i) => `<text class="ct" x="0" y="${12 + i * 18}">${esc(h)}</text>`).join("")}${body.join("")}</svg>`;
  return { html, rows, min: Math.round(min * PX) };
}
