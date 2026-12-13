// Test helper (CORE-MACHINE): builds a stub generator folder in a temp dir, the way make-generator will:
//   GEN/build.mjs (3 lines), GEN/core (a byte copy of factory/gen/core, with the stub templates and assets laid over it),
//   GEN/client (site.json = the seed plan, words, facts, tokens, media), GEN/CORE.lock.json (written here, independently
//   of core/lib/lock.mjs, so the lock check does not test itself).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const GEN_HOME = path.resolve(here, '..', '..');            // factory/gen
export const CORE = path.join(GEN_HOME, 'core');
export const STUBS = here;
export const SEED = path.join(GEN_HOME, 'plan', 'fixtures', 'marlow-finch.json');
export const seedPlan = () => JSON.parse(fs.readFileSync(SEED, 'utf8'));

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const TOKENS = ':root {\n  --bg: #f6f3ee;\n  --ink: #1c2a33;\n  --accent: #0f6b6e;\n  --font-display: "Fraunces", serif;\n  --font-text: "Inter", sans-serif;\n  --radius: 6px;\n}\n';

export const tmpDir = (tag = 'gen') => fs.mkdtempSync(path.join(os.tmpdir(), 'factory-core-' + tag + '-'));

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name), b = path.join(to, e.name);
    if (e.isDirectory()) copyTree(a, b); else fs.copyFileSync(a, b);
  }
}
export { copyTree };

export function listFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base)); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out.sort();
}
export const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export function writeLock(gen) {
  const files = {};
  for (const f of listFiles(path.join(gen, 'core'), gen)) files[f] = sha(fs.readFileSync(path.join(gen, f)));
  fs.writeFileSync(path.join(gen, 'CORE.lock.json'), JSON.stringify({ core: 'test', files }, null, 2) + '\n');
}

// the words every stub generator carries unless a test replaces them
export const STUB_WORDS = {
  'index.md': '---\ntitle: Marlow Finch Homes | Alder Bay agent\ndescription: Buy or sell in Alder Bay with a local agent.\nsearch: ignored key\nstatus: written\n---\n\n# Ignored heading\n\nHero lede: Buying or selling, start with a short call.\n\nThe bay has three towns and one agent.\n',
  'about.md': '---\ntitle: About Marlow Finch\ndescription: Who Marlow is.\nh1: About Marlow\n---\n\n## How I work\n\nI answer the phone. **Every** call gets a plan.\n\n- Listen first\n- Then a list of homes\n\nSee [the buy page](/buy/).\n\n---\nwriter notes that never ship\n',
  'buy__alder-bay.md': '---\ntitle: Buy a home in {area}, {region}\ndescription: Buying in {area} takes {{fact:weeks}}.\n---\n\n## What it takes\n\nA typical purchase in {area} takes {{fact:weeks}} from offer to keys.\n',
};
export const STUB_FACTS = { '/buy/alder-bay/': { weeks: 'about six weeks' } };

export function makeStubGen(dir, o = {}) {
  const plan = o.plan || seedPlan();
  copyTree(CORE, path.join(dir, 'core'));
  copyTree(path.join(STUBS, 'templates'), path.join(dir, 'core', 'templates'));
  copyTree(path.join(STUBS, 'assets'), path.join(dir, 'core', 'assets'));
  fs.writeFileSync(path.join(dir, 'core', 'assets', 'omnikom-logo.png'), PNG);
  fs.writeFileSync(path.join(dir, 'build.mjs'), "import { run } from './core/build.mjs';\nrun(import.meta.url);\n");
  const c = path.join(dir, 'client');
  fs.mkdirSync(path.join(c, 'words'), { recursive: true });
  fs.mkdirSync(path.join(c, 'media'), { recursive: true });
  fs.writeFileSync(path.join(c, 'site.json'), JSON.stringify(plan, null, 2) + '\n');
  fs.writeFileSync(path.join(c, 'tokens.css'), o.tokens || TOKENS);
  if (o.style !== undefined) fs.writeFileSync(path.join(c, 'style.css'), o.style);
  fs.writeFileSync(path.join(c, 'media', 'hero.jpg'), PNG);   // a real 1 by 1 picture: its size is read (CORE-MEDIA)
  const words = o.words || STUB_WORDS;
  for (const [n, t] of Object.entries(words)) { fs.mkdirSync(path.dirname(path.join(c, 'words', n)), { recursive: true }); fs.writeFileSync(path.join(c, 'words', n), t); }
  const facts = o.facts === undefined ? STUB_FACTS : o.facts;
  if (facts) fs.writeFileSync(path.join(c, 'facts.json'), JSON.stringify(facts, null, 2) + '\n');
  if (o.lock !== false) writeLock(dir);
  return dir;
}
