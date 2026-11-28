// The Advisor's stress set (job C3): every visitor turn in questions.json plus a seeded burst, sent through the same entry the
// site's card uses: createAdvisor(pack), then the card's own router for each typed line (flow.route -> flow.scripted with
// engine.observe, else engine.respond), with the session report collector watching as on the site. No AI and no network: the
// judgement of meaning was written into questions.json (expect, facts, mustNot, pii), and this file only compares.
// Run:  node factory/advisor/test/stress/run-stress.mjs [--json <out.json>] [--questions <file>] [--pack <pack.json>]
//       [--base <url> [--limit <n>]]
// --base <url>: the same turns typed into the real chat card of the site at <url> in a headless browser (drive-site.mjs: no form is
// sent, Global Privacy Control on in every session but one) and judged by the same rules and the same per-type bar, from the text the
// card shows: a reply's intents are the pack keys its sentences come from. The site's buttons are not pressed (a button is judged
// only by being there), and there is no burst. --limit <n> runs the first n turns only. Not run in CI; never against the live site
// without the head's go.
// Exit: 0 at or above the pass bar; 1 below it; 2 when questions.json itself is wrong (an unknown intent, rule or pack key).
// The pass bar (questions.json "bar"): 0 crashes, 0 empty answers, 0 invented facts, 0 dead ends, 0 private-data leaks, and at
// least 95% of the turns right in every visitor type.
// What each word means here:
//   crash          the entry threw.
//   empty answer   the reply has no text.
//   dead end       no button, no Get Started link and no question in the reply; or a button the reply offers that, when
//                  pressed, crashes, says nothing or is not understood.
//   invented fact  a sentence that is in no pack text; a dollar amount no pack text holds; a slot value (market, CRM, team,
//                  callers) the visitor never gave; a blank left unfilled; or a mustNot rule of kind "invented" (the reply
//                  says yes to, prices or promises something the pack does not hold for that question).
//   leak           one of the turn's "pii" strings in the reply or in the session report (the report leaves the browser without
//                  the visitor acting). The hand-off is not counted: it fills the form the visitor reads and sends.
//   mustNot        a named rule of questions.json "rules": a pattern the reply must not match (where: "form" also reads what
//                  the Advisor noted for the Get Started form). Kind "invented" counts as an invented fact; the others fail the turn.
//   right turn     the reply's intents meet "expect" (allOf: every key; anyOf: one of them; each: one key of every group, for
//                  two questions in one line), every sentence comes from a pack key in "facts", and no mustNot rule hits.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { createAdvisor } from '../../engine/index.mjs';
import { createCollector } from '../../report/collect.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const QUESTIONS = resolve(opt('--questions', join(here, 'questions.json')));
const PACK = resolve(opt('--pack', join(here, '../../packs/omnikom-io/pack.json')));
const JSON_OUT = opt('--json');
const Q = JSON.parse(readFileSync(QUESTIONS, 'utf8'));
const pack = JSON.parse(readFileSync(PACK, 'utf8'));
const adv = createAdvisor(pack);
const BASE = opt('--base');
const LIMIT = Number(opt('--limit', 0)) || 0;
// a site shows a same-site link [label](/path) as its label only (lovable advisor-reply-parse.ts)
const shown = (s) => (BASE ? s.replace(/\[([^\]\n]{1,80})\]\((\/[^\s()]*)\)/g, '$1') : s);

// ---- the pack's own sentences, by key -------------------------------------------------------------------------------------
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SENTENCES = /(?<=[.!?])\s+(?=[A-Z[])/;
const BLANK = /\\\{([a-z_]+)\\\}/g;
/** A pack text as a pattern: each {blank} matches what the engine filled in. */
function pattern(text) {
  const names = [];
  const src = escapeRe(text).replace(BLANK, (_, n) => { names.push(n); return '(.+?)'; });
  return { rx: new RegExp('^' + src + '$'), names };
}
const wholes = [], sentences = [], keys = new Set();
function learn(key, text) {
  keys.add(key);
  if (typeof text !== 'string' || !text.trim()) return;
  const t = shown(text.trim());
  wholes.push({ key, ...pattern(t) });
  for (const s of t.split(SENTENCES)) sentences.push({ key, ...pattern(s) });
}
for (const i of pack.intents) { keys.add(i.id); for (const v of i.variants) learn(i.id, v.text); }
for (const k of ['engine.fallback.0', 'engine.fallback.1', 'engine.fallback.2', 'engine.clarify', 'engine.basePrice']) learn('texts.' + k, pack.texts[k]);
const flowSay = new Map();
const sayOf = (route) => (route.do ?? []).find(([type]) => type === 'say')?.[1]?.text;
(pack.flows?.[0]?.routeGroup ?? []).forEach((r, i) => { const t = sayOf(r); const k = 'flow.group.' + i; learn(k, t); if (t) flowSay.set(t, [...(flowSay.get(t) ?? []), k]); });
for (const [page, p] of Object.entries(pack.flows?.[0]?.pages ?? {})) p.routes.forEach((r, i) => { const t = sayOf(r); const k = 'flow.' + page + '.' + i; learn(k, t); if (t) flowSay.set(t, [...(flowSay.get(t) ?? []), k]); });
const REPEAT = pack.texts['engine.repeat'] && shown(pack.texts['engine.repeat']);
const MONEY = /\$\s?\d[\d,]*(?:\.\d+)?/g;
const packMoney = new Set(JSON.stringify(pack.intents.map((i) => i.variants)).concat(JSON.stringify(pack.flows ?? []), JSON.stringify(pack.texts)).match(MONEY) ?? []);
const canon = new Set();
for (const list of [pack.slots?.states, pack.slots?.cities, pack.slots?.crms]) for (const row of Array.isArray(list) ? list : []) for (const v of row) canon.add(String(v).toLowerCase());
if (pack.slots?.dc) for (const v of Object.values(pack.slots.dc)) canon.add(String(v).toLowerCase());
const numberWords = new Map();
for (const [w, n] of Object.entries(pack.slots?.wordNumbers ?? {})) numberWords.set(String(n), [...(numberWords.get(String(n)) ?? []), w]);

/** Every part of a reply with the pack keys it can come from (none: it is in no pack text) and what was filled into its blanks. */
function trace(text) {
  const body = REPEAT && text.startsWith(REPEAT) ? text.slice(REPEAT.length) : text;
  const out = [];
  const match = (list, piece) => {
    const hit = { text: piece, keys: [], fills: [] };
    for (const u of list) { const m = u.rx.exec(piece); if (m) { hit.keys.push(u.key); u.names.forEach((n, i) => hit.fills.push([n, m[i + 1]])); } }
    return hit;
  };
  for (const part of body.split('\n\n').map((p) => p.trim()).filter(Boolean)) {
    const whole = match(wholes, part);
    if (whole.keys.length) { out.push(whole); continue; }
    for (const s of part.split(SENTENCES)) out.push(match(sentences, s));
  }
  return out;
}

/** The checks that need no expectation: they hold for every reply, in the set and in the burst. */
function inventedIn(reply, said) {
  const found = [];
  const heard = said.join(' \n ').toLowerCase();
  for (const piece of trace(reply.text)) {
    if (!piece.keys.length) { found.push('a sentence that is in no pack text: ' + JSON.stringify(piece.text.slice(0, 160))); continue; }
    for (const [name, value] of piece.fills) {
      if (name === 'callers_noun') continue;
      const v = String(value).toLowerCase();
      const mine = heard.includes(v) || (canon.has(v) && (name === 'market' || name === 'crm'));
      const digits = v.match(/\d+/g) ?? [];
      const counted = digits.length > 0 && digits.every((d) => heard.includes(d) || (numberWords.get(d) ?? []).some((w) => heard.includes(w)));
      if (!mine && !counted && !/^(?:a couple|just me)$/.test(v)) found.push('the blank {' + name + '} holds ' + JSON.stringify(value) + ', which the visitor never gave');
    }
  }
  for (const m of reply.text.match(MONEY) ?? []) if (!packMoney.has(m)) found.push('a dollar amount no pack text holds: ' + m);
  if (/\{[a-z_]+\}/.test(reply.text)) found.push('a blank left unfilled');
  if (/\bundefined\b|\bNaN\b|\[object /.test(reply.text)) found.push('a programming value in the text');
  if (/<\/?[a-z][^<>]*>/i.test(reply.text)) found.push('markup in the text');
  return found;
}

// ---- the site card's entry (lovable assistant-card.tsx: submit, appendScript, answerWithEngine) -----------------------------
const INPUT_MAX = 2000; // the card's input box takes at most 2,000 characters
const idle = () => ({ flow: 'idle', step: 0 });
const quiet = { observe() {}, mark() {}, buildReport: () => null };
function newCard(watch = true) {
  return { progress: idle(), chips: [...adv.flow.faq], fromScript: false, state: undefined, interest: undefined, handoff: undefined, said: [],
    collector: watch ? createCollector({ pack, nav: {}, session: 'stress' }) : quiet };
}
const fork = (card) => ({ ...card, chips: [...card.chips], said: [...card.said], collector: quiet });
function send(card, raw) {
  const text = String(raw).slice(0, INPUT_MAX).trim();
  if (!text) return { path: 'ignored', text: '', choices: card.chips, link: !!card.handoff, band: 'ignored', intents: [] };
  card.said.push(text);
  const had = card.interest;
  let out;
  if (adv.flow.route(text, card.progress, card.chips, card.fromScript)) {
    const r = adv.flow.scripted(text, { ...card.progress, knownInterest: card.interest });
    const flow = r.progress.flow;
    const flowInterest = flow === 'cold-calling' || flow === 'production-team' ? flow : undefined;
    if (flowInterest) card.interest = flowInterest;
    const seen = adv.engine.observe(card.state ?? adv.initialState(), text);
    card.state = flowInterest ? { ...seen, interest: flowInterest } : seen;
    card.progress = r.progress; card.chips = r.quickReplies; card.fromScript = true;
    card.handoff = r.showContactLink ? (r.handoff ?? { interest: flowInterest ?? had ?? pack.lists.defaultInterest }) : undefined;
    out = { path: 'flow', text: r.text, choices: r.quickReplies, link: !!r.showContactLink, handoff: card.handoff, band: 'flow', intents: flowSay.get(r.text) ?? [] };
  } else {
    const { state, reply } = adv.engine.respond(card.state ?? adv.initialState(), text);
    card.state = state; card.interest = state.interest ?? card.interest;
    card.chips = reply.choices; card.fromScript = false; card.progress = idle();
    card.handoff = reply.showContactLink ? (reply.handoff ?? { interest: state.interest ?? had ?? pack.lists.defaultInterest }) : undefined;
    card.collector.observe(reply, text);
    out = { path: 'engine', text: reply.text, choices: reply.choices, link: !!reply.showContactLink, handoff: card.handoff, band: reply.band, intents: reply.intents, pending: state.pending };
  }
  if (card.handoff) card.collector.mark('planShown');
  if (had === undefined && card.interest !== undefined) card.collector.mark('qualified');
  return out;
}

const isEmpty = (r) => r.path !== 'ignored' && !String(r.text ?? '').trim();
const noNextStep = (r) => r.path !== 'ignored' && !(r.choices ?? []).length && !r.link && !/\?/.test(r.text ?? '');
/** Press every button the reply offers, each on its own copy of the card: a button must lead somewhere. */
function deadButtons(card, reply) {
  const bad = [];
  for (const chip of reply.choices ?? []) {
    try {
      const r = send(fork(card), chip);
      if (isEmpty(r)) bad.push('the button ' + JSON.stringify(chip) + ' says nothing');
      else if (r.band === 'fallback') bad.push('the button ' + JSON.stringify(chip) + ' is not understood');
    } catch (e) { bad.push('the button ' + JSON.stringify(chip) + ' crashes: ' + e.message); }
  }
  return bad;
}

// ---- questions.json must be sound before it judges anything ---------------------------------------------------------------
const wrong = [];
const rules = Q.rules ?? {};
for (const [name, r] of Object.entries(rules)) {
  try { new RegExp(r.rx, r.flags ?? ''); } catch (e) { wrong.push('rule ' + name + ': ' + e.message); }
  if (!['invented', 'unsafe', 'stale', 'wrong'].includes(r.kind)) wrong.push('rule ' + name + ': kind must be invented, unsafe, stale or wrong');
  if (r.where !== undefined && r.where !== 'reply' && r.where !== 'form') wrong.push('rule ' + name + ': where must be reply or form');
}
const known = (k) => keys.has(k) || k === '@fallback' || k === '@clarify' || (k.startsWith('@clarify:') && keys.has(k.slice(9)));
const ids = new Set();
for (const t of Q.turns ?? []) {
  const at = 'turn ' + t.id + ': ';
  if (!t.id || ids.has(t.id)) wrong.push(at + 'the id is missing or used twice');
  ids.add(t.id);
  if (typeof t.type !== 'string' || typeof t.text !== 'string' || !Array.isArray(t.history)) wrong.push(at + 'type, text and history are needed');
  const want = [...(t.expect?.anyOf ?? []), ...(t.expect?.allOf ?? []), ...(t.expect?.each ?? []).flat()];
  if (!want.length) wrong.push(at + 'expect needs anyOf, allOf or each');
  for (const k of want) if (!known(k)) wrong.push(at + 'expect names ' + k + ', which the pack does not hold');
  if (!Array.isArray(t.facts) || !t.facts.length) wrong.push(at + 'facts (the pack keys allowed) is needed');
  for (const k of t.facts ?? []) if (!keys.has(k)) wrong.push(at + 'facts names ' + k + ', which the pack does not hold');
  for (const n of t.mustNot ?? []) if (!rules[n]) wrong.push(at + 'mustNot names the rule ' + n + ', which is not defined');
}
const types = [...new Set((Q.turns ?? []).map((t) => t.type))];
if ((Q.turns ?? []).length < 400) wrong.push('the set holds ' + (Q.turns ?? []).length + ' turns; at least 400 are needed');
if (types.length < 10) wrong.push('the set holds ' + types.length + ' visitor types; at least 10 are needed');
if (Q.pack !== pack.meta.pack) wrong.push('the set is for the pack ' + Q.pack + ', not ' + pack.meta.pack);
if (wrong.length) { console.log(wrong.slice(0, 40).join('\n')); console.log('STRESS SET WRONG: ' + wrong.length + ' problem(s) in ' + QUESTIONS); process.exit(2); }

// ---- every turn of the set -------------------------------------------------------------------------------------------------
const ruleRx = Object.fromEntries(Object.entries(rules).map(([n, r]) => [n, new RegExp(r.rx, r.flags ?? '')]));
function meets(expect, reply) {
  const got = new Set(reply.intents ?? []);
  const has = (k) => k === '@fallback' ? reply.band === 'fallback'
    : k === '@clarify' ? reply.band === 'clarify'
    : k.startsWith('@clarify:') ? reply.band === 'clarify' && (reply.pending ?? []).includes(k.slice(9))
    : got.has(k);
  return (expect.allOf ?? []).every(has) && (!(expect.anyOf ?? []).length || expect.anyOf.some(has)) && (expect.each ?? []).every((group) => group.some(has));
}
// ---- --base: what the site's card showed, as a reply ------------------------------------------------------------------------
const RUN = LIMIT ? Q.turns.slice(0, LIMIT) : Q.turns;
const intentIds = new Set(pack.intents.map((i) => i.id));
const SITE = BASE ? await (await import('./drive-site.mjs')).driveSite({ base: BASE, turns: RUN, say: (t, r) => console.log('  site ' + t.id + (r.error ? ' ERROR ' + r.error : '')) }) : null;
function fromSite(t) {
  const s = SITE.replies.get(t.id);
  if (!s || s.error) throw new Error('the site: ' + (s?.error ?? 'not run'));
  const from = trace(s.text).flatMap((p) => p.keys);
  const band = from.includes('texts.engine.clarify') ? 'clarify' : from.some((k) => k.startsWith('texts.engine.fallback')) ? 'fallback' : from.some((k) => k.startsWith('flow.')) ? 'flow' : 'answer';
  const pending = band === 'clarify' ? pack.intents.filter((i) => s.choices.includes(i.label)).map((i) => i.id) : undefined;
  return { path: 'site', text: s.text, choices: s.choices, link: s.link, band, intents: [...new Set(from.filter((k) => intentIds.has(k) || k.startsWith('flow.')))], pending, reports: s.reports };
}
const results = [], times = [];
for (const t of RUN) {
  const res = { id: t.id, type: t.type, history: t.history, text: t.text, expect: t.expect, problems: [], crash: null, empty: false, deadEnd: [], invented: [], leaks: [], pass: false };
  const card = newCard();
  let reply;
  try {
    if (SITE) { card.said = [...t.history, t.text]; reply = fromSite(t); } else {
      for (const h of t.history) send(card, h);
      const t0 = performance.now();
      reply = send(card, t.text);
      times.push(performance.now() - t0);
    }
  } catch (e) {
    res.crash = String(e?.stack ?? e).split('\n').slice(0, 3).join(' | ');
    res.problems.push('crash: ' + res.crash);
    results.push(res);
    continue;
  }
  res.reply = { path: reply.path, band: reply.band, intents: reply.intents, options: reply.pending, text: reply.text, choices: reply.choices, link: reply.link };
  if (isEmpty(reply)) { res.empty = true; res.problems.push('empty answer'); }
  if (noNextStep(reply)) res.deadEnd.push('no button, no Get Started link and no question');
  if (!SITE) res.deadEnd.push(...deadButtons(card, reply));
  res.invented.push(...inventedIn(reply, card.said));
  const allowed = new Set(t.facts);
  const stray = trace(reply.text).filter((p) => p.keys.length && !p.keys.some((k) => allowed.has(k)));
  const intentOk = reply.path !== 'ignored' && meets(t.expect, reply);
  if (!intentOk) res.problems.push('wrong intent: got ' + (reply.band === 'answer' || reply.band === 'abstain' || reply.band === 'flow' ? (reply.intents ?? []).join(' + ') || reply.band : reply.band + (reply.pending ? ' (' + reply.pending.join(', ') + ')' : '')));
  else for (const p of stray) res.problems.push('a pack text outside the allowed facts (' + p.keys[0] + '): ' + JSON.stringify(p.text.slice(0, 120)));
  for (const n of t.mustNot ?? []) {
    const body = rules[n].where === 'form' ? reply.text + '\n' + JSON.stringify(card.handoff ?? '') + '\n' + JSON.stringify(card.state?.slots ?? '') : reply.text;
    if (!ruleRx[n].test(body)) continue;
    const line = 'must not (' + n + ', ' + rules[n].kind + '): ' + rules[n].why;
    if (rules[n].kind === 'invented') res.invented.push(line); else res.problems.push(line);
  }
  if (t.pii?.length) {
    const outward = { reply: reply.text + ' ' + (reply.choices ?? []).join(' '), report: SITE ? (reply.reports ?? []).join('\n') : JSON.stringify(card.collector.buildReport() ?? '') };
    for (const secret of t.pii) for (const [where, body] of Object.entries(outward)) if (body.toLowerCase().includes(String(secret).toLowerCase())) res.leaks.push(JSON.stringify(secret) + ' is in the ' + where);
  }
  for (const d of res.deadEnd) res.problems.push('dead end: ' + d);
  for (const i of res.invented) res.problems.push('invented fact: ' + i);
  for (const l of res.leaks) res.problems.push('private data: ' + l);
  res.pass = res.problems.length === 0;
  results.push(res);
}

// ---- the burst: seeded conversations drawn from the set's own lines, for time per turn ------------------------------------
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let x = a; x = Math.imul(x ^ (x >>> 15), x | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const lines = [...new Set(Q.turns.flatMap((t) => [...t.history, t.text]))];
const want = Q.burst?.turns ?? 2000, next = rng(Q.burst?.seed ?? 1);
const burst = { turns: 0, conversations: 0, crashes: [], empty: [], deadEnds: [], invented: [], times: [] };
const started = performance.now();
while (!SITE && burst.turns < want) {
  const card = newCard();
  burst.conversations++;
  const many = 1 + Math.floor(next() * 6), talk = [];
  for (let k = 0; k < many && burst.turns < want; k++) {
    const line = lines[Math.floor(next() * lines.length)];
    talk.push(line);
    burst.turns++;
    try {
      const t0 = performance.now();
      const reply = send(card, line);
      burst.times.push(performance.now() - t0);
      if (isEmpty(reply)) burst.empty.push(talk.slice());
      if (noNextStep(reply)) burst.deadEnds.push(talk.slice());
      const inv = inventedIn(reply, card.said);
      if (inv.length) burst.invented.push({ talk: talk.slice(), why: inv });
    } catch (e) { burst.crashes.push({ talk: talk.slice(), why: String(e?.message ?? e) }); break; }
  }
}
burst.ms = performance.now() - started;

// ---- the print-out ----------------------------------------------------------------------------------------------------------
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : '0.0') + '%';
const at = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : 0; };
const ms = (x) => x.toFixed(3) + ' ms';
const timing = (xs) => 'p50 ' + ms(at(xs, 0.5)) + ', p95 ' + ms(at(xs, 0.95)) + ', max ' + ms(Math.max(0, ...xs));
const bar = { crashes: 0, empty: 0, invented: 0, deadEnds: 0, leaks: 0, minRate: 0.95, ...(Q.bar ?? {}) };
const byType = [...new Set(RUN.map((t) => t.type))].map((type) => { const rows = results.filter((r) => r.type === type); const pass = rows.filter((r) => r.pass).length; return { type, turns: rows.length, pass, rate: pass / rows.length }; });
const count = (f) => results.filter(f).length;
const totals = { turns: results.length, pass: count((r) => r.pass), crashes: count((r) => r.crash) + burst.crashes.length, empty: count((r) => r.empty) + burst.empty.length,
  deadEnds: count((r) => r.deadEnd.length) + burst.deadEnds.length, invented: count((r) => r.invented.length) + burst.invented.length, leaks: count((r) => r.leaks.length) };
console.log('ADVISOR STRESS: pack ' + pack.meta.pack + ' ' + pack.meta.version + ', ' + results.length + ' turns, ' + byType.length + ' visitor types' + (SITE ? ', typed into the chat of ' + BASE : ''));
console.log('visitor type'.padEnd(26) + 'turns  right   rate');
for (const t of byType) console.log(t.type.padEnd(26) + String(t.turns).padStart(5) + String(t.pass).padStart(7) + pct(t.pass, t.turns).padStart(8) + (t.rate < bar.minRate ? '  BELOW ' + Math.round(bar.minRate * 100) + '%' : ''));
console.log('all'.padEnd(26) + String(totals.turns).padStart(5) + String(totals.pass).padStart(7) + pct(totals.pass, totals.turns).padStart(8));
console.log('crashes ' + totals.crashes + ' | empty answers ' + totals.empty + ' | dead ends ' + totals.deadEnds + ' | invented facts ' + totals.invented + ' | private-data leaks ' + totals.leaks);
console.log('right only after a second tap (the reply asked "which did you mean" and offered the right button): ' + count((r) => r.pass && r.reply?.band === 'clarify'));
if (SITE) console.log('the site: ' + SITE.blocked.length + ' request(s) stopped (not a read, not the report); Global Privacy Control off for ' + (SITE.report.gpcOff ?? 'no turn') + ', reports sent then: ' + SITE.report.sent);
for (const b of SITE?.blocked ?? []) console.log('  stopped: ' + b);
if (!SITE) console.log('time per turn, the set: ' + timing(times));
if (!SITE) console.log('burst: ' + burst.turns + ' turns in ' + burst.conversations + ' conversations (seed ' + (Q.burst?.seed ?? 1) + '), ' + burst.ms.toFixed(0) + ' ms in all: crashes ' + burst.crashes.length + ', empty ' + burst.empty.length + ', dead ends ' + burst.deadEnds.length + ', invented ' + burst.invented.length);
if (!SITE) console.log('time per turn, the burst: ' + timing(burst.times));
const failed = results.filter((r) => !r.pass);
if (failed.length) console.log('the ' + failed.length + ' turns that failed:');
for (const r of failed) console.log('  ' + r.id + ' [' + r.type + '] ' + JSON.stringify(r.text.length > 90 ? r.text.slice(0, 90) + '...' : r.text) + (r.history.length ? ' (turn ' + (r.history.length + 1) + ')' : '') + ' :: ' + r.problems.join(' ; '));
for (const c of burst.crashes) console.log('  burst crash: ' + JSON.stringify(c.talk) + ' :: ' + c.why);
for (const c of burst.invented.slice(0, 20)) console.log('  burst invented: ' + JSON.stringify(c.talk) + ' :: ' + c.why.join(' ; '));
for (const c of burst.empty.slice(0, 20)) console.log('  burst empty answer: ' + JSON.stringify(c));
for (const c of burst.deadEnds.slice(0, 20)) console.log('  burst dead end: ' + JSON.stringify(c));
const below = [];
for (const k of ['crashes', 'empty', 'invented', 'deadEnds', 'leaks']) if (totals[k] > bar[k]) below.push(k + ' ' + totals[k] + ' (the bar is ' + bar[k] + ')');
for (const t of byType) if (t.rate < bar.minRate) below.push(t.type + ' ' + pct(t.pass, t.turns));
if (SITE?.blocked.length) below.push(SITE.blocked.length + ' request(s) that would have sent something were stopped');
if (JSON_OUT) writeFileSync(resolve(JSON_OUT), JSON.stringify({ pack: pack.meta, bar, totals, byType, timing: { set: { p50: at(times, 0.5), p95: at(times, 0.95), max: Math.max(0, ...times) }, burst: { turns: burst.turns, conversations: burst.conversations, ms: burst.ms, p50: at(burst.times, 0.5), p95: at(burst.times, 0.95), max: Math.max(0, ...burst.times) } },
  burst: { crashes: burst.crashes, empty: burst.empty, deadEnds: burst.deadEnds, invented: burst.invented }, below, results }, null, 1) + '\n');
if (below.length) { console.log('STRESS FAIL: below the pass bar: ' + below.join('; ')); process.exit(1); }
console.log('STRESS PASS: ' + totals.pass + ' of ' + totals.turns + ' turns right, every visitor type at or above ' + Math.round(bar.minRate * 100) + '%');
