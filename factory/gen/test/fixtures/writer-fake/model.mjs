// A stand-in for the model, used only by the writer-*.test.mjs files. It reads the PAGES TO WRITE line of the prompt and answers
// with invented pages that pass every check (letters-only filler, the phrase once in a plain statement, never in a heading, a question or the
// last paragraph, the area twice, the place facts as bullets, no heading a plan section shows, no contact closing).
// tweak(route, n, page, ctx) may change the n-th answer for a route (n counts from 1); a tweak returns the page, or a string to send as the whole answer.
const SYL = ['bar', 'del', 'fon', 'gil', 'hom', 'jan', 'kel', 'lor', 'mis', 'nor', 'pel', 'quin', 'ros', 'sul', 'tev', 'vor', 'wel', 'yor', 'zan', 'cor'];
const word = (i) => SYL[i % 20] + SYL[(i * 7 + 3) % 20] + SYL[Math.floor(i / 20) % 20] + SYL[Math.floor(i / 400) % 20];
const hash = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 100003; return h; };
export const filler = (n, seed = 0) => {
  const w = []; for (let i = 0; i < n; i++) w.push(word(i * 3 + seed * 4001 + 1));
  const s = []; for (let i = 0; i < w.length; i += 10) s.push(w.slice(i, i + 10).join(' ') + '.');
  return s.join(' ');
};
const count = (s) => s.split(/\s+/).filter((t) => /[A-Za-z0-9]/.test(t)).length;

// the phrase as a person says it (W-PHRASE refuses "buy a home alder bay"): the joining word "in" goes before the place name
const PLACES = ['alder bay', 'port wren', 'quince hollow', 'harrow fen', 'saltmarsh', 'lower eddy'];
const JOIN = ['in', 'a', 'an', 'the', 'near', 'for', 'of', 'to', 'at', 'on'];
const sayIt = (phrase) => {
  for (const p of PLACES) {
    const i = phrase.toLowerCase().indexOf(' ' + p);
    if (i > 0 && !JOIN.includes(phrase.slice(0, i).split(' ').pop().toLowerCase())) return phrase.slice(0, i) + ' in' + phrase.slice(i);
  }
  return phrase;
};

export function pageFor(spec) {
  const where = spec.area ? ' in ' + spec.area.name : '';
  const parts = ['## How the work goes', '', (spec.phrase ? 'This page is about ' + sayIt(spec.phrase) + '. ' : 'Here is how it works. ') + 'This is what the work looks like' + where + '.'];
  if (spec.placeFacts.length) parts.push('', ...spec.placeFacts.map((f) => '- ' + f));
  const closing = spec.area ? 'Ask about ' + spec.area.name + ' on the [home page](/).' : 'Start on the [home page](/).';
  const used = count(parts.join('\n')) + count(closing);
  const target = spec.words.min + 40;
  parts.push('', '### What to expect', '', filler(Math.max(10, target - used - 4), hash(spec.route)), '', closing);
  // the Questions block, when the call hands this page 3 or more question phrases: one question for each phrase, each with its own answer
  const qp = spec.questions && Array.isArray(spec.questions.phrases) ? spec.questions.phrases : [];
  if (qp.length >= 3) {
    parts.push('', '## Questions');
    for (const p of qp) {
      const withArea = spec.area && !p.toLowerCase().includes(spec.area.name.toLowerCase()) ? p + ' in ' + spec.area.name : p;
      parts.push('', '### ' + withArea[0].toUpperCase() + withArea.slice(1) + '?', '', filler(12, hash(spec.route + p)));
    }
  }
  return { route: spec.route, frontMatter: { title: spec.title, description: spec.description, h1: spec.h1, hero_lede: 'A short plain line for this page.' }, body: parts.join('\n') };
}

export function fakeModel({ tweak = null, rawFirst = null } = {}) {
  const calls = [];
  const seen = new Map();
  const seam = async ({ system, prompt, model }) => {
    const m = /PAGES TO WRITE \(JSON\):\n(.*)\n/.exec(prompt);
    const specs = JSON.parse(m[1]);
    calls.push({ system, prompt, model, routes: specs.map((s) => s.route) });
    if (rawFirst && calls.length === 1) return rawFirst;
    const pages = specs.map((s) => {
      const n = (seen.get(s.route) || 0) + 1; seen.set(s.route, n);
      const page = pageFor(s);
      return tweak ? tweak(s.route, n, page, { specs, calls }) : page;
    });
    const whole = pages.find((p) => typeof p === 'string');
    return whole !== undefined ? whole : JSON.stringify({ pages });
  };
  return { seam, calls };
}
