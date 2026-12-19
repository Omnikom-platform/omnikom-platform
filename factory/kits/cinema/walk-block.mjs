import { T } from './pack.mjs';
// the walkability line of a city page, made in ONE place. The counts come from data/osm-walk.json
// (OpenStreetMap contributors, ODbL; read by osm-walk.mjs, never at build time). A city with no entry, or with a missing or zero count,
// gets no line and no source line (a zero is never printed as a fact). The line is a count, never a score.
// a single zero drops only that row; the block goes only when every count is zero.
// build.mjs calls this for every city; proof/walk-block.test.mjs pins both cases.
const KINDS = [['shops', 'Shops'], ['cafes', 'Cafes'], ['parks', 'Parks'], ['schools', 'Schools']];
// CITY-CONTENT (launch 2026-12-11 05:35): a sentence of 6+ words on 8 city pages is a TEMPLATE sentence, so the counts are figure rows
// (a dl, as the market numbers above them) under a short heading; the frame stays smaller than the old sentence's (FRAME < 0.20)
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function walkParts({ name, entry, meta, esc }) {
  const none = { glanceLine: '', glanceSrc: '' };
  if (!entry || entry.ok === false || !meta) return none;
  if (!KINDS.every(([k]) => Number.isInteger(entry[k]) && entry[k] >= 0)) return none;
  const shown = KINDS.filter(([k]) => entry[k] > 0);
  if (!shown.length) return none;
  const [y, m, d] = meta.read.split('-').map(Number);
  const km = String(meta.radiusM / 1000).replace(/\.0$/, '');
  const span = (k, v) => `<span data-fact="osmWalk.${k}" data-value="${v}" data-src="osm-walk" data-date="${meta.read}">${v}</span>`;
  const rows = shown.map(([k, label]) => `<div><dt>${label}</dt><dd>${span(k, entry[k])}</dd></div>`).join('');
  return {
    glanceLine: `<h3 class="walk-h">${meta.minutes}-minute walk from the centre</h3><dl class="walk-dl">${rows}</dl>`,
    glanceSrc: `<p class="src-note">Source: ${T("walk_block.rows.s01")}OpenStreetMap contributors (ODbL)</a>, read ${MONTHS[m - 1]} ${d}, ${y}.</p>`,
  };
}
