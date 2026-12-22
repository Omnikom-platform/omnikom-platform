import { validateProfile, deriveSeeds } from './profile.mjs';
import { planJobs } from './client-plan.mjs';
import { ensureExits, ensureBridge, stopBridge } from './net.mjs';
import { setLiveExits, swapOnCatch } from './transport.mjs';
import { pool } from './pool.mjs';
import { laneCap } from './exits.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { runStage2, runBeside, boundFromEnv, liveLogger, MIN_GAP_MS } from './stage2.mjs';
import { boundedJob, BROWSER_JOB_MS } from './stage-guard.mjs';   // BROWSER-STAGE2: the cross-cutting jobs keep their deadline (stage 2 itself is bounded by stage2.mjs)
import * as src from './sources.mjs';
import { writeSnapshot } from './snapshot.mjs';
import { mapsGrid, trends, social, reputation, ads, indexCoverage } from './sources-extra.mjs';
import { discoverCompetitors } from './discover.mjs';
import { indexSkipMarker } from './index-tier.mjs';
import { crossCuttingPlan, clientStateOf } from './rival-reads.mjs';
import { FAMILIES } from './families.mjs';
import { keepRootFrom, keepingJob, splitKept, mergeKept, recordingJob } from './keep-pages.mjs';

// Staged lanes (a small DAG), not a flat fan-out:
//   STAGE 1 RESOLVE  (network)  seeds both engines + entities      -> feeds everything
//   STAGE 2 DISCOVER (browser)  google+bing serp + maps per lane   -> who ranks #1-5 = real competitors
//   STAGE 3 PROFILE  (network)  the DISCOVERED competitors' sites   -> depends on stage 2 output
//   CROSS-CUTTING    our own reputation/social/ads/trends/maps      -> after stage 1, independent
// Lanes fan out WITHIN a stage, spread round-robin across `exits` (one IP each); each stage gates on the one before.
export const LOCAL_GAP_MS = 3000;   // COLLECT-FIT: the pause between two plain local-pack requests (it was minGapMs = 120 s, the Google browser read's gap: 37 lookups x 2 engines would take hours)
const safe = (p, ctx) => Promise.resolve(p).then(r => r, e => ({ error: String((e && e.message) || e).slice(0, 160), status: 'ERROR', ctx, at: Date.now() }));
// Seeds ordered one service at a time, so a cap smaller than the seed list still asks for every service it can.
function spreadByService(seeds) {
  const by = new Map();
  for (const s of seeds) (by.get(s.service) || by.set(s.service, []).get(s.service)).push(s);
  const lists = [...by.values()], out = [];
  for (let i = 0; out.length < seeds.length; i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}
// `only` (GATHER-FILTER) = one family of families.mjs: only its lanes start, and seedLimit caps that family's unit (seeds,
// services, profiles). scripts/capture-collect.mjs selects it through OMNIFRAME_COLLECT_ONLY. Unset = the full batch.
export const seedsFor = (profile, { seedsOverride = null, pewpDir = null, derive = deriveSeeds } = {}) => seedsOverride || derive(profile, pewpDir);   // PHRASES-FROM-PREP PB2E: the fallback reads the run folder's sheet
// the business name is typed into Bing by indexCoverage (else the domain read as words)
// one autocomplete entry: both lists, the note when nothing was read, and the source named by what was really read
export function mergeAutocomplete(s, g, b) {
  const gl = (g && g.suggestions) || [], bl = (b && b.suggestions) || [];
  const read = [gl.length ? 'google-autocomplete' : null, bl.length ? 'bing-autocomplete' : null].filter(Boolean);
  const note = read.length ? undefined : ((g && g.note) || (b && b.note) || 'no suggestions read for this seed');
  return { seed: s.query, status: g && g.status, suggestions: [...new Set([...gl, ...bl])], google: gl, bing: bl, source: read.join('+') || 'none', ...(note ? { note } : {}), at: Date.now() };
}
export function indexArgs(profile, socksPort) { return { socksPort, name: profile.name || (profile.business && profile.business.name) || null }; }
export async function collect(profile, { tiers = ['A', 'B'], concurrency = null, boundS = boundFromEnv(), pewpDir = null, seedsOverride = null, seedLimit = 0, mapsMax = 200, exits = ['us'], competitorsMax = 10, only = process.env.OMNIFRAME_COLLECT_ONLY || null, skip = process.env.OMNIFRAME_COLLECT_SKIP || '', keepPagesDir = null, minGapMs = MIN_GAP_MS, localGapMs = LOCAL_GAP_MS, localRequests = true, localReaders = null } = {}) {   // localReaders = test seam { googleLocal, collectLocal, collectLocalBing }; null = the real ones, loaded when the step runs; localReaders.pace = test seam for the grid's pace between points (absent = mapsGrid's own 9-15 s)
  const keepRoot = keepRootFrom({ keepPagesDir });   // PAGE-KEEP: null = off (default); each Google read keeps its page in its own folder under it
  if (only && !Object.hasOwn(FAMILIES, only)) throw new Error('not a collector family: ' + only);
  const lanes = only ? new Set(FAMILIES[only].lanes) : null;
  // OMNIFRAME_COLLECT_SKIP (scripts/capture-collect.mjs, the index half off) = a comma list of lanes that do not start in the full batch
  const skipped = new Set(skip.split(',').filter(Boolean)), known = new Set(Object.values(FAMILIES).flatMap((f) => f.lanes));
  for (const k of skipped) if (!known.has(k)) throw new Error('not a collector lane: ' + k);
  const on = (lane) => (!lanes || lanes.has(lane)) && !skipped.has(lane);
  const capped = (list) => (only && seedLimit ? list.slice(0, seedLimit) : list);
  validateProfile(profile);
  const t0 = Date.now();
  const clog = liveLogger(pewpDir ? path.join(pewpDir, 'seo-run', 'capture-collect.live.log') : null, t0);   // BING-REASON: each line also lands in the step's live log as it happens
  const exitChk = await ensureExits(exits);     // fail-closed per lane: base us mandatory, dead lanes dropped, never the real IP
  exits = exitChk.live;
  setLiveExits(exits);                           // the ONE transport swaps fetchDirect onto these verified-live lanes
  const exit = exitChk.base;
  await ensureBridge();                          // network stages (1 and 3) ride the US bridge
  clog('bridge up; exits=' + exits.join(','));
  // B-GOV: every browser lane rides the SAME swap-on-catch contract as the HTTP transport — a throw OR
  // an exit-level bot-catch (BLOCK / 429 / 403) retries ONCE on another live exit and surfaces the swap; it never sinks the run.
  const swap = (fn, egress, ctx, opts) => swapOnCatch(fn, egress, exits, ctx, opts);
  try {
  let seeds = seedsFor(profile, { seedsOverride, pewpDir });
  if (only) seeds = spreadByService(seeds);
  if (seedLimit) seeds = seeds.slice(0, seedLimit);
  const snap = { client: profile.id, at: new Date().toISOString(), egress: exit.loc + ' ' + exit.ip, profile, seeds: seeds.map(s => s.query), data: {}, timing: {} };
  if (exitChk.dead.length) snap.timing.deadExits = exitChk.dead.map(d => d.name + ':' + (d.loc || d.error || 'down'));
  const clientDomain = (profile.domain || (profile.business && profile.business.domain) || '').replace(/^www\./, '').toLowerCase();

  const plan = planJobs(profile, seeds);

  // ---------- STAGE 1 — RESOLVE (network, parallel) ----------
  const s1 = Date.now();
  const [autocomplete, entities] = await Promise.all([
    Promise.all((on('autocomplete') ? seeds : []).map(async s => {
      const [g, b] = await Promise.all([safe(src.autocomplete(s, { pewpDir }), 'autocomplete:' + s.query), safe(src.bingAutocomplete(s, { pewpDir }), 'bing-ac:' + s.query)]);
      return mergeAutocomplete(s, g, b);
    })),
    Promise.all((on('entities') ? plan.entities : []).map(c => safe(src.wikiEntity(c), 'entity:' + c.city))),
  ]);
  snap.data.autocomplete = autocomplete; snap.data.entities = entities;
  snap.timing.stage1_resolve_s = +((Date.now() - s1) / 1000).toFixed(1);
  clog('stage1 resolve done');

  if (tiers.includes('B')) {
    // ---------- STAGE 2 — DISCOVER (browser lanes, parallel across exits) ----------
    const s2 = Date.now();
    const jobs = plan.search.filter(j => on(j.type));   // no localpack job: mapsGrid is the canonical local-grid signal; localpack duplicated it and produced 0
    jobs.forEach((j, i) => { j.egress = exits[i % exits.length]; j.keepIndex = i; });   // one IP per lane, round-robin
    const dirJobs = (on('directories') ? plan.directory : []).map(j => ({ ...j, egress: exits[0] }));
    // the plan line, the stop at 0 s when it cannot fit the bound, one outcome line per job (stage2.mjs); directories run serial inside it
    const { makeExitRest } = await import('../../scripts/lib-pace.mjs');   // the exit rest, in memory for this run (owner 2026-12-11 fix 4)
    const name = profile.name || (profile.business && profile.business.name) || profile.id;
    // COLLECT-FIT: the plain reads (own profile, local pack, Maps grid) need no browser and no Google exit gap: they start before the Google queue and run beside it (runBeside).
    // Their own pace is localGapMs (a plain request); minGapMs is the Google browser read's gap and never paced these.
    const localPart = async () => {
    // WIRE-0825: the PRIMARY local signal = plain requests, no browser: the client's own profile (googleLocal), then the local pack per seed on Google and Bing (stream-collect).
    // A failed read is recorded on its row (err) and never stops the run.
    if (on('maps')) {
      clog('local start');
      const rd = localReaders || { ...(await safe(import('./google-local.mjs'), 'local-import-google')), ...(await safe(import('./stream-collect.mjs'), 'local-import-stream')) };
      const socksPort = Number(process.env.OMNIFRAME_SOCKS_PORT) || 1081;
      const pt = seeds.find(s => typeof s.lat === 'number' && typeof s.lng === 'number') || {};
      // OWN-RANK: name AND a second fact (own-listing.mjs); loaded only when a reader is there (a partial copy of the collector has none)
      const matching = typeof rd.googleLocal === 'function' || typeof rd.collectLocal === 'function';
      const { clientFacts, ownListing } = matching ? await import('./own-listing.mjs') : {};
      const business = matching ? clientFacts(profile, pewpDir) : null;
      const lookups = capped(seeds).map(s => ({ query: s.query, location: s.city ? [s.city, s.state].filter(Boolean).join(', ') : undefined, lat: s.lat, lng: s.lng }));
      if (typeof rd.googleLocal === 'function' && pt.lat != null) {
        const rows = await safe(rd.googleLocal(name, pt.lat, pt.lng, { socksPort }), 'gbp-local');
        const m = Array.isArray(rows) ? ownListing(rows, business) : null, own = m && rows[m.index], unsure = m && m.notSure;
        snap.data.gbp = own ? { found: true, own: m.own, name: own.name, rating: own.rating, reviews: own.reviews, placeId: own.placeId, categories: own.categories, phone: own.phone, website: own.website, lat: own.lat, lon: own.lon }
          : unsure ? { found: null, notSure: unsure, note: 'not sure: "' + unsure.name + '" agrees by ' + unsure.by.join(' and ') + ' only' }
          : Array.isArray(rows) && rows.length ? { found: false, note: 'no profile matched this name and place' }
          : { found: null, note: (rows && rows.error) || 'not read: no listings came back' };   // nothing was read: never "not found"
      }
      const [lo, bi] = typeof rd.collectLocal === 'function' ? [await safe(rd.collectLocal(lookups, business, { socksPort, gapMs: localGapMs, log: clog }), 'local-pack'), await safe(rd.collectLocalBing(lookups, business, { socksPort, gapMs: localGapMs, log: clog }), 'local-bing')] : [null, null];
      snap.data.local = Array.isArray(lo) ? lo : []; snap.data.bingLocal = Array.isArray(bi) ? bi : [];
      if (lo && lo.error) snap.timing.localNote = 'google local pack: ' + lo.error; if (bi && bi.error) snap.timing.bingLocalNote = 'bing local: ' + bi.error;
      clog('local done (' + snap.data.local.length + ' google, ' + snap.data.bingLocal.length + ' bing)');
    }
    };
    const mapsPart = async () => {
      let mp = { maps: [], note: plan.maps ? undefined : 'no city (national or whole-state business): no maps grid' };
      if (pewpDir && plan.maps && on('maps')) { clog('maps start'); const r = await safe(mapsGrid(pewpDir, { max: mapsMax, exits, pace: localReaders && localReaders.pace || undefined, localRequests }), 'maps'); mp = (r && r.maps) ? r : { maps: [], note: r && r.error }; clog('maps done (' + mp.maps.length + ')'); }
      return mp;
    };
    // PASS rows of an earlier run (captures/collect/jobs/<key>.json) are kept: only the jobs without one are read; each PASS is written as its job ends
    const jobsDir = pewpDir ? path.join(pewpDir, 'captures', 'collect', 'jobs') : null;
    const { todo, kept } = splitKept(jobsDir, [...jobs, ...dirJobs]);
    // GATHER-SLICE-1: a results page held in captures/serp and fresh is not asked again (held-pages.mjs); loaded only where that folder is
    const hp = pewpDir && fs.existsSync(path.join(pewpDir, 'captures', 'serp')) ? (await import('./held-pages.mjs')).splitHeld(pewpDir, todo, clog, jobs) : { todo, held: new Set(), records: [] };
    const asked = jobs.filter((j) => !hp.held.has(j));
    if (kept.size) clog('kept ' + kept.size + ' PASS records of an earlier run; reading ' + hp.todo.length + ' jobs');
    const todoSet = new Set(hp.todo);
    const [stage, [, mapsOut]] = await runBeside(() => runStage2({ jobs: jobs.filter((j) => todoSet.has(j)), dirJobs: dirJobs.filter((j) => todoSet.has(j)), concurrency: laneCap(concurrency, exits.length), rest: makeExitRest(), minGapMs, exits, prepareExit: src.prepareExit, boundS: boundS == null ? null : boundS - (Date.now() - t0) / 1000, browserJob: recordingJob(keepingJob(src.browserJob, keepRoot), jobsDir), swap, log: clog }), [localPart, mapsPart]);
    const gpool = mergeKept(asked, kept, stage.gpool), dpool = mergeKept(dirJobs, kept, stage.dpool);
    const mp = mapsOut && mapsOut.maps ? mapsOut : { maps: [], note: mapsOut && mapsOut.error };
    snap.data.browser = [...gpool, ...dpool];
    snap.timing.stage2_discover_s = +((Date.now() - s2) / 1000).toFixed(1);
    clog('stage2 discover done');

    // who actually ranks = the real competitors eating #1-5 (from serp + bing-serp organic), minus the client and the platforms
    const discovered = discoverCompetitors([...gpool, ...hp.records], clientDomain, competitorsMax);
    snap.data.discoveredCompetitors = discovered;

    // ---------- STAGE 3 — PROFILE COMPETITORS (depends on stage 2) ----------
    const s3 = Date.now();
    const toProfile = on('competitors') ? [...new Set([...discovered, ...(profile.competitors || [])])].slice(0, competitorsMax) : [];
    snap.data.competitors = await Promise.all(toProfile.map(dom => safe(src.competitorHtml(dom), 'competitor:' + dom)));
    snap.timing.stage3_profile_s = +((Date.now() - s3) / 1000).toFixed(1);
    clog('stage3 profile done');

    // ---------- CROSS-CUTTING — our own signals (independent of discover) ----------
    const socialList = (profile.social || []).filter(p => !['linkedin', 'facebook'].includes((p.platform || '').toLowerCase()));  // owner 2026-12-01: not logged in → no public data, skip
    const cc = [];                                                     // cross-cutting browser tasks, each pinned to one exit, <= exits.length browsers at once
    const plan3 = crossCuttingPlan({ services: profile.services || [], rivals: toProfile, name, on, capped, clientState: clientStateOf(profile) });
    plan3.filter(t => t.k === 'trends').forEach(t => cc.push({ k: 'trends', run: async (e) => (await trends(t.service, 'US', { egress: e, clientState: t.clientState })) ?? { service: t.service, blocked: 'no region rows read (walled)' }, ctx: t.ctx }));
    (on('social') ? capped(socialList) : []).forEach(p => cc.push({ k: 'social', run: (e) => social(p, { egress: e }), ctx: 'social:' + (p.platform || '') }));
    plan3.filter(t => t.k === 'reputation').forEach(t => cc.push({ k: 'reputation', run: (e) => reputation(t.subject, t.site, t.query, { egress: e }), ctx: t.ctx }));
    plan3.filter(t => t.k === 'ads').forEach(t => cc.push({ k: 'ads', run: (e) => ads(t.subject, t.library, t.query, { egress: e }), ctx: t.ctx }));
    cc.forEach((t, i) => { t.egress = exits[i % exits.length]; });
    clog('cross-cutting start (' + cc.length + ' tasks)');
    const ccOut = await pool(cc, (t) => boundedJob(() => swap(t.run, t.egress, t.ctx), BROWSER_JOB_MS, t.k), exits.length);
    clog('cross-cutting done');
    const bucket = { trends: [], social: [], reputation: [], ads: [] };
    ccOut.forEach((v, i) => { if (v != null) bucket[cc[i].k].push(v); });
    snap.data.trends = bucket.trends; snap.data.social = bucket.social; snap.data.reputation = bucket.reputation; snap.data.ads = bucket.ads; snap.data.maps = mp.maps;
    // index coverage (curl-Bing site:<domain>, the engine's primary proxy when Google is walled) -> appended to browser[] for writeIndexCaptures
    // site-none: no client site -> indexCoverage is NOT called (|| short-circuits past it); the tier is
    // marked skipped (no site) in the snapshot output, never read as 0 indexed. A real site returns null here.
    const idx = on('index') ? indexSkipMarker(clientDomain) || await safe(indexCoverage(clientDomain, indexArgs(profile, Number(process.env.OMNIFRAME_SOCKS_PORT) || 1081)), 'index') : null;
    if (idx) (snap.data.browser = snap.data.browser || []).push(idx);
    clog('index done');
    // the grid is a secondary extra: UNPROVEN, it never stops or fails the run (safe() above); the local step is the primary signal
    snap.timing.mapsNote = 'UNPROVEN: the maps grid by plain requests (secondary extra)' + (mp.note ? ': ' + mp.note : '');
  } else {
    // A-only: no browser, so no live discovery — profile the pre-seeded competitors
    snap.data.competitors = await Promise.all((on('competitors') && profile.competitors || []).map(dom => safe(src.competitorHtml(dom), 'competitor:' + dom)));
  }

  snap.timing.total_s = +((Date.now() - t0) / 1000).toFixed(1);
  const w = writeSnapshot(profile, snap);
  return { snapshot: w.file, hadPrevious: w.hadPrevious, timing: snap.timing,
    counts: { seeds: seeds.length, autocomplete: snap.data.autocomplete?.length, discovered: snap.data.discoveredCompetitors?.length, competitors: snap.data.competitors?.length, browserJobs: snap.data.browser?.length } };
  } finally { stopBridge(); }
}
