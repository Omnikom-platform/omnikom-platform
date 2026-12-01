// OMNI-LEGAL-PAGES: the build writes /privacy and /terms as real pages (dist/privacy/index.html, dist/terms/index.html) from the site-legal drafts
// in apps/dashboard/legal/, so the audit's launch checks (PRV-045 age line, PRV-046 DMCA agent) can read them on the build output.
import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { audit } from '../../../tools/audit/index.mjs';
import { legalPages, writeLegalPages } from './legal-pages.mjs';

const APP = resolve(import.meta.dirname, '..');
const LEGAL = join(APP, 'legal');
const SHELL = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title></title><link rel="stylesheet" href="/assets/a.css"></head><body><div id="root"></div><script type="module" src="/assets/a.js"></script></body></html>';
const build = (legal = LEGAL) => {
  const dist = mkdtempSync(join(tmpdir(), 'legal-dist-'));
  writeFileSync(join(dist, 'index.html'), SHELL);
  writeLegalPages(dist, legal);
  return dist;
};
const run = (dist, id) => audit(dist, { target: 'production', rules: [id] });
const fails = (r) => r.findings.filter((f) => f.status === 'FAIL');

describe('the built app carries /privacy and /terms', () => {
  it('writes both pages into the built folder, keeping the shell script and stylesheet', () => {
    const dist = build();
    for (const p of ['privacy', 'terms']) {
      const html = readFileSync(join(dist, p, 'index.html'), 'utf8');
      expect(html).toContain('<script type="module" src="/assets/a.js">');
      expect(html).toContain('href="/assets/a.css"');
      expect(html).toContain('<h1>');
    }
  });
  it('PRV-045 passes on the built privacy page (the age line)', () => {
    const r = run(build(), 'PRV-045');
    expect(r.lines).toContain('PASS ' + r.rules[0].id + ' /' + (r.rules[0].id === 'PRV-045' ? 'privacy' : 'terms') + '/');
    expect(fails(r)).toEqual([]);
  });
  it('PRV-045 fails by name when the privacy draft has no age line', () => {
    const legal = mkdtempSync(join(tmpdir(), 'legal-src-'));
    writeFileSync(join(legal, 'privacy-policy.md'), '# Privacy policy\n\nWe keep your details.\n');
    writeFileSync(join(legal, 'terms-of-use.md'), readFileSync(join(LEGAL, 'terms-of-use.md'), 'utf8'));
    expect(fails(run(build(legal), 'PRV-045')).map((f) => f.what).join()).toContain('no age line');
  });
  it('PRV-046 fails by name on the real terms page while the DMCA agent is a MISSING marker', () => {
    expect(fails(run(build(), 'PRV-046')).map((f) => f.what).join()).toContain('DMCA agent not set');
  });
  it('PRV-046 passes when the terms name a designated agent with an email', () => {
    const legal = mkdtempSync(join(tmpdir(), 'legal-src-'));
    writeFileSync(join(legal, 'privacy-policy.md'), readFileSync(join(LEGAL, 'privacy-policy.md'), 'utf8'));
    const t = readFileSync(join(LEGAL, 'terms-of-use.md'), 'utf8').replace(/our designated agent for copyright notices: \[MISSING: terms\.dmca_agent[^\n]*?\] \[CHECK/, 'our designated agent for copyright notices: TEST Agent, agent@example.test. [CHECK');
    expect(t).toContain('agent@example.test');
    writeFileSync(join(legal, 'terms-of-use.md'), t);
    const r = run(build(legal), 'PRV-046');
    expect(r.lines).toContain('PASS ' + r.rules[0].id + ' /' + (r.rules[0].id === 'PRV-045' ? 'privacy' : 'terms') + '/');
    expect(fails(r)).toEqual([]);
  });
  it('shows a MISSING marker on the page and escapes the text', () => {
    const legal = mkdtempSync(join(tmpdir(), 'legal-src-'));
    writeFileSync(join(legal, 'privacy-policy.md'), '# P\n\nAddress: [MISSING: a.b - which?] <b>x</b>\n');
    writeFileSync(join(legal, 'terms-of-use.md'), '# T\n');
    const html = readFileSync(join(build(legal), 'privacy', 'index.html'), 'utf8');
    expect(html).toContain('[MISSING: a.b - which?]');
    expect(html).not.toMatch(/<\/?b\b/);
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('the build step and the static page (reviewer)', () => {
  it('the plugin writes into an absolute outDir, whatever the root (vite build --outDir <absolute>)', () => {
    const dist = mkdtempSync(join(tmpdir(), 'legal-dist-'));
    writeFileSync(join(dist, 'index.html'), SHELL);
    const plugin = legalPages();
    plugin.configResolved({ root: join(tmpdir(), 'no-such-root'), build: { outDir: dist } });
    plugin.closeBundle();
    expect(existsSync(join(dist, 'terms', 'index.html'))).toBe(true);
  });
  it('the page is styled before the script runs: its class comes from the entry stylesheet (main.tsx), not the lazy App chunk', () => {
    expect(readFileSync(join(build(), 'privacy', 'index.html'), 'utf8')).toContain('<main class="legal">');
    expect(readFileSync(join(APP, 'src', 'main.tsx'), 'utf8')).toContain("import './styles/legal.css';");
    expect(readFileSync(join(APP, 'src', 'styles', 'legal.css'), 'utf8')).toContain('.legal {');
    expect(readFileSync(join(APP, 'src', 'pages', 'Legal.tsx'), 'utf8')).toContain('className="legal"');
  });
});

describe('the facts file and the drafts agree', () => {
  const facts = JSON.parse(readFileSync(join(LEGAL, 'facts.json'), 'utf8'));
  const priv = readFileSync(join(LEGAL, 'privacy-policy.md'), 'utf8');
  const terms = readFileSync(join(LEGAL, 'terms-of-use.md'), 'utf8');
  const summary = JSON.parse(readFileSync(join(LEGAL, 'summary.json'), 'utf8'));
  it.each([
    ['business.legal_name', facts.business.legal_name, priv],
    ['privacy_contact.mailing_address', facts.privacy_contact.mailing_address, priv],
    ['privacy_contact.email', facts.privacy_contact.email, priv],
    ['business.office_address', facts.business.office_address, terms],
    ['terms.dmca_agent', facts.terms.dmca_agent.email, terms],
    ['terms.governing_state', facts.terms.governing_state, terms],
  ])('an owner-only fact (%s) that is null shows as [MISSING: ...] on its page', (path, value, page) => {
    if (value === null) expect(page).toContain('[MISSING: ' + path);
  });
  it('no draft says "we do not sell" (the facts do not say it)', () => {
    expect(/we do not (?:sell|share)/i.test(priv.replace(/\[CHECK:[^\]]*\]/g, ''))).toBe(false);
  });
  it('summary.json counts the markers of each page text', () => {
    const body = (s) => s.split('## Review notes')[0];
    const n = (s, m) => s.split(m).length - 1;
    expect(summary.pages.map((p) => [p.missing, p.check])).toEqual([[n(body(priv), '[MISSING'), n(body(priv), '[CHECK')], [n(body(terms), '[MISSING'), n(body(terms), '[CHECK')]]);
  });
});
