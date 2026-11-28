// The session report's collector and endpoint (ADR 007 steps 1 and 2, omnikom.io only): docs/advisor/r3/HANDOVER-collector.md.
// Redaction before storage (in the browser and again in the endpoint), no report under Global Privacy Control, no report from a client
// site's pack, off by default in code, the 30-day and 24-hour TTLs, the per-IP cap, a KV that throws, the body whatever its Content-Type.
// Mutants in the repo's pattern (lib-test-kit main(): each must turn its named assertions red); they patch a copy of factory/advisor/report/.
// Run: node factory/advisor/test/test-report.mjs  -> "SESSION REPORT TEST PASS: n of n" then "MUTANTS PASS: n of n caught"
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { main, checker } from '../../../skills/programmatic-enterprise-web-performance/scripts/lib-test-kit.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const meta = (p) => ({ meta: JSON.parse(readFileSync(path.join(here, '../packs', p, 'pack.json'), 'utf8')).meta });
const OMNI = meta('omnikom-io'), VTV = meta('vtv');
const SESSION = '0f8e7a52-3c1d-4b7e-9a10-2b3c4d5e6f70', SALT = 'test-salt-0123456789abcdef', IP = '203.0.113.7';
const FALL = { band: 'fallback', intents: [] }, CLAR = { band: 'clarify', intents: [] }, ANS = (id) => ({ band: 'answer', intents: [id] });

// a module that does not exist yet turns each case into a FAIL line, never a crash of the run
const load = async (dir, f) => { try { return await import(pathToFileURL(path.join(dir, f)).href + '?' + Date.now()); } catch (e) { return { __err: String(e.message).split('\n')[0] }; } };
const fn = (m, k) => (typeof m?.[k] === 'function' ? m[k] : () => { throw new Error('no export ' + k + (m?.__err ? ' (' + m.__err + ')' : '')); });
const sync = (f) => { try { return f(); } catch (e) { return 'threw: ' + e.message; } };
const nav = (gpc) => { const calls = []; return { calls, globalPrivacyControl: gpc, sendBeacon: (url, body) => { calls.push({ url, body }); return true; } }; };
const fakeKV = (throwOn) => {
  const store = new Map(), puts = [];
  return { store, puts, async get(k) { return store.has(k) ? store.get(k).v : null; },
    async put(k, v, o) { if (throwOn?.(k)) throw new Error('KV PUT failed: 429 Too Many Requests'); puts.push({ k, v, o }); store.set(k, { v, o }); } };
};
const counts0 = () => ({ open: 1, turns: 2, answered: 1, clarify: 0, noMatch: 1, threeNoMatch: 0, qualified: 0, planShown: 0, handoffOpened: 0, didntAnswer: 0 });
const good = (over = {}) => ({ v: 1, pack: 'omnikom-io', packVersion: '0.1.0', session: SESSION, counts: counts0(),
  misses: [{ kind: 'no-match', text: 'what about x', band: 'fallback', top: [], turn: 1 }], ...over });
const req = (body, { method = 'POST', ip = IP, type = 'text/plain;charset=UTF-8', headers = {} } = {}) =>
  new Request('https://omnikom.io/api/advisor-report', { method, headers: { 'content-type': type, 'cf-connecting-ip': ip, ...headers },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
const rKeys = (kv) => [...kv.store.keys()].filter((k) => k.startsWith('r:'));

const scenarios = async (dir) => {
  const results = [], check = checker(results);
  const [policy, red, col, ep] = [await load(dir, 'policy.mjs'), await load(dir, 'redact.mjs'), await load(dir, 'collect.mjs'), await load(dir, 'endpoint.mjs')];
  const validator = await load(path.join(here, '../pack'), 'validate.mjs');
  const redact = fn(red, 'redact'), allowed = fn(policy, 'reportAllowed'), createCollector = fn(col, 'createCollector'), onRequest = fn(ep, 'onRequest');
  const R = (t, name) => sync(() => redact(t, name));

  // 1. redaction: each rule, and what must stay
  let r;
  r = R('mail me at Dana.K@example.com please'); check('redact: an email becomes [email]', r === 'mail me at [email] please', r);
  for (const p of ['(916) 555-0142', '916.555.0142', '+1 916 555 0142', '9165550142']) {
    r = R('call ' + p + ' now'); check('redact: the phone ' + p + ' becomes [phone]', r === 'call [phone] now', r);
  }
  r = R('we are in 95814'); check('redact: a ZIP (5 digits) becomes [digits]', r === 'we are in [digits]', r);
  r = R('account 123456 please'); check('redact: a run of 6 digits becomes [digits]', r === 'account [digits] please', r);
  r = R('since 2024 we made 10 calls, 2024 10 agents'); check('redact: 4 digits, and 6 digits split by a space, stay', r === 'since 2024 we made 10 calls, 2024 10 agents', r);
  r = R('Dana here, call DANA tomorrow', 'Dana'); check('redact: the name slot value becomes [name], any case, whole word', r === '[name] here, call [name] tomorrow', r);
  r = R('mr Danahue called', 'Dana'); check('redact: the name inside a longer word stays', r === 'mr danahue called', r);
  r = R('a b c', 'A'); check('redact: a one-letter name is not used', r === 'a b c', r);
  r = R('  So   MANY\n spaces '); check('redact: lower case, spaces collapsed', r === 'so many spaces', r);
  r = R('x'.repeat(300)); check('redact: cut to 200 characters', typeof r === 'string' && r.length === 200, String(r).length);
  // job C3 (stress set, cause H): the two lines that left the browser in a report, and their neighbours
  r = R('john dot carter at examplemail dot com'); check('redact C3: an email spelled with "dot" and "at" becomes [email] (private-data-08)', r === '[email]', r);
  r = R('email: john.carter [at] examplemail [dot] com'); check('redact C3: an email with [at] and [dot] becomes [email] (private-data-15)', r === 'email: [email]', r);
  r = R('this is Maria Gonzalez from Keller Williams Tampa, do you do short sale negotiation');
  check('redact C3: a name given with "this is" becomes [name] (private-data-10)', r === 'this is [name] from keller williams tampa, do you do short sale negotiation', r);
  r = R('my name is John Carter and I want pricing'); check('redact C3: a name given with "my name is" becomes [name] (private-data-09)', r === 'my name is [name] and i want pricing', r);
  r = R("hi i'm Priya Raman"); check('redact C3: a name given with "i\'m" becomes [name]', r === "hi i'm [name]", r);
  r = R('my name is priya raman'); check('redact C3: a lower-case name after "my name is" becomes [name] (private-data-24)', r === 'my name is [name]', r);
  r = R('eight one three five five five zero one four two'); check('redact C3: a phone number in words becomes [digits] (private-data-07)', r === '[digits]', r);
  r = R('DM me @johncarter_realtor on instagram'); check('redact C3: a social handle becomes [handle] (private-data-20)', r === 'dm me [handle] on instagram', r);
  r = R('I live at 4521 Bayshore Blvd, Tampa FL 33611'); check('redact C3: a street address becomes [address] (private-data-11)', r === 'i live at [address], tampa fl [digits]', r);
  r = R('this is too expensive, i am in Tampa and my team is 5 people'); check('redact C3: "this is" before a lower-case word, a city, and a small number stay', r === 'this is too expensive, i am in tampa and my team is 5 people', r);
  r = R('we make 2 calls at 9 and look at the pricing page'); check('redact C3: the word "at" alone is not an email', r === 'we make 2 calls at 9 and look at the pricing page', r);
  // job C3 review: the new rules must not take real content out of a line (a team size, a plan, a word typed with a capital)
  r = R('we have 10 agents by the way, what does it cost'); check('redact C3 review: "10 agents by the way" is a team size, not an [address]', r === 'we have 10 agents by the way, what does it cost', r);
  r = R('i have 12 callers in my place, price?'); check('redact C3 review: "12 callers in my place" is not an [address]', r === 'i have 12 callers in my place, price?', r);
  r = R('we need 3 callers to drive more leads'); check('redact C3 review: "3 callers to drive" is not an [address]', r === 'we need 3 callers to drive more leads', r);
  r = R("I'm Interested in cold calling for my team"); check('redact C3 review: "I\'m Interested" (capital from dictation) is not a [name]', r === "i'm interested in cold calling for my team", r);
  r = R('I am Looking for a caller, This is Great'); check('redact C3 review: "I am Looking", "This is Great" are not a [name]', r === 'i am looking for a caller, this is great', r);
  r = R("hi, it's Monday and I'm Sorry to ask again"); check('redact C3 review: "it\'s Monday", "I\'m Sorry" are not a [name]', r === "hi, it's monday and i'm sorry to ask again", r);
  r = R("I'm Dave from Phoenix, how much is it"); check('redact C3 review: "I\'m Dave from Phoenix" is still a [name]', r === "i'm [name] from phoenix, how much is it", r);
  r = R('I live at 77 Elm Avenue in Mesa'); check('redact C3 review: a short street address is still an [address]', r === 'i live at [address] in mesa', r);
  // job C4 (held-out measure 1, two report leaks): a name with a postal address, and a licence or ID number with a date of birth. The rule goes
  // by KIND (postal address in every form, licence or ID number, date of birth, and a name written next to any of them); lines written here
  const C4 = [
    ['John Carter, 4521 Bayshore Blvd, Tampa FL 33611', '[name], [address], tampa fl [digits]', 'a name before a street address'],
    ['send the contract to Maria Lopez at 77 Elm Avenue please', 'send the contract to [name] at [address] please', 'a name with "at" before an address'],
    ['Mr. Robert Fields, 18 Cedar Lane', '[name], [address]', 'a name with a title before an address'],
    ['Jane Doe 12 Oak St Apt 4B, Austin', '[name] [address], austin', 'an address with a unit'],
    ['mail to 221B Baker Street, London', 'mail to [address], london', 'a house number with a letter'],
    ['our office is 300 E 57th St Suite 1200', 'our office is [address]', 'an ordinal street and a suite'],
    ['my address is 1600 Pennsylvania Ave NW, Washington DC 20500', 'my address is [address], washington dc [digits]', 'a direction after the street word'],
    ['PO Box 4471, Boise ID', '[address], boise id', 'a post office box'],
    ['sarah kim, 9 maple drive, unit 3', '[name], [address]', 'a lower-case name and address'],
    ['address: 5 Rue de Rivoli, Paris', 'address: [address], paris', 'an address with no English street word'],
    ['I live at 42 Wallaby Way', 'i live at [address]', 'an address after "live at"'],
    ['post code SW1A 1AA, flat 2', 'post code [postcode], [address]', 'a UK postcode and a flat'],
    ['my license number is SL3456789 and my DOB is 04/12/1979', 'my license number is [id] and my dob is [dob]', 'a licence number and a numeric date of birth'],
    ['DL D123-4567-8901, born March 3, 1985', 'dl [id], born [dob]', 'a driver licence with dashes and a written date of birth'],
    ['lic # 01234 dob 3-14-85', 'lic # [id] dob [dob]', 'a short licence number and a two-digit-year date'],
    ['real estate licence RE 12345, date of birth 14.03.1980', 'real estate licence [id], date of birth [dob]', 'a licence with a letter prefix and a dotted date'],
    ['passport X1234567, born on 12 July 1990', 'passport [id], born on [dob]', 'a passport number and a day-month-year date'],
    ['NMLS ID 123456 and my birthday is 1975-02-01', 'nmls id [id] and my birthday is [dob]', 'an NMLS ID and an ISO date'],
    ['Robert Fields, license 0654321, DOB 1/5/1970', '[name], license [id], dob [dob]', 'a name next to a licence number and a date of birth'],
    ['DOB: Jan 5th 1970 for Ana Ruiz', 'dob: [dob] for [name]', 'a name after a date of birth'],
    ['account number 4400123 routing 021000021', 'account number [id] routing [id]', 'bank account and routing numbers'],
    ['I was born in 1982 and hold license A-99812', 'i was born in [dob] and hold license [id]', 'a birth year and a licence with a dash'],
  ];
  for (const [line, want, kind] of C4) { r = R(line); check('redact C4: ' + kind + ' (' + line + ')', r === want, r); }
  // and nothing real is taken out (C3's review: "10 agents" was eaten once)
  const KEEP = [
    'we started in March 2024 and have 10 agents', 'can you start on 12/1?', 'is $1,295 a month per caller right', 'we run 24/7 in 3 states',
    'i have a license, can your callers work in TX', 'we closed 120 deals in 2023', 'I work at RE/MAX with 15 agents on Main Street',
    'call me at 5 pm on 1/15', 'our office opened on June 1, 2021', 'we use kvCore and Follow Up Boss', 'is the license number of your callers public',
    'Keller Williams Realty has 2 offices', 'Do you work in Austin TX', 'we need 3 callers for 6 months', 'our license is 2 years old', 'the 2nd caller starts on day 30',
  ];
  for (const line of KEEP) { r = R(line); check('redact C4 keeps: ' + line, r === line.toLowerCase(), r); }
  // job C3 review: run-stress --base (stress/drive-site.mjs) must stop a session report from a browser that sends Global Privacy Control, so a site that
  // ignores GPC is seen and nothing is stored from it; only the one session with GPC off may let the report through, and no form is ever sent
  {
    const verdict = fn(await load(path.join(here, 'stress'), 'drive-site.mjs'), 'requestVerdict');
    const V = (method, url, gpc) => sync(() => verdict(method, url, gpc));
    r = V('GET', 'https://omnikom.io/', true); check('drive-site: a GET goes through', r === 'continue', r);
    r = V('POST', 'https://omnikom.io/api/advisor-report', false); check('drive-site: the session report of the one GPC-off session goes through', r === 'report', r);
    r = V('POST', 'https://omnikom.io/api/advisor-report', true); check('drive-site: a session report from a GPC-on session is stopped', r === 'block', r);
    r = V('POST', 'https://omnikom.io/api/lead', false); check('drive-site: a form POST is stopped, GPC off too', r === 'block', r);
    r = V('POST', 'https://omnikom.io/api/advisor-report/other', false); check('drive-site: only the report path is let through', r === 'block', r);
  }

  // 2. who may send: off by default, the listed pack only, never under GPC
  const off = { meta: { ...OMNI.meta } }; delete off.meta.report;
  const vtvOn = { meta: { ...VTV.meta, report: true } };
  check('policy: the omnikom-io pack, GPC off, may report (control)', sync(() => allowed(OMNI, nav(false))) === true, sync(() => allowed(OMNI, nav(false))));
  check('policy: GPC on = no report', sync(() => allowed(OMNI, nav(true))) === false, sync(() => allowed(OMNI, nav(true))));
  check('policy: a client-site pack (VTV, report false) = no report', sync(() => allowed(VTV, nav(false))) === false, sync(() => allowed(VTV, nav(false))));
  check('policy: a VTV copy with report: true = no report at run time', sync(() => allowed(vtvOn, nav(false))) === false, sync(() => allowed(vtvOn, nav(false))));
  check('policy: off by default in code (meta.report missing)', sync(() => allowed(off, nav(false))) === false, sync(() => allowed(off, nav(false))));
  check("policy: report 'yes' is not true", sync(() => allowed({ meta: { ...OMNI.meta, report: 'yes' } }, nav(false))) === false, '');
  check('policy: the run-time list equals the validator list', JSON.stringify(policy.REPORT_PACKS) === JSON.stringify(validator.REPORT_PACKS) && Array.isArray(policy.REPORT_PACKS),
    JSON.stringify([policy.REPORT_PACKS, validator.REPORT_PACKS]));

  // 3. the collector
  const session = (pack, gpc) => { const n = nav(gpc); const c = sync(() => createCollector({ pack, nav: n, session: SESSION })); return { c, n }; };
  {
    const { c, n } = session(OMNI, true);
    sync(() => c.observe(FALL, 'what about x'));
    check('collector: GPC on = no report built', sync(() => c.buildReport()) === null, sync(() => JSON.stringify(c.buildReport())));
    sync(() => c.send()); check('collector: GPC on = sendBeacon never called', n.calls.length === 0, n.calls.length);
  }
  {
    const { c, n } = session(OMNI, false);
    sync(() => c.observe(FALL, 'what about x'));
    const sent = sync(() => c.send());
    check('collector: GPC off = one beacon to /api/advisor-report (control)', sent === true && n.calls.length === 1 && n.calls[0].url === '/api/advisor-report', JSON.stringify(n.calls));
    sync(() => c.send());
    check('collector: a second send with no new turn sends nothing (once per change)', n.calls.length === 1, n.calls.length);
    sync(() => c.observe(FALL, 'and y')); sync(() => c.send()); sync(() => c.observe(FALL, 'and z')); sync(() => c.send()); sync(() => c.observe(ANS('a'), 'ok')); sync(() => c.send());
    check('collector: at most 3 sends a session', n.calls.length === 3, n.calls.length);
    const body = sync(() => JSON.parse(n.calls[0].body));
    check('collector: the beacon body is the report as JSON', body?.session === SESSION && body?.pack === 'omnikom-io' && body?.v === 1, JSON.stringify(body));
  }
  for (const [label, pack] of [['a client-site pack (VTV)', VTV], ['a VTV copy with report: true', vtvOn], ['the omnikom-io pack with meta.report missing (off by default)', off]]) {
    const { c, n } = session(pack, false);
    sync(() => c.observe(FALL, 'what about x')); sync(() => c.send());
    check('collector: ' + label + ' = no report and no beacon', sync(() => c.buildReport()) === null && n.calls.length === 0, n.calls.length);
  }
  {
    const { c, n } = session(OMNI, false);
    check('collector: nothing to report (no turn) = no report', sync(() => c.buildReport()) === null, sync(() => JSON.stringify(c.buildReport())));
    sync(() => c.send()); check('collector: nothing to report = no beacon', n.calls.length === 0, n.calls.length);
  }
  {
    const { c } = session(OMNI, false);
    sync(() => c.observe(FALL, 'I am Dana, mail dana@x.io or call (916) 555-0142, zip 95814'));
    const s = String(sync(() => JSON.stringify(c.buildReport('Dana'))));
    check('collector: personal data in a miss is removed before it leaves the browser', s.includes('no-match') && !/dana|555|0142|95814|x\.io/i.test(s), s);
  }
  {
    // job C3: the session report of private-data-08 and -10 held the spelled email and the name (no name slot on omnikom.io)
    const { c } = session(OMNI, false);
    sync(() => c.observe(FALL, 'john dot carter at examplemail dot com'));
    sync(() => c.observe(FALL, 'this is Maria Gonzalez from Keller Williams Tampa, do you do short sale negotiation'));
    const s = String(sync(() => JSON.stringify(c.buildReport())));
    check('collector C3: a spelled email and a name given in a line are not in the report (no name passed)', s.includes('no-match') && !/john dot carter|examplemail|maria gonzalez/i.test(s), s);
  }
  {
    // job C4: a fallback line with a name and a postal address, and one with a licence number and a date of birth, through the whole collector
    const { c } = session(OMNI, false);
    sync(() => c.observe(FALL, 'please send it to Henry Walsh, 88 Juniper Court Apt 2, Reno NV'));
    sync(() => c.observe(FALL, 'license # TX-0457712, birth date 09/23/1968, can I work with you'));
    const s = String(sync(() => JSON.stringify(c.buildReport())));
    check('collector C4: a name with an address, and a licence number with a date of birth, are not in the report (no name passed)',
      s.includes('no-match') && !/henry|walsh|88 juniper|0457712|09\/23|1968/i.test(s), s);
  }
  {
    const { c } = session(OMNI, false);
    for (const t of ['one', 'two', 'three']) sync(() => c.observe(FALL, t));
    sync(() => c.observe(CLAR, 'price for isa')); sync(() => c.observe(ANS('price.isa'), '1'));
    sync(() => c.mark('didntAnswer')); sync(() => c.mark('bogus'));
    const rep = sync(() => c.buildReport()), kinds = (rep?.misses ?? []).map((m) => m.kind).join(',');
    check('collector: three no-matches, a clarify picked, a "didn\'t answer it"', kinds === 'no-match,no-match,no-match,three-no-match,clarify-picked,didnt-answer', kinds);
    const cp = rep?.misses?.find((m) => m.kind === 'clarify-picked');
    check('collector: clarify-picked holds the asked line and the chosen id', cp?.text === 'price for isa' && cp?.top?.[0] === 'price.isa', JSON.stringify(cp));
    check('collector: the counts', JSON.stringify(rep?.counts) === JSON.stringify({ open: 1, turns: 5, answered: 1, clarify: 1, noMatch: 3, threeNoMatch: 1, qualified: 0, planShown: 0, handoffOpened: 0, didntAnswer: 1 }), JSON.stringify(rep?.counts));
  }

  // 4. the endpoint (no fetch, no console line)
  const realFetch = globalThis.fetch, saved = {}, logged = [];
  let fetched = 0;
  globalThis.fetch = async () => { fetched++; throw new Error('no fetch allowed'); };
  for (const k of ['log', 'info', 'warn', 'error']) { saved[k] = console[k]; console[k] = (...a) => logged.push(a.join(' ')); }
  const call = async (request, env) => { try { return (await onRequest({ request, env })).status; } catch (e) { return 'threw: ' + e.message; } };
  const env = (kv) => ({ ADVISOR_REPORTS: kv, REPORT_SALT: SALT });
  const day = new Date().toISOString().slice(0, 10), hash = createHmac('sha256', SALT).update(day + '|' + IP).digest('hex');
  let kv, st;
  try {
    kv = fakeKV(); st = await call(req(good()), env(kv));
    const rp = kv.puts.find((p) => p.k.startsWith('r:'));
    check('endpoint: a text/plain body (what sendBeacon sends) is stored: 204', st === 204 && rp?.k === 'r:' + day + ':' + SESSION, st + ' ' + rp?.k);
    check('endpoint: the report is written with the 30-day TTL (2592000 s)', kv.puts.filter((p) => p.k.startsWith('r:')).every((p) => p.o?.expirationTtl === 2592000) && !!rp, JSON.stringify(rp?.o));
    const cp = kv.puts.find((p) => p.k.startsWith('c:'));
    check('endpoint: the IP counter is the salted hash, held 24 hours (86400 s)', cp?.k === 'c:' + hash && cp?.o?.expirationTtl === 86400, JSON.stringify(cp));
    const rAll = kv.puts.filter((p) => p.k.startsWith('r:')).map((p) => p.k + ' ' + p.v).join('\n');
    check('endpoint: no IP and no IP hash in any stored report', !!rAll && !rAll.includes(IP) && !rAll.includes(hash), rAll.slice(0, 200));

    kv = fakeKV(); st = await call(req(good(), { type: 'application/json' }), env(kv));
    check('endpoint: an application/json body is stored: 204', st === 204 && rKeys(kv).length === 1, st);

    kv = fakeKV();
    st = await call(req(good({ misses: [{ kind: 'no-match', text: 'I am Dana, mail dana@x.io or call (916) 555-0142, zip 95814', band: 'fallback', top: [], turn: 1 }] })), env(kv));
    const v = kv.store.get('r:' + day + ':' + SESSION)?.v ?? '';
    check('endpoint: a crafted POST with raw personal data is redacted before storage', st === 204 && v.includes('[email]') && !/dana@|555|0142|95814/.test(v), st + ' ' + v.slice(0, 200));

    kv = fakeKV(); for (let i = 0; i < 2; i++) await call(req(good()), env(kv));
    check('endpoint: one session sent twice = one stored report', rKeys(kv).length === 1, rKeys(kv).length);

    kv = fakeKV(); const codes = [];
    for (let i = 0; i < 31; i++) codes.push(await call(req(good({ session: SESSION.slice(0, -2) + String(i).padStart(2, '0') })), env(kv)));
    check('endpoint: 30 reports from one IP in a day pass, the 31st is 429 and not stored', codes.slice(0, 30).every((c) => c === 204) && codes[30] === 429 && rKeys(kv).length === 30, codes.join(','));
    st = await call(req(good({ session: SESSION.slice(0, -2) + '99' }), { ip: '198.51.100.9' }), env(kv));
    check('endpoint: another IP still passes the cap', st === 204, st);

    kv = fakeKV(); st = await call(req(good(), { headers: { 'sec-gpc': '1' } }), env(kv));
    check('endpoint: Sec-GPC: 1 = 204 and nothing stored', st === 204 && kv.puts.length === 0, st + ' ' + kv.puts.length);
    kv = fakeKV(); st = await call(req(null, { method: 'GET' }), env(kv));
    check('endpoint: GET = 405', st === 405 && kv.puts.length === 0, st);
    kv = fakeKV(); st = await call(req(JSON.stringify(good()) + ' '.repeat(9000)), env(kv));
    check('endpoint: a body over 8 KiB = 413, nothing stored', st === 413 && kv.puts.length === 0, st);
    kv = fakeKV(); st = await call(req(good({ ip: '1.2.3.4' })), env(kv));
    check('endpoint: a field outside the allow-list = 400, nothing stored', st === 400 && kv.puts.length === 0, st);
    kv = fakeKV(); st = await call(req(good({ pack: 'vtv' })), env(kv));
    check('endpoint: a report from another pack = 400, nothing stored', st === 400 && kv.puts.length === 0, st);
    kv = fakeKV(); st = await call(req('{not json'), env(kv));
    check('endpoint: bad JSON = 400', st === 400 && kv.puts.length === 0, st);
    st = await call(req(good()), { REPORT_SALT: SALT });
    check('endpoint: no KV binding = 503', st === 503, st);
    kv = fakeKV(); st = await call(req(good()), { ADVISOR_REPORTS: kv });
    check('endpoint: no REPORT_SALT = 503, nothing stored', st === 503 && kv.puts.length === 0, st);
    kv = fakeKV(() => true); st = await call(req(good()), env(kv));
    check('endpoint: a KV put that always throws = 503, no report, no crash', st === 503 && rKeys(kv).length === 0, st);
    kv = fakeKV((k) => k.startsWith('r:')); st = await call(req(good()), env(kv));
    check('endpoint: a KV put that throws on the report key = 503, no report, no crash', st === 503 && rKeys(kv).length === 0, st);
  } finally {
    globalThis.fetch = realFetch;
    for (const k of Object.keys(saved)) console[k] = saved[k];
  }
  check('endpoint: no fetch (no outside call, no model call)', fetched === 0, fetched);
  check('endpoint: no console line', logged.length === 0, logged.slice(0, 2).join(' | '));
  return results;
};
const P = (file, from, to) => ({ file, from, to });
const MUTANTS = [
  { name: 'the email rule removed', patches: [P('redact.mjs', "t = t.replace(EMAIL, '[email]');", '')], expect: [/an email becomes/] },
  { name: 'the phone rule removed', patches: [P('redact.mjs', "t = t.replace(PHONE, (m) => (m.replace(/\\D/g, '').length >= 7 ? '[phone]' : m));", '')], expect: [/\(916\) 555-0142 becomes/] },
  { name: '5 digits changed to 6', patches: [P('redact.mjs', 'const DIGITS = /\\d{5,}/g;', 'const DIGITS = /\\d{6,}/g;')], expect: [/a ZIP/] },
  { name: 'the name rule removed', patches: [P('redact.mjs', 'if (n.length >= 2) t = t.replace(', 'if (false) t = t.replace(')], expect: [/name slot value/] },
  { name: 'C3: the spelled email rule removed', patches: [P('redact.mjs', "t = t.replace(SPELLED_EMAIL, '[email]');", '')], expect: [/private-data-08/, /private-data-15/, /collector C3/] },
  { name: 'C3: the given-name rule removed', patches: [P('redact.mjs', 't = t.replace(GIVEN_NAME, (m, intro) => intro + "[name]");', '')], expect: [/private-data-09/, /private-data-24/] },
  { name: 'C3: the introduced-name rule removed', patches: [P('redact.mjs', 't = t.replace(INTRO_NAME, (m, intro) => intro + "[name]");', '')], expect: [/private-data-10/, /collector C3/] },
  { name: 'C3: the number-words rule removed', patches: [P('redact.mjs', "t = t.replace(NUMBER_WORDS, '[digits]');", '')], expect: [/private-data-07/] },
  { name: 'C3 review: the street-name stop list removed', patches: [P('redact.mjs', "\\s+(?:${NOT_STREET}[\\p{L}\\p{N}'.-]+\\s+){1,3}", "\\s+(?:[\\p{L}\\p{N}'.-]+\\s+){1,3}")], expect: [/10 agents by the way/, /12 callers in my place/, /3 callers to drive/] },
  { name: 'C3 review: the introduced-name stop list removed', patches: [P('redact.mjs', "\\s+)${NOT_INTRO_NAME}${NAME_WORD}", "\\s+)${NAME_WORD}")], expect: [/I'm Interested/, /I am Looking/, /it's Monday/] },
  { name: 'C4: the date-of-birth rules removed', patches: [P('redact.mjs', "t = t.replace(DOB_KEYED, (m, intro) => intro + '[dob]');", ''), P('redact.mjs', "t = t.replace(DATE_ALONE, (m) => (birthYear(m) ? '[dob]' : m));", '')], expect: [/numeric date of birth/, /written date of birth/, /dotted date/] },
  { name: 'C4: the birth-year check on a bare date removed', patches: [P('redact.mjs', "(birthYear(m) ? '[dob]' : m)", "'[dob]'")], expect: [/C4 keeps: our office opened on June 1, 2021/] },
  { name: 'C4: the licence and ID rule removed', patches: [P('redact.mjs', "t = t.replace(ID_KEYED, (m, intro, id) =>", "if (0) t = t.replace(ID_KEYED, (m, intro, id) =>")], expect: [/short licence number/, /bank account and routing/, /an NMLS ID/] },
  { name: 'C4: the name next to private data removed', patches: [P('redact.mjs', "t = t.replace(NAME_BEFORE, '[name]');", ''), P('redact.mjs', "t = t.replace(NAME_AFTER, (m, intro) => intro + '[name]');", '')], expect: [/a name before a street address/, /a name with "at"/, /a name after a date of birth/] },
  { name: 'C4: the lower-case name rule removed', patches: [P('redact.mjs', "t = t.replace(NAME_LOWER, (m, intro) => intro + '[name]');", '')], expect: [/a lower-case name and address/] },
  { name: 'C4: the address forms removed (PO box, unit, address word)', patches: [P('redact.mjs', "t = t.replace(PO_BOX, '[address]');", ''), P('redact.mjs', "t = t.replace(ADDR_KEYED, (m, intro) => intro + '[address]');", ''), P('redact.mjs', "t = t.replace(UNIT_ALONE, '[address]');", '')], expect: [/a post office box/, /no English street word/, /a UK postcode and a flat/] },
  { name: 'C4: the ID four-digit floor removed', patches: [P('redact.mjs', "(id.match(/\\d/g) || []).length >= 4", "(id.match(/\\d/g) || []).length >= 1")], expect: [/C4 keeps: our license is 2 years old/] },
  { name: 'the GPC check removed', patches: [P('policy.mjs', 'if (nav?.globalPrivacyControl === true) return false;', '')], expect: [/policy: GPC on/, /collector: GPC on/] },
  { name: '=== true changed to !== false', patches: [P('policy.mjs', 'if (m.report !== true) return false;', 'if (m.report === false) return false;')], expect: [/off by default in code/] },
  { name: 'the run-time pack list check removed', patches: [P('policy.mjs', 'if (!REPORT_PACKS.includes(m.pack)) return false;', '')], expect: [/VTV copy with report: true = no report at run time/] },
  { name: 'the collector sends with no change', patches: [P('collect.mjs', 'if (body === lastSent) return false;', '')], expect: [/once per change/] },
  { name: "the endpoint's second redaction removed", patches: [P('endpoint.mjs', 'text: redact(m.text),', 'text: m.text,')], expect: [/crafted POST/] },
  { name: 'the 30-day TTL dropped', patches: [P('endpoint.mjs', '{ expirationTtl: KEEP_S }', '{}')], expect: [/30-day TTL/] },
  { name: 'the cap check removed', patches: [P('endpoint.mjs', 'if (n >= CAP) return reply(429);', '')], expect: [/the 31st is 429/] },
  { name: 'the cap TTL dropped', patches: [P('endpoint.mjs', '{ expirationTtl: CAP_S }', '{}')], expect: [/held 24 hours/] },
  { name: 'the IP hash written into the report', patches: [P('endpoint.mjs', 'JSON.stringify(rep),', 'JSON.stringify({ ...rep, ipHash: capKey }),')], expect: [/no IP and no IP hash/] },
  { name: 'the Sec-GPC check removed', patches: [P('endpoint.mjs', "if (request.headers.get('sec-gpc') === '1') return reply(204);", '')], expect: [/Sec-GPC/] },
  { name: "the endpoint's pack check removed", patches: [P('endpoint.mjs', 'if (!REPORT_PACKS.includes(r.pack)) return null;', '')], expect: [/another pack = 400/] },
  { name: 'the size limit removed', patches: [P('endpoint.mjs', 'if (new TextEncoder().encode(text).length > BODY_MAX) return reply(413);', '')], expect: [/over 8 KiB/] },
  { name: 'the try around the KV calls removed', patches: [P('endpoint.mjs', '  try {\n    const n = Number(', '  {\n    const n = Number('), P('endpoint.mjs', '  } catch {\n    return reply(503);\n  }\n', '  }\n')],
    expect: [/always throws/, /throws on the report key/] },
  { name: 'the body parsed only as application/json', patches: [P('endpoint.mjs', 'const text = await request.text();', "const text = /application\\/json/.test(request.headers.get('content-type') || '') ? await request.text() : '';")],
    expect: [/text\/plain body/] },
];
process.exit(await main({ label: 'SESSION REPORT', scenarios, MUTANTS, scriptsDir: path.join(here, '../report'), argv: process.argv.slice(2) }));
