// Test-only fixture page for the run screen (served by `vite dev` at /tests/fixtures/run-screen.html?state=<name>; never a route, never in dist).
// Invented TEST rows; the senders are fakes that make no network call. Used by the captures of the run-screen jobs.
import order from 'virtual:run-order';
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import '../../src/styles/tokens.css';
import '../../src/styles/base.css';
import { RunView } from '../../src/pages/staff/Run';
import { openKey, type DocRow, type RunRow, type RunState, type StepRow, type StepState } from '../../src/pages/staff/run-view';
import type { RunData } from '../../src/pages/staff/run-data';
import type { AnswerRow } from '../../src/pages/staff/profile-confirm';

const run = (state: RunState, o: Partial<RunRow> = {}): RunRow => ({ id: 'r1', state, waiting_for: null, error: null, created_at: '2026-12-05T10:00:00Z', started_at: '2026-12-05T10:00:05Z', finished_at: null, ...o });
const step = (name: string, state: StepState, o: Partial<StepRow> = {}): StepRow => ({ step: name, station: order.steps.find(x => x.id === name)?.station ?? 'site', part: null, state, skip_reason: null, detail: null, ...o });
const doc = (id: string, kind: string, o: Partial<DocRow> = {}): DocRow => ({ id, kind, name: '', step: null, body: null, storage_path: null, sha256: null, ...o });
const SHA = 'a'.repeat(64);

const done: StepRow[] = [step('snapshot', 'done'), step('search-console', 'done'), step('page-plan', 'done')];
const waiting = (docs: DocRow[]): RunData => ({
  run: run('waiting_person'),
  steps: [step('snapshot', 'done'), step('approve-business', 'waiting_person', { detail: 'Read business.json, then approve it' })],
  docs,
});
const businessFile = (sha: string | null) => doc('af1', 'approval-business', { storage_path: 'test/r1/business.json', sha256: sha });

const PLACE = (id: string, kind: string, city: string, address?: string): AnswerRow => ({ id: 'a-' + id, question: 'position.place', item: id, value: { kind, city, state: 'TX', profile: 'unknown', ...(address ? { address } : {}) }, confirmed_at: null });
const SAID = (id: string, answer: string, confirmed: boolean, link?: string): AnswerRow => ({ id: 'c-' + id, question: 'confirm.profile', item: id, value: { answer, ...(link ? { link } : {}) }, confirmed_at: confirmed ? '2026-12-11T10:00:00Z' : null });
const PROFILE_PATH = order.profileStep + '/captures/local/profile.json';
const PROFILE_DOC = doc('p1', 'evidence', { name: PROFILE_PATH, step: order.profileStep, body: { state: 'read', name: 'Acme Doors and Windows of North Austin', address: '1200 Congress Avenue, Suite 400, Austin, TX 78701', profileUrl: 'https://www.google.com/maps/place/Acme+Doors+and+Windows/@30.2747,-97.7404,17z' } });
const NO_LINK_DOC = doc('p1', 'evidence', { name: PROFILE_PATH, step: order.profileStep, body: { state: 'read', name: 'Acme Doors and Windows of North Austin', address: '1200 Congress Avenue, Suite 400, Austin, TX 78701' } });
const profileRun = (answers: AnswerRow[], found = PROFILE_DOC): RunData => ({
  run: run('waiting_person'), steps: [step(order.profileStep, 'done'), step('confirm-profile', 'waiting_person', { detail: 'NEEDS-INPUT confirm-profile: place tx-austin (branch, Austin, TX, 1200 Congress Avenue, Suite 400)' })],
  docs: [found], answers,
});
const TWO = [PLACE('tx-austin', 'branch', 'Austin', '1200 Congress Avenue, Suite 400'), PLACE('tx-dallas', 'served', 'Dallas')];

export const STATES: Record<string, { data: RunData; opened?: boolean; note?: string }> = {
  queued: { data: { run: run('queued', { started_at: null }), steps: [], docs: [] } },
  running: { data: { run: run('running'), steps: [step('snapshot', 'done'), step('search-console', 'running'), step('page-plan', 'pending')], docs: [] } },
  'reason-known': { data: { run: run('blocked', { error: 'APPROVAL-NOT-SENT: the business file could not be sent to be checked again: the file is not in the run folder' }), steps: [], docs: [] } },
  'reason-fallback': { data: { run: run('failed', { error: 'KABOOM-7: <b>x</b> the thing broke' }), steps: [], docs: [] } },
  failed: { data: { run: run('failed', { error: 'no heartbeat from the worker', finished_at: '2026-12-05T10:09:00Z' }), steps: [step('snapshot', 'done'), step('search-console', 'failed', { detail: 'Search page did not load' })], docs: [] } },
  done: { data: { run: run('done', { finished_at: '2026-12-05T10:20:00Z' }), steps: done, docs: [
    doc('d1', 'client-copy-pdf', { storage_path: 'test/r1/audit.pdf', sha256: SHA }),
    doc('d2', 'page-plan', { name: 'sitemap.json', body: { pages: ['home', 'services', 'contact'] } }),
    doc('d4', 'page-plan', { name: 'summary.md', storage_path: 'test/r1/summary.md', sha256: SHA }),
    doc('d3', 'evidence', { name: 'snapshot/findings.json', step: 'snapshot', body: 'The home page loads in two seconds on a phone.' }),
  ] } },
  waiting: { data: { run: run('waiting_person'), steps: [step('snapshot', 'waiting_person', { detail: 'Person needed: confirm the address with the client' })], docs: [] } },
  'approve-disabled': { data: waiting([businessFile(SHA)]) },
  'approve-open': { data: waiting([businessFile(SHA)]), opened: true },
  'profile-two': { data: profileRun([...TWO, SAID('tx-austin', 'yes', true)]) },
  'profile-ready': { data: profileRun([...TWO, SAID('tx-austin', 'yes', true), SAID('tx-dallas', 'none', true)]) },
  'profile-nolink': { data: profileRun([...TWO, SAID('tx-dallas', 'none', false)], NO_LINK_DOC) },
  'profile-none': { data: profileRun(TWO), note: 'The answer was not saved. Try again.' },
  // the whole pipeline in run order: everything before the business file approval done, that approval waiting for a person, the rest not started (RUNORDER)
  stations: { data: { run: run('waiting_person'), steps: order.steps.map(s => step(s.id, order.steps.indexOf(s) < order.steps.findIndex(x => x.id === 'approve-business') ? 'done' : s.id === 'approve-business' ? 'waiting_person' : 'pending')), docs: [businessFile(SHA)] } },
  'no-fingerprint': { data: waiting([businessFile(null)]), opened: true },
};

function Page() {
  const name = new URLSearchParams(location.search).get('state') ?? 'queued';
  const s = STATES[name] ?? STATES.queued!;
  const [opened, setOpened] = useState<Set<string>>(() => new Set(s.opened ? s.data.docs.map(openKey) : []));
  return (
    <main style={{ maxWidth: 720, margin: '0 auto', padding: 16 }}>
      <RunView data={s.data} note={s.note ?? null} busy={false} opened={opened}
        onRun={() => {}} onResume={() => {}} onApprove={() => {}} onProfile={() => {}}
        onFile={id => setOpened(new Set([...opened, ...s.data.docs.filter(d => d.id === id).map(openKey)]))} />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);
