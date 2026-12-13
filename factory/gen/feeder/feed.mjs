#!/usr/bin/env node
// feed.mjs: the digest in, a site plan out. One model call behind the seam; one more only when the plan has problems.
// Usage: node feed.mjs --digest digest.json --out plan.json [--model opus]
// Exit: 0 plan written, 1 problems after the second call (never a third), 2 usage.
// Writes plan.json (only on success) and plan.json.log.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MAX_CALLS = 2;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const digits = (s) => { const d = String(s).replace(/\D/g, ''); return d.length === 11 && d[0] === '1' ? d.slice(1) : d; };

// The first JSON object in the text; a code fence is fine.
export function extractJson(text) {
  const s = String(text || '');
  const fence = /```(?:json)?\s*\n([\s\S]*?)\n\s*```/i.exec(s);
  const tries = [];
  if (fence) tries.push(fence[1]);
  tries.push(s);
  const a = s.indexOf('{'), z = s.lastIndexOf('}');
  if (a >= 0 && z > a) tries.push(s.slice(a, z + 1));
  let last = '';
  for (const t of tries) {
    try { const v = JSON.parse(t.trim()); if (v && typeof v === 'object' && !Array.isArray(v)) return { value: v }; last = 'not an object'; } catch (e) { last = e.message; }
  }
  return { problem: { code: 'F-JSON', path: '', msg: 'the answer is not one JSON object: ' + last.slice(0, 120) } };
}

function allStrings(v, acc = []) {
  if (typeof v === 'string') acc.push(v);
  else if (Array.isArray(v)) v.forEach((x) => allStrings(x, acc));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => allStrings(x, acc));
  return acc;
}

// A contact or legal fact the plan names must be in the digest. The model may not invent a phone or a licence.
export function inventedFacts(plan, digest) {
  const strings = allStrings(digest).map(norm);
  const dig = strings.map(digits);
  const inText = (v) => strings.some((s) => s.includes(norm(v)));
  const inDigits = (v) => { const d = digits(v); return d.length >= 7 && dig.some((x) => x.includes(d)); };
  const out = [];
  const check = (value, p, kind) => {
    if (value === undefined || value === null || value === '') return;
    if (typeof value === 'object') { for (const [k, v] of Object.entries(value)) check(v, p + '.' + k, kind); return; }
    const ok = kind === 'phone' ? inDigits(value) || inText(value) : inText(value);
    if (!ok) out.push({ code: 'F-INVENTED', path: p, msg: 'the value "' + String(value).slice(0, 80) + '" is not in the digest' });
  };
  // a fact is {value, source}; a plain string or number in its place is checked as it stands (never skipped, never a crash)
  const fact = (f, p, kind) => {
    if (f && typeof f === 'object' && !Array.isArray(f)) { if ('value' in f) check(f.value, p + '.value', kind); }
    else if (typeof f === 'string' || typeof f === 'number') check(f, p, kind);
  };
  const c = (plan && typeof plan.client === 'object' && plan.client) || {};
  const contact = (c.contact && typeof c.contact === 'object' && c.contact) || {};
  for (const k of ['phone', 'email', 'address', 'hours']) fact(contact[k], 'client.contact.' + k, k);
  const lines = c.legal && Array.isArray(c.legal.lines) ? c.legal.lines : [];
  lines.forEach((l, i) => { if (l && typeof l === 'object' && !l.missing) fact(l.text, 'client.legal.lines[' + i + '].text', 'legal'); });
  (Array.isArray(c.people) ? c.people : []).forEach((x, i) => { if (x && typeof x === 'object') fact(x.licence, 'client.people[' + i + '].licence', 'legal'); });
  return out;
}

const fmtProblems = (ps) => ps.map((p) => '- ' + p.code + ' ' + (p.path || '(plan)') + ': ' + p.msg).join('\n');

export async function feed({ digest, seam, validate, model = 'opus', playbook, schemaText = '', exampleText = '', now = () => new Date() }) {
  const system = playbook;
  const basePrompt = [
    schemaText ? 'THE SCHEMA (JSON Schema of site-plan/1):\n' + schemaText : '',
    'ONE WORKED EXAMPLE (an invented business; copy the shape, never the words):\n' + exampleText,
    'THE DIGEST (the data you plan from):\n' + JSON.stringify(digest, null, 2),
    'Write the plan now. Output ONLY the JSON.',
  ].filter(Boolean).join('\n\n');
  const rounds = [];
  let prompt = basePrompt;
  let answer = '';
  let plan = null;
  for (let call = 1; call <= MAX_CALLS; call++) {
    answer = await seam({ system, prompt, model });
    const ex = extractJson(answer);
    let problems = [];
    plan = null;
    if (ex.problem) problems = [ex.problem];
    else {
      plan = ex.value;
      plan.provenance = { inputs: (digest.inputs || []).map((i) => i.path), model, writtenAt: now().toISOString() };
      if (validate) { const v = await validate(plan); if (Array.isArray(v)) problems.push(...v); }
      problems.push(...inventedFacts(plan, digest));
    }
    rounds.push({ call, promptChars: system.length + prompt.length, problems });
    if (!problems.length) return { ok: true, plan, calls: call, rounds, answer };
    prompt = basePrompt + '\n\nYOUR PREVIOUS ANSWER:\n' + String(answer).slice(0, 60000) + '\n\nTHIS ANSWER HAS PROBLEMS. Fix every one of them and write the whole plan again. Output ONLY the JSON.\n' + fmtProblems(problems);
  }
  return { ok: false, plan, calls: MAX_CALLS, rounds, answer, problems: rounds[rounds.length - 1].problems };
}

async function loadValidator(validatorPath) {
  if (!fs.existsSync(validatorPath)) return { fn: null, note: 'absent' };
  const mod = await import(pathToFileURL(validatorPath).href);
  const fn = mod.validatePlan || mod.default;
  if (typeof fn !== 'function') return { fn: null, note: 'absent (no validatePlan export in ' + validatorPath + ')' };
  return { fn, note: validatorPath };
}

export async function main(argv, deps = {}) {
  const err = deps.err || ((m) => console.error(m));
  const out = deps.out || ((m) => console.log(m));
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (['--digest', '--out', '--model'].includes(argv[i])) o[argv[i].slice(2)] = argv[++i];
    else { err('feed: unknown argument ' + argv[i]); return 2; }
  }
  if (!o.digest || !o.out) { err('usage: node feed.mjs --digest digest.json --out plan.json [--model opus]'); return 2; }
  if (!fs.existsSync(o.digest)) { err('feed: digest not found: ' + o.digest); return 2; }
  let digest;
  try { digest = JSON.parse(fs.readFileSync(o.digest, 'utf8')); } catch (e) { err('feed: digest is not JSON: ' + e.message); return 2; }
  const model = o.model || 'opus';
  const playbook = fs.readFileSync(path.join(HERE, 'playbook.md'), 'utf8');
  const schemaPath = deps.schemaPath || path.resolve(HERE, '..', '..', '..', 'schemas', 'site-plan.json');
  const schemaText = fs.existsSync(schemaPath) ? fs.readFileSync(schemaPath, 'utf8') : '';
  const exampleText = fs.readFileSync(path.join(HERE, '..', 'plan', 'fixtures', 'marlow-finch.json'), 'utf8');
  let validate = deps.validate;
  let vnote = deps.validate ? 'injected' : '';
  if (deps.validate === undefined) { const v = await loadValidator(deps.validatorPath || path.resolve(HERE, '..', 'plan', 'validate.mjs')); validate = v.fn; vnote = v.note; }
  else if (deps.validate === null) vnote = 'none';
  const seam = deps.seam || (await import('./seam.mjs')).askModel;
  let r;
  try { r = await feed({ digest, seam, validate, model, playbook, schemaText, exampleText }); }
  catch (e) { err('feed: the model call failed: ' + e.message); fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true }); fs.writeFileSync(o.out + '.log', 'model: ' + model + '\nerror: ' + e.message + '\n'); return 1; }
  const log = ['model: ' + model, 'calls: ' + r.calls, 'prompt chars: ' + r.rounds.map((x) => x.promptChars).join(', '), 'validator: ' + vnote, 'schema text: ' + (schemaText ? 'in the prompt' : 'absent')];
  for (const x of r.rounds) log.push('call ' + x.call + ' problems: ' + (x.problems.length ? '\n' + fmtProblems(x.problems) : 'none'));
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out + '.log', log.join('\n') + '\n');
  if (!r.ok) {
    err('feed: the plan still has ' + r.problems.length + ' problem(s) after ' + r.calls + ' calls; no plan written:\n' + fmtProblems(r.problems));
    return 1;
  }
  fs.writeFileSync(o.out, JSON.stringify(r.plan, null, 2) + '\n');
  out('plan ' + o.out + ': ' + r.plan.pages.length + ' pages, ' + (r.plan.families || []).length + ' families, ' + r.calls + ' call(s)');
  return 0;
}

const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = await main(process.argv.slice(2));
