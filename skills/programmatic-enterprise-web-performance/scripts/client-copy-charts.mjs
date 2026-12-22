// client-copy-charts.mjs: the four charts of part 10 of the audit writer's playbook, drawn as inline svg from run data that the writer step has resolved and checked.
// drawChart(spec, { page }) returns { html, rows } or null (no items: no chart, never an empty frame). spec = { kind, title, items: [{ label, value, labelSrc, valueSrc, you?, other?, otherSrc? }] };
// every src is { file, where, value, measured } (the row of the writer's sheet). rows are the sheet rows of the copy (8 columns: page, the text it stands in, printed, file, where in the file,
// value there, measured, kind): one for every printed label and every printed value, so that the gate "numbers" finds each number of a chart in a printed cell of its page.
// A chart holds only svg shapes and text, no picture and no link (the gate "pictures" refuses more). Reads nothing, writes nothing, draws what it is given and invents no number.
export const CHART_KINDS = { map: "local", rivals: "rivals", demand: "demand", ai: "assistants" };   // kind: the topic that must be gathered, with a section, for the chart

const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (v) => { const n = Number(String(v).replace(/,/g, "")); return Number.isFinite(n) && n > 0 ? n : 0; };
const STATE = (v) => { const n = Number(v); return n >= 1 && n <= 3 ? "In the first three" : n > 3 ? "Listed lower down" : "Not shown"; };
const ROW = 28, BAR_AT = 176, BAR_MAX = 120, W = 360;
const FILL = { you: "#1f2937", other: "#9ca3af", first: "#1f2937", listed: "#9ca3af", absent: "#e5e7eb" };

export function drawChart(spec, { page }) {
  const items = Array.isArray(spec?.items) ? spec.items.filter((x) => x && x.labelSrc && x.valueSrc) : [];
  if (!items.length) return null;
  const kind = spec.kind;
  if (!CHART_KINDS[kind]) return null;
  const title = String(spec.title || ""), rows = [];
  const cell = (src, printed, stands, what) => rows.push([page, stands, printed, src.file, src.where, src.value, src.measured || "", what]);
  const body = [];
  let y = 30;
  // the lines under the title: what was searched and where and when it was read (the map chart), with the sheet row they come from
  for (const t of Array.isArray(spec.notes) ? spec.notes : []) { body.push(`<text x="0" y="${y + 8}" font-size="14">${esc(t)}</text>`); cell(items[0].valueSrc, t, title, "chart note"); y += 20; }
  const label = (it, at) => { body.push(`<text x="0" y="${at + 18}" font-size="14">${esc(it.label)}</text>`); };
  const max = kind === "ai" ? Math.max(1, ...items.flatMap((it) => [num(it.value), num(it.other)])) : Math.max(1, ...items.map((it) => num(it.value)));
  const bar = (n, at, fill, txt) => {
    const w = Math.round((n / max) * 120);
    if (w > 0) body.push(`<rect class="bar" x="${BAR_AT}" y="${at + 4}" width="${w}" height="16" fill="${fill}"/>`);
    body.push(`<text x="${BAR_AT + w + 8}" y="${at + 18}" font-size="14">${esc(txt)}</text>`);
  };
  for (const it of items) {
    const stands = title + ": " + it.label;
    label(it, y);
    cell(it.labelSrc, it.label, title, "chart label");
    if (kind === "map") {
      const st = STATE(it.value);
      body.push(`<rect class="spot" x="${BAR_AT}" y="${y + 4}" width="16" height="16" fill="${st === "In the first three" ? FILL.first : st === "Not shown" ? FILL.absent : FILL.listed}"/>`);
      body.push(`<text x="${BAR_AT + 24}" y="${y + 18}" font-size="14">${st}</text>`);
      cell(it.valueSrc, st, stands, "chart value");
      y += ROW;
    } else if (kind === "ai") {
      body.push(`<text x="${BAR_AT - 8}" y="${y + 18}" font-size="14" text-anchor="end">names you</text>`);
      bar(num(it.value), y, FILL.you, it.value);
      cell(it.valueSrc, it.value, stands, "chart value");
      y += ROW;
      body.push(`<text x="${BAR_AT - 8}" y="${y + 18}" font-size="14" text-anchor="end">names others</text>`);
      bar(num(it.other), y, FILL.other, it.other);
      if (it.otherSrc) cell(it.otherSrc, it.other, stands + ", other businesses", "chart value");
      y += ROW;
    } else {
      bar(num(it.value), y, it.you ? FILL.you : FILL.other, it.value);
      cell(it.valueSrc, it.value, stands, "chart value");
      y += ROW;
    }
  }
  const html = `<svg class="chart" data-chart="${spec.kind}" viewBox="0 0 ${W} ${y + 4}" width="${W}" height="${y + 4}" role="img"><title>${esc(title)}</title><text x="0" y="16" font-size="14" font-weight="600">${esc(title)}</text>${body.join("")}</svg>`;
  return { html, rows };
}
