// LOOK3: on phone the bottom bar has the page body's side gutter (the token, no number), and its five places (the four tabs and Sign out)
// are cells of ONE grid, so no two labels can touch: a cell is never narrower than its label and the cells are 12px apart.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./Shell.module.css', import.meta.url), 'utf8');
const tsx = readFileSync(new URL('./Shell.tsx', import.meta.url), 'utf8');
const phone = css.slice(css.indexOf('@media (max-width: 899px)'));
const rule = (sel: string) => phone.match(new RegExp('\\n  ' + sel.replace(/[.[\]>]/g, '\\$&') + ' \\{([^}]*)\\}'))?.[1] ?? '';

describe('the phone bottom bar (LOOK3)', () => {
  it('the bar sits inside the gutter token', () => {
    expect(rule('.tabs')).toMatch(/padding:\s*0 var\(--gutter\)/);
  });
  it('Sign out is a cell of the same grid as the four tabs (one sizing source)', () => {
    const inside = tsx.slice(tsx.indexOf('className={s.tabs}'), tsx.indexOf('</div>', tsx.indexOf('className={s.tabs}')));
    expect(inside).toContain('<SignOutButton');
    expect(phone).not.toMatch(/button:last-child\s*\{[^}]*position:\s*fixed/);
  });
  it('five cells never narrower than their label, 12px apart', () => {
    expect(rule('.tabs')).toMatch(/grid-template-columns:\s*repeat\(5, minmax\(max-content, 1fr\)\)/);
    expect(rule('.tabs')).toMatch(/column-gap:\s*var\(--s-3\)/);
  });
});
