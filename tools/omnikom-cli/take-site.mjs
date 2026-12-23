// seo take with the site behind it: after the engine's child ended well and BEFORE the run ends (a document goes only into a running run), SITES' command makes the site.
//   node tools/omnikom-cli/take-site.mjs <lane> <setting file> seo take --once --target staging [--worker <name>]      (started by taker.mjs --site)
// Setting file (outside the repository): one line, the path of from-run.mjs. The lane's own take runs unchanged: this file only hands it a run function (its seam) that adds the site.
// The result goes to the run's PRIVATE documents: "site-picture" (home and up to 4 more pages, 1440 wide), "site-zip", and one "site-preview" { url, pages, note, photos_unconfirmed }.
// url is null for every business but our own (lib/own-hosts.mjs): nothing of a stranger is ever uploaded to a public address.
// A site that stopped, or a send that failed, never fails the run: the engine's own end is what take gets. take's heartbeat goes on, since nothing here blocks the process.
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isOwnHost } from './lib/own-hosts.mjs';
import { filesOf, zipFolder } from './lib/zip-folder.mjs';

export const SITE_MS = 60 * 60000, PICTURES = 5, PAGES_PROJECT = 'omnikom-app-staging', AGAIN_MS = [10000, 20000, 40000, 60000], SETTLE_MS = 10000;
const PRIVATE_NAME = /KEY|SECRET|TOKEN|PASSWORD|DB_URL/i;
const plain = s => String(s || '').replace(/(['"])[A-Za-z]:[\\/][^'"]*\1/g, '<path>').replace(/[A-Za-z]:[\\/][^\s'"()]*/g, '<path>').replace(/\s+/g, ' ').trim();
const wait = ms => new Promise(r => setTimeout(r, ms));

// the pages a person looks at first: home, then the ones nearest to it; an error page is none
export function firstPages(siteDir) {
  const depth = f => f.split('/').length - (/(^|\/)index\.html$/.test(f) ? 1 : 0);
  return filesOf(siteDir).filter(f => f.endsWith('.html') && !/(^|\/)404(\.html$|\/)/.test(f)).sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1)).slice(0, PICTURES)
    .map(file => ({ file, path: '/' + file.replace(/(^|\/)index\.html$/, '$1') }));
}

// how many photos of the built site still wait for a person's yes (site/_factory/build.json): a whole number, else null
export function photosOf(siteDir) {
  try { const n = JSON.parse(readFileSync(join(siteDir, '_factory', 'build.json'), 'utf8')).photos_unconfirmed; return Number.isInteger(n) && n >= 0 ? n : null; }
  catch { return null; }
}

// runs inside the page before its picture: every lazy picture is woken, the page is scrolled once to its end and back, and every picture is waited for until it is loaded or has failed; never longer than ms
export async function settle(ms) {
  const pause = n => new Promise(r => setTimeout(r, n));
  let timer;
  const work = (async () => {
    for (const i of document.images) i.loading = 'eager';
    const end = () => document.documentElement.scrollHeight, step = window.innerHeight || 900;
    for (let y = 0; y < end(); y += step) { window.scrollTo({ top: y, behavior: 'instant' }); await pause(50); }
    window.scrollTo({ top: end(), behavior: 'instant' }); await pause(50);
    window.scrollTo({ top: 0, behavior: 'instant' });
    await Promise.all([...document.images].map(async i => {
      if (!i.complete) await new Promise(r => { i.addEventListener('load', r, { once: true }); i.addEventListener('error', r, { once: true }); });
      await i.decode().catch(() => { /* a broken picture is pictured as it is */ });
    }));
  })();
  await Promise.race([work, new Promise(r => { timer = setTimeout(r, ms); })]);
  clearTimeout(timer);
}

export async function picturesOf(lane, siteDir) {
  const lib = await import(pathToFileURL(join(lane, 'skills', 'programmatic-enterprise-web-performance', 'scripts', 'lib-shots.mjs')).href);
  const { server, port } = await lib.serve(resolve(siteDir)); let browser;
  try {
    browser = await lib.launch(); const out = [];
    for (const p of firstPages(siteDir)) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
      await page.goto(`http://127.0.0.1:${port}/${p.file.split('/').map(encodeURIComponent).join('/')}`, { waitUntil: 'load', timeout: 60000 });
      await page.evaluate(settle, SETTLE_MS);
      out.push({ ...p, bytes: await page.screenshot({ fullPage: true, timeout: 60000 }) }); await page.close();
    }
    return out;
  } finally { if (browser) await browser.close(); server.close(); }
}

// THE WALL: a preview address only for a site of our own list; for anybody else this answers before anything is started
export async function previewOf({ key, slug, siteDir, lane, exec, env, fetchImpl = fetch, pause = wait }) {
  if (!isOwnHost(key)) return { url: null, note: '' };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return { url: null, note: 'No preview address: the short name of the client is not usable in one.' };
  const r = await exec(process.execPath, [join(lane, 'tools', 'pages-project.mjs'), '--name', PAGES_PROJECT, '--branch', 'site-' + slug, '--deploy', siteDir], { cwd: dirname(siteDir), env, timeout: 600000 });
  const m = new RegExp(`https://[a-z0-9]+\\.${PAGES_PROJECT}\\.pages\\.dev`).exec(r.stdout || '');
  if (r.status !== 0 || !m) return { url: null, note: 'No preview address: the upload did not go through.' };
  for (let i = 0; i < 4; i++) {
    if (i) await pause(5000);
    try {
      const a = await fetchImpl(m[0] + '/', { signal: AbortSignal.timeout(30000) });
      if (a.status === 200) return /noindex/i.test(a.headers.get('x-robots-tag') || '') || /<meta[^>]+name=["']?robots["']?[^>]*noindex/i.test(await a.text()) ? { url: m[0], note: '' } : { url: null, note: 'No preview address: search engines could list it.' };
    } catch { /* tried again */ }
  }
  return { url: null, note: 'No preview address: it did not answer.' };
}

// one site for one run that is still held by this worker
export async function siteStep({ lane, command, outDir, key, slug, pewp, sink, run, worker, exec, env, pictures = picturesOf, fetchImpl, pause = wait, now = () => new Date().toISOString(), log = () => {} }) {
  const send = async (fn, args) => {
    for (let i = 0; ; i++) try { return await sink.call(fn, { p_run: run, p_worker: worker, ...args }); } catch (e) { if (e.kind === 'refused' || /S-RUN-STATE/.test(e.message) || i >= AGAIN_MS.length) throw e; await pause(AGAIN_MS[i]); }
  };
  const started = now(), step = (state, detail) => send('run_step', { p_step: 'site-preview', p_station: 'report', p_part: null, p_state: state, p_skip_reason: null, p_started: started, p_ended: state === 'running' ? null : now(), p_detail: detail });
  const file = async (kind, name, rel, bytes) => { const up = await sink.upload(rel, bytes); await send('run_document', { p_kind: kind, p_name: name, p_body: null, p_storage_path: up.storage_path, p_sha256: up.sha256 }); };
  await step('running', 'The site is being made');
  const notes = []; let pages = 0, url = null, made = false, photos = null;
  try {
    if (!command || !existsSync(command)) throw new Error('the command that makes the site is not on this laptop');
    mkdirSync(dirname(outDir), { recursive: true });
    const r = await exec(process.execPath, [command, '--run', pewp, '--out', outDir], { cwd: dirname(command), env: Object.fromEntries(Object.entries(env).filter(([k]) => !PRIVATE_NAME.test(k))), timeout: SITE_MS });
    writeFileSync(outDir + '.log', `exit ${r.status}${r.timedOut ? ' (stopped at the time limit)' : ''}\n${r.stdout || ''}\n${r.stderr || ''}`);
    let res = null; try { res = JSON.parse(readFileSync(join(outDir, 'result.json'), 'utf8')); } catch { /* no answer */ }
    if (res) notes.push(...[].concat(res.note || []));
    if (r.timedOut) throw new Error('it was not ready after 60 minutes');
    if (!res) throw new Error('its command gave no answer');
    if (r.status !== 0 || res.ok !== true) throw new Error(res.why || 'its command stopped');
    const siteDir = join(outDir, 'site');
    if (!firstPages(siteDir).length) throw new Error('there is no page in it');
    pages = Number(res.pages) || 0; made = true; photos = photosOf(siteDir);
    try { for (const p of await pictures(lane, siteDir)) await file('site-picture', p.path, 'site/' + (p.path.replace(/^\/|\/$/g, '').replace(/[^A-Za-z0-9]+/g, '-') || 'home') + '.png', p.bytes); }
    catch (e) { log('pictures: ' + e.message); notes.push('Not every picture of the pages could be stored.'); }
    try { await file('site-zip', 'site.zip', 'site/site.zip', zipFolder(siteDir)); }
    catch (e) { log('zip: ' + e.message); notes.push('The folder of the site could not be stored.'); }
    const p = await previewOf({ key, slug, siteDir, lane, exec, env, fetchImpl, pause }); url = p.url; if (p.note) notes.push(p.note);
  } catch (e) { notes.unshift('The site was not made: ' + plain(e.message) + '.'); }
  const note = notes.map(plain).filter(Boolean).join('\n').slice(0, 2000);
  await send('run_document', { p_kind: 'site-preview', p_name: 'site-preview', p_body: { url, pages, note, photos_unconfirmed: photos }, p_storage_path: null, p_sha256: null });
  await step(made ? 'done' : 'blocked', made ? `The site is made: ${pages} pages` : note.split('\n')[0].slice(0, 300));
  return { made, url, pages, note };
}

// the run function take gets: the engine's child as always, then the site when that child ended well and the run is still ours and running (not one that waits for a person, not a gather of one family)
export function withSite({ engine, site, held, log = () => {} }) {
  return async (cmd, args, opts) => {
    const r = await engine(cmd, args, opts);
    try { if (r.status === 0 && args[1] === 'seo' && ['run', 'resume'].includes(args[2]) && !args.includes('--only') && await held(opts.env)) await site({ key: args[3], slug: args[args.indexOf('--client') + 1], env: opts.env }); }
    catch (e) { log('the site step stopped: ' + plain(e.message)); }
    return r;
  };
}

const isMain = (() => { try { return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) {
  const [lane, setting, ...rest] = process.argv.slice(2), from = (...p) => import(pathToFileURL(join(lane, ...p)).href), log = l => console.error(l);
  const [{ main }, { runLimited }, { makeRunSink }, { dataOf }, { makeVars }] = await Promise.all([from('tools', 'omnikom-cli', 'omnikom.mjs'), from('tools', 'proc-guard', 'index.mjs'), from('tools', 'omnikom-cli', 'lib', 'run-sink.mjs'), from('tools', 'omnikom-cli', 'commands', 'seo.mjs'), from('tools', 'omnikom-cli', 'lib', 'seo-manifest.mjs')]);
  const skillDir = join(lane, 'skills', 'programmatic-enterprise-web-performance');
  const sinkOf = env => makeRunSink({ env, runId: env.OMNIKOM_RUN_ID, worker: env.OMNIKOM_RUN_WORKER });
  const held = async env => { const [x] = await sinkOf(env).rows(`select state::text as state, worker from public.audit_runs where id = '${env.OMNIKOM_RUN_ID}'`); return Boolean(x) && x.state === 'running' && x.worker === env.OMNIKOM_RUN_WORKER; };
  const site = ({ key, slug, env }) => siteStep({ lane, key, slug, env, log, exec: runLimited, sink: sinkOf(env), run: env.OMNIKOM_RUN_ID, worker: env.OMNIKOM_RUN_WORKER, command: existsSync(setting) ? readFileSync(setting, 'utf8').trim() : '',
    outDir: join(dirname(resolve(setting)), 'site-out', `${slug}-${env.OMNIKOM_RUN_ID.slice(0, 8)}-${Date.now().toString(36)}`), pewp: makeVars({ url: key, client: slug, skillDir, data: dataOf(key, env, skillDir) }).pewp });
  const r = await main(rest, { run: withSite({ engine: runLimited, site, held, log }) });
  process.stdout.write(r.stdout); if (r.stderr) process.stderr.write(r.stderr); process.exitCode = r.exit;
}
