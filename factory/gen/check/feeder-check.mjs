#!/usr/bin/env node
// feeder-check.mjs: the owner's test 1. The plan's expanded routes against the truth read from a really built site.
// Usage: node feeder-check.mjs --plan plan.json --truth truth.json [--level full|pages]
// Compares: page families (pattern and member set), single pages, header menu labels, and at level full the tokens
// (palette and faces). A collection (posts, listings) counts as ONE line, never member by member.
// Exit 0 when every family and at least SINGLE_PAGE_THRESHOLD of the single pages match; 1 when not; 2 usage.
// The menu and the tokens are printed and counted; they do not change the exit code.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SINGLE_PAGE_THRESHOLD = 0.9;

const normRoute = (r) => { const s = String(r).trim(); return s.length > 1 ? s.replace(/\/+$/, '') : s; };
const normPattern = (p) => normRoute(String(p).replace(/\{[^}]*\}/g, '{x}'));
const sameSet = (a, b) => { const x = [...new Set(a)].sort(), y = [...new Set(b)].sort(); return x.length === y.length && x.every((v, i) => v === y[i]); };
const hex = (v) => { const s = String(v).trim().toLowerCase(); const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(s); if (!m) return null; return '#' + (m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]); };
const face = (v) => String(v).split(',')[0].replace(/["']/g, '').trim();

function labelsOf(items, acc = []) {
  for (const it of items || []) { if (it && it.label) acc.push(String(it.label).trim()); labelsOf(it && it.children, acc); }
  return acc;
}

// The plan's families and collections as {pattern, members, collection}.
function planFamilies(plan) {
  const areas = (plan.areas || []).map((a) => a.slug);
  const services = ((plan.rhythm && plan.rhythm.services) || []).map((s) => s.id);
  const out = [];
  for (const f of plan.families || []) {
    let pat = String(f.pattern);
    if (f.service) pat = pat.split('{service}').join(f.service);
    let members;
    if (pat.includes('{area}')) members = f.areas === 'all' || f.areas === undefined ? areas : f.areas;
    else if (pat.includes('{service}')) members = services;
    else members = [];
    out.push({ id: f.id, shown: pat, pattern: normPattern(pat), members, collection: false });
  }
  for (const c of plan.collections || []) out.push({ id: c.id, shown: c.item, pattern: normPattern(c.item), members: [], collection: true });
  return out;
}

export function check(plan, truth, level = 'full') {
  const lines = [];
  const say = (s) => lines.push(s);
  // families
  const pf = planFamilies(plan);
  const tf = (truth.families || []).map((t) => ({ ...t, shown: t.pattern, pattern: normPattern(t.pattern) }));
  say('PAGE FAMILIES');
  let famMatched = 0;
  const usedPlan = new Set();
  for (const t of tf) {
    const p = pf.find((x) => x.pattern === t.pattern);
    if (!p) { say('  MISSING  ' + t.shown + ' (' + (t.count ?? (t.members || []).length) + ' pages in the built site) is not in the plan'); continue; }
    usedPlan.add(p);
    if (p.collection) { famMatched++; say('  MATCH    ' + t.shown + ' collection "' + p.id + '" (' + (t.count ?? (t.members || []).length) + ' items in the built site, counted as one line)'); continue; }
    const same = sameSet(p.members, t.members || []);
    if (same) { famMatched++; say('  MATCH    ' + t.shown + ' (' + p.members.length + ' members)'); continue; }
    const miss = (t.members || []).filter((m) => !p.members.includes(m));
    const extra = p.members.filter((m) => !(t.members || []).includes(m));
    say('  DIFFERS  ' + t.shown + (miss.length ? ' missing from the plan: ' + miss.join(', ') + '.' : '') + (extra.length ? ' extra in the plan: ' + extra.join(', ') + '.' : ''));
  }
  for (const p of pf) if (!usedPlan.has(p)) say('  EXTRA    ' + p.shown + (p.collection ? ' collection "' + p.id + '"' : ' (' + p.members.length + ' members)') + ' is in the plan, not in the built site');

  // single pages: the truth routes that are not a member of a truth family
  const memberRoutes = new Set();
  for (const t of tf) for (const m of t.members || []) memberRoutes.add(normRoute(t.pattern.split('{x}').join(m)));
  const truthSingles = [...new Set((truth.routes || []).map(normRoute))].filter((r) => !memberRoutes.has(r));
  const planSingles = new Set((plan.pages || []).map((p) => normRoute(p.route)));
  const shownRoute = new Map((plan.pages || []).map((p) => [normRoute(p.route), p.route]));
  const truthSet = new Set(truthSingles);
  say('SINGLE PAGES');
  const pageMatched = truthSingles.filter((r) => planSingles.has(r)).length;
  for (const r of truthSingles) if (!planSingles.has(r)) say('  MISSING  ' + r + ' is in the built site, not in the plan');
  for (const r of planSingles) if (!truthSet.has(r) && !memberRoutes.has(r)) say('  EXTRA    ' + shownRoute.get(r) + ' is in the plan, not in the built site');

  // header menu labels
  const tl = [...new Set(labelsOf((truth.menus && truth.menus.header) || []))];
  const pl = [...new Set(labelsOf((plan.menus && plan.menus.header && plan.menus.header.items) || []))];
  say('HEADER MENU LABELS');
  const menuMatched = tl.filter((l) => pl.includes(l)).length;
  for (const l of tl) if (!pl.includes(l)) say('  MISSING  menu label "' + l + '" is in the built site, not in the plan');
  for (const l of pl) if (!tl.includes(l)) say('  EXTRA    menu label "' + l + '" is in the plan, not in the built site');

  // tokens
  let tokenLine = '';
  if (level === 'full') {
    say('TOKENS');
    const tc = [...new Set(((truth.tokens && truth.tokens.colors) || []).map(hex).filter(Boolean))];
    const pc = new Set(Object.values((plan.style && plan.style.palette) || {}).map((v) => hex(v && v.value)).filter(Boolean));
    const tfa = [...new Map(((truth.tokens && truth.tokens.fonts) || []).map((f) => [face(f).toLowerCase(), face(f)])).values()];
    const pfa = new Set(Object.values((plan.style && plan.style.type) || {}).map((v) => face(v && v.value).toLowerCase()));
    const cm = tc.filter((c) => pc.has(c)).length;
    const fm = tfa.filter((f) => pfa.has(f.toLowerCase())).length;
    for (const c of tc) if (!pc.has(c)) say('  MISSING  colour ' + c + ' is in the built site, not in the plan palette');
    for (const c of pc) if (!tc.includes(c)) say('  EXTRA    colour ' + c + ' is in the plan palette, not in the built site');
    for (const f of tfa) if (!pfa.has(f.toLowerCase())) say('  MISSING  face ' + f + ' is in the built site, not in the plan');
    for (const f of pfa) if (f && !tfa.some((x) => x.toLowerCase() === f)) say('  EXTRA    face ' + f + ' is in the plan, not in the built site');
    tokenLine = 'tokens: colours ' + cm + ' of ' + tc.length + ', faces ' + fm + ' of ' + tfa.length;
    say('  ' + tokenLine);
  }

  const ratio = truthSingles.length ? pageMatched / truthSingles.length : 1;
  const ok = famMatched === tf.length && ratio >= SINGLE_PAGE_THRESHOLD;
  say('FEEDER MATCH: families ' + famMatched + ' of ' + tf.length + ', pages ' + pageMatched + ' of ' + truthSingles.length + ', menu ' + menuMatched + ' of ' + tl.length);
  say(ok ? 'RESULT: pass (every family matches and single pages are at ' + Math.round(ratio * 1000) / 10 + ' percent, the bar is ' + SINGLE_PAGE_THRESHOLD * 100 + ')' : 'RESULT: fail (every family must match and single pages must reach ' + SINGLE_PAGE_THRESHOLD * 100 + ' percent; they are at ' + Math.round(ratio * 1000) / 10 + ')');
  return { exit: ok ? 0 : 1, text: lines.join('\n'), families: [famMatched, tf.length], pages: [pageMatched, truthSingles.length], menu: [menuMatched, tl.length] };
}

export function main(argv) {
  const o = { level: 'full' };
  for (let i = 0; i < argv.length; i++) {
    if (['--plan', '--truth', '--level'].includes(argv[i])) o[argv[i].slice(2)] = argv[++i];
    else { console.error('feeder-check: unknown argument ' + argv[i]); return 2; }
  }
  if (!o.plan || !o.truth || !['full', 'pages'].includes(o.level)) { console.error('usage: node feeder-check.mjs --plan plan.json --truth truth.json [--level full|pages]'); return 2; }
  let plan, truth;
  try { plan = JSON.parse(fs.readFileSync(o.plan, 'utf8')); truth = JSON.parse(fs.readFileSync(o.truth, 'utf8')); } catch (e) { console.error('feeder-check: cannot read an input: ' + e.message); return 2; }
  const r = check(plan, truth, o.level);
  console.log(r.text);
  return r.exit;
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = main(process.argv.slice(2));
