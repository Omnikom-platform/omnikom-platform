// The results of a run in words, at the top of the run screen (DP-1.7-30): who the business is, its competitors, what to do, the PDF and the site.
// Plain functions of the run's rows. Nothing is invented: a field that is not there is left out, and a part that is not there yet says why.
import { t } from '../../plan';
import FIXES from '../../../../../skills/programmatic-enterprise-web-performance/client-copy/fixes.json';
import { isActive, plainReason, stepLabel, type DocRow, type RunRow, type StepRow } from './run-view';
import type { RunData } from './run-data';

/** the one table of what each part reads: document names (the run writer's <step>/<path>) and kinds, and the step each part waits for */
export const FILES = {
  business: ['intake/business.json', 'classify/business.json', 'approve-business/approved/business.json'],   // merged, the later wins
  read: ['business-read/business-read.json'],
  competitors: ['approve-competitors/approved/competitors.json', 'rivals-check/research/competitors-checked.json', 'rivals-check/research/competitors-proposed.json', 'competitors/research/competitors.json'],   // the first that is there
  checked: ['rivals-check/research/competitors-checked.json'],
  todo: ['audit-writer/writer.json', 'analysis-judge/analysis.checked.json', 'analysis-judge/analysis.json'],   // the first that holds a row
} as const;
export const KINDS = { pdf: 'client-copy-pdf', site: 'site-preview', picture: 'site-picture', zip: 'site-zip' } as const;
export const STEPS = { who: 'business-read', competitors: 'rivals-check', pdf: 'client-copy-pdf' } as const;
/** the only host a site address is a link on */
export const PREVIEW_HOST = '.omnikom-app-staging.pages.dev';
export const MAX_ROWS = 10;
export const MAX_PICTURES = 5;

export const WORDS = {
  results: t('DP-1.7-30', 'Results'),
  who: t('DP-1.7-30', 'Who this business is'), competitors: t('DP-1.7-30', 'Its competitors'), todo: t('DP-1.7-30', 'What to do'), pdf: t('DP-1.7-30', 'The PDF'), site: t('DP-1.7-30', 'The site'),
  trade: t('DP-1.7-30', 'Trade'), name: t('DP-1.7-30', 'Name'), places: t('DP-1.7-30', 'Places'), sells: t('DP-1.7-30', 'What it sells'),
  source: t('DP-1.7-30', 'Source:'), fromSite: t('DP-1.7-30', 'the site'), fromPerson: t('DP-1.7-30', 'typed by a person'), page: t('DP-1.7-30', 'Page:'),
  noRivals: t('DP-1.7-30', 'No competitors were found'), noReport: t('DP-1.7-30', 'The list comes with the report. The report is not written yet.'),
  leftOut: t('DP-1.7-30', 'Left out'), kept: t('DP-1.7-30', 'Kept from an earlier run and not sent again'), stopped: t('DP-1.7-30', 'Stopped:'),
  noResult: t('DP-1.7-30', 'The step ended and sent no result'), before: t('DP-1.7-30', 'Not made: the run stopped before this step'), notMade: t('DP-1.7-30', 'Not made by this run'),
  waits: t('DP-1.7-30', 'Waits for'), waitsSite: t('DP-1.7-30', 'Waits for the site to be built'),
  from: t('DP-1.7-30', 'From the run of'), wasChecked: t('DP-1.7-30', 'was checked'), wereChecked: t('DP-1.7-30', 'were checked'),
  directories: t('DP-1.7-30', 'directories, not competitors'), noneKept: t('DP-1.7-30', 'none was kept'),
  newerFailed: t('DP-1.7-30', 'A newer run did not finish. These are the results of'), newerGoing: t('DP-1.7-30', 'A newer run is still going. These are the results of'),
  noneDone: t('DP-1.7-30', 'No run has finished yet. These are the results made so far.'), whole: t('DP-1.7-30', 'Open the whole run'), unread: t('DP-1.7-30', 'The results could not be read.'),
  beforeLive: t('DP-1.7-30', 'Before this site can go live:'),
  home: t('DP-1.7-30', 'Home'), teamOne: t('DP-1.7-30', 'One more point for our team'), teamMany: t('DP-1.7-30', 'more points for our team'),
  oneWaits: t('DP-1.7-30', 'photo waits for a yes'), manyWait: t('DP-1.7-30', 'photos wait for a yes'), photosUnknown: t('DP-1.7-30', 'We do not know yet whether the photos were confirmed'),
  getPdf: t('DP-1.7-30', 'Get the file'), getSite: t('DP-1.7-30', 'Get the site files'), openSite: t('DP-1.7-30', 'Open the site'),
  onePage: t('DP-1.7-30', 'page built'), pages: t('DP-1.7-30', 'pages built'), picture: t('DP-1.7-30', 'Picture of the page'), noLink: t('DP-1.7-30', 'The file link could not be made'),
};
const STATES: Record<string, string> = {
  shown: t('DP-1.7-30', 'Checked: its site shows it'),
  'name-missing': t('DP-1.7-30', 'Its site does not show its name'),
  'no-answer': t('DP-1.7-30', 'Its site did not answer'),
  'not-found': t('DP-1.7-30', 'Its page was not found'),
  'http-error': t('DP-1.7-30', 'Its site could not be read'),
  'rate-limited': t('DP-1.7-30', 'Its site asked us to wait, so it is not checked'),
  'not-checked': t('DP-1.7-30', 'Not checked'),
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
/** a list, also when a file holds it as an object of rows */
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : Object.values(obj(v)));
export const sentence = (s: string) => s.replace(/^./, c => c.toUpperCase());
const idWords = (s: string) => sentence(s.replace(/[-_]+/g, ' '));
/** the newest document of one name (the rows come oldest first) */
const named = (docs: DocRow[], name: string) => [...docs].reverse().find(d => d.name === name);
const kindOf = (docs: DocRow[], kind: string) => [...docs].reverse().find(d => d.kind === kind);
const bodies = (docs: DocRow[], names: readonly string[]) => names.map(n => named(docs, n)).filter((d): d is DocRow => !!d).map(d => obj(Array.isArray(d.body) ? { rows: d.body } : d.body));

/** a body that is only a text holding JSON is read as that data, so no screen shows it as raw data */
export function asData(d: DocRow): DocRow {
  const o = obj(d.body), text = o.text;
  if (Object.keys(o).length !== 1 || typeof text !== 'string' || !/^\s*[[{]/.test(text)) return d;
  try { return { ...d, body: JSON.parse(text) }; } catch { return d; }
}

/** why a part is not there: the step it waits for, left out, or why it stopped */
export function partStatus(step: string, run: RunRow, steps: StepRow[]): string {
  const s = steps.find(x => x.step === step);
  if (s?.state === 'skipped') return s.skip_reason === 'held' ? WORDS.kept : WORDS.leftOut;
  if (s?.state === 'blocked' || s?.state === 'failed') {
    return s.detail ? plainReason(s.detail) : WORDS.stopped + ' ' + stepLabel(step);
  }
  if (s?.state === 'done') return WORDS.noResult;
  if (run.state === 'failed' || run.state === 'cancelled' || run.state === 'blocked') return WORDS.before;
  if (run.state === 'done') return WORDS.notMade;
  return WORDS.waits + ' ' + stepLabel(step);
}

export interface Fact { label: string; value: string; source: string | null }
export function whoFacts(docs: DocRow[]): Fact[] {
  const b: Obj = Object.assign({}, ...bodies(docs, FILES.business));
  const file = bodies(docs, FILES.read)[0] ?? {};
  const offer = obj(obj(file.read).offer ?? file.offer), row = obj(list(offer.rows)[0]);
  const from = (field: string): string | null => {
    const said = str(obj(b.sources)[field]);
    if (said) return said;
    const p = str(obj(b.provenance)[field]);
    return p === 'site' ? WORDS.fromSite : p === 'owner' || p === 'delegated' ? WORDS.fromPerson : null;
  };
  const places = list(b.locations).flatMap(l => (typeof l === 'string' ? [l] : [str(obj(l).name), ...list(obj(l).serviceArea).map(str)]));
  const towns = [...new Set((places.filter(Boolean).length ? places : list(obj(b.rankTracking).locations)).map(str).filter(Boolean))];
  const sells = str(offer.value) || str(b.offer) || list(b.services).map(x => str(x) || str(obj(x).name)).filter(Boolean).join(', ');
  return [
    { label: WORDS.trade, value: str(b.kind), source: from('kind') },
    { label: WORDS.name, value: str(b.businessName) || str(b.name), source: from(str(b.businessName) ? 'businessName' : 'name') },
    { label: WORDS.places, value: towns.join('; '), source: from('locations') },
    { label: WORDS.sells, value: sells, source: str(offer.value) ? str(row.from) || str(row.file) || null : from('offer') },
  ].filter(f => f.value);
}

export interface Rival { name: string; site: string | null; why: string | null; state: string | null }
// a file with no list of rows gives only what is itself a row: its own notes are never taken for competitors
const rowsOf = (body: Obj): Obj[] => {
  const own = body.rows ?? body.competitors;
  return own === undefined ? list(body).map(obj).filter(r => r.name || r.domain || r.handle) : list(own).map(r => (typeof r === 'string' ? { name: r } : obj(r)));
};
const keyOf = (r: Obj) => (str(r.domain) || str(r.handle) || str(r.name)).toLowerCase();
const stateOf = (r: Obj) => str(r.state) || /(?:^|; )state ([a-z-]+):/.exec(str(r.note))?.[1] || '';
/** a note's own marks, never why a competitor counts: the check's state, the file it was read from, and a bare search with its day */
const NOTE_MARK = /^(state |from \S+\.(json|md)$|web search, \d{4}-\d{2}-\d{2}$)/;
const whyOf = (s: string): string => s.split('; ').filter(p => !NOTE_MARK.test(p)).join('; ');
/** what the last run's signed list holds, as the competitors box takes it: the site, else the name */
export const approvedRivals = (docs: DocRow[]): string[] => rowsOf(bodies(docs, [FILES.competitors[0]])[0] ?? {}).map(r => str(r.domain) || str(r.name)).filter(Boolean);
/** null = no competitors file yet; [] = a file with no rows */
export function rivals(docs: DocRow[]): Rival[] | null {
  const body = bodies(docs, FILES.competitors)[0];
  if (!body) return null;
  const checked = new Map(rowsOf(bodies(docs, FILES.checked)[0] ?? {}).map(r => [keyOf(r), stateOf(r)]));
  return rowsOf(body).map(r => {
    const state = stateOf(r) || checked.get(keyOf(r)) || '';
    return { name: str(r.name) || str(r.handle) || str(r.domain), site: str(r.domain) || str(r.site) || str(r.url) || null, why: whyOf(str(r.why) || str(r.note)) || null, state: state ? STATES[state] ?? idWords(state) : null };
  }).filter(r => r.name);
}

/** none was approved: how many were looked at, their names and what they were; null when nothing was checked */
export function lookedAt(docs: DocRow[]): string | null {
  const rows = rowsOf(bodies(docs, FILES.checked)[0] ?? {});
  const names = rows.map(r => str(r.name) || str(r.domain)).filter(Boolean);
  if (!names.length) return null;
  const all = rows.every(r => /marketplace|director|aggregator/i.test(str(r.kind)));
  return names.length + ' ' + (names.length === 1 ? WORDS.wasChecked : WORDS.wereChecked) + ' (' + names.slice(0, 6).join(', ') + '): ' + (all ? WORDS.directories : WORDS.noneKept);
}
const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' });
/** "From the run of <day>" for the file a part shows; null when the part has no dated file */
export function fromRun(d: DocRow | null | undefined): string | null {
  const at = d?.created_at ? new Date(d.created_at) : null;
  return at && !Number.isNaN(at.getTime()) ? WORDS.from + ' ' + DAY.format(at) : null;
}
export function partFiles(docs: DocRow[]) {
  const first = (names: readonly string[]) => names.map(n => named(docs, n)).find(Boolean);
  return {
    who: [...docs].reverse().find(d => ([...FILES.business, ...FILES.read] as string[]).includes(d.name)),
    competitors: first(FILES.competitors),
    todo: FILES.todo.map(n => named(docs, n)).find(d => d && todoRows(obj(d.body)).length),
    site: kindOf(docs, KINDS.site),
  };
}

export interface Todo { what: string; why: string | null; page: string | null }
/** the fix list's own sentence for each fix id (the report prints the same) */
const FIX_WORDS = new Map(FIXES.map(f => [f.id, f.fix]));
/** the rows of one plan file that have something under their heading: a heading alone is not a row */
function todoRows(body: Obj): Todo[] {
  return list(body.plan).map(obj).map(r => {
    const why = str(r.why), fix = str(r.fix);
    // the model's own answer still holds pointers to files ({{file#path}}): such a reason is raw data and is left out
    return { what: str(r.what) || (fix ? FIX_WORDS.get(fix) ?? idWords(fix) : ''), why: why && !why.includes('{{') ? why : null, page: str(r.page) || null };
  }).filter(r => r.what && (r.why || r.page)).slice(0, MAX_ROWS);
}
/** [] = no plan file holds a written row yet */
export function todos(docs: DocRow[]): Todo[] {
  return bodies(docs, FILES.todo).map(todoRows).find(rows => rows.length) ?? [];
}

const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
/** the one line about which run the results are of; null when they are the newest run's own */
export function resultsLine(data: RunData): string | null {
  const { run, results } = data;
  if (!run) return null;
  if (!results) return run.state !== 'done' && !isActive(run.state) && (data.held ?? data.docs ?? []).length ? WORDS.noneDone : null;
  const at = new Date(results.run.finished_at ?? results.run.created_at);
  return (isActive(run.state) ? WORDS.newerGoing : WORDS.newerFailed) + ' ' + WHEN.format(at) + '.';
}
/** who the business is, in one line: what it is, where, what it sells */
export const whoLine = (docs: DocRow[]): string => whoFacts(docs).filter(f => f.label !== WORDS.name).map(f => sentence(f.value).replace(/\.+$/, '')).join('. ');

/** the words of the business's places as they are written, so a page's name keeps a town's capital */
export const placeWords = (docs: DocRow[]): string[] => whoFacts(docs).filter(f => f.label === WORDS.places).flatMap(f => f.value.split(/[^\p{L}\p{N}']+/u)).filter(Boolean);
/** a page's name from its address, as a person says it, never the path */
export function pageName(path: string, known: string[] = []): string {
  const last = path.replace(/(\/index)?\.html?$/, '').split('/').filter(Boolean).pop();
  if (!last) return WORDS.home;
  return sentence(last.split(/[-_]+/).map(w => known.find(k => k.toLowerCase() === w.toLowerCase()) ?? w).join(' '));
}

// the site step's own notes (factory/gen/from-run.mjs) as lines a person can act on: no file name and no code, one line each
type Note = [RegExp, (m: RegExpExecArray, name: (path: string) => string) => string[]];
const NOTES: Note[] = [
  [/^no logo:/, () => [t('DP-1.7-30', 'No logo was found')]],
  [/^not yet signed: (\d+) page/, m => [m[1] + ' ' + (m[1] === '1' ? t('DP-1.7-30', 'planned page is not signed yet') : t('DP-1.7-30', 'planned pages are not signed yet'))]],
  [/^the legal pages are drafts/, () => [t('DP-1.7-30', 'A person reads the legal pages, which are drafts')]],
  [/^no legal drafts:/, () => [t('DP-1.7-30', 'The legal pages have no draft yet')]],
  [/^left out of the site: (\S+) \((.*)\)$/, (m, name) => [t('DP-1.7-30', 'The page') + ' ' + name(m[1]!) + ' ' + (CODE.test(m[2]!) ? t('DP-1.7-30', 'is left out') : t('DP-1.7-30', 'is left out:') + ' ' + m[2]!)]],
  [/^sent on \(301\): (\S+) to (\S+)$/, (m, name) => [t('DP-1.7-30', 'The old page') + ' ' + name(m[1]!) + ' ' + t('DP-1.7-30', 'leads on to') + ' ' + name(m[2]!)]],
  [/^opening hours are not shown/, () => [t('DP-1.7-30', 'Opening hours are not shown: no days are named')]],
  [/^legal lines to answer before the site goes live: (.*)$/, m => m[1]!.split(' | ').map(q => q.replace(/\s*Its words file records no yes of both$/, ''))],
  [/^a draft: the site is noindex/, () => [t('DP-1.7-30', 'Search engines do not list it, and its form sends nothing until an address for leads is given')]],
  [/^the writer failed on (\d+) page/, m => [t('DP-1.7-30', 'Pages whose words could not be written:') + ' ' + m[1]]],
  [/^legal text of (\S+) is not on the site/, (m, name) => [t('DP-1.7-30', 'The legal text is not complete on the page') + ' ' + name(m[1]!)]],
  [/^read for fair housing[^:]*: (\S+)/, (m, name) => [t('DP-1.7-30', 'A person checks the fair housing words of the page') + ' ' + name(m[1]!)]],
  [/^the logo and colours of the site were not read/, () => [t('DP-1.7-30', 'The logo and colours of the current site were not read')]],
  [/^(notes on the legal drafts|no section where there is nothing to show)/, () => []],
];
/** a file name or code: a line with no words of its own that holds one is for our team, not for this screen */
const CODE = /\.(json|md|mjs|js|ts|html?|png|jpe?g|svg|tsv|txt|ya?ml|env|zip)\b|[\\/{}<>[\]=_|`$]|\(\d{3}\)|\(s\)|\b[A-Z]{1,4}-[A-Z0-9]{2,}\b|\b[a-z]+[A-Z]\w*|\bE[A-Z]{4,}\b|Error\b|\bexit \d/;
export interface BeforeLive { lines: string[]; team: string[] }
/** the notes of the site step: the lines a person reads, and the raw ones that are only for our team */
export function beforeLive(notes: string[], known: string[] = []): BeforeLive {
  const name = (path: string) => pageName(path, known);
  const raw = [...new Set(notes.flatMap(n => n.split('\n')).map(s => s.trim()).filter(Boolean))];
  // a page that is left out is not said a second time as a page that leads on; the unsigned pages are counted again as pages leave, and the later count stands
  const left = new Set(raw.map(l => /^left out of the site: (\S+) /.exec(l)?.[1]));
  const earlier = raw.filter(l => /^not yet signed:/.test(l)).slice(0, -1);
  const lines: string[] = [], team: string[] = [];
  for (const line of raw) {
    if (earlier.includes(line) || left.has(/^sent on \(301\): (\S+) /.exec(line)?.[1] ?? '')) continue;
    const found = NOTES.map(([re, words]) => { const m = re.exec(line); return m ? words(m, name) : null; }).find(x => x !== null);
    for (const said of found ?? [line]) {
      const one = said.trim().replace(/\.$/, '');
      if (CODE.test(one)) { if (!team.includes(line)) team.push(line); }
      else if (one && !lines.includes(one)) lines.push(one);
    }
  }
  return { lines, team };
}

export const pdfOf = (docs: DocRow[]): DocRow | null => [...docs].reverse().find(d => d.kind === KINDS.pdf && d.storage_path) ?? null;

export interface Site { pages: string | null; url: string | null; link: boolean; notes: string[]; photos: number | null; pictures: { id: string; page: string }[]; zip: string | null; built: boolean; sent: boolean }
export function previewLink(url: string): boolean {
  try { const u = new URL(url); return u.protocol === 'https:' && u.hostname.endsWith(PREVIEW_HOST) && !u.username; } catch { return false; }
}
export function siteOf(docs: DocRow[]): Site {
  const doc = kindOf(docs, KINDS.site), b = obj(doc?.body);
  const byPage = new Map(docs.filter(d => d.kind === KINDS.picture && d.storage_path).map(d => [d.name, d.id]));
  const pictures = [...byPage].slice(0, MAX_PICTURES).map(([page, id]) => ({ id, page }));
  const zip = [...docs].reverse().find(d => d.kind === KINDS.zip && d.storage_path)?.id ?? null;
  const n = Number(b.pages), url = str(b.url) || null;
  const notes = (typeof b.note === 'string' ? [b.note] : list(b.note)).map(str).filter(Boolean);
  const pages = n > 0 ? n + ' ' + (n === 1 ? WORDS.onePage : WORDS.pages) : null;
  // the site step passes on how many photos wait for a yes: a whole number, else we do not know
  const photos = typeof b.photos_unconfirmed === 'number' && Number.isInteger(b.photos_unconfirmed) && b.photos_unconfirmed >= 0 ? b.photos_unconfirmed : null;
  return { pages, url, link: !!url && previewLink(url), notes, photos, pictures, zip, built: !!(pages || url || zip || pictures.length), sent: !!(doc || zip || pictures.length) };
}

/** the line beside the site about its photos; nothing when none waits */
export const photosLine = (n: number | null): string | null => (n === null ? WORDS.photosUnknown : n === 0 ? null : n + ' ' + (n === 1 ? WORDS.oneWaits : WORDS.manyWait));

/** one signed link per picture; a picture whose link fails is left out */
export async function loadPictures(ids: string[], link: (id: string) => Promise<string>, put: (id: string, url: string) => void): Promise<void> {
  await Promise.all(ids.map(async id => { try { put(id, await link(id)); } catch { /* left out */ } }));
}
