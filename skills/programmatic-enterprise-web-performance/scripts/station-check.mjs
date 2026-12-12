// station-check.mjs -- BROWSE-LIKE-A-PERSON live check (HEAD 2026-12-12 14:29 (3)): one read per station on one US exit, through the stations' own entry
// points (lib-reach-engine.mjs reachEngine, typeQuery), and one markdown table: station, reached how, typed, built link seen (must be none), wall,
// exit, IP class. A recorder wraps the tab's CDP conn and notes every Page.navigate and Target.createTarget URL and every key event. Nothing here
// loads a link on an engine: the stations do the reaching. Tested on fakes; the live run is the head's.
// usage: node station-check.mjs --port <cdp port of the exit's browser> --exit <name> --query "<phrase>" --name "<business name phrase>" [--only a,b] [--out <file>]
import fs from 'node:fs';
import { START_PAGE, ENGINES, reachEngine, typeQuery, EXPR_LOC } from './lib-reach-engine.mjs';
import { isMain } from './lib-main.mjs';

const BUILT_ON = true;
const IP_ON = true;
const OWN_PAGES = /^(about:blank|edge:\/\/newtab\/?)$/;

// id, the table name, the engine reached, and what is typed in the engine's own box: the query phrase or the business name phrase
export const STATIONS = [
  { id: 'google', label: 'Google web', engine: 'google', typed: 'query' },
  { id: 'googleindex', label: 'Google index (name phrase)', engine: 'google', typed: 'name' },
  { id: 'maps', label: 'Google Maps', engine: 'maps', typed: 'query' },
  { id: 'trends', label: 'Google Trends', engine: 'trends', typed: 'query' },
  { id: 'adstransparency', label: 'Ads Transparency', engine: 'adstransparency', typed: 'name' },
  { id: 'bing', label: 'Bing', engine: 'bing', typed: 'query' },
  { id: 'bingmaps', label: 'Bing Maps', engine: 'bingmaps', typed: 'query' },
  { id: 'yelp', label: 'Yelp', engine: 'yelp', typed: 'name' },
  { id: 'bbb', label: 'BBB', engine: 'bbb', typed: 'name' },
  { id: 'trustpilot', label: 'Trustpilot', engine: 'trustpilot', typed: 'name' },
  { id: 'fbadslibrary', label: 'FB Ads Library', engine: 'fbadslibrary', typed: 'name' },
  { id: 'chatgpt', label: 'ChatGPT', engine: 'chatgpt', typed: 'query' },
  { id: 'gemini', label: 'Gemini', engine: 'gemini', typed: 'query' },
];

// from an IP lookup answer { org } (or { hosting, mobile }): residential, data-centre, mobile; unknown when there is no answer
export function classifyIp(info) {
  if (!info || typeof info !== 'object') return 'unknown';
  if (info.mobile === true) return 'mobile';
  if (info.hosting === true) return 'data-centre';
  const org = String(info.org || '');
  if (!org) return 'unknown';
  if (/mobile|wireless|cellular|lte|verizon wireless|at&t mobility/i.test(org)) return 'mobile';
  if (/amazon|aws|google (cloud|llc)|microsoft|azure|digitalocean|ovh|hetzner|linode|akamai|oracle|vultr|choopa|cloudflare|hosting|datacenter|data center|server|cloud/i.test(org)) return 'data-centre';
  return 'residential';
}

// wraps a CDP-shaped conn; notes what the station did
export function record(conn) {
  const rec = { navs: [], targets: [], keys: 0, enters: 0 };
  return {
    rec,
    conn: {
      async send(method, params = {}, ...rest) {
        if (method === 'Page.navigate') rec.navs.push(String(params.url));
        else if (method === 'Target.createTarget') rec.targets.push(String(params.url));
        else if (method === 'Input.dispatchKeyEvent' && params.type === 'keyDown') {
          if (params.text === '\r' || params.key === 'Enter') rec.enters++;
          else if (params.text) rec.keys++;
        }
        return conn.send(method, params, ...rest);
      },
    },
  };
}

const builtLinks = (rec) => (BUILT_ON ? [...rec.navs, ...rec.targets].filter((u) => !OWN_PAGES.test(u) && u !== START_PAGE) : []);

// the default station read: reach the engine like a person, then type the phrase in the engine's own box
export async function readStation(conn, st, o) {
  const reach = await reachEngine(conn, st.engine, o);
  if (!reach.ok) return { reach, tq: null };
  const phrase = st.typed === 'name' ? o.name : o.query;
  const tq = await typeQuery(conn, phrase, o);
  return { reach, tq, phrase };
}

// one row: { station, reached, typed, built[], wall, exit, ipClass, flags[] }
export async function checkStation(st, o) {
  const row = { id: st.id, station: st.label, reached: '', typed: '', built: [], wall: null, exit: o.exit, ipClass: o.ipClassValue || 'unknown', flags: [] };
  let wrapped;
  try {
    const raw = await o.openConn(st);
    wrapped = record(raw);
    const run = await (o.readStation || readStation)(wrapped.conn, st, o);
    const { rec } = wrapped;
    const spec = ENGINES[st.engine];
    const phrase = run.phrase || (st.typed === 'name' ? o.name : o.query);
    if (!run.reach || !run.reach.ok) {
      row.reached = 'NOT REACHED: ' + ((run.reach && run.reach.blocked) || 'no result');
      row.flags.push('not reached');
    } else {
      row.reached = 'start page, typed "' + spec.type + '", picked ' + run.reach.host;
    }
    const expected = (run.reach && run.reach.ok ? spec.type.length + String(phrase).length : spec.type.length);
    if (rec.keys < expected) { row.typed = 'MISSING KEY EVENTS (' + rec.keys + ' of ' + expected + ')'; row.flags.push('missing key event'); }
    else {
      const mism = run.tq && run.tq.ok && !run.tq.matched;
      row.typed = '"' + spec.type + '" + "' + phrase + '" (' + rec.keys + ' keys)' + (mism ? ', BOX MISMATCH' : '');
      if (mism) row.flags.push('box mismatch');
    }
    row.built = builtLinks(rec);
    if (row.built.length) row.flags.push('built link');
    row.wall = (await o.detectWall(wrapped.conn, st)) || null;
    if (row.wall && !row.wall.cleared) row.flags.push('wall');
  } catch (e) {
    row.reached = 'NOT REACHED: ' + String(e && e.message || e);
    row.typed = 'none';
    row.flags.push('not reached');
    if (wrapped) row.built = builtLinks(wrapped.rec);
  }
  if (row.ipClass === 'unknown') row.flags.push('IP class');
  return row;
}

const cell = (s) => String(s).replace(/\|/g, '/').replace(/\n/g, ' ');
export function renderTable(rows) {
  const head = IP_ON ? ['Station', 'Reached how', 'Typed', 'Built link seen', 'Wall', 'Exit', 'IP class'] : ['Station', 'Reached how', 'Typed', 'Built link seen', 'Wall', 'Exit'];
  const lines = ['| ' + head.join(' | ') + ' |', '| ' + head.map(() => '---').join(' | ') + ' |'];
  for (const r of rows) {
    const built = r.built.length ? 'BUILT LINK: ' + r.built.join(' ; ') : 'none';
    const wall = r.wall ? r.wall.kind + (r.wall.cleared ? ' cleared' : ' held') : 'none';
    const c = [r.station, r.reached, r.typed, built, wall, r.exit];
    if (IP_ON) c.push(r.ipClass);
    lines.push('| ' + c.map(cell).join(' | ') + ' |');
  }
  return lines.join('\n') + '\n';
}

// o: { exit, query, name, openConn(st) -> conn, detectWall(conn, st), ipClass(exit) -> class|null, only?, rand, sleep, signals }
export async function checkStations(o) {
  const ipClassValue = (await o.ipClass(o.exit).catch(() => null)) || 'unknown';
  const list = STATIONS.filter((s) => !o.only || o.only.includes(s.id));
  const rows = [];
  for (const st of list) rows.push(await checkStation(st, { ...o, ipClassValue }));
  return { rows, table: renderTable(rows), flags: rows.filter((r) => r.flags.length).length };
}

// ---- live seams (used only by the CLI) ----
const WALL_EXPR = '(function(){var t=(document.body&&document.body.innerText||"").slice(0,4000);var u=location.href;if(/\\/sorry\\/|captcha|unusual traffic|verify (that )?you are (a )?human|are you a robot|press (&|and) hold/i.test(u+" "+t))return {kind:"robot-check"};if(/\\b(429|403|503)\\b.*(too many|forbidden|unavailable)/i.test(t))return {kind:"http-block"};return null})()';
async function liveWall(conn) {
  const r = await conn.send('Runtime.evaluate', { expression: WALL_EXPR, returnByValue: true }).catch(() => null);
  const v = r && r.result && r.result.value;
  return v ? { kind: v.kind, cleared: false } : null;
}

export async function main(argv = process.argv.slice(2), seams = {}) {
  const arg = (k) => (argv.includes('--' + k) ? argv[argv.indexOf('--' + k) + 1] : null);
  if (argv.includes('--help')) { console.log('usage: omnikom stations check --port <cdp port> --exit <name> --query "<phrase>" --name "<business name>" [--only a,b] [--out <file>]'); return 0; }
  const port = arg('port'), exit = arg('exit'), query = arg('query'), name = arg('name');
  if (!port || !exit || !query || !name) { console.error('station-check: --port, --exit, --query and --name are needed'); return 2; }
  const vantage = seams.vantage || (await import('./vantage.mjs'));
  const cdp = await vantage.connect(Number(port));
  const sessions = [];
  try {
    const openConn = async () => {
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      sessions.push(targetId);
      return { send: (m, p) => cdp.send(m, p, sessionId) };
    };
    const ipClass = async () => {
      const ip = await vantage.openPage(cdp, vantage.IP_LOOKUP, [new URL(vantage.IP_LOOKUP).origin]);
      try { return classifyIp(JSON.parse(await vantage.evalIn(cdp, ip.sessionId, 'document.body.innerText'))); } catch { return null; } finally { await vantage.closePage(cdp, ip.targetId); }
    };
    const res = await checkStations({ exit, query, name, openConn, detectWall: liveWall, ipClass, only: arg('only') ? arg('only').split(',') : null });
    const out = arg('out');
    if (out) fs.writeFileSync(out, res.table); else process.stdout.write(res.table);
    return res.flags ? 1 : 0;
  } finally {
    for (const t of sessions) await cdp.send('Target.closeTarget', { targetId: t }).catch(() => {});
    cdp.close();
  }
}
if (isMain(import.meta.url)) process.exit(await main());
