import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The run-screen fixture page (tests/fixtures/run-screen.html) is test-only: no product route, no build entry, nothing in dist.
const root = path.resolve(__dirname, '../../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const walkDir = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walkDir(path.join(d, e.name)) : [path.join(d, e.name)]));

/** every place a product could name the fixture: the router, the app, the entry page, the build config */
export function fixtureReferences(): string[] {
  const files = ['src/router.tsx', 'src/App.tsx', 'src/main.tsx', 'index.html', 'vite.config.ts'];
  return files.filter(f => /fixtures|run-screen\.(html|tsx)/.test(read(f)));
}
export function fixtureInDist(): string[] {
  const dist = path.join(root, 'dist');
  return fs.existsSync(dist) ? walkDir(dist).filter(f => /run-screen|fixtures/.test(f)) : [];
}

describe('the run-screen fixture is not a product page', () => {
  it('the fixture files exist under tests/fixtures', () => {
    expect(fs.existsSync(path.join(root, 'tests/fixtures/run-screen.html'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'tests/fixtures/run-screen.tsx'))).toBe(true);
  });
  it('no router, app, entry or build file names it', () => { expect(fixtureReferences()).toEqual([]); });
  it('the build gives it no entry: vite builds index.html only, and a dist has no fixture file', () => {
    expect(read('vite.config.ts')).not.toMatch(/rollupOptions|input:/);
    expect(fixtureInDist()).toEqual([]);
  });
});
