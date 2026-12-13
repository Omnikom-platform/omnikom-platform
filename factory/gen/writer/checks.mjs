// checks.mjs: the page checks of the WRITER (W-FRONT, W-LENGTH, W-PHRASE, W-HEAD, W-END, W-FORMTELL, W-GUIDES, W-LINKTEXT, W-ROLE, W-INVENTED, W-PLACE, W-SAME, W-FAIR, W-BANNED, W-MD, W-FORM, W-SPELL).
// Each check returns a list of problems [{code, msg}]; an empty list is a pass. A check gives ONE problem per page that lists
// every hit, so a retry prompt stays short. Node built-ins only; nothing here imports from outside factory/gen.

// the page checks of the WRITER also hold W-QUESTIONS (the "## Questions" block, read by the core as the page's question list)
// the keys of a words file that the core reads (core/lib/view.mjs: title, description, h1; the hero lede from hero_lede)
export const ALLOWED_KEYS = ['title', 'description', 'h1', 'hero_lede'];
const REQUIRED_KEYS = ['title', 'description', 'h1'];

const one = (code, hits) => (hits.length ? [{ code, msg: hits.join('; ') }] : []);
const norm = (s) => String(s).toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const esc = (s) => String(s).replace(/[.*+?^$|()[\]\\{}]/g, '\\$&');

// the plain words of a markdown body (link text kept, link address, marks and bullets dropped)
function plain(body) {
  return String(body).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_#>|\x60]/g, ' ');
}
export function wordCount(body) {
  return plain(body).split(/\s+/).filter((t) => /[A-Za-z0-9]/.test(t)).length;
}

const BIG = new Set(['service', 'service-area', 'area', 'about', 'guide', 'profile', 'post', 'item']);
// W-LENGTH ranges: the brief names service, service-area, area, about, guide, home, contact and tool; the other types are
// placed with the nearest named one (profile, post, item as guide; every hub and list page as contact).
export function lengthRange(type, hasPlaceFacts = true) {
  if ((type === 'area' || type === 'service-area') && !hasPlaceFacts) return { min: 180, max: 400, thin: true };
  if (BIG.has(type)) return { min: 280, max: 700, thin: false };
  if (type === 'home') return { min: 120, max: 400, thin: false };
  return { min: 60, max: 250, thin: false };
}
// ---- the "## Questions" block ---------------------------------------------------------------------------------------
// The core (core/lib/words.mjs) reads: the h2 "Questions", then "### question" lines each followed by its answer lines; the block ends at
// the next # or ## heading or the end of the body. splitQuestions finds the first block the same way.
const QHEAD = /^##\s+Questions\s*$/i;
export function splitQuestions(body) {
  const L = String(body).replace(/\r\n/g, '\n').split('\n');
  const starts = L.map((l, i) => (QHEAD.test(l) ? i : -1)).filter((i) => i >= 0);
  if (!starts.length) return { prose: L.join('\n'), lines: null, blocks: 0, after: [] };
  const s = starts[0];
  let e = L.length;
  for (let i = s + 1; i < L.length; i++) if (/^#{1,2}\s/.test(L[i])) { e = i; break; }
  const after = L.slice(e).filter((l) => /^##\s/.test(l));
  return { prose: L.slice(0, s).concat(L.slice(e)).join('\n'), lines: L.slice(s + 1, e), blocks: starts.length, after };
}
export const proseOf = (body) => splitQuestions(body).prose;
// the questions of a block: [{q, a}] and the faults the core would stop on
export function parseQuestions(lines) {
  const qs = [], faults = [];
  for (const l of lines || []) {
    const h = /^###\s+(.+?)\s*$/.exec(l);
    if (h) qs.push({ q: h[1], lines: [] });
    else if (qs.length) qs[qs.length - 1].lines.push(l.trim());
    else if (l.trim()) faults.push('text before the first question: "' + l.trim().slice(0, 40) + '"');
  }
  const out = qs.map((x) => ({ q: x.q, a: x.lines.filter(Boolean).join(' ') }));
  for (const x of out) if (!x.a) faults.push('the question "' + x.q.slice(0, 50) + '" has no answer');
  return { questions: out, faults };
}
export function questionCount(body) {
  const b = splitQuestions(body);
  return b.lines ? parseQuestions(b.lines).questions.length : 0;
}
const alnum = (s) => norm(plain(s)).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
// ctx.questions: {required, phrases} (the question phrases of this page, the area filled in); undefined = nothing to compare with
export function checkQuestions({ body, questions: qctx }) {
  if (!qctx) return [];
  const b = splitQuestions(body);
  const phrases = Array.isArray(qctx.phrases) ? qctx.phrases : [];
  if (!b.lines) return qctx.required ? [{ code: 'W-QUESTIONS', msg: 'the body must end with a "## Questions" block of 3 to 5 questions, one for each of these question phrases: ' + phrases.slice(0, 5).join(' | ') }] : [];
  const hits = [];
  if (b.blocks > 1) hits.push('there is more than one "## Questions" heading');
  if (b.after.length) hits.push('the Questions block must be the last h2 of the body; "' + b.after[0].slice(0, 40) + '" comes after it');
  if (!phrases.length) { hits.push('this page has no question phrase: write no Questions block and invent no question'); return [{ code: 'W-QUESTIONS', msg: hits.join('; ') }]; }
  const { questions, faults } = parseQuestions(b.lines);
  hits.push(...faults);
  if (questions.length < 3 || questions.length > 5) hits.push('the block has ' + questions.length + ' questions; it needs 3 to 5');
  const free = phrases.map(alnum).filter(Boolean);
  for (const x of questions) {
    if (!/\?\s*$/.test(x.q)) hits.push('the question "' + x.q.slice(0, 50) + '" does not end with "?"');
    const n = x.a ? wordCount(x.a) : 0;
    if (x.a && (n < 8 || n > 60)) hits.push('the answer to "' + x.q.slice(0, 40) + '" has ' + n + ' words; it needs 8 to 60');
    const qn = alnum(x.q), i = free.findIndex((p) => qn.includes(p));
    if (i < 0) hits.push('the question "' + x.q.slice(0, 60) + '" is not one of the question phrases of this page (' + phrases.slice(0, 5).join(' | ') + ')');
    else free.splice(i, 1);
  }
  return one('W-QUESTIONS', hits);
}

export function checkLength({ body: whole, type, hasPlaceFacts = true }) {
  const body = proseOf(whole);
  const n = wordCount(body), r = lengthRange(type, hasPlaceFacts);
  return n >= r.min && n <= r.max ? [] : [{ code: 'W-LENGTH', msg: 'the body has ' + n + ' words; a ' + type + ' page needs ' + r.min + ' to ' + r.max + (r.thin ? ' (no place facts: short page)' : '') }];
}

export function checkFront({ fm, expected }) {
  const hits = [];
  const f = fm && typeof fm === 'object' ? fm : {};
  for (const k of Object.keys(f)) if (!ALLOWED_KEYS.includes(k)) hits.push('the key "' + k + '" is not read by any section (allowed: ' + ALLOWED_KEYS.join(', ') + ')');
  for (const k of REQUIRED_KEYS) {
    if (typeof f[k] !== 'string' || !f[k].trim()) { hits.push(k + ' is missing'); continue; }
    if (f[k].trim() !== String(expected[k]).trim()) hits.push(k + ' must be exactly "' + expected[k] + '"');
  }
  for (const [k, v] of Object.entries(f)) if (typeof v !== 'string' || /[\r\n]/.test(v)) hits.push(k + ' must be a string on one line');
  return one('W-FRONT', hits);
}

// ---- W-HEAD ------------------------------------------------------------------------------------------------------
// A body "## " heading (not the Questions block) that equals, trimmed and in any case, the heading of a section of the page in the plan
// (headings: the area already filled in) is refused: the page would show two sections with the same heading.
export function checkHead({ body, headings }) {
  const list = (Array.isArray(headings) ? headings : []).filter((h) => typeof h === 'string' && h.trim()).map(norm);
  if (!list.length) return [];
  const hits = [];
  for (const l of proseOf(body).split('\n')) {
    const m = /^##\s+(.+?)\s*$/.exec(l);
    if (m && list.includes(norm(m[1])) && !hits.includes(m[1].trim())) hits.push(m[1].trim());
  }
  return one('W-HEAD', hits.map((h) => 'the page already shows a section named "' + h + '": do not write that heading in the body'));
}

// ---- W-END -------------------------------------------------------------------------------------------------------
// A page with a form or a cta section in the plan (action: {heading, kind}) does not close its body with a contact section: the last
// body "## " section (the Questions block not counted) must not start like a contact line.
const CONTACT_END = /^(get in touch|contact|say hello|reach (her|him|them|us|out)|call (her|him|them|us|today|now)|talk to|ask (her|him|them|us|a question|about)|start with a call|next steps?)\b/i;
export function checkEnd({ body, action }) {
  if (!action || typeof action !== 'object') return [];
  const heads = proseOf(body).split('\n').map((l) => /^##\s+(.+?)\s*$/.exec(l)).filter(Boolean).map((m) => m[1].trim());
  const last = heads[heads.length - 1];
  if (!last || !CONTACT_END.test(last)) return [];
  return [{ code: 'W-END', msg: 'the page ends with its own "' + (String(action.heading || '').trim() || action.kind || 'call to act') + '" section: do not close the body with a contact section' }];
}

// ---- W-PHRASE ----------------------------------------------------------------------------------------------------
// The phrase is counted the way a person says it: its words in the same order with, between two of them, zero to two joining
// words (in, a, an, the, near, for, of, to, at, on, a comma). "my" in the phrase may be written "your". The exact old form still counts.
const JOIN = new Set(['in', 'a', 'an', 'the', 'near', 'for', 'of', 'to', 'at', 'on', ',']);
// breaks: a sentence end (. ! ? ; :) is a token of its own, so a phrase is never counted across two sentences
// the dot after a short form (St., Mt., Ft.) is part of a name, not a sentence end
const SHORT = new Set(['st', 'mt', 'ft', 'pt', 'dr', 'mr', 'mrs', 'ms', 'jr', 'sr', 'ave', 'rd', 'blvd']);
const tokensOf = (s, breaks = false) => (norm(plain(s)).match(breaks ? /[a-z0-9']+|,|[.!?;:]/g : /[a-z0-9']+|,/g) || []).filter((t, i, a) => !(t === '.' && SHORT.has(a[i - 1])));
const sameWord = (t, w) => t === w || (w === 'my' && t === 'your');
export function phraseCount(text, phrase) {
  const exact = norm(plain(text)).split(norm(phrase)).length - 1;
  const pw = tokensOf(phrase).filter((t) => t !== ',');
  if (!pw.length) return exact;
  const tk = tokensOf(text, true);
  // tk[i..] must hold pw[j..]; the end of the match, or -1
  const rest = (i, j) => {
    if (j === pw.length) return i;
    for (let g = 0; g <= 2; g++) {
      if (g > 0 && !JOIN.has(tk[i + g - 1])) break;
      if (i + g < tk.length && sameWord(tk[i + g], pw[j])) { const e = rest(i + g + 1, j + 1); if (e >= 0) return e; }
    }
    return -1;
  };
  let n = 0;
  for (let i = 0; i < tk.length;) {
    const e = sameWord(tk[i], pw[0]) ? rest(i + 1, 1) : -1;
    if (e >= 0) { n++; i = e; } else i++;
  }
  return Math.max(exact, n);
}
// the place of the plan that the phrase holds after other words: {pre, name, tokens, post}, or null
function placeInPhrase(phrase, areas) {
  const pw = tokensOf(phrase).filter((t) => t !== ',');
  const names = (Array.isArray(areas) ? areas : []).map((a) => (a && typeof a === 'object' ? a.name : a)).filter((x) => typeof x === 'string' && x.trim());
  for (const name of names.sort((x, y) => y.length - x.length)) {
    const an = tokensOf(name).filter((t) => t !== ',');
    for (let p = 1; an.length && p + an.length <= pw.length; p++) {
      if (an.every((w, k) => pw[p + k] === w)) return { pre: pw.slice(0, p), name, tokens: an, post: pw.slice(p + an.length) };
    }
  }
  return null;
}
export function checkPhrase({ body: whole, phrase, areas = [], fm = {}, expected = null }) {
  if (!phrase) return [];
  const out = [];
  const prose = proseOf(whole);
  const n = phraseCount(prose, phrase);
  // the phrase is already in the page's h1 or title (the plan's, or the copy in the front matter): the body may hold it 0 or 1 times
  const top = [expected && expected.h1, expected && expected.title, fm && fm.h1, fm && fm.title].some((t) => typeof t === 'string' && phraseCount(t, phrase) > 0);
  if (n > 1) out.push({ code: 'W-PHRASE', msg: 'the phrase "' + phrase + '" is in the body ' + n + ' times; it stands once only' + (top ? ' (and not at all is fine: the h1 or title has it)' : '') + ' (the small joining words in, a, the, near, for, of, to, at, on may stand between its words)' });
  else if (n < 1 && !top) out.push({ code: 'W-PHRASE', msg: 'the phrase "' + phrase + '" is in the body 0 times; it must be there once (the small joining words in, a, the, near, for, of, to, at, on may stand between its words)' });
  // never in a heading outside the Questions block (prose has no Questions block), never in a question to the reader, never in the call to act
  const heads = prose.split('\n').filter((l) => /^#{2,4}\s/.test(l) && phraseCount(l, phrase) > 0).map((l) => l.replace(/^#+\s*/, '').trim());
  if (heads.length) out.push({ code: 'W-PHRASE', msg: 'the phrase "' + phrase + '" is in the body heading "' + heads[0].slice(0, 60) + '"; never put the phrase in a heading (the Questions block excepted)' });
  const asks = (plain(prose).match(/[^.!?\n]*\?/g) || []).filter((s) => phraseCount(s, phrase) > 0).map((s) => s.trim());
  if (asks.length) out.push({ code: 'W-PHRASE', msg: 'the phrase "' + phrase + '" is in the question "' + asks[0].slice(0, 70) + '"; never put the phrase in a question to the reader (the Questions block excepted)' });
  const paras = prose.split(/\n\s*\n/).map((p) => p.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n').trim()).filter(Boolean); // heading lines dropped, their text kept
  if (paras.length > 1 && phraseCount(paras[paras.length - 1], phrase) > 0) out.push({ code: 'W-PHRASE', msg: 'the phrase "' + phrase + '" is in the last paragraph before the Questions block, the call to act; never put the phrase in the call to act' });
  const pl = placeInPhrase(phrase, areas);
  const last = pl && pl.pre[pl.pre.length - 1];
  if (pl && !JOIN.has(last)) {
    const texts = [proseOf(whole), fm && fm.hero_lede, fm && fm.description].filter((x) => typeof x === 'string');
    // glued: ALL the phrase's words before the place (joining words allowed between them) end straight before the place.
    // A sentence end (. ! ? : ; or a new line) is a break, so "buy a home. Alder Bay has" and a name such as
    // "<business> Harrow Fen" (the page's words are not all there) are not glued.
    const glued = texts.some((t) => {
      const tk = String(plain(t)).toLowerCase().replace(/[\u2018\u2019]/g, "'").match(/[a-z0-9']+|,|[.!?:;\n]/g) || [];
      // tk[..e] ends with pre[..j]: the last of them at e, up to two joining words between two of them
      const ends = (e, j, gap = 2) => {
        if (j < 0) return true;
        for (let g = 0; g <= gap; g++) {
          if (g > 0 && !JOIN.has(tk[e - g + 1])) break;
          if (e - g >= 0 && sameWord(tk[e - g], pl.pre[j]) && ends(e - g - 1, j - 1)) return true;
        }
        return false;
      };
      for (let i = 1; i + pl.tokens.length <= tk.length; i++) if (pl.tokens.every((w, k) => tk[i + k] === w) && ends(i - 1, pl.pre.length - 1, 0)) return true;
      return false;
    });
    if (glued) out.push({ code: 'W-PHRASE', msg: 'the phrase "' + phrase + '" is written glued to the place ("' + last + ' ' + pl.name + '"); write it the way a person says it: ' + [...pl.pre, 'in', pl.name, ...pl.post].join(' ') });
  }
  return out;
}

const RANK = /(?:\b(?:best|top|leading|awards?|award-winning)\b|\bnumber one\b|#1\b)/gi;
// "top floor", "on top of", "a road leading to the dock", "suits you best": place words, not a rank (reviewer 2026-12-13)
function plainSense(text, m) {
  const w = m[0].toLowerCase();
  const before = text.slice(Math.max(0, m.index - 12), m.index).toLowerCase();
  const after = text.slice(m.index + m[0].length, m.index + m[0].length + 14).toLowerCase();
  if (w === 'top') return /^\s+(floors?|storeys?|stories|of|deck|steps?|end)\b/.test(after) || /\bon\s+$/.test(before);
  if (w === 'leading') return /^\s+(to|into|onto|from|up|down|off|out|past|towards?)\b/.test(after);
  if (w === 'best') return /^\s*([.,;:!?)]|$)/.test(after) && !/\b(the|our|a|is|are|were|was)\s+$/.test(before);
  return false;
}
const strings = (fm) => Object.values(fm || {}).filter((v) => typeof v === 'string');
// A number of two or more digits, a percent, a money amount, a year, a rank word or a quoted review must be in the facts the call held.
export function checkInvented({ body, fm = {}, factText }) {
  const text = [String(body), ...strings(fm)].join('\n');
  const facts = String(factText), factNorm = norm(facts), factSq = factNorm.replace(/\s+/g, '');
  const runs = (s) => (String(s).match(/\d+(?:[.,]\d+)*/g) || []).map((r) => r.replace(/,/g, ''));
  const inFacts = new Set(runs(facts));
  const hits = new Set();
  for (const r of runs(text)) if (r.replace(/\D/g, '').length >= 2 && !inFacts.has(r)) hits.add('the number "' + r + '"');
  for (const m of text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)/g)) if (!inFacts.has(m[1].replace(/,/g, ''))) hits.add('the money amount "' + m[0] + '"');
  for (const m of text.matchAll(/(\b[\w.]+\s*)?(%|\bpercent\b|\bper cent\b)/gi)) {
    if (!factSq.includes(norm(m[0]).replace(/\s+/g, ''))) hits.add('the percent "' + m[0].trim() + '"');
  }
  for (const m of text.matchAll(RANK)) {
    const w = norm(m[0]);
    if (plainSense(text, m)) continue;
    if (!(w === '#1' ? factNorm.includes('#1') : new RegExp('(^|[^a-z])' + esc(w) + '([^a-z]|$)').test(factNorm))) hits.add('the rank word "' + m[0] + '"');
  }
  for (const m of text.matchAll(/["“]([^"”\n]{12,})["”]/g)) {
    if (m[1].trim().split(/\s+/).length >= 5 && !factNorm.includes(norm(m[1]))) hits.add('the quoted text "' + m[1].slice(0, 50) + '"');
  }
  return one('W-INVENTED', [...hits].map((h) => h + ' is not in the facts'));
}

export function checkPlace({ body, areaName }) {
  if (!areaName) return [];
  const n = norm(plain(body)).split(norm(areaName)).length - 1;
  return n >= 2 ? [] : [{ code: 'W-PLACE', msg: 'the page names "' + areaName + '" ' + n + ' times; it must name its own area at least twice' }];
}

// ---- W-SAME ------------------------------------------------------------------------------------------------------
// the questions are left out of the sentences (the same question with another area name is allowed); the answers stay in
const sentencesOf = (body) => {
  const out = [];
  const b = splitQuestions(body);
  const text = b.lines ? proseOf(body) + '\n' + parseQuestions(b.lines).questions.map((x) => x.a).join('\n') : body;
  for (const line of plain(text).split('\n')) for (const s of line.split(/(?<=[.!?])\s+/)) {
    const t = norm(s).replace(/^[-\d.\s]+(?=[a-z])/, '').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (t.split(' ').length >= 3) out.push(t);
  }
  return out;
};
// items: [{route, body}] in page order. A sentence of 8 or more words on more than 2 pages, or 30 percent or more of a page's
// sentences shared with one other member: the LATER page carries the problem (it is the one to rewrite).
export function checkSame(items) {
  const sets = items.map((it) => new Set(sentencesOf(it.body)));
  const hits = items.map(() => []);
  const where = new Map();
  sets.forEach((s, i) => { for (const t of s) if (t.split(' ').length >= 8) { if (!where.has(t)) where.set(t, []); where.get(t).push(i); } });
  for (const [t, pages] of where) for (const i of pages.slice(2)) hits[i].push('the sentence "' + t.slice(0, 60) + '..." is on ' + pages.length + ' member pages (2 at most)');
  // an answer sentence of 8 or more words is on one member page only
  const ansOf = (body) => { const b = splitQuestions(body); return b.lines ? new Set(sentencesOf('## Questions\n' + parseQuestions(b.lines).questions.map((x) => '### q\n' + x.a).join('\n')).filter((t) => t.split(' ').length >= 8)) : new Set(); };
  const ans = items.map((it) => ansOf(it.body));
  for (let j = 1; j < items.length; j++) for (let i = 0; i < j; i++) for (const t of ans[j]) if (ans[i].has(t)) { hits[j].push('the answer sentence "' + t.slice(0, 60) + '..." is also an answer on ' + items[i].route + ' (an answer sentence of 8 words or more is on one member page only)'); break; }
  for (let j = 1; j < items.length; j++) for (let i = 0; i < j; i++) {
    let shared = 0; for (const t of sets[j]) if (sets[i].has(t)) shared++;
    const ratio = Math.max(shared / (sets[j].size || 1), shared / (sets[i].size || 1));
    if (shared && ratio >= 0.3) hits[j].push('it shares ' + Math.round(ratio * 100) + ' percent of its sentences with ' + items[i].route + ' (under 30 percent)');
  }
  return items.map((it, i) => (hits[i].length ? { route: it.route, code: 'W-SAME', msg: hits[i].join('; ') } : null)).filter(Boolean);
}

// ---- W-FAIR, W-BANNED ---------------------------------------------------------------------------------------------
const FAIR = ['family[- ]friendly', 'safe', 'safest', 'low crime', 'good schools?', 'best schools?', 'great schools?', 'exclusive', 'desirable neighbou?rs?',
  'young professionals?', 'retirees?', 'races?', 'racial', 'religions?', 'religious', 'national origin', 'ethnic(?:ity)?', 'disabled', 'disabilit(?:y|ies)', 'handicap(?:ped)?',
  'sex', 'gender', 'families', 'family status', 'seniors?', 'singles', 'elderly', 'children', 'kids', 'couples'];
const FAIR_RE = new RegExp('(?<![A-Za-z])(' + FAIR.join('|') + ')(?![A-Za-z])', 'gi');
// A proper name written the same way in the facts (two or more capitalised words: "Safe Harbor Park") is a thing, not a
// word about who lives in a place, so it is taken out before the check (reviewer 2026-12-13).
const NAME_RE = /[A-Z][A-Za-z']*(?:[ ]+[A-Z][A-Za-z']*)+/g;
export function checkFair(text, factText = '') {
  const q = (s) => String(s).replace(/[‘’]/g, "'");
  let t = q(text);
  for (const name of new Set(q(factText).match(NAME_RE) || [])) t = t.split(name).join(' ');
  const hits = [...new Set([...t.matchAll(FAIR_RE)].map((m) => m[0].toLowerCase()))];
  return one('W-FAIR', hits.map((h) => '"' + h + '" says who lives in a place or who it is for; describe things only (housing types, streets, parks, transit, distances)'));
}
const BANNED = [/nestled/i, /vibrant/i, /boasts?\b/i, /bustling/i, /dream homes?/i, /unparalleled/i, /world-class/i, /look no further/i, /in today's market/i, /top dollar/i,
  /\bguarantee/i, /hassle-free/i, /lorem/i, /\bTBC\b/, /\bTODO\b/, /as an ai\b/i];
export function checkBanned(text) {
  const t = String(text).replace(/[‘’]/g, "'");
  return one('W-BANNED', BANNED.filter((re) => re.test(t)).map((re) => 'the banned word or phrase "' + (re.exec(t) || [''])[0] + '"'));
}

// ---- W-MD ---------------------------------------------------------------------------------------------------------
export function checkMd({ body, fm = {}, routes = [], factText = '' }) {
  const hits = [];
  const text = String(body), facts = String(factText), factNorm = norm(facts);
  const factLines = facts.split('\n');
  const digitsIn = (s) => String(s).replace(/\D/g, '');
  for (const l of text.split('\n')) {
    if (/^# /.test(l)) hits.push('a first-level heading (the h1 comes from the hero): "' + l.slice(0, 40) + '"');
    else if (/^#{5,}/.test(l)) hits.push('a heading deeper than h4');
    if (/^\s*\|/.test(l)) hits.push('a table line');
    if (/^\s*>/.test(l)) hits.push('a quote line');
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) hits.push('a rule line (---) would cut the words file');
    if (/^(Hero lede|Placement|Then):/.test(l)) hits.push('a line starting "' + l.split(':')[0] + ':" (the core reads it as a directive; use hero_lede in the front matter)');
  }
  const all = [text, ...strings(fm)].join('\n');
  if (/<\/?[a-zA-Z][^>]*>/.test(all)) hits.push('an HTML tag');
  if (/!\[/.test(text)) hits.push('an image');
  if (/\{\{/.test(all)) hits.push('a {{ token (the build reads it as a fact key)');
  const set = new Set(routes);
  for (const m of text.matchAll(/(?<!!)\[([^\]]*)\]\(([^)\s]*)\)/g)) {
    const u = m[2];
    if (u.startsWith('/')) { const r = u.split('#')[0].split('?')[0]; if (!set.has(r)) hits.push('the link "' + u + '" goes to no route of the plan'); }
    else if (u.startsWith('#')) continue;
    else if (/^tel:/i.test(u)) { if (!factLines.some((l) => digitsIn(l).includes(digitsIn(u)))) hits.push('the phone link "' + u + '" is not in the facts'); }
    else if (!factNorm.includes(norm(u.replace(/^mailto:/i, '')))) hits.push('the link "' + u + '" is not in the facts');
  }
  const bare = text.replace(/!?\[[^\]]*\]\([^)]*\)/g, ' ');
  for (const m of bare.matchAll(/https?:\/\/[^\s<>()]+/g)) if (!factNorm.includes(norm(m[0].replace(/[.,;:]+$/, '')))) hits.push('the address "' + m[0] + '" is not in the facts');
  for (const m of bare.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) if (!factNorm.includes(norm(m[0]))) hits.push('the email "' + m[0] + '" is not in the facts');
  for (const m of bare.matchAll(/\+?\(?\d[\d ().-]{6,}\d/g)) {
    const d = digitsIn(m[0]);
    if (d.length >= 7 && !factLines.some((l) => digitsIn(l).includes(d))) hits.push('the phone number "' + m[0].trim() + '" is not in the facts');
  }
  return one('W-MD', hits);
}


// ---- W-FORM, W-SPELL (WRITER-4) ------------------------------------------------------------------------------------
// W-FORM: a page with no form section must not point to a form on the page. hasForm undefined = unknown, nothing is checked.
// "form on this page", "form below", "form above", "the form here" always point at this page. "fill in / fill out / use the form"
// point at this page unless the next 6 words name another page: "contact page" or "contact form", a route of the plan (not "/"),
// or a page of the plan as "<its title before |> page".
const FORM_HERE = /(?<![A-Za-z])(form\s+on\s+this\s+page|form\s+below|form\s+above|the\s+form\s+here)(?![A-Za-z])/gi;
const FORM_USE = /(?<![A-Za-z])(fill\s+in\s+the\s+form|fill\s+out\s+the\s+form|use\s+the\s+form)(?![A-Za-z])/gi;
const pageName = (t) => String(t == null ? '' : t).split('|')[0].replace(/\s+/g, ' ').trim().toLowerCase();
export function checkForm({ body, fm = {}, hasForm, routes = [], titles = [] }) {
  if (hasForm !== false) return [];
  const text = [String(body), ...(typeof fm.hero_lede === 'string' ? [fm.hero_lede] : [])].join('\n');
  const paths = (routes || []).filter((r) => typeof r === 'string' && r.length > 1).map((r) => r.toLowerCase());
  const names = [...new Set((titles || []).map(pageName).filter((n) => n.length >= 3))];
  const elsewhere = (after) => {
    const next = after.split(/\s+/).filter(Boolean).slice(0, 6).join(' ').toLowerCase();
    return /contact\s+(page|form)/.test(next) || paths.some((r) => next.includes(r)) || names.some((n) => next.includes(n + ' page'));
  };
  const found = [...[...text.matchAll(FORM_HERE)], ...[...text.matchAll(FORM_USE)].filter((m) => !elsewhere(text.slice(m.index + m[0].length)))];
  const hits = [...new Set(found.map((m) => m[0].toLowerCase().replace(/\s+/g, ' ')))];
  return one('W-FORM', hits.map((h) => 'the words "' + h + '" point to a form on this page; this page has no form: send the reader to the contact page instead'));
}

// W-SPELL: the British forms a US client does not use (whole words, any case) and the US form of each
export const BRITISH = {
  licence: 'license', licences: 'licenses', licenced: 'licensed', neighbourhood: 'neighborhood', neighbourhoods: 'neighborhoods',
  colour: 'color', colours: 'colors', centre: 'center', centres: 'centers', favourite: 'favorite', organise: 'organize', organised: 'organized',
  realise: 'realize', realised: 'realized', programme: 'program', enquiry: 'inquiry', enquiries: 'inquiries', whilst: 'while',
  metres: 'meters', kilometres: 'kilometers',
};
const BRITISH_RE = new RegExp('(?<![A-Za-z])(' + Object.keys(BRITISH).join('|') + ')(?![A-Za-z])', 'gi');
// the country of the plan: client.country, else client.market (a string, or an object with value or country), else the US privacy standard of the legal block
export function countryOf(plan) {
  const c = plan && typeof plan.client === 'object' && plan.client ? plan.client : {};
  const read = (v) => {
    if (typeof v === 'string') return v.trim().toUpperCase();
    if (v && typeof v === 'object') return read(v.value !== undefined ? v.value : v.country);
    return '';
  };
  const a = read(c.country) || read(c.market);
  if (a) return a;
  const l = c.legal && typeof c.legal === 'object' ? c.legal : {};
  return [l.privacy, l.terms].some((x) => typeof x === 'string' && /-us$/i.test(x)) ? 'US' : '';
}
const stripNames = (text, names) => {
  let t = String(text);
  for (const n of [...new Set((names || []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))].sort((x, y) => y.length - x.length)) t = t.replace(new RegExp(esc(n), 'gi'), ' ');
  return t;
};
const britishIn = (text, names) => [...new Set([...stripNames(text, names).matchAll(BRITISH_RE)].map((m) => m[0].toLowerCase()))];
const say = (w) => '"' + w + '" (US: "' + BRITISH[w] + '")';
// expected: the plan's title, description and h1 when known; a British form that is already in the plan's value is the plan's fault
export function checkSpell({ body, fm = {}, expected = null, country, names = [] }) {
  if (String(country || '').toUpperCase() !== 'US') return [];
  const hits = [];
  for (const k of ['title', 'description', 'h1']) {
    const p = expected && typeof expected[k] === 'string' ? britishIn(expected[k], names) : [];
    if (p.length) { hits.push("the plan's " + k + ' has the British spelling ' + p.map(say).join(', ') + '; the writer must copy it, so the plan must change'); continue; }
    const w = typeof fm[k] === 'string' ? britishIn(fm[k], names) : [];
    if (w.length) hits.push('the ' + k + ' has the British spelling ' + w.map(say).join(', '));
  }
  const w = britishIn(String(body), names);
  if (w.length) hits.push('the body has the British spelling ' + w.map(say).join(', '));
  const l = typeof fm.hero_lede === 'string' ? britishIn(fm.hero_lede, names) : [];
  if (l.length) hits.push('the hero_lede has the British spelling ' + l.map(say).join(', '));
  return one('W-SPELL', hits);
}

// ---- W-FORMTELL, W-GUIDES (WRITER-6) --------------------------------------------------------------------------------
// W-FORMTELL: the body does not describe the form that stands beside it. Refused: a body heading (h2 to h4, the Questions block not read) with
// the whole word "form"; a sentence (ends as phraseCount reads them: . ! ? ; : or a new line, St./Mt. kept whole) with the whole word "form"
// or "note" together with asks, ask for, field, fields, box or boxes (the lines of one paragraph read as one text). A plain pointer ("use the form on this page") stays allowed.
const FORM_WORD = /(?<![A-Za-z])form(?![A-Za-z])/i;
const FORMTELL_PAIR = /(?<![A-Za-z])(form|note)(?![A-Za-z])/i;
const FORMTELL_ASK = /(?<![A-Za-z])(asks|ask\s+for|fields?|box(?:es)?)(?![A-Za-z])/i;
function sentencesOfLine(line) {
  const out = [];
  let cur = '';
  const re = /[^\s]+\s*/g;
  for (const m of line.matchAll(re)) {
    const w = m[0];
    const bare = w.trim();
    const ends = /[.!?;:]$/.test(bare) && !(bare.endsWith('.') && SHORT.has(bare.slice(0, -1).toLowerCase().replace(/[^a-z]/g, '')));
    cur += w;
    if (ends) { out.push(cur.trim()); cur = ''; }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const cut80 = (s) => s.trim().replace(/\s+/g, ' ').slice(0, 80);
export function checkFormTell({ body }) {
  const hits = [];
  const say = (what) => 'the body describes the form ("' + cut80(what) + '"): the form stands on the page; do not list or describe its fields';
  // the lines of one paragraph are read as one text (a sentence may wrap); a blank line, a heading or a list, quote or table line ends it
  let para = [];
  const flush = () => { if (para.length) for (const s of sentencesOfLine(plain(para.join(' ')))) if (FORMTELL_PAIR.test(s) && FORMTELL_ASK.test(s)) hits.push(say(s)); para = []; };
  for (const l of proseOf(body).split('\n')) {
    const h = /^#{1,6}\s+(.+?)\s*$/.exec(l);
    if (h) { flush(); if (/^#{2,4}\s/.test(l) && FORM_WORD.test(h[1])) hits.push(say(plain(h[1]).trim())); continue; }
    if (!l.trim()) { flush(); continue; }
    if (/^\s*([-*+>|]|\d+[.)])\s?/.test(l)) { flush(); para = [l]; flush(); continue; }
    para.push(l);
  }
  flush();
  return one('W-FORMTELL', [...new Set(hits)]);
}

// W-GUIDES: under a body heading with the whole word guide or guides, every link (to the next heading) goes to a plan page of type "guide".
// pages: [{route, type}] of the plan; none known = nothing is checked; a route the plan does not have is W-MD's business.
export function checkGuides({ body, pages }) {
  if (!Array.isArray(pages) || !pages.length) return [];
  const type = new Map(pages.filter((p) => p && typeof p.route === 'string').map((p) => [p.route, p.type]));
  const hits = [];
  let under = null;
  for (const l of proseOf(body).split('\n')) {
    const h = /^#{1,6}\s+(.+?)\s*$/.exec(l);
    if (h) { under = /(?<![A-Za-z])guides?(?![A-Za-z])/i.test(h[1]) ? h[1].trim() : null; continue; }
    if (!under) continue;
    for (const m of l.matchAll(/(?<!!)\[[^\]]*\]\(([^)\s]*)\)/g)) {
      const r = m[1].split('#')[0].split('?')[0];
      if (type.has(r) && type.get(r) !== 'guide') { const t = 'the list under "' + under + '" links ' + r + ', which is not a guide page'; if (!hits.includes(t)) hits.push(t); }
    }
  }
  return one('W-GUIDES', hits);
}

// ---- W-LINKTEXT, W-ROLE (WRITER-7) ----------------------------------------------------------------------------------
// W-LINKTEXT: an inside link whose text is the target page's title (or its part before " | ") or h1 reads as a search phrase glued in.
// pages: [{route, title, h1}]; outside links, routes not in the list and pages with no title or h1 are not judged.
export function checkLinkText({ body, pages }) {
  if (!Array.isArray(pages) || !pages.length) return [];
  const names = new Map();
  for (const p of pages) {
    if (!p || typeof p.route !== 'string') continue;
    const set = new Set([p.title, String(p.title || '').split(' | ')[0], p.h1].map((x) => norm(x || '')).filter(Boolean));
    names.set(p.route, set);
  }
  const hits = [];
  for (const m of String(body).matchAll(/(?<!!)\[([^\]]*)\]\(([^)\s]*)\)/g)) {
    const r = m[2].split('#')[0].split('?')[0];
    const text = norm(m[1]);
    if (text && names.has(r) && names.get(r).has(text)) { const t = 'the link "' + m[1].trim().replace(/\s+/g, ' ') + '" to ' + r + ' uses the title or heading of that page as its text'; if (!hits.includes(t)) hits.push(t); }
  }
  return hits.length ? [{ code: 'W-LINKTEXT', msg: hits.join('; ') + ': name the page in a few plain words inside the sentence (for example: the Alder Bay buying page, her guide to selling first)' }] : [];
}

// W-ROLE: the facts give a role without "the"; "the" directly before it claims the only one. roles: the role values of the facts.
export function checkRole({ body, roles }) {
  if (!Array.isArray(roles)) return [];
  const text = norm(plain(body));
  const hits = [];
  for (const r of roles) {
    const role = norm(r || '');
    if (role && new RegExp('(?<![a-z])the ' + esc(role)).test(text) && !hits.includes(role)) hits.push(role);
  }
  return hits.length ? [{ code: 'W-ROLE', msg: hits.map((h) => '"the ' + h + '"').join('; ') + ": write the role as the facts give it; 'the' in front claims the only one" }] : [];
}

// every check of one page. ctx: {entry, fm, body, expected, phrase, hasPlaceFacts, routes, factText, hasForm, titles, country, names, headings, action, pages, roles}
export function checkPage(ctx) {
  const { entry, fm, body, expected, phrase, hasPlaceFacts, routes, factText } = ctx;
  const text = [String(body), ...strings(fm)].join('\n');
  return [
    ...checkFront({ fm, expected }),
    ...checkLength({ body, type: entry.type, hasPlaceFacts }),
    ...checkPhrase({ body, phrase, fm, expected, areas: Array.isArray(ctx.areas) ? ctx.areas : (entry.area ? [entry.area] : []) }),
    ...checkInvented({ body, fm, factText }),
    ...(entry.area ? checkPlace({ body, areaName: entry.area.name }) : []),
    ...checkFair(text, factText),
    ...checkBanned(text),
    ...checkMd({ body, fm, routes, factText }),
    ...checkQuestions({ body, questions: ctx.questions }),
    ...checkHead({ body, headings: ctx.headings }),
    ...checkEnd({ body, action: ctx.action }),
    ...checkForm({ body, fm, hasForm: ctx.hasForm, routes, titles: ctx.titles }),
    ...checkSpell({ body, fm, expected, country: ctx.country, names: ctx.names }),
    ...checkFormTell({ body }),
    ...checkGuides({ body, pages: ctx.pages }),
    ...checkLinkText({ body, pages: ctx.pages }),
    ...checkRole({ body, roles: ctx.roles }),
  ];
}
