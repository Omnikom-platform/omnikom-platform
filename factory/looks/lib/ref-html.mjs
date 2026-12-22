// The plain page of a design sheet: the reference beside what was measured, for a person to look at. Drawn from the sheet alone.
import { unsureSections } from './ref-sheet.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const show = (v) => (v === null || v === undefined ? '<span class="no">not measured</span>' : esc(v));
const CSS = `*{box-sizing:border-box;margin:0;padding:0}body{background:#fafafa;color:#1a1a1a;font:400 16px/1.5 system-ui,sans-serif;padding:24px 16px}
main{max-width:1200px;margin:0 auto;display:grid;gap:48px;grid-template-columns:minmax(0,1fr)}
h1{font-size:28px;line-height:1.2;font-weight:600}h2{font-size:20px;font-weight:600;margin:32px 0 12px}h2:first-child{margin-top:0}h3{font-size:16px;font-weight:600}
.muted,.no,figcaption{color:#5c5c5c;font-size:14px}header p{margin-top:8px;overflow-wrap:anywhere}header{grid-column:1/-1}
.shots{display:flex;gap:16px;align-items:flex-start}figure{min-width:0}figure.phone{flex:0 0 28%}figure.desktop{flex:1}figcaption{margin-bottom:8px}img{display:block;width:100%;border:1px solid #d9d9d9}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{text-align:left;vertical-align:top;padding:8px 12px 8px 0;border-bottom:1px solid #e4e4e4;font-size:14px;overflow-wrap:break-word}th{font-weight:600;overflow-wrap:normal}@media(max-width:599px){th,td{padding-right:8px}}
.sw{display:inline-block;width:24px;height:24px;border:1px solid #c4c4c4;border-radius:4px;vertical-align:middle;margin-right:8px}
.bar{display:inline-block;height:8px;background:#8a8a8a;vertical-align:middle;margin-right:8px}ul{padding-left:20px}li{margin-bottom:8px;overflow-wrap:anywhere}
@media(min-width:900px){body{padding:48px 32px}main{grid-template-columns:minmax(0,5fr) minmax(0,6fr)}}`;

export function renderHtml(sheet, shots) {
  const t = sheet.tokens, row = (cells, tag = 'td') => '<tr>' + cells.map((c) => '<' + tag + '>' + c + '</' + tag + '>').join('') + '</tr>';
  const table = (head, rows) => '<table>' + (head ? row(head, 'th') : '') + rows.map((r) => row(r)).join('') + '</table>';
  const two = (v) => (v === null ? [show(null), show(null)] : [show(v[0]), show(v[1])]);
  const list = (items) => '<ul>' + items.map((i) => '<li>' + esc(i) + '</li>').join('') + '</ul>';
  const shot = (name, label) => (shots[name] ? '<figure class="' + name + '"><figcaption>' + label + '</figcaption><img src="' + esc(shots[name]) + '" alt="The reference at ' + label + '"></figure>' : '');
  return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Design sheet</title><style>' + CSS + '</style></head><body><main>'
    + '<header><h1>Design sheet</h1><p class="muted">Measured from ' + esc(sheet.reference.source) + ', read ' + esc(sheet.reference.readAt) + ', at 390 and 1440 px</p></header>'
    + '<div><h2>The reference</h2><div class="shots">' + shot('phone', '390 px') + shot('desktop', '1440 px') + '</div></div><div>'
    + '<h2>Colour roles</h2>' + table(null, Object.entries(t.color).map(([k, v]) => [esc(k), (v ? '<span class="sw" style="background:' + esc(v) + '"></span>' : '') + show(v)]))
    + '<h2>Type</h2><p class="muted">Display face: ' + show(t.type.face.display) + '. Text face: ' + show(t.type.face.text) + '. Weights, text / label / title: ' + show(t.type.weights.text) + ' / ' + show(t.type.weights.label) + ' / ' + show(t.type.weights.title) + '</p>'
    + table(['Role', 'Phone px', 'Desktop px'], Object.entries(t.type.sizes).map(([k, v]) => [esc(k), ...two(v)]))
    + '<h2>Spacing</h2>' + table(null, [['Section padding, phone / desktop', two(t.section).join(' / ')],
      ['Scale in px', t.space ? t.space.map((v) => '<div><span class="bar" style="width:' + Math.min(v, 200) + 'px"></span>' + esc(v) + '</div>').join('') : show(null)],
      ['Radius, control / card / frame', [t.radius.control, t.radius.card, t.radius.frame].map(show).join(' / ')], ['Shadow', show(t.shadow)],
      ['Motion, hover', show(t.motion.hover)], ['Motion, entrance', show(t.motion.enter)]])
    + '<h2>Sections</h2>' + (unsureSections(sheet) ? '<p>' + esc(unsureSections(sheet)) + '</p>' : '') + table(['Section', 'Columns', 'Align', 'Height px', 'Pictures'], sheet.pageTypes.home.map((name) => {
      const k = sheet.kinds[name], m = k.measured, pairOf = (v) => show(v[0]) + ' / ' + show(v[1]);
      return ['<h3>' + esc(name) + '</h3><span class="muted">' + esc(k.variants.A.layout) + '</span>', pairOf(m.columns), pairOf(m.align), pairOf(m.height), pairOf(m.media)];
    })) + '<p class="muted">Each pair is phone / desktop</p>'
    + '<h2>Take</h2>' + list(sheet.lists.take) + '<h2>Beat</h2>' + list(sheet.lists.beat) + '<h2>Never take</h2>' + list(sheet.lists.neverTake)
    + '<h2>Not measured</h2>' + table(['Field', 'Why'], sheet.notMeasured.map((r) => [esc(r.field).replace(/\./g, '.<wbr>'), esc(r.why)]))
    + '</div></main></body></html>\n';
}
