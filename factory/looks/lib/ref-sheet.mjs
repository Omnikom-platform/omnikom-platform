// Puts the two measured views of a reference (phone and desktop) into one design sheet in the format of the omnikom.io v3 generator's
// design/sheet.json (version, tokens, kinds) plus reference, lists and notMeasured; checks a sheet for gaps (lib/ref-html.mjs
// draws the plain page).

const NEVER = [
  "the reference's words: no sentence, heading, label or button text of it",
  'its photos, drawings and video',
  'its logo, name and mark',
];
const NOT_WRITTEN = 'not written yet';
const PICTURE_WHY = [
  ['tokens.type.face', 'a picture does not name its font family'],
  ['tokens.type.weights', 'a picture does not say which font weight was set'],
  ['tokens.motion', 'a still picture does not move: motion and hover are not in it'],
  ['tokens.radius', 'corner radius is not read from a picture yet'],
  ['tokens.shadow', 'a shadow is not read from a picture'],
  ['tokens.space', 'the spacing scale is not read from a picture; the section padding is'],
];
const PICTURE_LIMITS = [
  { field: 'tokens.type.sizes.exact', why: 'a picture holds letter heights, not font sizes: each size is the letter height divided by 0.72 and can be off by about 1 in 10' },
  { field: 'kinds.count', why: 'sections that share one ground colour with no rule between them are counted as one' },
];
const UNSURE = 'sections not certain, a person merges them';
const SMALLEST = 11; // px: a smaller reading is a part of a letter or a line nobody should copy, so it is not a measure
const PAGE_WHY = [['tokens.motion.enter', 'no CSS entrance was seen; one made by a script is not read'], ['tokens.motion.shift', 'the distance of an entrance sits inside its keyframes and is not read']];
const COLOURS = ['page', 'card', 'ink', 'softInk', 'accent', 'dark', 'line'];
const SIZES = ['hero', 'title', 'card', 'body', 'small'];

// the longest run of sections both widths share, in order
function pair(phone, desktop) {
  const n = phone.length, m = desktop.length, t = Array.from({ length: n + 1 }, () => Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = phone[i].key === desktop[j].key ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = [];
  for (let i = 0, j = 0; i < n || j < m;) {
    if (i < n && j < m && phone[i].key === desktop[j].key) out.push([phone[i++], desktop[j++]]);
    else if (j < m && (i >= n || t[i][j + 1] >= t[i + 1][j])) out.push([null, desktop[j++]]);
    else out.push([phone[i++], null]);
  }
  return out;
}

const isDark = (h) => !!h && [1, 3, 5].every((i) => parseInt(h.slice(i, i + 2), 16) < 100);
function nameOf(s, opening) {
  if (s.role) return s.role;
  if (opening) return 'hero';
  if (s.columns >= 3) return 'grid';
  if (s.columns === 2) return s.media ? 'split' : 'columns';
  if (isDark(s.bg)) return 'band';
  return s.media ? 'media' : 'stack';
}
const layoutOf = (s) => (isDark(s.bg) ? 'dark-' : '') + (s.columns >= 2 ? (s.media && s.columns === 2 ? 'split-media' : 'columns-' + s.columns) : (s.media ? 'media-' : 'stack-') + (s.align || 'left'));

export function makeSheet({ views, kind, source, readAt, beat }) {
  const { phone, desktop } = views;
  const either = (get) => get(desktop) ?? get(phone) ?? null;
  const both = (get) => (get(phone) === null && get(desktop) === null ? null : [get(phone), get(desktop)]);
  const covered = (field) => notMeasured.some((r) => field === r.field || field.startsWith(r.field + '.'));
  const tokens = {
    color: Object.fromEntries(COLOURS.map((k) => [k, either((v) => v.color[k])])),
    type: {
      face: { display: either((v) => v.face.display), text: either((v) => v.face.text) },
      sizes: Object.fromEntries(SIZES.map((k) => [k, both((v) => v.sizes[k] ?? null)])),
      weights: Object.fromEntries(['text', 'label', 'title'].map((k) => [k, either((v) => v.weights[k])])),
    },
    space: either((v) => v.space),
    section: both((v) => v.section),
    radius: Object.fromEntries(['control', 'card', 'frame'].map((k) => [k, either((v) => v.radius[k])])),
    shadow: either((v) => v.shadow),
    motion: Object.fromEntries(['hover', 'enter', 'shift'].map((k) => [k, either((v) => v.motion[k])])),
  };

  const kinds = {}, order = [], pairs = pair(phone.sections, desktop.sections), notMeasured = [];
  // a type size under 11 px is refused, not written
  for (const k of SIZES) {
    const v = tokens.type.sizes[k];
    if (!v || !v.some((n) => n !== null && n < SMALLEST)) continue;
    const kept = v.map((n) => (n !== null && n < SMALLEST ? null : n));
    tokens.type.sizes[k] = kept.every((n) => n === null) ? null : kept;
    notMeasured.push({ field: 'tokens.type.sizes.' + k, why: 'a reading under ' + SMALLEST + ' px is not trusted and not written' });
  }
  // full-width photos, or bands that the two pictures do not share: the bands are not the sections, nor is what was picked by them a measure
  const unsure = kind === 'image' && (pairs.some(([p, d]) => !p || !d) || [...phone.sections, ...desktop.sections].some((s) => s.key === 'photo'));
  if (unsure) {
    notMeasured.push({ field: 'pageTypes.home', why: UNSURE + ': ' + pairs.length + ' colour bands were read, not ' + pairs.length + ' sections' });
    for (const [field, from, k] of [['tokens.section', tokens, 'section'], ['tokens.type.sizes.hero', tokens.type.sizes, 'hero'], ['tokens.type.sizes.title', tokens.type.sizes, 'title']]) {
      if (from[k] && !covered(field)) notMeasured.push({ field, why: UNSURE + '; read by those bands as ' + from[k].map((n) => n ?? '?').join('/') + ' px, phone/desktop: a person confirms' });
      from[k] = null;
    }
  }
  let opened = false;
  pairs.forEach(([p, d], index) => {
    const s = d || p;
    const base = nameOf(s, !opened && !s.role);
    if (!s.role) opened = true;
    let name = base;
    for (let n = 2; kinds[name]; n++) name = base + '-' + n;
    const side = (key) => [p ? p[key] : null, d ? d[key] : null];
    kinds[name] = {
      status: 'draft', ref: [source + ' section ' + (index + 1) + ' of ' + pairs.length], copy: "none: the reference's words are never taken",
      variants: { A: { layout: layoutOf(s) } },
      measured: { columns: side('columns'), align: side('align'), height: side('height'), media: side('media') },
      defaults: [], ...(s.media ? { image: { src: null } } : {}),
    };
    order.push(name);
  });

  const nulls = gaps(tokens, 'tokens');
  for (const [field, why] of kind === 'image' ? PICTURE_WHY : PAGE_WHY) if (nulls.some((f) => f === field || f.startsWith(field + '.'))) notMeasured.push({ field, why });
  for (const field of nulls) if (!covered(field)) notMeasured.push({ field, why: 'nothing in the reference shows it' });
  if (kind === 'image') notMeasured.push(...PICTURE_LIMITS);
  for (const name of order) if (kinds[name].measured.height.includes(null)) notMeasured.push({ field: 'kinds.' + name + '.measured', why: 'this section was found at one width only' });
  for (const field of kindGaps(kinds)) if (!covered(field)) notMeasured.push({ field, why: 'nothing in this section shows it' });

  return {
    version: 1,
    note: 'Measured from a reference. Its words, photos and logo are not in this file.',
    reference: { kind, source, readAt, widths: [390, 1440] },
    tokens, kinds, pageTypes: { home: order },
    lists: { take: takeLines(tokens, kinds, unsure ? [] : order), beat: beat && beat.length ? beat : [NOT_WRITTEN], neverTake: [...NEVER] },
    notMeasured,
  };
}

const kindGaps = (kinds) => Object.entries(kinds || {}).flatMap(([name, k]) => gaps(k.measured ?? {}, 'kinds.' + name + '.measured'));

// why the section list is not certain, or null when it is
export const unsureSections = (sheet) => sheet.notMeasured.find((r) => r.field === 'pageTypes.home')?.why ?? null;

// dotted paths of every null (or missing side of a pair) under a value
function gaps(value, path) {
  if (value === null || (Array.isArray(value) && value.includes(null))) return [path];
  if (Array.isArray(value) || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => gaps(v, path + '.' + k));
}

function takeLines(tokens, kinds, order) {
  const out = [], n = (v) => (v === null ? '?' : v);
  if (order.length) out.push('Section order: ' + order.join(', '));
  const sizes = SIZES.filter((k) => tokens.type.sizes[k]).map((k) => k + ' ' + n(tokens.type.sizes[k][0]) + '/' + n(tokens.type.sizes[k][1]));
  if (sizes.length) out.push('Type scale, phone/desktop px: ' + sizes.join(', '));
  const roles = COLOURS.filter((k) => tokens.color[k]).map((k) => k + ' ' + tokens.color[k]);
  if (roles.length) out.push('Colour roles: ' + roles.join(', '));
  if (tokens.section) out.push('Section padding: ' + n(tokens.section[0]) + ' px on phone, ' + n(tokens.section[1]) + ' px on desktop');
  for (const name of order) {
    const m = kinds[name].measured;
    if (m.columns[1] >= 2) out.push('Layout of ' + name + ': ' + m.columns[1] + ' columns on desktop, ' + n(m.columns[0]) + ' on phone');
  }
  if (tokens.motion.hover && tokens.motion.hover !== 'none') out.push('Hover: ' + tokens.motion.hover);
  return out.length ? out.map((line) => line + ' (proposed from the measurement)') : [NOT_WRITTEN];
}

// The written read of the pictures (a person or a Claude step): first line "by: <who, date>", then one "- " line per point.
export function readBeat(text) {
  const [first, ...rest] = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const by = /^by:\s*(.+)$/i.exec(first || '')?.[1];
  if (!by) throw new Error('the beat file starts with "by: <who read the pictures, date>"');
  return rest.filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim() + ' (read by ' + by + ')');
}

export function checkSheet(sheet) {
  const problems = [];
  const at = (path) => path.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), sheet);
  const required = ['version', 'pageTypes.home', 'tokens.space', 'tokens.section', 'tokens.shadow', 'reference.kind', 'reference.source', 'reference.readAt', 'reference.widths',
    'tokens.type.face.display', 'tokens.type.face.text', ...COLOURS.map((k) => 'tokens.color.' + k), ...SIZES.map((k) => 'tokens.type.sizes.' + k),
    ...['text', 'label', 'title'].map((k) => 'tokens.type.weights.' + k), ...['control', 'card', 'frame'].map((k) => 'tokens.radius.' + k), ...['hover', 'enter', 'shift'].map((k) => 'tokens.motion.' + k)];
  for (const path of required) if (at(path) === undefined) problems.push('missing ' + path);
  if (!sheet.kinds || !Object.keys(sheet.kinds).length) problems.push('missing kinds');
  for (const [name, k] of Object.entries(sheet.kinds || {})) for (const key of ['ref', 'variants']) if (!k[key]) problems.push('missing kinds.' + name + '.' + key);
  for (const list of ['take', 'beat', 'neverTake']) if (!Array.isArray(sheet.lists?.[list]) || !sheet.lists[list].length) problems.push('missing lists.' + list);
  const never = (sheet.lists?.neverTake || []).join(' ');
  for (const word of ['words', 'photos', 'logo']) if (!never.includes(word)) problems.push('missing lists.neverTake: ' + word);
  if (!Array.isArray(sheet.notMeasured)) problems.push('missing notMeasured');
  else for (const field of [...gaps(sheet.tokens || {}, 'tokens'), ...kindGaps(sheet.kinds)]) {
    if (!sheet.notMeasured.some((r) => r.why && (field === r.field || field.startsWith(r.field + '.')))) problems.push('missing the reason in notMeasured for the null ' + field);
  }
  return problems;
}

// sentences of the reference (4 words and 20 characters or more) that ended up in what is about to be written
export function copied(words, ...written) {
  const flat = (t) => String(t).replace(/\s+/g, ' ').trim().toLowerCase();
  const all = flat(written.join(' '));
  return words.map(flat).filter((w) => w.length >= 20 && w.split(' ').length >= 4 && all.includes(w));
}

