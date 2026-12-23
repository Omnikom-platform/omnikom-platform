// The results of a run in words at the top of the run screen (DP-1.7-30). Made-up business: Harbour Bakery.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { RunData } from './run-data';
import type { DocRow, RunState, StepState } from './run-view';
import { cutPaths, plainReason } from './run-view';
import { ResultsView } from './RunResults';
import { asData, loadPictures, previewLink, rivals, siteOf, todos } from './run-results';
import { whatOf, type RunOrder } from './run-order';

let n = 0;
const doc = (name: string, body: unknown, kind = 'evidence', storage_path: string | null = null): DocRow => ({ id: 'd' + ++n, kind, name, step: name.split('/')[0]!, body, storage_path, sha256: null });
const step = (s: string, state: StepState, detail: string | null = null) => ({ step: s, station: 'site', part: null, state, skip_reason: null, detail });
const data = (docs: DocRow[], steps: ReturnType<typeof step>[] = [], state: RunState = 'running'): RunData => ({ run: { id: 'r', state, waiting_for: null, error: null, created_at: '', started_at: null, finished_at: null }, steps, docs });
const html = (d: RunData, pictures: Record<string, string> = {}) => renderToStaticMarkup(<ResultsView data={d} pictures={pictures} note={null} onFile={() => {}} />);
const text = (d: RunData) => html(d).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');

const full = () => [
  doc('intake/business.json', { businessName: 'Harbour Bakery', locations: [{ name: 'Portland, ME', serviceArea: ['Saco, ME'] }], provenance: { businessName: 'site' } }),
  doc('classify/business.json', { businessName: 'Harbour Bakery', kind: 'neighbourhood bakery', sources: { kind: 'harbour.example/about' }, locations: [{ name: 'Portland, ME', serviceArea: ['Saco, ME'] }], provenance: { businessName: 'site' } }),
  doc('business-read/business-read.json', { read: { offer: { value: 'bread and cakes', rows: [{ quote: 'we bake', from: 'harbour.example/menu' }] } } }),
  doc('rivals-check/research/competitors-checked.json', { rows: [{ name: 'Quay Loaves', domain: 'quayloaves.example', note: 'same town, same bread; state shown: page shows Quay Loaves; from competitors-checked.json' }] }),
  doc('audit-writer/writer.json', { plan: [{ fix: 'page-titles', why: 'Your home page has no town in its title', page: 'Home' }] }),
  doc('client-copy-pdf/client-copy/audit.pdf', null, 'client-copy-pdf', 'ws/a.pdf'),
  doc('/about', null, 'site-picture', 'ws/about.png'),
  doc('site.zip', null, 'site-zip', 'ws/site.zip'),
  doc('site', { url: 'https://harbour.omnikom-app-staging.pages.dev/', pages: 12, note: ['noindex is on'] }, 'site-preview'),
];

describe('the results of a run', () => {
  it('shows each part in words, with its source', () => {
    const t = text(data(full(), [], 'done'));
    for (const want of ['Who this business is', 'neighbourhood bakery', 'Source: harbour.example/about', 'Harbour Bakery', 'Source: the site', 'Portland, ME; Saco, ME', 'bread and cakes', 'Source: harbour.example/menu',
      'Its competitors', 'Quay Loaves', 'quayloaves.example', 'same town, same bread', 'Checked: its site shows it', 'What to do', 'Page titles', 'no town in its title', 'Page: Home',
      'The PDF', 'Get the file', 'The site', '12 pages', 'Get the site files', 'Open the site', 'Noindex is on']) expect(t).toContain(want);
    expect(t).not.toContain('state shown');
    expect(t).not.toContain('{');
  });
  it('says which step each part waits for when nothing has come back', () => {
    const t = text(data([], [], 'queued'));
    for (const want of ['Waits for Reading what the business does', 'Waits for Check of the competitors', 'The list comes with the report. The report is not written yet.', 'Waits for Report PDF', 'Waits for the site to be built']) expect(t).toContain(want);
  });
  it('draws nothing with no run', () => { expect(html({ run: null, steps: [], docs: [] })).toBe(''); });
  it('one left out and one stopped say so, and the others show', () => {
    const t = text(data(full().filter(d => !/competitors|writer/.test(d.name)), [step('rivals-check', 'skipped'), step('audit-writer', 'blocked', 'BLOCKED: the plan was refused twice | unblocks: read it')]));
    expect(t).toContain('Left out');
    expect(t).toContain('The list comes with the report. The report is not written yet.');
    expect(t).not.toContain('refused twice');
    expect(t).not.toContain('unblocks');
    expect(t).toContain('bread and cakes');
  });
  it('bears lists as objects, empty lists, 0 rows and a file of an older run', () => {
    const t = text(data([
      doc('intake/business.json', { name: 'Harbour Bakery', locations: { a: { name: 'Saco, ME' } } }),
      doc('rivals-check/research/competitors-checked.json', { rows: {} }),
      doc('audit-writer/writer.json', {}),
      doc('analysis-judge/analysis.json', { plan: [] }),
    ], [], 'done'));
    expect(t).toContain('Harbour Bakery');
    expect(t).toContain('Saco, ME');
    expect(t).not.toContain('Trade');
    expect(t).not.toContain('Source:');
    expect(t).toContain('No competitors were found');
    expect(t).toContain('The list comes with the report. The report is not written yet.');
    expect(t).toContain('Not made by this run');
  });
  it('never shows raw data as a competitor, and never the engine\'s own state words', () => {
    const wrapped = asData(doc('competitors/research/competitors.json', { text: '{"competitors":[{"name":"Quay Loaves","url":"https://quay.example"}]}' }));
    expect(rivals([wrapped])).toEqual([{ name: 'Quay Loaves', site: 'https://quay.example', why: null, state: null }]);
    expect(rivals([doc('competitors/research/competitors.json', { by: 'a model', at: '2026-12-23' })])).toEqual([]);
    const order: RunOrder = { stations: [], steps: [{ id: 'page-plan', station: 'report', what: 'the page plan (plan/sitemap.json; summary.md); a changed business makes it BLOCKED, never FAILED', dependsOn: [] }], profileStep: 'x' };
    expect(whatOf(step('page-plan', 'done'), order)).toBe('the page plan (plan/sitemap.json; summary.md)');
  });
  it('leaves out a reason that still holds pointers, and keeps 10 rows', () => {
    const rows = todos([doc('analysis-judge/analysis.json', { plan: Array.from({ length: 12 }, (_, i) => ({ fix: 'fix-' + i, why: 'It has {{a.json#words}} words', page: 'Home' })) })]);
    expect(rows).toHaveLength(10);
    expect(rows[0]).toEqual({ what: 'Fix 0', why: null, page: 'Home' });
  });
  it('a row with nothing under its heading is not shown: with no other row the report is not written yet', () => {
    const docs = [doc('audit-writer/writer.json', {}), doc('analysis-judge/analysis.json', { plan: [{ fix: 'speed', why: 'Phone: {{psi/a.json#lcp}}.' }, { fix: 'picture-text', why: 'It scored {{psi/a.json#alt}}.' }] })];
    expect(todos(docs)).toEqual([]);
    const t = text(data(docs, [step('audit-writer', 'blocked', 'BLOCKED: refused')], 'blocked'));
    expect(t).toContain('The list comes with the report. The report is not written yet.');
    for (const head of ['Speed', 'Picture text', 'Speed up the phone page']) expect(t).not.toContain(head);
  });
  it('a written row shows what to do in the words of the fix list, why, and the page', () => {
    expect(todos([doc('audit-writer/writer.json', { plan: [{ fix: 'top-page', why: 'Buyers search for bread.', page: 'Home' }] })]))
      .toEqual([{ what: 'Build a page for what buyers search for most, first.', why: 'Buyers search for bread.', page: 'Home' }]);
  });
  it('a competitor says why it counts, never the file it came from', () => {
    const got = rivals([doc('approve-competitors/approved/competitors.json', { rows: [
      { name: 'Quay Loaves', domain: 'quayloaves.example', note: 'Sells bread next door.; state shown: page shows quay; from competitors-checked.json' },
      { name: 'Pier Buns', domain: 'pierbuns.example', note: 'web search, 2026-12-23; state shown: page shows pier; from competitors-checked.json' },
    ] })])!;
    expect(got.map(r => [r.name, r.site, r.why])).toEqual([['Quay Loaves', 'quayloaves.example', 'Sells bread next door.'], ['Pier Buns', 'pierbuns.example', null]]);
    expect(JSON.stringify(got)).not.toContain('.json');
  });
  it('links only our staging preview host over https; with no address no word about a link', () => {
    expect(previewLink('https://a.omnikom-app-staging.pages.dev/x')).toBe(true);
    for (const bad of ['http://a.omnikom-app-staging.pages.dev', 'https://a.other.pages.dev', 'https://omnikom-app-staging.pages.dev.evil.example', 'https://evil.example/?u=.omnikom-app-staging.pages.dev', 'javascript:alert(1)', '']) expect(previewLink(bad)).toBe(false);
    const other = html(data([doc('site', { url: 'https://evil.example/', pages: 1, note: '' }, 'site-preview')]));
    expect(other).not.toContain('href');
    expect(other).toContain('https://evil.example/');
    expect(other).toContain('1 page');
    const none = text(data([doc('/', null, 'site-picture', 'ws/h.png'), doc('site', { url: null, pages: 3, note: [] }, 'site-preview')]));
    expect(none).toContain('3 pages');
    expect(none).not.toMatch(/link|Open the site/i);
  });
  it('a site that stopped says why', () => {
    expect(text(data([doc('site', { url: null, pages: 0, note: ['no town is known'] }, 'site-preview')]))).toContain('Stopped: no town is known');
  });
  it('shows at most 5 pictures, each with its own link, and leaves a failed one out', async () => {
    const docs = Array.from({ length: 7 }, (_, i) => doc('/p' + i, null, 'site-picture', 'ws/p' + i));
    const ids = siteOf(docs).pictures.map(p => p.id);
    expect(ids).toHaveLength(5);
    const put = vi.fn();
    await loadPictures(ids.slice(0, 2), async id => { if (id === ids[1]) throw new Error('x'); return 'https://signed.example/' + id; }, put);
    expect(put.mock.calls).toEqual([[ids[0], 'https://signed.example/' + ids[0]]]);
    expect(html(data(docs), { [ids[0]!]: 'https://signed.example/a' })).toContain('<img src="https://signed.example/a" alt="Picture of the page P0"');
  });
});

// AUDIT-7AM mends (2026-12-23): no raw engine text, results from the newest run that has each file, what was checked
describe('the faults the owner would see', () => {
  const RAW = 'SKIPPED: the approved competitor list E:/Some Place/site-checks/harbour.example/.pewp/approved/competitors.json has no row with a domain: approve a list, or pass --domain';
  it('says one plain sentence per known cause, and an unknown cause did not finish', () => {
    expect(plainReason(RAW)).toBe('No competitor with a web address is listed yet.');
    expect(plainReason('SKIPPED: Maps is not in the beta (owner: later) (engine-parts.json)')).toBe('Left out by our own rule.');
    expect(plainReason('403 from https://www.angi.com')).toBe('The site refused us.');
    expect(plainReason('BLOCKED: waits for client-profile (WAITING) | unblocks: x')).toBe('Waits for Summary of the facts.');
    expect(plainReason('TypeError: x is not a function')).toBe('This part went wrong on our side.');
    expect(plainReason('exit 0 but evidence missing: E:/a b/c.json')).toBe('This part went wrong on our side.');
    expect(plainReason('zzz')).toBe('This part did not finish.');
    expect(cutPaths(RAW)).toContain('competitors.json has no row');
    expect(cutPaths(RAW)).not.toContain('E:');
    expect(cutPaths('read https://harbour.example/menu')).toBe('read https://harbour.example/menu');
  });
  it('the results never show the raw reason of a stopped step', () => {
    const t = text(data([], [step('business-read', 'blocked', RAW)], 'blocked'));
    expect(t).not.toContain('E:/');
    expect(t).toContain('No competitor with a web address is listed yet.');
  });
  it('takes each file from the newest run that has it, with its date', () => {
    const old = { ...doc('audit-writer/writer.json', { plan: [{ what: 'Name the town in the title', page: 'Home' }] }), created_at: '2026-12-20T10:00:00Z' };
    const t = text({ ...data([], [], 'queued'), held: [old] });
    expect(t).toContain('Name the town in the title');
    expect(t).toContain('From the run of Dec 20, 2026');
  });
  it('when none was approved says what was looked at', () => {
    const docs = [doc('approve-competitors/approved/competitors.json', { rows: [] }), doc('rivals-check/research/competitors-checked.json', { rows: [{ name: 'Angi', kind: 'marketplace' }, { name: 'Thumbtack', kind: 'marketplace' }] })];
    expect(text(data(docs))).toContain('2 were checked (Angi, Thumbtack): directories, not competitors');
  });
});

describe('the site notes are a short list a person can act on (AUDIT-7AM look 4)', () => {
  const note = ["no logo: plan/site.json names no file that is there and the run's snapshot holds no logo file",
    'not yet signed: 7 page(s) of the site (green is false in plan/site.json)',
    'the legal pages are drafts: a person reads them before the site goes live',
    'notes on the legal drafts for the staff: staff/legal-review.md',
    'left out of the site: /cookies/ (no text for it)',
    'legal lines to answer before the site goes live: What is the license number? | Have a licensed lawyer and the client approved this page? Its words file records no yes of both | Have a licensed lawyer and the client approved this page? Its words file records no yes of both',
    'a draft: the site is noindex and its form sends nothing until an address for leads is given'].join('\n');
  it('one line each, plain words, no file name and no line twice', () => {
    const h = html(data([doc('site', { url: null, pages: 9, note }, 'site-preview')], [], 'done'));
    expect(h).toContain('Before this site can go live:');
    const lines = [...h.matchAll(/<li data-note[^>]*>([^<]*)<\/li>/g)].map(m => m[1]!.replace(/&#x27;/g, "'"));
    expect(lines).toEqual([
      'No logo was found', '7 planned pages are not signed yet', 'A person reads the legal pages, which are drafts', 'The page Cookies is left out: no text for it',
      'What is the license number?', 'Have a licensed lawyer and the client approved this page?',
      'Search engines do not list it, and its form sends nothing until an address for leads is given',
    ]);
    expect(h).not.toMatch(/plan\/site\.json|green is false|legal-review|words file|noindex/);
    expect(h).not.toContain('Details for our team');
  });
  const lines = (h: string) => [...h.matchAll(/<li data-note[^>]*>([^<]*)<\/li>/g)].map(m => m[1]!.replace(/&#x27;/g, "'"));
  const site = (n: string, pages = 9) => html(data([doc('site', { url: null, pages, note: n, photos_unconfirmed: 0 }, 'site-preview')], [], 'done'));
  it('a page sent on is named, and is not said a second time when it is left out', () => {
    expect(lines(site('sent on (301): /cookies/ to /privacy/\nleft out of the site: /cookies/ (no text for it)\nsent on (301): /old-prices/ to /'))).toEqual(['The page Cookies is left out: no text for it', 'The old page Old prices leads on to Home']);
  });
  it('a note with no words of its own is shown only when it holds no file name and no code', () => {
    const h = site('opening hours are not shown: no fact names the days\nNo preview address: it did not answer.\nthe home page title of plan/site.json is only the business name\nThe site was not made: ENOENT <path>.\nthe logo is small');
    expect(lines(h)).toEqual(['Opening hours are not shown: no days are named', 'No preview address: it did not answer', 'The logo is small', '2 more points for our team']);
    expect(h).toContain('Details for our team');
    const [shown, details] = h.split('<details');
    expect(shown).not.toMatch(/plan\/site\.json|ENOENT/);
    expect(details).toContain('plan/site.json is only the business name');
    expect(details).toContain('ENOENT');
  });
  it('one such note is one more point, and a reason with a file name is not said', () => {
    expect(lines(site('left out of the site: /new/ (plan/site.json: 0 fact(s) of its own, a new page needs 2)\ntaken out of /about/: "x" says it without its limit (y)'))).toEqual(['The page New is left out', 'One more point for our team']);
  });
  it('two counts of unsigned pages are one line, the later', () => {
    expect(lines(site('not yet signed: 18 page(s) of the site (green is false in plan/site.json)\nnot yet signed: 1 page(s) of the site (green is false in plan/site.json)'))).toEqual(['1 planned page is not signed yet']);
  });
  it('the pages counted are the pages built, apart from the pages planned', () => {
    const h = site('not yet signed: 18 page(s) of the site (green is false in plan/site.json)', 17);
    expect(h).toContain('17 pages built');
    expect(lines(h)).toEqual(['18 planned pages are not signed yet']);
  });
});

describe('the pictures and the photos of the site (AUDIT-7AM look 5)', () => {
  const business = doc('intake/business.json', { businessName: 'Harbour Chimney', locations: [{ name: 'Chattanooga, TN' }] });
  const shot = (name: string) => doc(name, null, 'site-picture', 'ws/' + name.length + '.png');
  it('a caption is the page\'s name, never a path', () => {
    const shots = ['/', '/about/', '/chimney-cleaning-cost-chattanooga/', '/services/chimney-caps/'].map(shot);
    const h = html(data([business, ...shots, doc('site', { url: null, pages: 4 }, 'site-preview')], [], 'done'), Object.fromEntries(shots.map(s => [s.id, 'https://x/' + s.id])));
    expect([...h.matchAll(/<img[^>]*\/><span[^>]*>([^<]*)<\/span>/g)].map(m => m[1])).toEqual(['Home', 'About', 'Chimney cleaning cost Chattanooga', 'Chimney caps']);
    expect(h).toContain('alt="Picture of the page Home"');
  });
  const photos = (extra: object) => text(data([doc('site', { url: null, pages: 9, ...extra }, 'site-preview')], [], 'done'));
  it('says how many photos wait for a yes, nothing at 0, and that it does not know without a number', () => {
    expect(photos({ photos_unconfirmed: 3 })).toContain('3 photos wait for a yes');
    expect(photos({ photos_unconfirmed: 1 })).toContain('1 photo waits for a yes');
    expect(photos({ photos_unconfirmed: 0 })).not.toMatch(/waits? for a yes|photos were confirmed/);
    for (const extra of [{}, { photos_unconfirmed: null }, { photos_unconfirmed: '0' }, { photos_unconfirmed: 1.5 }, { photos_unconfirmed: -1 }]) expect(photos(extra)).toContain('We do not know yet whether the photos were confirmed');
  });
  it('a site that was not made says nothing about photos', () => {
    expect(text(data([doc('site', { url: null, pages: 0, note: 'The site was not made: no page at all in the plan.' }, 'site-preview')], [], 'done'))).not.toContain('photos');
  });
});

describe('the results come from the newest run that ended done (AUDIT-7AM look 4)', () => {
  const older = { id: 'r0', state: 'done' as RunState, waiting_for: null, error: null, created_at: '2026-12-22T10:00:00Z', started_at: null, finished_at: '2026-12-22T11:00:00Z' };
  const when = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(older.finished_at));
  const d = (state: RunState): RunData => ({ ...data([], [step('client-copy-pdf', 'failed')], state), held: full(), results: { run: older, steps: [] } });
  it('a later failed run says one line and never hides them', () => {
    const t = text(d('failed'));
    expect(t).toContain('A newer run did not finish. These are the results of ' + when + '.');
    expect(t).toContain('Get the file');
  });
  it('a later run that is going says so', () => {
    expect(text(d('running'))).toContain('A newer run is still going. These are the results of ' + when + '.');
  });
  it('a part the good run did not make is explained by that run, not by the newer one', () => {
    const t = text({ ...d('failed'), held: [] });
    expect(t).toContain('Not made by this run');
    expect(t).not.toContain('Report PDF');
  });
  it('with no run that ended done, a failed run says the results are not a finished run', () => {
    expect(text({ ...data(full(), [], 'failed') })).toContain('No run has finished yet. These are the results made so far.');
  });
});
