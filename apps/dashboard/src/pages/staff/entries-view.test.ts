import { describe, expect, it } from 'vitest';
import type { ClientEntries } from '../../data';
import * as real from './entries-view';
import { FAMILY_IDS, MEASURE_PAIRS } from './engine-names.test.kit';

// Invented sample: hosts are example.test, nothing is a real client.
const full: ClientEntries = {
  golive: { day: '2026-03-02', source: 'told', evidence: null, by: 'staff', confirmed: true },
  deploys: [
    { on: '2026-04-01', at: '2026-04-01T08:00:00Z', stage: 'live', deploy_id: 'd1', project: 'site-a', deployment: null, files: 12, clean_sha256: null, signed_sha256: null },
    { on: '2026-05-09', at: '2026-05-09T09:30:00Z', stage: 'live', deploy_id: 'd3', project: 'site-a', deployment: null, files: 14, clean_sha256: null, signed_sha256: null },
    { on: '2026-05-09', at: '2026-05-09T07:10:00Z', stage: 'preview', deploy_id: 'd2', project: 'site-a', deployment: null, files: 13, clean_sha256: null, signed_sha256: null },
  ],
  deploys_total: 40,
  requests: [
    { id: 'r1', on: '2026-04-20', ask: 'Change the phone number', why: null, asked_again: [], state: 'answered', answer: 'Done', answered_on: '2026-04-22' },
    { id: 'r2', on: '2026-05-01', ask: 'Add a second location page', why: null, asked_again: [], state: 'open', answer: null, answered_on: null },
  ],
  requests_total: 2,
  measures: [
    { source: 'gsc', method: 'gsc-api', family: 'demand', start: { on: '2026-03-01', numbers: { clicks: 120, impressions: 4000 } }, newest: { on: '2026-06-01', numbers: { clicks: 310, impressions: 9100 } } },
    { source: 'rankings', method: 'browser-serp', family: 'serp', start: null, newest: { on: '2026-06-02', numbers: { position: 0 } } },
  ],
};
const none: ClientEntries = { golive: null, deploys: [], deploys_total: 0, requests: [], requests_total: 0, measures: [] };

describe('the sample measures use names the database has (migrations 60 and 61)', () => {
  it('every measure is a valid source/method pair of a real family', () => {
    expect(MEASURE_PAIRS.length).toBeGreaterThan(5);
    for (const m of full.measures) {
      expect(MEASURE_PAIRS, m.source + '/' + m.method).toContain(m.source + '/' + m.method);
      expect(FAMILY_IDS, String(m.family)).toContain(m.family);
    }
  });
});

describe('entriesView rows', () => {
  it('the go-live line names the day, the source and the recorder', () => {
    const t = real.entriesView(full).golive.text;
    expect(t).toContain('2026-03-02'); expect(t).toContain('told'); expect(t).toMatch(/staff/);
    expect(real.entriesView({ ...full, golive: { ...full.golive!, by: 'step' } }).golive.text).toMatch(/step/);
  });
  it('the deploy list is newest first and says n of total when it is cut', () => {
    const v = real.entriesView(full).deploys;
    expect(v.rows.map(r => r.slice(0, 10))).toEqual(['2026-05-09', '2026-05-09', '2026-04-01']);
    expect(v.rows[0]).toContain('live'); expect(v.rows[1]).toContain('preview');
    expect(v.note).toContain('3 of 40');
    expect(real.entriesView({ ...full, deploys_total: 3 }).deploys.note).toBeNull();
  });
  it('open requests come before answered ones, which carry their day', () => {
    const v = real.entriesView(full).requests;
    expect(v.rows.map(r => r.open)).toEqual([true, false]);
    expect(v.rows[1]!.text).toContain('2026-04-22');
  });
  it('a measure source shows its start read, its newest read and its method word', () => {
    const v = real.entriesView(full).measures.rows;
    expect(v[0]).toContain('gsc'); expect(v[0]).toContain('gsc-api');
    expect(v[0]).toContain('2026-03-01'); expect(v[0]).toContain('clicks 120');
    expect(v[0]).toContain('2026-06-01'); expect(v[0]).toContain('clicks 310');
    expect(v[1]).toMatch(/no start read/i); expect(v[1]).toContain('position 0');
  });
  it('the no-entries row: one plain sentence per empty kind, never a 0', () => {
    const v = real.entriesView(none);
    expect(v.none).toBe(true);
    for (const s of [v.golive.text, v.deploys.empty, v.requests.empty, v.measures.empty]) { expect(s).toMatch(/^[A-Z][^0-9]*\.$/); }
    expect(v.deploys.rows).toEqual([]); expect(v.requests.rows).toEqual([]); expect(v.measures.rows).toEqual([]);
    expect(real.entriesView(full).none).toBe(false);
  });
  it('a read with no numbers says no read, never 0', () => {
    const v = real.entriesView({ ...full, measures: [{ source: 'gsc', method: 'gsc-api', family: 'demand', start: null, newest: { on: '2026-03-02', numbers: {} } }] });
    expect(v.measures.rows[0]).toMatch(/no read/i); expect(v.measures.rows[0]).not.toMatch(/\b0\b/);
  });
});
