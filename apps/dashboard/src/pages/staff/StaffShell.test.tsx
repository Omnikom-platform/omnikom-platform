import { describe, expect, it, vi } from 'vitest';
import { isValidElement, type ReactElement, type ReactNode } from 'react';
import { stage } from './staff-gate';
import { CodePromptView, OpenWindowView, StaffScreen } from './StaffShell';
import { Enrol } from './Enrol';
import { NotFound } from '../NotFound';

type El = ReactElement<Record<string, unknown> & { children?: ReactNode }>;
const text = (n: ReactNode): string => (Array.isArray(n) ? n.map(text).join(' ') : isValidElement(n) ? text((n.props as { children?: ReactNode }).children) : n == null || typeof n === 'boolean' ? '' : String(n));
const noop = () => {};
const TOOL = 'THE-TOOL';
/** the screen a stage draws, one level: StaffScreen is a plain function */
const screen = (at: Parameters<typeof StaffScreen>[0]['at']) => StaffScreen({ at, onDone: noop, onPaired: noop, onOpened: noop, children: TOOL }) as El;

vi.mock('../../supabase', () => ({ supabase: { auth: { mfa: {}, getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) }, from: () => ({}) } }));

const base = { isStaff: true, level: 'aal2', hasVerified: true, windowOpen: true };

describe('the staff gate: which screen a login sees', () => {
  it('a non-staff login sees Not found, whatever else is true', () => {
    for (const level of ['aal1', 'aal2', null]) for (const windowOpen of [true, false]) {
      expect(stage({ ...base, isStaff: false, level, windowOpen }), String(level) + windowOpen).toBe('not-found');
    }
  });
  it('staff at aal1 with a verified factor sees the code prompt, never the tool', () => {
    expect(stage({ ...base, level: 'aal1' })).toBe('code');
    expect(stage({ ...base, level: 'aal1', windowOpen: true })).not.toBe('tool');
    expect(stage({ ...base, level: null })).toBe('code');
  });
  it('staff with no verified factor sees the enrol screen, a login with one never does', () => {
    expect(stage({ ...base, level: 'aal1', hasVerified: false })).toBe('enrol');
    expect(stage({ ...base, level: 'aal1', hasVerified: true })).not.toBe('enrol');
  });
  it('staff at aal2 with no open window sees "Open a window"', () => {
    expect(stage({ ...base, windowOpen: false })).toBe('window');
  });
  it('staff at aal2 inside an open window sees the tool', () => {
    expect(stage(base)).toBe('tool');
  });
});

describe('the screens of the gate', () => {
  it('only the tool stage draws the tool; every other stage draws a gate screen without it', () => {
    expect(text(screen('tool' as never))).toContain(TOOL);
    for (const at of ['not-found', 'enrol', 'code', 'window'] as const) expect(text(screen(at)), at).not.toContain(TOOL);
  });
  it('the stages draw their own screens: not found, enrol, code prompt', () => {
    expect((screen('not-found').props.children as El).type).toBe(NotFound);
    expect(screen('enrol').type).toBe(Enrol);
    expect(String((screen('code').type as { name?: string }).name)).toBe('CodePrompt');
    expect(String((screen('window').type as { name?: string }).name)).toBe('OpenWindow');
  });
  it('the code prompt has the code field and its button, and says nothing of a wrong code at first', () => {
    const t1 = text(CodePromptView({ code: '', onCode: noop, onSubmit: noop, wrong: false, busy: false }));
    expect(t1).toContain('Code from your authenticator app'); expect(t1).toContain('Check the code'); expect(t1).not.toContain('not right');
    expect(text(CodePromptView({ code: '1', onCode: noop, onSubmit: noop, wrong: true, busy: false }))).toContain('That code is not right. Try again.');
  });
  it('"Open a window" shows a reason box; the database words of a refusal are shown as given', () => {
    const v = OpenWindowView({ reason: '', onReason: noop, onSubmit: noop, note: null, busy: false });
    expect(text(v)).toContain('Open a window'); expect(text(v)).toContain('Reason');
    const bad = OpenWindowView({ reason: 'short', onReason: noop, onSubmit: noop, note: 'Give a reason of at least 10 characters.', busy: false });
    expect(text(bad)).toContain('Give a reason of at least 10 characters.');
  });
});

import { createElement } from 'react';
import { titleOf } from './effects.test.kit';
vi.mock('react', async orig => ({ ...(await orig<object>()), useEffect: (f: () => void) => { ((globalThis as unknown as { __effects?: Array<() => void> }).__effects ??= []).push(f); } }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries() {} }) }));
describe('the tab title of the shell (STAFF-WORDS)', () => {
  const props = (at: Parameters<typeof StaffScreen>[0]['at']) => ({ at, onDone: noop, onPaired: noop, onOpened: noop, children: createElement('p', null, TOOL) });
  it('the window form sets Open a window', () => { expect(titleOf(StaffScreen, props('window'))).toBe('Open a window'); });
  it('with the gate open the shell sets no title (the tool screen owns it)', () => { expect(titleOf(StaffScreen, props('tool' as never))).toBe(''); });
});
