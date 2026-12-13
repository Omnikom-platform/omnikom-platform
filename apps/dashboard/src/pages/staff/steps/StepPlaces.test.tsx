import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Answer, Api } from '../AddClient.model';
import { StepPlaces } from './StepPlaces';

// HEAD 06:03 (step 4b, 1): the review needs a place (ADD_QUESTIONS and firstOpenStep treat position.place as required), so "Continue to the review" waits for one. Invented sample.
const api: Api = async () => ({ id: 'a-1' });
const PLACE: Answer = { id: 'p1', question: 'position.place', item: 'tx-test-city', value: { kind: 'served', city: 'TEST City', state: 'TX', profile: 'unknown' }, source: 'told', step: 'places', confirmed: false };
const draw = (places: Answer[]) => renderToStaticMarkup(createElement(StepPlaces, { api, ws: 'ws-1', places, onSaved: () => {}, onNext: () => {} }));
const cont = (html: string) => /<button[^>]*>Continue to the review<\/button>/.exec(html)?.[0] ?? '';
const LINE = 'Add at least one place before the review.';

describe('StepPlaces: Continue to the review needs a place (HEAD 06:03, 4b-1)', () => {
  it('with no place the button is disabled and a line says why', () => {
    const html = draw([]);
    expect(cont(html)).toMatch(/disabled=""/);
    expect(html).toContain(LINE);
  });
  it('with one place the button is enabled and the line is gone', () => {
    const html = draw([PLACE]);
    expect(cont(html)).not.toBe('');
    expect(cont(html)).not.toMatch(/disabled/);
    expect(html).not.toContain(LINE);
  });
});
