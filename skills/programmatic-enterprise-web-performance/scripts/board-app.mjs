// board-app.mjs: the pages of the local client board app (CLIENT-BOARD-2). One plain HTML page per client, made from the files on every call.
// Reads only. Reuses board.mjs (readClient, esc) and lib-board.mjs (the score, the detail); no framework, no build step, native details/summary and select.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readClient, esc, clientHostsOf, clientRulesOf } from "./board.mjs";
import { readPhraseMap, readContract as readFpContract, isNationalClient, DEPTS, STATUSES } from "./lib-phrase-map.mjs";
import { readStatus } from "./gather-gate.mjs";
import { readJson, detailOf, gatherOf, stepsRun, ranStepsOf, scopedRow, cityListOf, CITY_BOUND } from "./lib-board.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SENT = { OK: "At floor", GAP: "Gap", "NOT COLLECTED": "Not collected", "NOT BUILT": "Not built", "CANNOT CHECK": "Cannot check", "NOT APPLICABLE": "Not applicable", UNKNOWN: "Unknown" };
export const stateKey = (s) => s.toLowerCase().replace(/ /g, "-");
const cls = (s) => (s === "GAP" || s === "NOT COLLECTED" || s === "UNKNOWN" ? "s-short" : s === "OK" ? "s-ok" : s === "NOT APPLICABLE" ? "s-na" : "s-cc");
const cap1 = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
const pct = (x) => Math.round(x * 100);
const w = (x) => (Math.round(x * 10000) / 100).toString();
const bar = (v) => '<i class="bar"><b data-fill="' + (Math.round(v * 10000) / 10000) + '" style="width:' + w(v) + '%"></b></i>';
const pageOf = (host, q) => "/client/" + encodeURIComponent(host) + (q ? "?" + q : "");

export const hostsOf = (skillDir, clientsDir) => clientHostsOf(skillDir, clientsDir);
export const contractOf = (skillDir) => readJson(path.join(skillDir, "client-board-contract.json")) ?? readJson(path.join(here, "client-board-contract.json"));
// the "First page map" section (FIRST-PAGE-MAP): the open gaps per department first, the run steps that fill the empty cells, the gap list, then every phrase with one cell per contract item
const FPM = { HAVE: ["H", "Have"], INHERITED: ["I", "Inherited"], MISSING: ["M", "Missing"], PARTIAL: ["P", "Partial"], BLOCKED: ["B", "Blocked"], "NOT AVAILABLE FREE": ["N", "Not available free"], "OWNER DECISION": ["O", "Owner decision"] };
export function fpmHtml(c, skillDir, clientsDir, now = new Date().toISOString()) {
  const contract = readFpContract(skillDir) ?? readFpContract(here);
  if (!contract) return "";
  const pm = readPhraseMap({ pewp: c.pewp, contract, business: c.business, client: { host: c.host, national: isNationalClient(clientRulesOf(clientsDir, c.folder)) }, now });
  const dept = '<p class="fpm-dept">' + DEPTS.map((d) => '<span data-dept="' + esc(d) + '"><b>' + pm.byDept[d].gaps + "</b> " + esc(d) + "</span>").join("") + "</p>";
  const steps = '<p class="fpm-steps">' + (pm.steps.length ? "Run steps that fill the cells marked step not run: " + esc(pm.steps.join(", ")) : "No cell is waiting on a run step.") + "</p>";
  const counts = pm.phrases.length ? '<p class="fpm-counts">' + STATUSES.filter((s) => pm.counts[s]).map((s) => esc(FPM[s][1]) + " <b>" + pm.counts[s] + "</b>").join(" / ") + " cells, " + pm.phrases.length + " phrases</p>" : "";
  const gaps = pm.gaps.slice().sort((a, b) => DEPTS.indexOf(a.owner) - DEPTS.indexOf(b.owner) || b.count - a.count || (a.item < b.item ? -1 : 1));
  const gapTbl = '<details class="fpm-gaps"><summary>Gap list: ' + gaps.length + " item gaps, " + pm.known.length + " known gaps</summary><table><thead><tr><th>Department</th><th>Item</th><th>Status</th><th>Reason</th><th>Phrases</th></tr></thead><tbody>" +
    gaps.map((g) => '<tr data-gap="' + esc(g.item) + '"><td>' + esc(g.owner) + "</td><td>" + esc(g.what) + "</td><td>" + esc(FPM[g.status][1]) + "</td><td>" + esc(g.reason) + "</td><td>" + g.count + "</td></tr>").join("") +
    pm.known.map((g) => '<tr data-known="1"><td>' + esc(g.owner) + "</td><td>" + esc(g.text) + "</td><td>Known gap</td><td>" + esc(g.kind ?? "") + " " + esc(g.found ?? "") + "</td><td></td></tr>").join("") + "</tbody></table></details>";
  const head = contract.items.map((i) => '<th title="' + esc(i.what) + '">' + esc(i.id) + "</th>").join("");
  const cell = (i, p) => { const x = p.cells[i.id], t = i.id + ": " + x.status + (x.reason ? ", " + x.reason : "") + (x.capturedAt ? ", read " + String(x.capturedAt).slice(0, 10) : "") + (x.device ? ", " + x.device : "") + (x.scope ? ", " + x.scope : ""); return '<td data-item="' + esc(i.id) + '" data-status="' + stateKey(x.status) + '" title="' + esc(t) + '">' + FPM[x.status][0] + "</td>"; };
  const body = pm.phrases.map((p) => '<tr data-phrase="' + esc(p.phrase) + '"' + (p.money ? ' data-money="' + p.rank + '"' : "") + '><td class="ph">' + esc(p.phrase) + (p.money ? '<span class="rk"> money ' + p.rank + "</span>" : "") + (p.head && p.head !== p.key ? '<span class="rk"> head ' + esc(p.head) + "</span>" : "") + "</td>" + contract.items.map((i) => cell(i, p)).join("") + "</tr>").join("");
  const tbl = pm.phrases.length ? '<details class="fpm-list" open><summary>Phrases: the money phrases first</summary><p class="fpm-legend">' + STATUSES.map((s) => FPM[s][0] + " " + esc(FPM[s][1])).join(" / ") + '. Hover a cell for the reason, the read date, the device and local or national.</p><div class="scroll"><table class="fpm-t"><thead><tr><th>Phrase</th>' + head + "</tr></thead><tbody>" + body + "</tbody></table></div></details>" : '<p class="fpm-none">No phrase file exists yet: every item below is waiting on the steps above.</p>';
  return '<section class="fpm" data-fpm><h2>First page map</h2>' + dept + steps + counts + gapTbl + tbl + "</section>";
}
const pipelineOf = (skillDir) => readJson(path.join(skillDir, "pipeline.json")) ?? readJson(path.join(here, "..", "pipeline.json"));

// the rail: every client by its score, lowest first; a client with no data (every family not collected or not built) goes last
export function railOf({ skillDir, clientsDir }) {
  const contract = contractOf(skillDir);
  return hostsOf(skillDir, clientsDir).map((host) => { const c = readClient({ skillDir, clientsDir, host, contract }); return { host, name: c.business.name ?? host, pct: c.cov.score.pct, value: c.cov.score.value, noData: c.cov.rows.every((r) => ["NOT COLLECTED", "NOT BUILT", "NOT APPLICABLE"].includes(r.state)) }; })
    .sort((a, b) => Number(a.noData) - Number(b.noData) || a.value - b.value || (a.host < b.host ? -1 : 1));
}

// the Gather button and its state place. A family the contract marks live gets a working button; any other keeps the closed one with the contract's reason.
const gOf = (contract, id) => contract?.rows?.find((r) => r.id === id)?.gather ?? { live: false, reason: "no gather rule" };
const GSTATE = { running: "running", "at floor": "at-floor", blocked: "blocked" };
function gatherHtml(row, label, contract, gs) {
  const g = gOf(contract, row.id), btn = (extra) => '<button type="button" class="gather"' + extra + '><span class="gs">Gather</span><span class="gf">' + esc(label) + "</span></button>";
  if (g.live !== true) return btn(' aria-disabled="true" data-reason="' + esc(g.reason) + '"') + '<p class="greason">Gather disabled: ' + esc(g.reason) + "</p>";
  const mine = gs && gs.family === row.id, k = mine ? GSTATE[gs.status] ?? "idle" : "idle";
  const text = k === "running" ? "Running" : k === "at-floor" ? "At floor" : k === "blocked" ? "Blocked: " + (gs.reason ?? "") : "";
  const log = mine ? gs.log.slice(-5).map((l) => "<li>" + esc(l.step + " exit " + l.exit + ", " + l.have + " of " + l.floor + ", " + l.state + (l.reason ? ": " + l.reason : "")) + "</li>").join("") : "";
  return btn(' data-gather="' + esc(row.id) + '"' + (k === "running" ? " disabled" : "")) + '<div class="gstate" data-gstate="' + k + '"><p class="gline">' + esc(text) + '</p><ul class="glog">' + log + "</ul></div>";
}
function tile(c, row, service, city, contract, gs) {
  const d = detailOf({ pewp: c.pewp, contract, siteRoot: c.siteRoot, id: row.id, service, city, cov: c.cov }), lo = row.score.lowest, g = gatherOf(row);
  // a city pick on a family that names cities: the tile counts the rows of that city, its bar is their share of the family's rows (the contract sets no floor per city)
  const inCity = city && CITY_BOUND.has(row.id) && !["NOT COLLECTED", "NOT BUILT", "CANNOT CHECK"].includes(row.state), svcs = service ? [service] : c.cov.services;
  const all = inCity ? detailOf({ pewp: c.pewp, contract, siteRoot: c.siteRoot, id: row.id, service, cov: c.cov }).count : 0;
  const named = ["NOT APPLICABLE", "UNKNOWN"].includes(row.state), clauseText = inCity ? d.items.length + " in " + city : named ? row.detail : lo ? lo.text : "", barValue = inCity ? (all ? d.items.length / all : 0) : lo ? lo.value : 0;
  const fam = row.family.charAt(0).toUpperCase() + row.family.slice(1), per = row.score.clauses.filter((x) => x.per === "service");
  const clauseTbl = row.score.clauses.length ? '<table class="clauses"><thead><tr><th>Clause</th><th>Have</th><th>Floor</th></tr></thead><tbody>' + row.score.clauses.map((x) => '<tr data-clause-row="' + esc(x.id) + '"><td>' + esc(cap1(x.label)) + "</td><td>" + (x.per ? x.have.filter((h) => h >= x.floor).length + " of " + x.have.length + " services" : esc(x.have)) + "</td><td>" + esc(x.floor) + (x.per ? " each" : "") + "</td></tr>").join("") + "</tbody></table>" : "";
  const svcTbl = per.map((x) => '<table class="services"><caption>' + esc(cap1(x.label)) + '</caption><thead><tr><th>Service</th><th>Have</th><th>Floor</th></tr></thead><tbody>' + svcs.map((s, i) => '<tr data-service-row><td>' + esc(s) + "</td><td>" + esc(x.have[i] ?? 0) + "</td><td>" + esc(x.floor) + "</td></tr>").join("") + "</tbody></table>").join("");
  const sc = service && per[0] ? '<p class="scope">' + esc(service) + ": " + esc(per[0].have[per[0].have.length === 1 ? 0 : c.cov.services.indexOf(service)] ?? 0) + " of " + esc(per[0].floor) + "</p>" : "";
  const items = d.items.map((x) => "<tr data-item" + (x.cities?.length ? ' data-city="' + esc(x.cities.join("; ")) + '"' : "") + '><td data-col="item">' + esc(x.item) + '</td><td data-col="kind">' + esc(x.kind ?? "") + '</td><td data-col="read">' + esc(x.read ?? "") + '</td><td data-col="service">' + esc((x.services ?? []).join(", ")) + "</td></tr>").join("");
  const body = '<div class="body"><p class="needs"><b>Needs</b> ' + esc(row.needs) + '</p><p class="got"><b>Has</b> ' + esc(row.got.count == null ? row.detail : row.detail) + "</p>" + sc + clauseTbl + svcTbl +
    '<p class="by">Collected by: ' + esc(d.steps.join(", ")) + '</p><p class="src">Source: ' + esc(d.files.join(", ")) + "</p>" +
    '<p class="count"><span data-count="' + d.items.length + '">' + d.items.length + '</span> items collected<span class="sp"></span><input type="search" data-filter placeholder="Filter" aria-label="Filter ' + esc(row.family) + '"><span data-shown>' + d.items.length + " of " + d.items.length + "</span></p>" +
    (items ? '<div class="scroll"><table class="items"><thead><tr><th>Item</th><th>Source kind</th><th>Read</th><th>Service</th></tr></thead><tbody>' + items + "</tbody></table></div>" : "") + "</div>";
  return '<article class="tile" data-family="' + esc(row.id) + '" data-state="' + stateKey(row.state) + '"><details><summary><span class="state ' + cls(row.state) + '">' + SENT[row.state] + '</span><span class="fam">' + row.n + ". " + esc(fam) + '</span><span class="clause" data-clause="' + esc(lo?.id ?? "") + '"' + (inCity ? ' data-rows="' + d.items.length + '"' : "") + ">" + esc(clauseText) + "</span>" + bar(barValue) + '<span class="fixed">Fixed by: ' + esc((row.fixedBy ?? []).join(", ")) + "</span></summary>" + body + "</details>" +
    (g ? gatherHtml(row, g, contract, gs) : "") + "</article>";
}

const CSS = ":root{--ink:#111;--ink2:#444;--mute:#6b6b6b;--line:#d9d9d9;--band:#f5f5f3;--accent:#b3261e}*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,'Segoe UI',sans-serif;color:var(--ink);background:#fff}" +
  ".app{display:grid;grid-template-columns:280px 1fr;min-height:100vh}.rail{border-right:1px solid var(--line);padding:24px 16px;background:var(--band)}.rail h2{font-size:14px;font-weight:600;color:var(--ink2);margin:0 0 16px}.rail .item{display:grid;grid-template-columns:1fr auto;gap:4px 8px;padding:8px;color:var(--ink);text-decoration:none;border-radius:4px}.rail .item[aria-current]{background:#fff;outline:1px solid var(--line)}.rail .nm{font-weight:600;overflow-wrap:anywhere}.pct{font-variant-numeric:tabular-nums}.rail .bar{grid-column:1/-1}" +
  ".bar{display:block;height:4px;background:var(--line);border-radius:2px;overflow:hidden}.bar b{display:block;height:100%;background:var(--ink2)}.s-short~.bar b{background:var(--accent)}.picker{display:none;width:100%;font:inherit;padding:8px;border:1px solid var(--line);border-radius:4px;margin:0 0 16px}" +
  "main{padding:32px 32px 64px;min-width:0}h1{font-size:28px;line-height:1.2;margin:0 0 8px;font-weight:600}.meta{font-size:14px;color:var(--ink2);margin:0 0 24px}.meta span+span:before{content:' / '}" +
  ".hero{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:0 0 16px}.meter{display:flex;flex-direction:column;gap:4px;padding:16px;border:1px solid var(--line);border-radius:4px}.meter .lab{font-size:14px;color:var(--ink2)}.meter .big{font-size:28px;line-height:1.2;font-weight:600;font-variant-numeric:tabular-nums}.meter .sub{font-size:14px;color:var(--ink2)}.meter .bar{margin-top:8px}" +
  ".strip{display:flex;flex-wrap:wrap;gap:8px 24px;margin:0 0 24px;font-size:14px;color:var(--ink2)}.strip a{color:var(--ink);text-decoration:underline}.strip b{font-variant-numeric:tabular-nums}" +
  ".scopes{display:flex;flex-wrap:wrap;gap:16px;margin:0 0 24px}.scopes select{font:inherit;padding:8px;border:1px solid var(--line);border-radius:4px;background:#fff}" +
  ".fpm{margin:0 0 24px}.fpm h2{font-size:20px;line-height:1.2;margin:0 0 8px;font-weight:600}.fpm-dept{display:flex;flex-wrap:wrap;gap:8px 24px;margin:0 0 8px;font-size:16px}.fpm-dept b{font-variant-numeric:tabular-nums;font-size:20px;margin-right:4px}.fpm-steps,.fpm-counts,.fpm-legend,.fpm-none{margin:0 0 8px;font-size:14px;color:var(--ink2)}.fpm summary{cursor:pointer;font-weight:600;margin:8px 0}.fpm-t th{font-size:14px;font-weight:400;padding:8px 4px;writing-mode:vertical-rl;text-align:left;vertical-align:bottom}.fpm-t th:first-child{writing-mode:horizontal-tb}.fpm-t td{padding:4px;text-align:center;font-size:14px}.fpm-t td.ph{text-align:left;font-size:14px;min-width:240px}.fpm .rk{color:var(--mute);font-size:14px}.fpm-t td[data-status=missing],.fpm-t td[data-status=blocked],.fpm-t td[data-status=partial]{color:var(--accent);font-weight:600}.fpm-t td[data-status=have]{color:var(--mute)}.fpm .scroll{max-height:640px}" +
  ".tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:16px;margin:0 0 48px}.tile{border:1px solid var(--line);border-radius:4px;padding:16px;display:flex;flex-direction:column;gap:16px}.tile:has(details[open]){grid-column:1/-1}" +
  ".tile summary{display:grid;gap:4px;cursor:pointer;list-style:none}.tile summary::-webkit-details-marker{display:none}.fam{font-weight:600}.clause,.fixed{font-size:14px;color:var(--ink2)}.state{font-size:14px;font-weight:600;color:var(--ink2)}.state:before{content:'';display:inline-block;width:8px;height:8px;margin-right:8px;box-sizing:border-box}.s-short{color:var(--accent)}.s-short:before{background:var(--accent)}.s-ok{font-weight:400;color:var(--mute)}.s-ok:before{display:none}.s-cc{font-style:italic}.s-cc:before{border:1px solid var(--ink2)}.s-na{font-weight:400;color:var(--mute)}.s-na:before{border:1px solid var(--mute)}.tile[data-state=not-applicable]{background:var(--band)}" +
  ".gather .gs{display:none}.gather{align-self:flex-start;font:inherit;font-size:14px;padding:8px 16px;border:1px solid var(--accent);border-radius:4px;background:#fff;color:var(--accent);text-align:left;cursor:default}" +
  ".gstate{font-size:14px;color:var(--ink2)}.gstate[data-gstate=idle]{display:none}.gstate .gline{margin:0}.glog{margin:4px 0 0;padding:0 0 0 16px}.greason{margin:0;font-size:14px;color:var(--mute)}.gather[disabled]{opacity:.6}.gather[data-gather]{cursor:pointer}.body{padding-top:16px;font-size:14px}.body p{margin:0 0 8px}.count{display:flex;align-items:center;gap:8px}.count .sp{flex:1}.count input{font:inherit;padding:4px 8px;border:1px solid var(--line);border-radius:4px}.scroll{max-height:480px;overflow:auto}" +
  "table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0 16px}caption{text-align:left;font-weight:600;padding:4px 0}th{text-align:left;font-weight:600;color:var(--ink2);border-bottom:1px solid var(--ink);padding:8px 16px 8px 0}td{padding:8px 16px 8px 0;border-bottom:1px solid var(--line);vertical-align:top;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}" +
  ".condition{border:1px solid var(--line);border-radius:4px;padding:16px;margin:0 0 48px}.condition>summary,.verdict>summary{cursor:pointer;font-weight:600}.verdict{margin:8px 0 0 16px}.verdict ul{margin:8px 0}" +
  "@media(max-width:700px){.tile:not(:has(details[open])) .greason{display:none}.app{display:block}.rail{display:none}.picker{display:block}main{padding:16px 16px 48px}.hero{grid-template-columns:1fr}.tiles{grid-template-columns:1fr;gap:8px}.tile{padding:0 16px}.tile summary{min-height:64px;grid-template-columns:1fr auto;grid-template-areas:'fam state' 'clause clause' 'bar bar';align-items:center;gap:2px 8px;padding:4px 0}.tile .fam{grid-area:fam}.tile .state{grid-area:state}.tile .clause{grid-area:clause}.tile summary .bar{grid-area:bar;height:2px}.tile .fixed{display:none}.scopes{gap:8px}.scopes select{flex:1 1 140px;min-width:0}.tile{position:relative}.tile .gather{position:absolute;right:16px;top:28px;margin:0;padding:4px 12px;min-height:32px}.tile .gather .gf{display:none}.tile .gather .gs{display:inline}.tile:has(details[open]) .gather{position:static;margin:0 0 16px;align-self:stretch;padding:8px 16px}.tile:has(details[open]) .gather .gf{display:inline}.tile:has(details[open]) .gather .gs{display:none}.tile:not(:has(details[open])):has(.gather) .clause{padding-right:88px}.count{flex-wrap:wrap}.count .sp{display:none}.count input{flex:1 1 140px}.items thead{display:none}.items tr{display:block;padding:8px 0;border-bottom:1px solid var(--line)}.items td{display:inline;border:0;padding:0;color:var(--ink2)}.items td[data-col=item]{display:block;color:var(--ink);font-weight:600;padding-bottom:2px}.items td[data-col=read]:before,.items td[data-col=service]:not(:empty):before{content:' · '}}";
const JS = "document.addEventListener('input',function(e){var i=e.target;if(!i.matches('[data-filter]'))return;var b=i.closest('.body'),q=i.value.toLowerCase(),n=0,t=0;b.querySelectorAll('tr[data-item]').forEach(function(r){t++;var s=r.textContent.toLowerCase().indexOf(q)>=0;r.hidden=!s;if(s)n++});b.querySelector('[data-shown]').textContent=n+' of '+t});" +
  "document.addEventListener('change',function(e){var s=e.target;if(s.matches('.picker')){location=s.value}else if(s.name==='service'||s.name==='city'){var u=new URL(location);if(s.value)u.searchParams.set(s.name,s.value);else u.searchParams.delete(s.name);location=u}});" +
  "(function(){var T=document.body.getAttribute('data-token'),H=document.body.getAttribute('data-host');function paint(a,s){var g=a.querySelector('.gstate'),b=a.querySelector('.gather[data-gather]');if(!g)return;var k=s.status==='running'?'running':s.status==='at floor'?'at-floor':s.status==='blocked'?'blocked':'idle';g.setAttribute('data-gstate',k);g.querySelector('.gline').textContent=k==='running'?'Running':k==='at-floor'?'At floor':k==='blocked'?'Blocked: '+(s.reason||''):'';var u=g.querySelector('.glog');u.textContent='';(s.log||[]).slice(-5).forEach(function(l){var li=document.createElement('li');li.textContent=l.step+' exit '+l.exit+', '+l.have+' of '+l.floor+', '+l.state+(l.reason?': '+l.reason:'');u.appendChild(li)});if(b)b.disabled=k==='running'}" +
  "function poll(a){fetch('/gather/status?client='+encodeURIComponent(H)).then(function(r){return r.json()}).then(function(s){paint(a,s);if(s.status==='running')setTimeout(function(){poll(a)},2000)})}" +
  "document.addEventListener('click',function(e){var b=e.target.closest('.gather[data-gather]');if(!b||b.disabled)return;var a=b.closest('.tile');b.disabled=true;fetch('/gather',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token:T,client:H,family:b.getAttribute('data-gather')})}).then(function(r){if(r.status===202||r.status===409)poll(a);else{paint(a,{status:'blocked',reason:'press refused ('+r.status+')'});b.disabled=false}})});" +
  "document.querySelectorAll('.tile .gstate[data-gstate=running]').forEach(function(g){poll(g.closest('.tile'))})})();";

export function renderApp({ skillDir, clientsDir, host = null, query = {}, token = "", now = new Date().toISOString() }) {
  const contract = contractOf(skillDir), rail = railOf({ skillDir, clientsDir });
  const cur = host ?? rail[0]?.host;
  if (!cur || !rail.some((r) => r.host === cur)) return null;
  const c = readClient({ skillDir, clientsDir, host: cur, contract }), sv = c.cov.services.includes(query.service) ? query.service : null, cityList = cityListOf(c.pewp), cy = cityList.includes(query.city) ? query.city : null;
  const rows = sv ? c.cov.rows.map((r) => scopedRow(r, sv, c.cov.services)) : c.cov.rows;
  const gs = c.folder ? readStatus(skillDir, c.folder) : null, sr = stepsRun(c.pewp, pipelineOf(skillDir)), sc = c.cov.score, name = c.business.name ?? cur;
  const keep = [sv ? "service=" + encodeURIComponent(sv) : "", cy ? "city=" + encodeURIComponent(cy) : ""].filter(Boolean).join("&");
  const cnt = (s) => rows.filter((r) => r.state === s).length;
  const strip = [["OK", "at floor"], ["GAP", "gap"], ["NOT COLLECTED", "not collected"], ["NOT BUILT", "not built"], ["CANNOT CHECK", "cannot check"], ["NOT APPLICABLE", "not applicable"], ["UNKNOWN", "unknown"]].filter(([s]) => !["CANNOT CHECK", "NOT APPLICABLE", "UNKNOWN"].includes(s) || cnt(s) > 0)
    .map(([s, t]) => '<a data-strip-state="' + stateKey(s) + '" href="' + pageOf(cur, [keep, "state=" + stateKey(s)].filter(Boolean).join("&")) + '">' + t + " <b>" + cnt(s) + "</b></a>").join("");
  const shown = rows.filter((r) => !query.state || stateKey(r.state) === query.state);
  const pj = pipelineOf(skillDir), ran = ranStepsOf(c.pewp);
  const lastRun = [...(pj?.steps ?? [])].reverse().find((s) => ran.has(s.id));
  const q = c.report?.questions ?? [];
  const cond = '<details class="condition"><summary>Condition</summary>' + (c.report ? "<p>" + esc(c.report.shortAnswer) + "</p>" + q.map((x) => '<details class="verdict"><summary>' + esc(x.q) + " " + esc(x.status) + "</summary>" + (x.problems?.length ? "<ul>" + x.problems.map((p) => "<li>" + esc(p) + "</li>").join("") + "</ul>" : "<p>No problems listed.</p>") + "</details>").join("") : "<p>No audit report has been written for this client yet.</p>") + "</details>";
  const opt = (v, t, sel) => '<option value="' + esc(v) + '"' + (sel ? " selected" : "") + ">" + esc(t) + "</option>";
  const railHtml = rail.map((r) => '<a class="item" data-rail="' + esc(r.host) + '" href="' + pageOf(r.host, "") + '"' + (r.host === cur ? ' aria-current="page"' : "") + '><span class="nm">' + esc(r.name) + '</span><span class="pct">' + r.pct + '%</span><i class="bar"><b style="width:' + r.pct + '%"></b></i></a>').join("");
  const body = '<div class="app"><nav class="rail" aria-label="Clients"><h2>Clients, lowest score first</h2>' + railHtml + "</nav><main>" +
    '<select class="picker" aria-label="Client">' + rail.map((r) => opt(pageOf(r.host, ""), r.name + " " + r.pct + "%", r.host === cur)).join("") + "</select>" +
    "<h1>" + esc(name) + '</h1><p class="meta"><span>' + esc(cur) + '</span><span data-head="stage">Stage: ' + (lastRun ? esc(lastRun.station) + ", last step run " + esc(lastRun.id) : "no run yet") + '</span><span data-head="read">Data read ' + esc(c.readOn ?? "date not recorded") + "</span></p>" +
    fpmHtml(c, skillDir, clientsDir, now) +
    '<section class="hero"><div class="meter" data-meter="data"><span class="lab">Data score</span><b class="big">' + sc.pct + '%</b><span class="sub">' + sc.atFloor + " of " + sc.of + (sc.na ? " that apply; " + sc.na + " not applicable" : " at floor") + "</span>" + bar(sc.value) + "</div>" +
    '<div class="meter" data-meter="steps"><span class="lab">Audit steps run</span><b class="big">' + (sr.n == null ? "no run yet" : sr.n + " of " + sr.N) + '</b><span class="sub">' + (sr.n == null ? "no run record for this client" : pct(sr.n / sr.N) + "% of the audit steps ran, " + sr.partial + " partial") + "</span>" + bar(sr.n == null ? 0 : sr.n / sr.N) + "</div></section>" +
    '<p class="strip">' + strip + "</p>" +
    '<form class="scopes" method="get" action="' + pageOf(cur, "") + '"><select name="service" aria-label="Service"><option value="">All services</option>' + c.cov.services.map((s) => opt(s, s, s === sv)).join("") + '</select><select name="city" aria-label="City"><option value="">All cities</option>' + cityList.map((s) => opt(s, s, s === cy)).join("") + "</select></form>" +
    '<section class="tiles">' + shown.map((r) => tile(c, r, sv, cy, contract, gs)).join("") + "</section>" + cond + "</main></div>";
  return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + esc(name) + " | Client board</title><style>" + CSS + "</style></head><body data-token=\"" + esc(token) + "\" data-host=\"" + esc(cur) + "\">" + body + "<script>" + JS + "</script></body></html>\n";
}
