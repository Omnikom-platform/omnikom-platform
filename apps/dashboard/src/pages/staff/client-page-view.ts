// The client page of the staff tool (STAFF-SCREENS-BOARD-LAYOUT): the hero and the family tiles as plain functions of what the page reads.
// Pure: no React, no router. The page has ONE gather button (job 9's makeGatherer, queue_run kind 'missing'); a short tile also carries its own Gather of one family (GATHER-PER-FAMILY), through the same makeGatherer.
// DP-1.7-25 (hero), DP-1.7-26 (tiles), DP-1.7-28 (the button), DP-1.7-29 (a tile's Gather) in docs/blueprint/16-DESIGN-PARTS.md carry every word below.
import { t } from '../../plan';
import { cutPaths, PLAIN, plainReason } from './run-view';
import { canGather, makeGatherer, type ActiveRun, type BoardPart, type QueueRun } from './parts-view';

export interface FamilyRow { family: string; n: number; state: string; have: number | null; of: number | null; fixedBy: string[] | null; short: string | null; detail: string | null; note?: string | null; source?: string | null; missing?: string | null; read_on?: string | null; written_at?: string | null }
export interface Steps { done: number; skipped: number; of: number }

export const HERO_WORDS = {
  score: t('DP-1.7-25', 'Completion score'),
  noScore: t('DP-1.7-25', 'No score yet'),
  nothing: t('DP-1.7-25', 'Nothing is missing from what we can read today.'),
  noWholeKind: t('DP-1.7-25', 'No whole kind is missing from what we can read today.'),
  oneGap: t('DP-1.7-25', 'has a gap, named on its tile.'),
  gaps: t('DP-1.7-25', 'have a gap, named on their tiles.'),
  of: t('DP-1.7-25', 'of what we can read today'),
  oneKind: t('DP-1.7-25', 'kind'),
  kinds: t('DP-1.7-25', 'kinds'),
  isHeld: t('DP-1.7-25', 'is held'),
  areHeld: t('DP-1.7-25', 'are held'),
  inPart: t('DP-1.7-25', 'of them in part'),
  isNotRead: t('DP-1.7-25', 'is not read yet'),
  areNotRead: t('DP-1.7-25', 'are not read yet'),
  why: t('DP-1.7-25', 'Each tile below says why'),
  firstBreak: t('DP-1.7-25', 'First thing missing'),
  steps: t('DP-1.7-25', 'Steps of the last run'),
  noRun: t('DP-1.7-25', 'No audit run yet'),
  done: t('DP-1.7-25', 'done'),
  skipped: t('DP-1.7-25', 'skipped'),
};
export const TILE_WORDS = {
  heading: t('DP-1.7-26', 'Data families'),
  noCount: t('DP-1.7-26', 'No count'),
  of: t('DP-1.7-26', 'of'),
  fixedBy: t('DP-1.7-26', 'Fixed by'),
  none: t('DP-1.7-26', 'none'),
  source: t('DP-1.7-26', 'Source'),
};
export const GATHER_ALL_LABEL = t('DP-1.7-28', 'Gather all missing data');
export const GATHER_WORDS = { loading: t('DP-1.7-28', 'The score is still loading.'), failed: t('DP-1.7-28', 'The score could not be read, so gathering is off.') };
/** the word a short tile's Gather button starts with (DP-1.7-29); the family's words follow */
export const GATHER_WORD = t('DP-1.7-29', 'Gather');
/** the id of the page button; a short tile's line links to it */
export const GATHER_ALL_ID = 'run-missing';

/** the steps of a run as the hero counts them: done and skipped apart, of every step; no step is no count */
export function stepCounts(steps: { state: string }[]): Steps | null {
  if (!steps.length) return null;
  return { done: steps.filter(s => s.state === 'done').length, skipped: steps.filter(s => s.state === 'skipped').length, of: steps.length };
}

export interface Hero { pct: string | null; bar: number | null; of: string | null; held: string | null; notRead: string | null; why: string | null; firstBreak: string | null; steps: string }
/** the hero: the score and what it counts, what is held, what is left out and why, the first thing missing and the steps run, all read off the tiles the page shows (so they agree with them).
 *  Left out and not needed are not in the score, so the score says it is of what can be read today and the left out are counted beside it. Nothing gathered and no run is no score, never 0%. */
export function heroView(tiles: { signal: Signal; words: string; word?: string; lacks?: string | null }[], steps: Steps | null): Hero {
  const stepsLine = steps ? `${HERO_WORDS.steps}: ${steps.done} ${HERO_WORDS.done}, ${steps.skipped} ${HERO_WORDS.skipped} ${TILE_WORDS.of} ${steps.of}` : HERO_WORDS.noRun;
  const counted = tiles.filter(x => x.signal !== 'left-out' && x.signal !== 'not-needed');
  const gathered = counted.filter(x => x.signal === 'gathered').length;
  if (!counted.length || (!gathered && !steps)) return { pct: null, bar: null, of: null, held: null, notRead: null, why: null, firstBreak: null, steps: stepsLine };
  const pct = Math.floor(gathered / counted.length * 100);
  const first = counted.find(x => x.signal !== 'gathered');
  const kinds = (n: number, one: string, many: string) => `${n} ${n === 1 ? HERO_WORDS.oneKind : HERO_WORDS.kinds} ${n === 1 ? one : many}`;
  const part = counted.filter(x => x.word === SIGNAL_LINES.inPart).length, left = tiles.filter(x => x.signal === 'left-out').length;
  const held = kinds(gathered, HERO_WORDS.isHeld, HERO_WORDS.areHeld) + (part ? `, ${part} ${HERO_WORDS.inPart}` : '');
  // a gathered tile that says a part of it is short is a gap: the sentence that nothing is missing never stands over it
  const short = counted.filter(x => x.lacks).length;
  const whole = short ? `${HERO_WORDS.noWholeKind} ${short} ${short === 1 ? HERO_WORDS.oneGap : HERO_WORDS.gaps}` : HERO_WORDS.nothing;
  return {
    pct: `${pct}%`, bar: pct, of: HERO_WORDS.of, held,
    notRead: left ? kinds(left, HERO_WORDS.isNotRead, HERO_WORDS.areNotRead) : null, why: left ? HERO_WORDS.why : null,
    firstBreak: first ? `${HERO_WORDS.firstBreak}: ${lowerFirst(first.words)}` : whole, steps: stepsLine,
  };
}
const lowerFirst = (words: string): string => words.charAt(0).toLowerCase() + words.slice(1);

export interface Tile {
  family: string; n: number; state: string; barLabel: string;
  bar: { have: number; of: number; pct: number };
  fixedBy: { text: string; wrap: 2 };
  short: null | { text: string; href: string };
  gather: null | { family: string; label: string };
  lines: string[]; open: boolean; spanRow: boolean;
}
const sentence = (s: string): string => { const l = s.toLowerCase(); return l.charAt(0).toUpperCase() + l.slice(1); };

/** the tiles in n order; a copy, the rows are not touched. A tile opened in place spans the row. */
export function tilesView(rows: FamilyRow[], open: string[] = []): Tile[] {
  return [...rows].sort((a, b) => a.n - b.n).map(r => {
    const counted = r.have !== null && r.of !== null && r.of > 0;
    const pct = counted ? Math.max(0, Math.min(100, Math.round((r.have as number) / (r.of as number) * 100))) : 0;
    const isOpen = open.includes(r.family);
    return {
      family: r.family, n: r.n, state: sentence(r.state),
      barLabel: counted ? `${r.have} ${TILE_WORDS.of} ${r.of}` : TILE_WORDS.noCount,
      bar: { have: counted ? (r.have as number) : 0, of: counted ? (r.of as number) : 0, pct },
      fixedBy: { text: `${TILE_WORDS.fixedBy}: ${r.fixedBy && r.fixedBy.length ? r.fixedBy.join(', ') : TILE_WORDS.none}`, wrap: 2 as const },
      short: r.short ? { text: r.short, href: '#' + GATHER_ALL_ID } : null,
      gather: r.short ? { family: r.family, label: GATHER_WORD + ' ' + r.family.replace(/-/g, ' ') } : null,
      lines: [r.detail, r.note, r.source ? `${TILE_WORDS.source}: ${r.source}` : null].filter((x): x is string => Boolean(x)),
      open: isOpen, spanRow: isOpen,
    };
  });
}

export const toggleTile = (open: string[], family: string): string[] => open.includes(family) ? open.filter(f => f !== family) : [...open, family];

export interface GatherAllView { id: string; label: string; disabled: boolean; reason: string | null }
/** the score's read state: while it loads or after it failed, the one gather button is off (SSBL gather fix) */
export type ScoreRead = 'ok' | 'loading' | 'error';
export function gatherAllView(parts: BoardPart[], activeRun: ActiveRun | null, read: ScoreRead = 'ok'): GatherAllView {
  if (read !== 'ok') return { id: GATHER_ALL_ID, label: GATHER_ALL_LABEL, disabled: true, reason: read === 'loading' ? GATHER_WORDS.loading : GATHER_WORDS.failed };
  const c = canGather(parts, activeRun);
  return { id: GATHER_ALL_ID, label: GATHER_ALL_LABEL, disabled: !c.ok, reason: c.reason };
}

/** the tile itself says its family is missing, so only an active run stops its press: the parts board's data words are about parts, not families */
const TILE_PART: BoardPart = { part: 'tile', mode: 'on', reason: null, held_by_manager: false, data: 'missing' };
/** one press of a tile's Gather: queue_run with kind 'missing' and that tile's family, once, through makeGatherer */
export function pressGatherTile(queueRun: QueueRun, family: string, _parts: BoardPart[], activeRun: ActiveRun | null, flight?: { current: boolean }): Promise<{ ok: boolean; notice: string }> {
  return makeGatherer(queueRun, flight, family)([TILE_PART], activeRun);
}

/** one press: queue_run with kind 'missing' once, through job 9's makeGatherer (which checks canGather first) */
export function pressGatherAll(queueRun: QueueRun, parts: BoardPart[], activeRun: ActiveRun | null, flight?: { current: boolean }): Promise<{ ok: boolean; notice: string }> {
  return makeGatherer(queueRun, flight)(parts, activeRun);
}

// THE SIGNALS (AUDIT-7AM, DP-1.7-26 and DP-1.7-29): every axis of the audit is gathered (count, date), walled (by whom), missing (why), left out or not needed.
// The one table of the axes (the families of migration 67): the words a stranger reads, the engine steps that fill an axis, whether a run of this axis alone starts, and who can wall it.
// client-page-view.test.ts holds family, steps and alone to the engine's client-board-contract.json (fixedBy, gather.live), so a change there is seen here.
// signals = the axis names of the runner's signals.json (signals.mjs), written as axisKey gives them, that this tile shows; a name stands on one tile. Three axes have no family and a tile of their own.
export interface Axis { family: string; words: string; steps: string[]; signals: string[]; alone: boolean; by: string }
export const AXES: Axis[] = [
  { family: 'demand', words: t('DP-1.7-26', 'What people search'), steps: ['autocomplete-import', 'demand-bing', 'search-console', 'capture-collect'], signals: ['demand', 'suggestions', 'search-console'], alone: false, by: 'Google' },
  { family: 'trends', words: t('DP-1.7-26', 'How searches change over the year'), steps: ['trends-import'], signals: ['trends'], alone: false, by: t('DP-1.7-26', 'Google Trends') },
  { family: 'serp', words: t('DP-1.7-26', 'Who shows up in a web search'), steps: ['capture-collect'], signals: ['results'], alone: false, by: 'Google' },
  { family: 'bing', words: t('DP-1.7-26', 'What Bing shows'), steps: ['demand-bing', 'index-import'], signals: [], alone: true, by: 'Bing' },
  { family: 'maps', words: t('DP-1.7-26', 'Places on the map'), steps: ['local-grid-plan', 'capture-maps', 'local-grid-import', 'local'], signals: ['map-results'], alone: true, by: t('DP-1.7-26', 'Google Maps') },
  { family: 'competitors', words: t('DP-1.7-26', 'Competitors'), steps: ['competitors', 'approve-competitors'], signals: ['competitors-pages'], alone: false, by: t('DP-1.7-26', 'the site that was read') },
  { family: 'reviews', words: t('DP-1.7-26', 'Reviews'), steps: ['capture-directories', 'reputation-import'], signals: ['reviews-and-listing', 'directories'], alone: true, by: t('DP-1.7-26', 'the review site') },
  { family: 'ai', words: t('DP-1.7-26', 'What AI assistants answer'), steps: ['ai-prompt', 'ai-lock', 'ai-ask', 'ai-count', 'ai-import'], signals: ['ai-answers'], alone: true, by: t('DP-1.7-26', 'the assistant') },
  { family: 'ads', words: t('DP-1.7-26', 'Ads that are running'), steps: ['ads-import'], signals: ['ads'], alone: false, by: t('DP-1.7-26', 'the ad library') },
  { family: 'index', words: t('DP-1.7-26', 'Pages the search engines hold'), steps: ['index-import'], signals: [], alone: false, by: t('DP-1.7-26', 'the search engine') },
  { family: 'social', words: t('DP-1.7-26', 'Social media profiles'), steps: ['social-import'], signals: ['social'], alone: false, by: t('DP-1.7-26', 'the social network') },
  { family: 'speed', words: t('DP-1.7-26', 'Site speed'), steps: ['psi', 'crux'], signals: ['speed'], alone: true, by: 'Google' },
  { family: 'authority', words: t('DP-1.7-26', 'Other sites that link here'), steps: ['authority', 'authority-anchors', 'authority-classify', 'authority-vet'], signals: ['links'], alone: false, by: t('DP-1.7-26', 'the site that was read') },
  { family: 'site-phrases', words: t('DP-1.7-26', 'What the site itself says'), steps: ['verify'], signals: [], alone: false, by: t('DP-1.7-26', 'the site that was read') },
  { family: 'site', words: t('DP-1.7-26', 'The pages of the site'), steps: ['snapshot'], signals: ['site'], alone: false, by: t('DP-1.7-26', 'the site that was read') },
  { family: 'forums', words: t('DP-1.7-26', 'Questions people ask in forums'), steps: ['forums'], signals: ['forums'], alone: false, by: t('DP-1.7-26', 'the forum') },
  { family: 'town-facts', words: t('DP-1.7-26', 'Facts about the towns'), steps: [], signals: ['town-facts'], alone: false, by: t('DP-1.7-26', 'the source') },
];

/** one step of one run, the newest run first (run-data.ts readStepFacts) */
export interface StepFact { step: string; state: string; skip_reason: string | null; detail: string | null; finished_at?: string | null }
/** one axis of a run's signals document, and the document (run_document kind 'signals', the runner's signals.json) */
export interface SignalAxis { axis: string; state: 'gathered' | 'walled' | 'missing'; count: number; date: string | null; reason: string | null }
export interface SignalDoc { at: string; axes: SignalAxis[] }
export type Signal = 'gathered' | 'walled' | 'missing' | 'left-out' | 'not-needed';
export const SIGNAL_WORDS: Record<Signal, string> = {
  gathered: t('DP-1.7-26', 'Gathered'), walled: t('DP-1.7-26', 'Walled'), missing: t('DP-1.7-26', 'Missing'),
  'left-out': t('DP-1.7-26', 'Left out'), 'not-needed': t('DP-1.7-26', 'Not needed'),
};
export const SIGNAL_LINES = {
  walledBy: t('DP-1.7-26', 'Walled by'),
  lastWalled: t('DP-1.7-26', 'The last try was walled by'),
  found: t('DP-1.7-26', 'found'),
  read: t('DP-1.7-26', 'Read'),
  never: t('DP-1.7-26', 'No run has looked for it yet.'),
  short: t('DP-1.7-26', 'Part of this is still missing'),
  none: t('DP-1.7-26', 'The last run found none.'),
  notNeeded: t('DP-1.7-26', 'This business does not need it.'),
  noTown: t('DP-1.7-26', 'No town is named for this business, so there are no town facts to read.'),
  noTownStep: t('DP-1.7-26', 'Not read yet: no step of a run gathers town facts.'),
  notAlone: t('DP-1.7-29', 'It cannot be gathered on its own yet.'),
  runActive: t('DP-1.7-29', 'A run is active, so the Gather buttons are off.'),
  inPart: t('DP-1.7-26', 'Gathered in part'),
  webSearch: t('DP-1.7-26', 'Read from a web search, not from Google'),
  bingNumbers: t('DP-1.7-26', "Bing's search numbers only, not what its results show"),
};

const BY_HAND = t('DP-1.7-26', 'Not read yet: Google and maps stop programs. We read this by hand.');
/** why the engine's own rule leaves a source out (schemas/engine-parts.json, betaSteps and beta off), in the tile's words; the test holds every name here to that table */
export const LEFT_WHY: Record<string, string> = {
  serp: BY_HAND, maps: BY_HAND, reviews: BY_HAND,
  trends: t('DP-1.7-26', 'Not read yet: the seasons come from Google, which stops programs.'),
  ai: t('DP-1.7-26', 'Not read yet: assistants are asked by a person, not by a program.'),
  ads: t('DP-1.7-26', 'Not read yet: ads are found on Google, which stops programs.'),
  index: t('DP-1.7-26', 'Not read yet: it comes from the search engines, which stop programs.'),
  social: t('DP-1.7-26', 'Not read yet: the profiles are found through Google, which stops programs.'),
  forums: t('DP-1.7-26', 'Not read yet: Reddit is not part of the beta.'),
};
/** the words of the engine's rule; a tile left out for another reason keeps the general line */
const RULE = /not read by a program|not run by a program|not in the beta|engine-parts|^(beta|source-ruled)$/i;
const leftLine = (family: string, raw: string): string => (RULE.test(raw) ? LEFT_WHY[family] ?? PLAIN.leftOut : PLAIN.leftOut);

/** the families whose only missing part is a source the rule leaves out: nothing of theirs is called still missing */
const ONLY_LEFT = ['serp', 'trends', 'maps', 'reviews', 'ai', 'ads', 'index', 'social'];
/** the database's line about what is short (lib-board.mjs) said in a few words; null = only a left out source is behind it */
const LACKS: Record<string, (short: string) => string | null | undefined> = {
  demand: s => (/services have under/.test(s) ? t('DP-1.7-26', 'Some services have too few search phrases') : /source kinds/.test(s) ? null : undefined),
  bing: s => (/(?<!\d)[1-9]\d* seeds skipped/.test(s) ? t('DP-1.7-26', 'Some search words were not looked up') : /count not read/.test(s) ? null : undefined),
  competitors: s => (/named competitors/.test(s) ? t('DP-1.7-26', 'Fewer competitors than we need') : undefined),
  speed: s => (/CrUX 0 rows/.test(s) ? t('DP-1.7-26', 'No speed numbers from real visitors') : /CrUX/.test(s) ? t('DP-1.7-26', 'Not enough speed tests yet') : undefined),
  authority: s => (/in the link data/.test(s) ? t('DP-1.7-26', 'Not every site is in the link data') : undefined),
  'site-phrases': s => (/ of \d|no page found/.test(s) ? t('DP-1.7-26', 'The site does not hold every top search yet') : undefined),
};
function lacksOf(family: string, row: FamilyRow | undefined): string | null {
  // a row that is fine carries a short line too (the engine's detail): only a gap is called one
  if (!row?.short || /^(OK|NOT BUILT|CANNOT CHECK|NOT APPLICABLE)$/.test(row.state) || ONLY_LEFT.includes(family)) return null;
  const said = LACKS[family]?.(row.short);
  return said === undefined ? SIGNAL_LINES.short : said;
}

/** a reason that names a wall: a robot check, a sign-in, a refusal (403, 429) or no way in from the right country */
const WALL = /captcha|robot|unusual traffic|sign[- ]?in|log[- ]?in|consent wall|\b(403|429)\b|rate[- ]?limit|forbidden|access denied|refused|walled|no US exit/i;
const BARRED = (reason: string): boolean => /left out/i.test(reason) || plainReason(reason) === PLAIN.leftOut;
const SETTLED = ['done', 'skipped', 'blocked', 'failed'];
/** the newest settled fact of each step of an axis; a step kept from an earlier run (skipped 'held') says nothing new, so the older fact stands */
function newestOf(steps: string[], facts: StepFact[]): StepFact[] {
  const seen = new Map<string, StepFact>();
  for (const f of facts) if (steps.includes(f.step) && !seen.has(f.step) && SETTLED.includes(f.state) && f.skip_reason !== 'held') seen.set(f.step, f);
  return [...seen.values()];
}
/** the newest step of any run that holds this axis: done (not in part), else kept from an earlier run; a plan or an approval holds no data */
function holding(axis: Axis, facts: StepFact[]): StepFact | undefined {
  const mine = facts.filter(f => axis.steps.includes(f.step) && !/^approve-|-plan$|^ai-(prompt|lock)$/.test(f.step));
  return mine.find(f => f.state === 'done' && !/^(PARTIAL|BLOCKED)/.test(f.detail ?? '')) ?? mine.find(f => f.state === 'skipped' && f.skip_reason === 'held');
}
const reasonOf = (f: StepFact): string => (f.detail ?? f.skip_reason ?? '').replace(/^(BLOCKED|PARTIAL):\s*/, '');
const wallName = (reason: string, by: string): string => (/google maps/i.test(reason) ? t('DP-1.7-26', 'Google Maps') : [['Google', /google/i], ['Bing', /bing/i], ['Yelp', /yelp/i], ['Zillow', /zillow/i], ['Facebook', /facebook/i], ['Instagram', /instagram/i]].find(([, re]) => (re as RegExp).test(reason))?.[0] as string | undefined) ?? by;
const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
const day = (value: string | null | undefined): string | null => { const d = value ? new Date(value) : null; return d && !Number.isNaN(d.getTime()) ? DAY.format(d) : null; };

/** the runner writes a source in small letters (google, instagram): a known name as it is written */
const named = (who: string): string => wallName(who, who);
/** an axis name of signals.json without spaces and marks ("competitors' pages" = competitors-pages) */
const axisKey = (name: string): string => name.toLowerCase().replace(/[^a-z]+/g, '-');
/** a signals reason without the runner's state and step in front of it */
const plain = (reason: string): string => reason.replace(/^(?:(?:SKIPPED|BLOCKED|FAILED|WAITING|PARTIAL)(?:\s*\([\w-]+\))?:\s*)+/, '');

/** what the signals documents (newest first) say of one tile: per axis the newest word, and the newest count above 0, so a later empty run never takes a count away. Null when no document names the tile. */
function heldSignals(axis: Axis, docs: SignalDoc[]) {
  const per = axis.signals.flatMap(name => {
    const said = docs.flatMap(d => d.axes.filter(a => axisKey(a.axis) === name));
    return said.length ? [{ last: said[0]!, kept: said.find(a => a.count > 0) }] : [];
  });
  if (!per.length) return null;
  const lasts = per.map(p => ({ ...p.last, reason: plain(p.last.reason ?? '') }));
  const walled = lasts.find(a => /walled by /i.test(a.reason));
  const found = per.find(p => p.kept)?.kept;   // the first of the tile's axes that holds a count: unlike things are never added
  const empty = lasts.filter(a => a.state !== 'gathered' && a.reason);
  return {
    count: found?.count ?? 0,
    date: found?.date ?? null,
    wallBy: walled ? named(/walled by ([^:]+)/i.exec(walled.reason)![1]!.trim()) : null,
    walled: empty.find(a => a.state === 'walled')?.reason.replace(/^walled by ([^:]+)/i, (_, who: string) => named(who.trim())).replace(/^walled: /i, '') ?? null,
    barred: empty.find(a => BARRED(a.reason))?.reason ?? null,
    why: empty.find(a => a.state !== 'walled' && !BARRED(a.reason))?.reason ?? null,
  };
}

export interface SignalTile extends Tile {
  words: string; signal: Signal; word: string; line: string; more: string | null; raw: string | null; lacks: string | null;
  button: null | { family: string; label: string; name: string }; noButton: string | null;
}

const ran = (facts: StepFact[], step: string) => facts.find(f => f.step === step && (f.state === 'done' || (f.state === 'skipped' && f.skip_reason === 'held')) && !/^(PARTIAL|BLOCKED)/.test(f.detail ?? ''));
/** the two tiles whose source was read only in part: the results (a web search stood in for Google) and Bing (keyword numbers, no results page) */
function partOf(family: string, facts: StepFact[], signal: Signal): { line: string; at: string | null | undefined } | null {
  if (family === 'serp') {
    if (ran(facts, 'capture-collect')) return null;
    const web = ran(facts, 'web-read');
    // no web-read on record: Google left unread and something still held is not Google's either
    const unread = signal === 'gathered' && facts.find(f => f.step === 'capture-collect' && f.state === 'skipped' && BARRED(f.detail ?? f.skip_reason ?? ''));
    return web || unread ? { line: SIGNAL_LINES.webSearch, at: web ? web.finished_at : null } : null;
  }
  if (family === 'bing' && signal === 'gathered' && !ran(facts, 'index-import')) {
    const numbers = ran(facts, 'demand-bing');
    return numbers ? { line: SIGNAL_LINES.bingNumbers, at: numbers.finished_at } : null;
  }
  return null;
}
const counted = (row: FamilyRow | undefined): boolean => (row?.have ?? 0) > 0;

/** every axis, whatever the run has written: the runner's signals documents first, else its row (the newest read the database keeps) and the step facts of every run. A count that is held is shown, whatever a later run met. */
export function signalsView(rows: FamilyRow[], facts: StepFact[], open: string[] = [], docs: SignalDoc[] = [], noTown = false): SignalTile[] {
  const newestFirst = [...docs].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return AXES.map((axis, i) => {
    const row = rows.find(r => r.family === axis.family);
    const tile = tilesView([row ?? { family: axis.family, n: i + 1, state: 'UNKNOWN', have: null, of: null, fixedBy: axis.steps, short: null, detail: null }], open)[0]!;
    const trouble = newestOf(axis.steps, facts).filter(f => f.state !== 'done').map(reasonOf).filter(Boolean);
    const wall = trouble.find(r => WALL.test(r) && !BARRED(r));
    const barred = trouble.find(r => BARRED(r));
    const why = trouble.find(r => !WALL.test(r) && !BARRED(r));
    const held = heldSignals(axis, newestFirst);
    const has = held ? undefined : holding(axis, facts);
    let signal: Signal, line: string, more: string | null = null, raw: string | null = null;
    if (/^NOT.APPLICABLE$/.test(row?.state ?? '')) { signal = 'not-needed'; line = SIGNAL_LINES.notNeeded; }
    else if (held && held.count > 0) {
      signal = 'gathered';
      line = [`${held.count} ${SIGNAL_LINES.found}`, day(held.date)].filter(Boolean).join(', ');
      tile.bar = { have: 0, of: 0, pct: 0 };   // the database's bar counts other things than the document's count
      more = held.wallBy ? `${SIGNAL_LINES.lastWalled} ${held.wallBy}.` : null;
    }
    else if (row && ((row.have ?? 0) > 0 || row.state === 'OK')) {
      signal = 'gathered';
      const count = (row.have ?? 0) > 0 ? (row.of ? `${row.have} ${TILE_WORDS.of} ${row.of}` : `${row.have} ${SIGNAL_LINES.found}`) : null;
      const on = day(row.read_on ?? row.written_at);
      line = count ? [count, on].filter(Boolean).join(', ') : [SIGNAL_LINES.read, on].filter(Boolean).join(' ');
      const by = held?.wallBy ?? (wall ? wallName(wall, axis.by) : null);
      more = by ? `${SIGNAL_LINES.lastWalled} ${by}.` : null;
    }
    else if (has) {
      signal = 'gathered';
      line = [SIGNAL_LINES.read, day(has.finished_at)].filter(Boolean).join(' ');
      more = wall ? `${SIGNAL_LINES.lastWalled} ${wallName(wall, axis.by)}.` : null;
    }
    else if (held?.walled) { signal = 'walled'; line = `${SIGNAL_LINES.walledBy} ${held.wallBy ?? wallName(held.walled, axis.by)}`; raw = held.walled; }
    else if (held?.barred && !held.why) { signal = 'left-out'; raw = held.barred; line = leftLine(axis.family, raw); }
    else if (held) { signal = 'missing'; raw = held.why; line = raw ? plainReason(raw) : SIGNAL_LINES.none; }
    else if (wall) { signal = 'walled'; line = `${SIGNAL_LINES.walledBy} ${wallName(wall, axis.by)}`; raw = wall; }
    else if (barred && !why) { signal = 'left-out'; raw = barred; line = leftLine(axis.family, raw); }
    else { raw = why ?? row?.missing ?? null; line = raw ? plainReason(raw) : SIGNAL_LINES.never; signal = line === PLAIN.leftOut ? 'left-out' : 'missing'; if (raw && signal === 'left-out') line = leftLine(axis.family, raw); }
    // the runner says it itself: no step gathers town facts, so nothing of a run "did not finish"; they are not read yet
    if (axis.family === 'town-facts' && signal === 'missing' && /no step of pipeline\.json gathers/.test(raw ?? '')) { signal = 'left-out'; line = SIGNAL_LINES.noTownStep; more = null; }
    // a business that names no town has no town facts to read: nothing is missing
    if (noTown && axis.family === 'town-facts' && signal !== 'gathered') { signal = 'not-needed'; line = SIGNAL_LINES.noTown; raw = null; more = null; }
    let word = SIGNAL_WORDS[signal];
    // what was really read: a web search is not Google, and Bing's keyword numbers are not what Bing shows
    const real = signal === 'not-needed' ? null : partOf(axis.family, facts, signal);
    if (real) {
      signal = 'gathered'; word = SIGNAL_LINES.inPart; raw = null;
      line = [real.line, day(row?.read_on ?? row?.written_at ?? real.at)].filter(Boolean).join(', ');
    }
    if (signal === 'gathered' && (real || (!counted(row) && /^Read/.test(line)))) tile.bar = { have: 0, of: 0, pct: 0 };
    const lacks = signal === 'gathered' ? lacksOf(axis.family, row) : null;
    const wanted = signal === 'missing' || lacks !== null;
    return {
      ...tile, words: axis.words, signal, word, line, more, lacks, raw: raw ? cutPaths(raw) : null,
      button: wanted && axis.alone ? { family: axis.family, label: GATHER_WORD, name: `${GATHER_WORD}: ${axis.words}` } : null,
      noButton: signal === 'missing' && !axis.alone ? SIGNAL_LINES.notAlone : null,
    };
  });
}
