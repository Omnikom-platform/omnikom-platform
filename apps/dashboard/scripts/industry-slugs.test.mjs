// 6a-3: the add form offers the skill's industries by file name only. The engine's industry rules (the files' text) must never reach the public dashboard build.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { industrySlugs, industrySlugsPlugin } from './industry-slugs.mjs';

const APP = resolve(import.meta.dirname, '..');
const RULES = resolve(APP, '../../skills/programmatic-enterprise-web-performance/rules/industries');
const files = readdirSync(RULES).filter((f) => f.endsWith('.json'));
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

describe('the industry slugs module', () => {
  it('holds the file names without .json and none of the file text', () => {
    const dir = mkdtempSync(join(tmpdir(), 'industries-'));
    writeFileSync(join(dir, 'b-two.json'), '{"title":"RULE TEXT ONLY IN THE FILE"}');
    writeFileSync(join(dir, 'a-one.json'), '{"title":"RULE TEXT ONLY IN THE FILE"}');
    writeFileSync(join(dir, 'notes.md'), 'not an industry');
    expect(industrySlugs(dir)).toEqual(['a-one', 'b-two']);
    const p = industrySlugsPlugin(dir);
    const src = p.load(p.resolveId('virtual:industry-slugs'));
    expect(src).toContain('"a-one"');
    expect(src).not.toContain('RULE TEXT');
    expect(p.resolveId('./other')).toBe(null);
  });
});

describe('the public build', () => {
  it('names every industry and carries no text of the rule files', async () => {
    process.env.VITE_SUPABASE_URL = 'http://127.0.0.1:54321';
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'placeholder';
    const outDir = mkdtempSync(join(tmpdir(), 'dash-dist-'));
    await build({ root: APP, configFile: join(APP, 'vite.config.ts'), logLevel: 'silent', build: { outDir, emptyOutDir: true } });
    const out = walk(outDir).filter((f) => /\.(js|html|css)$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const title = JSON.parse(readFileSync(join(RULES, f), 'utf8')).title;
      expect(title.length).toBeGreaterThan(40);
      expect(out.includes(title.slice(0, 40)), f + ' title is in the build').toBe(false);
      expect(out.includes(f.slice(0, -5)), f + ' is named in the build').toBe(true);
    }
  }, 120000);
});
