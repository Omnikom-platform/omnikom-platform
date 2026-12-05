import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The dashboard's vitest has no DOM, so the phone look rules are read from the shared styles themselves (the captures show them in a browser).
const src = resolve(import.meta.dirname, '..', '..');
const css = (...p: string[]) => readFileSync(resolve(src, ...p), 'utf8');
/** The body of the first block whose header matches (a media query or a selector), braces balanced. */
function block(text: string, header: RegExp): string {
  const m = header.exec(text);
  if (!m) return '';
  let depth = 0; let i = text.indexOf('{', m.index);
  const start = i + 1;
  for (; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) break; }
  return text.slice(start, i);
}

describe('the phone look of the staff screens comes from the shared styles', () => {
  it('base.css centres every page heading on a phone, once for all pages (the owner\'s phone rule: centred headers, body left)', () => {
    const phone = block(css('styles', 'base.css'), /@media \(max-width: 899px\)/);
    expect(block(phone, /h1,\s*h2,\s*h3\s*\{/)).toMatch(/text-align:\s*center/);
  });
  it('the staff page header gives its heading the whole line on a phone, so it centres above the action', () => {
    const phone = block(css('pages', 'staff', 'Staff.module.css'), /@media \(max-width: 600px\)/);
    expect(block(phone, /\.head h1\s*\{/)).toMatch(/flex:\s*1 1 100%/);
  });
  it('on a laptop the switch and its Reason field stay in the last column even when the line has no data word (an off part)', () => {
    const wide = block(css('pages', 'staff', 'Parts.module.css'), /@media \(min-width: 720px\)/);
    expect(block(wide, /\.control\s*\{/)).toMatch(/grid-column:\s*4/);
  });
  it('every label in the staff styles is 16px (--text-md), never less than 14px', () => {
    for (const f of ['StaffShell.module.css', 'Parts.module.css']) {
      const text = css('pages', 'staff', f);
      const labels = [...text.matchAll(/([^{}]*label[^{}]*)\{([^}]*)\}/g)].filter(m => /font-size/.test(m[2]!) || /\.reasonField\s*$|\.card label\s*$/.test(m[1]!.trim()));
      expect(labels.length, f).toBeGreaterThan(0);
      for (const m of labels) expect(m[2], `${f}: ${m[1]!.trim()}`).toMatch(/font-size:\s*var\(--text-md\)/);
    }
  });
});
