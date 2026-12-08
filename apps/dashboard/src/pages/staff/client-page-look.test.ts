import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The dashboard's vitest has no DOM, so the look rules of the client page are read from its stylesheets (the captures show them in a browser).
const dir = resolve(import.meta.dirname);
const css = (f: string) => readFileSync(resolve(dir, f), 'utf8');
/** The body of the first block whose header matches (a media query or a selector), braces balanced. */
function block(text: string, header: RegExp): string {
  const m = header.exec(text);
  if (!m) return '';
  let depth = 0; let i = text.indexOf('{', m.index);
  const start = i + 1;
  for (; i < text.length; i++) { if (text[i] === '{') depth++; else if (text[i] === '}' && --depth === 0) break; }
  return text.slice(start, i);
}
/** The text with every @media block cut out, so a rule is read as the base rule only. */
function withoutMedia(text: string): string {
  let out = text;
  for (let m = /@media[^{]*\{/.exec(out); m; m = /@media[^{]*\{/.exec(out)) out = out.slice(0, m.index) + out.slice(m.index + m[0].length + block(out.slice(m.index), /@media[^{]*\{/).length + 1);
  return out;
}

describe('the client page look, read from its styles', () => {
  const page = css('ClientPage.module.css');
  it('L1: the rail score never wraps and the name takes the rest, so "No score yet" stays on one line', () => {
    expect(block(page, /\.railScore\s*\{/)).toMatch(/white-space:\s*nowrap/);
  });
  it('L2: the tiles section is a group with a gap under its heading, and the record section gives each h3 room above and below', () => {
    expect(block(page, /\.group\s*\{/)).toMatch(/gap:\s*var\(--s-3\)/);
    expect(block(css('Parts.module.css'), /\.board h3\s*\{/)).toMatch(/margin:\s*var\(--s-4\) 0 var\(--s-2\)/);
  });
  it('L3: Fixed by is held to two lines at most', () => {
    const rule = block(page, /\.fixedBy\s*\{/);
    expect(rule).toMatch(/-webkit-line-clamp:\s*2/);
    expect(rule).toMatch(/overflow:\s*hidden/);
  });
  it('L4: the two-line height that lines tiles up in a row is not in the base rule, only above the one-column width', () => {
    expect(block(withoutMedia(page), /\.fixedBy\s*\{/)).not.toMatch(/min-height/);
    expect(block(block(page, /@media \(min-width: 601px\)/), /\.fixedBy\s*\{/)).toMatch(/min-height:\s*calc\(2 \* 1\.5em\)/);
  });
});
