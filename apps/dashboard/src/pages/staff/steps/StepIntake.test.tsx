import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StepIntake } from './StepIntake';
import { KIND_OPTIONS, GOALS, LAUNCH } from '../intake.model';

vi.mock('../../../supabase', () => ({ supabase: {} }));

describe('StepIntake: the 8 questions', () => {
  const html = renderToStaticMarkup(<StepIntake api={async () => null} ws="w" onSaved={() => {}} />);
  it('shows the 8 questions', () => {
    for (const name of ['name="kind"', 'name="offer"', 'name="audience"', 'name="goals"', 'name="competitors"', 'name="constraints"', 'name="searchConsole"', 'name="launchState"']) expect(html, name).toContain(name);
    expect(html.match(/<legend|<label/g)!.length).toBeGreaterThanOrEqual(8);
  });
  it('kind, goals and launch state are fixed choices, one input per option', () => {
    for (const o of KIND_OPTIONS) expect(html).toContain('value="' + o.value + '"');
    expect((html.match(/name="goals"/g) ?? []).length).toBe(GOALS.length);
    expect((html.match(/name="launchState"/g) ?? []).length).toBe(LAUNCH.length);
  });
  it('the competitor box says a name or a site per line, never only a domain (HEAD 05:46, E)', () => {
    expect(html).toContain('one name or site per line'); expect(html).not.toContain('one domain per line');
  });
  it('competitors and brand limits have a none choice, search console has yes and no', () => {
    expect(html).toContain('name="noCompetitors"'); expect(html).toContain('name="noConstraints"');
    expect((html.match(/name="searchConsole"/g) ?? []).length).toBe(2);
  });
});
