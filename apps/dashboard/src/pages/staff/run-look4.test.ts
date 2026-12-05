import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const tsx = read('src/pages/staff/Run.tsx');
const css = read('src/pages/staff/Run.module.css');

describe('look 4: group heads and the gap before Steps', () => {
  it('N4: the group head uses its own class, not the section head style', () => {
    expect(tsx).toMatch(/<h3 className=\{css\.groupHead\}/);
  });
  it('N4: the group head is one type step smaller than the section head', () => {
    expect(css).toMatch(/\.groupHead\s*\{[^}]*font-size:\s*var\(--text-md\)/);
    expect(css).toMatch(/\.groupHead\s*\{[^}]*text-align:\s*left/);
  });
  it('L2.4: the action block keeps a group gap before the Steps head', () => {
    expect(css).toMatch(/\.wait\s*\{[^}]*margin-bottom:\s*var\(--s-4\)/);
  });
});
