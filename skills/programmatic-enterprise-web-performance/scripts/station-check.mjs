// station-check.mjs -- BROWSE-LIKE-A-PERSON live check (HEAD 2026-12-12 14:29 (3)): one read per station on one US exit, through the stations' own entry
// points (lib-reach-engine.mjs reachEngine, typeQuery), and one markdown table: station, reached how, typed, built link seen (must be none), wall,
// exit, IP class. A recorder wraps the tab's CDP conn and notes every Page.navigate and Target.createTarget URL and every key event. Nothing here
// loads a link on an engine: the stations do the reaching. Tested on fakes; the live run is the head's.
// usage: node station-check.mjs --port <cdp port of the exit's browser> --exit <name> --query "<phrase>" --name "<business name phrase>" [--only a,b] [--out <file>]
import fs from 'node:fs';
import { START_PAGE, ENGINES, reachEngine, reachedConn, typeQuery, EXPR_LOC } from './lib-reach-engine.mjs';
import { isMain } from "./lib-main.mjs";
import { recoverWall } from './lib-wall-io.mjs';              // the ONE wall ladder the readers use (us-browser-reader.mjs:213, read-bing.mjs drv.recover)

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

// from an IP lookup answer { org } (or { hosting, mobile }): "<class> (<org name>)"; "guess: residential (<org>)" when the org matches no known list;
// the lookup's own hosting/mobile flags are named as the source; unknown when there is no answer
const ISP = /comcast|xfinity|charter|spectrum|cox |verizon|at&t|att |centurylink|lumen|frontier|optimum|altice|windstream|mediacom|sparklight|google fiber|suddenlink|rcn/i;
export function classifyIp(info) {
  if (!info || typeof info !== 'object') return 'unknown';
  if (info.mobile === true) return 'mobile (lookup mobile flag)';
  if (info.hosting === true) return 'data-centre (lookup hosting flag)';
  const org = String(info.org || '');
  if (!org) return 'unknown';
  if (/mobile|wireless|cellular|lte|verizon wireless|at&t mobility/i.test(org)) return 'mobile (' + org + ')';
  if (/amazon|aws|google (cloud|llc)|microsoft|azure|digitalocean|ovh|hetzner|linode|akamai|oracle|vultr|choopa|cloudflare|hosting|datacenter|data center|server|cloud/i.test(org)) return 'data-centre (' + org + ')';
  if (ISP.test(org)) return 'residential (' + org + ')';
  return 'guess: residential (' + org + ')';
}

// wraps a CDP-shaped conn; notes what the station did. The tab the reach step adopts (a result that opens in a new tab) is wrapped the same way and
// becomes current(): the wall is read there, and every key typed in it is counted.
export function record(conn, trace = null) {
  const rec = { navs: [], targets: [], keys: 0, enters: 0, last: '', dead: false };
  const state = { cur: conn };
  const wrap = (raw) => ({
    async send(method, params = {}, ...rest) {
      if (rec.dead) throw new Error('station closed after its time cap');      // a station cut by the cap sends nothing more
      rec.last = method;
      if (trace) trace('> ' + method);
      const t0 = Date.now();
      try { return await go(raw, method, params, rest); } finally { if (trace) trace('< ' + method + ' ' + (Date.now() - t0) + ' ms'); }
    },
    targetId: raw.targetId,
    listTargets: raw.listTargets,
    closeTab: raw.closeTab,
    adopt: raw.adopt ? async (a) => { const nr = await raw.adopt(a); state.cur = nr; return { sessionId: nr.sessionId, conn: wrap(nr) }; } : undefined,
  });
  return { rec, conn: wrap(conn), current: () => state.cur };
  async function go(raw, method, params, rest) {
    if (method === 'Page.navigate') rec.navs.push(String(params.url));
    else if (method === 'Target.createTarget') rec.targets.push(String(params.url));
    else if (method === 'Input.dispatchKeyEvent' && params.type === 'keyDown') {
      if (params.text === '\r' || params.key === 'Enter') rec.enters++;
      else if (params.text) rec.keys++;
    }
    return raw.send(method, params, ...rest);
  }
}

const builtLinks = (rec) => [...rec.navs, ...rec.targets].filter((u) => !OWN_PAGES.test(u) && u !== START_PAGE);

// the default station read: reach the engine like a person, then type the phrase in the engine's own box
export async function readStation(conn, st, o) {
  if (o.phase) o.phase('reach');
  const reach = await reachEngine(conn, st.engine, o);
  if (!reach.ok) return { reach, tq: null };
  if (o.phase) o.phase('type');
  const phrase = st.typed === 'name' ? o.name : o.query;
  const tq = await typeQuery(reachedConn(reach, conn), phrase, o);   // the tab the click opened, when it opened one
  return { reach, tq, phrase };
}

// one row: { station, reached, typed, built[], wall, exit, ipClass, flags[] }
export async function checkStation(st, o) {
  const note = { phase: 'open', wrapped: null };
  const cap = o.capMs === 0 ? 0 : (o.capMs || 120000);
  const work = checkStationBody(st, { ...o, phase: (p) => { note.phase = p; if (o.trace) o.trace(st.id + ' phase ' + p); } }, note);
  if (!cap) return work;
  let timer;
  const timeout = (o.capTimer || ((ms) => new Promise((r) => { timer = setTimeout(r, ms); })))(cap, st).then(() => 'TIMEOUT');
  const won = await Promise.race([work.then((row) => ({ row })), timeout]);
  if (timer) clearTimeout(timer);
  if (won.row) return won.row;
  // the cap fired: the station sends nothing more, its tab is closed, and its row names the step it was in
  if (note.wrapped) note.wrapped.rec.dead = true;
  const step = note.phase + (note.wrapped && note.wrapped.rec.last ? ' (' + note.wrapped.rec.last + ')' : '');
  if (o.closeConn && note.raw) await Promise.race([Promise.resolve(o.closeConn(note.raw)).catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
  work.catch(() => {});
  return { id: st.id, station: st.label, reached: 'TIMEOUT after ' + Math.round(cap / 1000) + ' s at ' + step, typed: 'none', built: note.wrapped ? builtLinks(note.wrapped.rec) : [], wall: null, exit: o.exit, ipClass: o.ipClassValue || 'unknown', flags: ['timeout'] };
}
async function checkStationBody(st, o, note) {
  const row = { id: st.id, station: st.label, reached: '', typed: '', built: [], wall: null, exit: o.exit, ipClass: o.ipClassValue || 'unknown', flags: [] };
  let wrapped, raw;
  try {
    raw = await o.openConn(st);
    note.raw = raw;
    wrapped = record(raw, o.trace ? (l) => o.trace(st.id + ' ' + l) : null);
    note.wrapped = wrapped;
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
    // the wall is read on the raw conn: a tab restart re-opens the engine page itself and is not a built link
    row.wall = (await (o.detectWall || defaultWall)(wrapped.current(), st, o)) || null;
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
  const head = ['Station', 'Reached how', 'Typed', 'Built link seen', 'Wall', 'Exit', 'IP class'];
  const lines = ['| ' + head.join(' | ') + ' |', '| ' + head.map(() => '---').join(' | ') + ' |'];
  for (const r of rows) {
    const built = r.built.length ? 'BUILT LINK: ' + r.built.join(' ; ') : 'none';
    const wall = r.wall ? r.wall.kind + (r.wall.cleared ? ' cleared' : ' held') : 'none';
    const c = [r.station, r.reached, r.typed, built, wall, r.exit, r.ipClass];
    lines.push('| ' + c.map(cell).join(' | ') + ' |');
  }
  return lines.join('\n') + '\n';
}

// ---- the default wall detector: the collector's recovery ladder on this tab ----
const WALL_TEXT_JS = 'document.body ? document.body.innerText.slice(0,2000) : document.title';
const THROTTLE = new Set([429, 403, 503]);
// clearWall's io from a CDP conn (same shape as us-browser-reader.mjs wallIoFor; the sleep is injected so a test never waits)
export function wallIoOf(conn, o = {}) {
  const nap = o.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const evalJS = async (expr) => {
    try { const r = await conn.send('Runtime.evaluate', { expression: expr, returnByValue: true }); return r && r.result ? r.result.value : null; } catch { return null; }
  };
  return {
    readText: async () => (await evalJS(WALL_TEXT_JS)) || '',
    evalJS,
    reload: async () => { try { await conn.send('Page.reload', { ignoreCache: true }); } catch {} await nap(2500); },
    clickXY: async (x, y) => { try { await conn.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await conn.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); } catch {} },
    status: async () => Number(await evalJS("(performance.getEntriesByType('navigation')[0]||{}).responseStatus||0")) || null,
    restart: async () => { const loc = await evalJS(EXPR_LOC); try { if (loc && loc.href) await conn.send('Page.navigate', { url: loc.href }); } catch {} await nap(4000); },
    sleep: () => nap(1500),
  };
}
// clearWall's word for the wall that held -> the table's word (the same kinds wallKindOf in collector/src/stage2.mjs:19 names)
const WALL_WORD = { 'image-challenge': 'image grid', 'robot-check': 'checkbox', 'no-checkbox': 'no-checkbox' };
// null = no wall; else { kind: checkbox | 429 | 403 | 503 | image grid | no-checkbox, cleared }
export async function defaultWall(conn, st, o = {}) {
  const io = wallIoOf(conn, o);
  const status0 = await io.status();
  const text0 = await io.readText();
  const pre = await recoverWall({ ...io, reload: async () => {}, clickXY: async () => {}, restart: undefined, sleep: async () => {} }, { maxReloads: 0, maxClicks: 0, maxRestarts: 0 }).catch(() => ({ cleared: true }));
  if (pre.cleared) return null;                       // no challenge text and no throttle status: no wall (nothing was touched above)
  const rec = await recoverWall(io).catch(() => ({ cleared: false }));
  const status = THROTTLE.has(status0) ? status0 : await io.status();
  if (rec.cleared) return { kind: rec.clicks > 0 ? 'checkbox' : THROTTLE.has(status0) ? String(status0) : /human|robot|moment|traffic|checking/i.test(text0) ? 'checkbox' : 'wall', cleared: true };
  return { kind: rec.wall === 'throttled' ? String(status0 || status) : WALL_WORD[rec.wall] || 'wall', cleared: false };
}

// o: { exit, query, name, openConn(st) -> conn, detectWall(conn, st) (optional: the default is defaultWall), ipClass(exit) -> class|null, only?, rand, sleep, signals }
export async function checkStations(o) {
  const ipClassValue = (await o.ipClass(o.exit).catch(() => null)) || 'unknown';
  const list = STATIONS.filter((s) => !o.only || o.only.includes(s.id));
  const rows = [];
  for (const st of list) {
    const row = await checkStation(st, { ...o, ipClassValue });
    rows.push(row);
    if (o.onRow) o.onRow(row);                          // a row is out when its station ends, so a later hang loses nothing
  }
  return { rows, table: renderTable(rows), flags: rows.filter((r) => r.flags.length).length };
}

// ---- live seams (used only by the CLI) ----
export async function main(argv = process.argv.slice(2), seams = {}) {
  const arg = (k) => (argv.includes('--' + k) ? argv[argv.indexOf('--' + k) + 1] : null);
  if (argv.includes('--help')) { console.log('usage: omnikom stations check --port <cdp port> --exit <name> --query "<phrase>" --name "<business name>" [--only a,b] [--out <file>] [--cap <seconds per station, default 120>] [--trace]'); return 0; }
  const port = arg('port'), exit = arg('exit'), query = arg('query'), name = arg('name');
  if (!port || !exit || !query || !name) { console.error('station-check: --port, --exit, --query and --name are needed'); return 2; }
  const vantage = seams.vantage || (await import('./vantage.mjs'));
  const cdp = await vantage.connect(Number(port));
  const sessions = [];
  try {
    // a tab of the exit's browser; a result that opens in a new tab is attached by adopt (its id is kept in sessions: closed at the end), and the tab list
    // and the close go through the browser connection, not the tab's own session
    const tabConn = (targetId, sessionId) => ({
      targetId, sessionId,
      send: (m, p) => cdp.send(m, p, sessionId),
      listTargets: () => cdp.send('Target.getTargets', {}),
      closeTab: (id) => cdp.send('Target.closeTarget', { targetId: id }, undefined, 5000),
      adopt: async ({ targetId: tid }) => {
        const at = await cdp.send('Target.attachToTarget', { targetId: tid, flatten: true });
        sessions.push(tid);
        return tabConn(tid, at.sessionId);
      },
    });
    const openConn = async () => {
      const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
      sessions.push(targetId);
      return tabConn(targetId, sessionId);
    };
    const ipClass = async () => {
      const ip = await vantage.openPage(cdp, vantage.IP_LOOKUP, [new URL(vantage.IP_LOOKUP).origin]);
      try { return classifyIp(JSON.parse(await vantage.evalIn(cdp, ip.sessionId, 'document.body.innerText'))); } catch { return null; } finally { await vantage.closePage(cdp, ip.targetId); }
    };
    const closeConn = async (c) => { if (c && c.targetId) await cdp.send('Target.closeTarget', { targetId: c.targetId }, undefined, 5000).catch(() => {}); };
    const trace = argv.includes('--trace') ? (l) => process.stderr.write(new Date().toISOString().slice(11, 23) + ' ' + l + '\n') : null;
    const onRow = (r) => process.stdout.write('row: ' + [r.station, r.reached, r.typed, r.wall ? r.wall.kind + (r.wall.cleared ? ' cleared' : ' held') : 'wall none', r.flags.join(',') || 'no flag'].join(' | ') + '\n');
    const capMs = arg('cap') ? Number(arg('cap')) * 1000 : undefined;
    const res = await checkStations({ exit, query, name, openConn, closeConn, trace, onRow, capMs, ipClass, only: arg('only') ? arg('only').split(',') : null });
    const out = arg('out');
    if (out) fs.writeFileSync(out, res.table); else process.stdout.write(res.table);
    return res.flags ? 1 : 0;
  } finally {
    for (const t of sessions) await cdp.send('Target.closeTarget', { targetId: t }).catch(() => {});
    cdp.close();
  }
}
if (isMain(import.meta.url)) process.exit(await main());
