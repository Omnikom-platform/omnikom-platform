// Omnikom staff tool, third version. Left: the work pages, the clients by site status, the tool pages. One client: six steps and three records.
// A button that changes something says what it will do, then starts an engine command on this laptop and shows its progress.
(() => {
  "use strict";
  const h = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v);
    }
    for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  };
  const enc = encodeURIComponent;
  const api = async (p) => { const r = await fetch(p); if (!r.ok) { let m = r.status; try { m = (await r.json()).error || m; } catch (e) { /* no body */ } throw new Error(String(m)); } return r.json(); };
  const post = async (kind, host, x) => { const r = await fetch("/api/do", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token: ST.token, kind: kind, host: host, x: x || {}, by: ST.by }) }); let j = {}; try { j = await r.json(); } catch (e) { /* no body */ } if (!r.ok) throw new Error(j.error || String(r.status)); return j; };
  const ST = { rail: [], board: "", host: null, stage: "home", page: "today", cache: {}, find: "", open: {}, railOpen: {}, token: "", by: "", jobs: [], can: [], q: null, today: null, waitAll: null, activity: null, live: [], partOpen: {} };
  try { ST.by = localStorage.getItem("staff") || ""; } catch (e) { /* no storage */ }
  const RECORDS = [["requests", "Requests"], ["files", "Files"], ["history", "History"]];
  const PAGES = { today: "Today", clients: "All clients", waiting: "Waiting list", activity: "Activity", add: "Add a client", engine: "Engine checks" };
  const STAGES = [["home", "Overview"], ["setup", "Set up"], ["data", "Data"], ["audit", "Audit"], ["site", "Site"], ["results", "Results"]];

  // how an action runs. One meaning each.
  const HOW = { job: ["Runs on this laptop", "b-here"], form: ["Saves on this laptop", "b-here"], yours: ["Your own click, outside this tool", "b-unseen"], none: ["Not built yet", "b-none"] };
  const nm = (d) => d.c.name || d.c.host;
  const partsOn = (d) => d.s.parts.filter((p) => p.on).length;
  const ACTIONS = {
    addClient: { label: "Add a client", how: "form", stage: "Clients" },
    editFacts: { label: "Give the business facts", how: "form", stage: "Set up" },
    answerIntake: { label: "Answer the business questions", how: "form", stage: "Set up" },
    switchPart: { label: "Switch", how: "form", stage: "Set up" },
    deploy: { label: "Record a deploy", how: "form", stage: "Site" },
    ruleStep: { label: "Rule: cannot be gathered", how: "form", stage: "Audit" },
    runAudit: { label: "Run the audit", how: "job", kind: "runAudit", stage: "Audit", does: (d) => "Starts the full audit of " + nm(d) + " on this laptop" + (d.s.parts.length ? ", with " + partsOn(d) + " engine parts on" : "") + ". A full run can take some hours. A step that lacks something ends as blocked and the run goes on. Other heavy work on this laptop waits for it." },
    resumeRun: { label: "Resume the audit", how: "job", kind: "resumeRun", stage: "Audit", does: (d) => "Continues the audit of " + nm(d) + " from its first step that is not done. A step that is done does not run again." },
    gatherMissing: { label: "Gather the missing data", how: "job", kind: "gatherMissing", stage: "Data", does: (d) => "Runs only the steps that gather the families that are not ready for " + nm(d) + " and that this laptop can gather. Each step reads public pages on the web." },
    gatherOne: { label: "Gather", how: "job", kind: "gatherOne", stage: "Data", does: (d, x) => "Runs the steps that gather the family \"" + x.label + "\" for " + nm(d) + ". It reads public pages on the web. Nothing is sent to the client." },
    report: { label: "Write the report", how: "job", kind: "report", stage: "Audit", does: (d) => "Runs the three steps that write the report of " + nm(d) + " from the data on file: the profile, the judge and the report." },
    pdf: { label: "Make the client PDF", how: "job", kind: "pdf", stage: "Audit", does: (d) => "Makes the client's copy of the audit of " + nm(d) + " as a PDF. It shows under Files when it is done. Nothing is sent to the client." },
    pagePlan: { label: "Write the page plan", how: "job", kind: "pagePlan", stage: "Site", does: (d) => "Runs the step that writes the page plan of " + nm(d) + " from the audit. It shows under Files when it is done." },
    measureInit: { label: "Set up the measurement", how: "job", kind: "measureInit", stage: "Results", does: (d) => "Makes the list of what to measure for " + nm(d) + ". Do this one time, before the first \"Measure now\"." },
    measure: { label: "Measure now", how: "job", kind: "measure", stage: "Results", does: (d) => "Reads the present numbers of " + nm(d) + " and puts them beside the earlier reads. Do this after go-live, one time each month." },
    recordCheck: { label: "Check the client records", how: "job", kind: "recordCheck", stage: "Tool", does: () => "Checks that each client folder has its five record files and no fault. It changes nothing." },
    skillCheck: { label: "Check that the engine is ready", how: "job", kind: "skillCheck", stage: "Tool", does: () => "Checks that the engine on this laptop is the same as the main copy. The audit refuses to start when it is not." },
    vantage: { label: "Check the United States exit", how: "job", kind: "vantage", stage: "Tool", does: () => "Checks that the browser that reads Google from the United States is running. Without it, the Google steps end as blocked." },
    importHeld: { label: "Send the run to staging", how: "yours", stage: "Audit", does: (d) => "Sends the run that this laptop holds for " + nm(d) + " to staging. This is done one time from the run sheet, not from this tool." },
    approvePlan: { label: "Approve the page plan", how: "yours", stage: "Site", does: (d) => "You sign the page plan of " + nm(d) + " as you saw it. A person signs only what the screen showed him, so this tool does not sign for you. The plan shows under Files when the audit has written it." },
    publish: { label: "Go live", how: "yours", stage: "Site", does: (d) => "Publishes the approved preview of " + nm(d) + " and attaches the domain. This is always your own click. After it, press \"Record a deploy\" so this tool knows the date." },
    buildSite: { label: "Build the site", how: "none", stage: "Site", does: (d) => "Builds the site of " + nm(d) + " from the approved plan and puts it on a private preview. The site factory does this from its own commands today. This tool has no button for it yet." },
    findProfile: { label: "Find the Google profile", how: "none", stage: "Set up", does: (d) => "Searches for the Google Business Profile of " + nm(d) + " and asks you to confirm the right one. The engine has this step. This tool has no screen for the confirm yet." },
    clientDash: { label: "Open the client's dashboard", how: "none", stage: "Results", does: (d) => "Opens what " + nm(d) + " sees: its leads, its site and its reports. That dashboard is on the platform. This tool has no link to it yet." },
  };

  // ---------- sheet ----------
  const sheet = document.getElementById("sheet"), veil = document.getElementById("veil");
  let sheetTimer = null;
  const closeSheet = () => { clearInterval(sheetTimer); sheetTimer = null; sheet.hidden = true; veil.hidden = true; sheet.replaceChildren(); };
  const openSheet = (...kids) => { clearInterval(sheetTimer); sheetTimer = null; sheet.replaceChildren(h("button", { class: "x", "aria-label": "Close", onclick: closeSheet }, "×"), ...kids); sheet.hidden = false; veil.hidden = false; sheet.scrollTop = 0; };
  veil.addEventListener("click", closeSheet);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSheet(); });
  const say = (box, m) => box.replaceChildren(m ? h("p", { class: "note bad", role: "alert", text: m }) : "");
  const keepName = (v) => { ST.by = String(v || "").trim(); try { localStorage.setItem("staff", ST.by); } catch (e) { /* no storage */ } };
  const nameField = () => h("input", { type: "text", value: ST.by, required: true, placeholder: "Recorded with what you do" });
  const ago = (iso, end) => { const s = Math.max(0, Math.round(((end ? Date.parse(end) : Date.now()) - Date.parse(iso)) / 1000)); const m = Math.round(s / 60); return s < 90 ? (s === 1 ? "1 second" : s + " seconds") : s < 5400 ? (m === 1 ? "1 minute" : m + " minutes") : (s / 3600).toFixed(1) + " hours"; };
  const JOB_WORD = { running: ["Running", "short"], done: ["Done", "ok"], blocked: ["Blocked", "short"], failed: ["Failed", "bad"], skipped: ["Skipped", ""], waiting: ["Stopped: the machine was busy", "short"], ended: ["Ended, result not seen", ""] };
  const refresh = async (host) => { if (host) delete ST.cache[host]; ST.today = null; ST.waitAll = null; ST.activity = null; ST.extra = null; try { ST.rail = await api("/api/overview"); } catch (e) { /* keep the old list */ } return draw(); };
  const jobSheet = (id) => {
    const body = h("div", {}), title = h("h2", { text: "Job" });
    openSheet(title, body);
    let was = null;
    const tick = async () => {
      let j; try { j = await api("/api/job/" + id); } catch (e) { return say(body, e.message); }
      const w = JOB_WORD[j.state] || [j.state, ""], on = j.state === "running";
      title.textContent = j.label + (j.name ? ": " + j.name : "");
      const old = body.querySelector("pre"), stuck = !old || old.scrollTop + old.clientHeight >= old.scrollHeight - 8;
      body.replaceChildren(...[
        h("div", { class: "howfar" }, pill(w), h("span", { class: "small muted", text: on ? "Started " + ago(j.startedAt) + " ago. You can close this sheet. The job goes on." : "It took " + ago(j.startedAt, j.endedAt) + "." + (j.exit != null ? " Exit code " + j.exit + "." : "") })),
        !on && (j.said || j.last) ? h("p", { class: "jobend", text: j.said || j.last }) : null,
        !on && j.kind === "facts" && j.state === "blocked" ? h("p", { text: "The engine did not accept the facts. Read the lines below, correct the form and save again." }) : null,
        h("h3", { text: "The last lines of its output" }), h("pre", { class: "joblog", text: j.log.length ? j.log.join("\n") : "No output yet." }),
        h("div", { class: "acts" }, h("button", { class: "btn", onclick: closeSheet }, "Close"))].filter(Boolean));
      const pre = body.querySelector("pre"); if (stuck) pre.scrollTop = pre.scrollHeight;
      if (!on) { clearInterval(sheetTimer); sheetTimer = null; if (was !== j.state) refresh(j.host); }
      was = j.state;
    };
    tick(); sheetTimer = setInterval(tick, 2500);
  };
  let jobTimer = null, jobTicks = 0;
  const pollJobs = async () => {
    clearTimeout(jobTimer);
    let list = null; try { list = await api("/api/jobs"); } catch (e) { /* the tool is not there for a moment */ }
    if (list) {
      const before = ST.jobs.filter((j) => j.state === "running").map((j) => j.id), now = list.filter((j) => j.state === "running");
      ST.jobs = list;
      const liveWas = ST.live.map((p) => p.host).join(" "); try { ST.live = await api("/api/progress"); } catch (e) { /* keep the old list */ }
      drawRunning(); paintStrips();
      if (liveWas !== ST.live.map((p) => p.host).join(" ") && sheet.hidden) refresh(ST.host);
      const ended = before.filter((id) => !now.some((j) => j.id === id));
      if (ended.length && !sheetTimer) { const j = list.filter((x) => x.id === ended[0])[0]; refresh(j && j.host); }
      else if (ST.host && ST.stage === "data" && sheet.hidden && now.some((j) => j.heavy && j.host === ST.host) && ++jobTicks % 4 === 0) refresh(ST.host);
    }
    jobTimer = setTimeout(pollJobs, ST.live.length || ST.jobs.some((j) => j.state === "running") ? 5000 : 30000);
  };
  const confirmSheet = (id, d, x) => {
    const a = ACTIONS[id];
    if (a.how === "form") return FORMS[id](d, x);
    const hw = HOW[a.how], box = h("div", {});
    const start = a.how !== "job" ? null : h("button", { class: "btn primary", onclick: async (e) => { e.target.disabled = true; try { const r = await post(a.kind, d ? d.c.host : null, x && x.family ? { family: x.family } : {}); if (r.job.heavy && r.job.host && a.kind !== "measure" && a.kind !== "measureInit") { closeSheet(); ST.cache = {}; pollJobs(); go(r.job.host, "audit"); } else { pollJobs(); jobSheet(r.job.id); } } catch (er) { e.target.disabled = false; say(box, er.message); } } }, "Start");
    openSheet(h("h2", { text: (x && x.title) || a.label }), h("p", { text: a.does(d, x) }), h("div", { class: "howfar" }, h("b", { class: hw[1], text: hw[0] })), box,
      h("div", { class: "acts" }, start, h("button", { class: "btn", onclick: closeSheet }, start ? "Not now" : "Close")));
  };
  const act = (id, d, o) => {
    o = Object.assign({}, o || {});
    const cls = String(o.cls || "").replace("primary", "").trim(); // one primary per screen: the next action in the header
    return h("span", { class: "act" }, h("button", { class: "btn " + cls, onclick: (e) => { e.stopPropagation(); confirmSheet(id, d, o.x); } }, o.label || ACTIONS[id].label));
  };

  // ---------- words ----------
  const STATE_WORD = { "ok": ["Ready", "ok"], "gap": ["Short", "short"], "not collected": ["Nothing yet", ""], "not built": ["Not built", ""], "n/a": ["Not needed", "ok"] };
  const stateOf = (s) => STATE_WORD[String(s).toLowerCase()] || [String(s), ""];
  const STEP_WORD = { WAITING: ["Waits for an answer", "short"], RUN: ["Done", "ok"], PARTIAL: ["Partly done", "short"], BLOCKED: ["Blocked", "short"], FAILED: ["Failed", "bad"], SKIPPED: ["Skipped", ""] };
  const plainReason = (t) => {
    t = String(t || "");
    if (/capture-collect/i.test(t)) return "No button gathers this family alone yet. The audit run gathers it.";
    if (/S5G|Google waits/i.test(t)) return "No button gathers Google data alone yet. The audit run gathers it.";
    if (/research chain/i.test(t)) return "The audit run makes this from other data. No gather button applies.";
    if (/no script/i.test(t)) return "This check is not built yet.";
    return t.replace(/\s*\((owner\s+)?[A-Z]\d+\)|\s*\([A-Z0-9 -]{3,}\)/g, "");
  };
  const plainNeeds = (t) => String(t || "").replace(/\s*\((owner\s+)?M\d+\)/g, "");
  const FAM_NEEDS = {
    "demand": "At least 150 different search phrases, from at least 3 sources, with at least 10 for each service.",
    "trends": "For each service: where in the country people search for it, and at least 10 related searches.",
    "serp": "The Google results page for each service, read as a person in each city that the client serves (20 cities at most in one run).",
    "bing": "The monthly search number for each starting phrase, and the number of pages of the site that Bing holds.",
    "maps": "The top Google Maps results for each service, at the centre of each city that the client serves and at 9 points across the main city.",
    "competitors": "At least 5 named competitors, each with a site or a Google Business Profile.",
    "reviews": "The star rating and the number of reviews, for the client and its top 5 competitors, on Google and on at least 1 other site.",
    "ai": "The 2 agreed questions asked to ChatGPT and to Gemini, with each reply saved and counted.",
    "ads": "The ads on record at Google and at Meta, for the client and its top 5 competitors.",
    "index": "The number of pages of the site that Google and Bing hold, and for each service whether one of its pages is held.",
    "social": "Every social profile that the site links to, read with none blocked.",
    "speed": "The page speed on a phone and on a desktop (the middle of 3 runs), and the speed that real visitors had.",
    "authority": "The sites that link to the client and to each approved competitor, with the words of each link.",
    "site-phrases": "For each service, at least 3 of its 10 top search phrases found on the site."
  };
  const needsOf = (r) => FAM_NEEDS[r.id] || up1(plainNeeds(r.needs));
  const nice = (x) => String(x || "").replace(/[-_]+/g, " ").replace(/^./, (m) => m.toUpperCase()).replace(/\bb2b\b/i, "B2B");
  const NOTE = { "profile unknown": "Nobody has said yet if it has a Google Business Profile.", "reach unknown": "Nobody has said yet where it sells (local, regional or national)." };
  const pill = (w) => h("span", { class: "pill" }, h("i", { class: "dot " + w[1] }), w[0]);
  const DOC_GROUP = { approved: "Signed facts", research: "Research results", captures: "Raw captures", psi: "Page speed tests", crux: "Real-visitor speed", local: "Maps", authority: "Links and authority", "": "Run files" };

  // ---------- what the words mean (one meaning each) ----------
  const DEFS = [
    ["The client", [
      ["Client record", "The notes we keep by hand for a client: its phases, its site and who we wait for."],
      ["Phase", "One part of the work with a client, from the first audit to the monthly service. There are 8."],
      ["Waits on", "The person or thing that must act before the open phase can go on."],
      ["Next step", "The first thing this tool can do for the client now. It follows the audit: facts, run, data, report, then the site."],
    ]],
    ["The site", [
      ["No site of ours", "We hold no record of a site that we make for this client."],
      ["Planned", "A site is planned. No page is built."],
      ["Draft on this laptop", "Pages are built on this laptop. They are on no internet address."],
      ["Preview", "Our build is on a private test address. Search engines are told to stay out. The client's own domain still shows its old site."],
      ["Live", "The client's own domain shows our build."],
      ["Live, not by our launch", "A copy of our build answers on the client's domain, but we did not launch it."],
    ]],
    ["The audit", [
      ["Data collected", "How much of the data that the audit needs is on file. 100% means that each of the 14 data families has its minimum amount."],
      ["Data family", "One kind of data about the client, for example its Google Maps results or its reviews. There are 14."],
      ["Ready", "The minimum amount for this family is on file."],
      ["Short", "Some data is on file, but less than the minimum."],
      ["Nothing yet", "No data of this family is on file."],
      ["Not needed", "This family does not apply to this business."],
      ["Audit step", "The audit run has 53 steps. A step is done when its result is on file."],
      ["Blocked", "The step did not start. It waits for a key, a person or an earlier step."],
      ["Failed", "The step started and stopped with an error."],
      ["Partly done", "The step ended, but a part of its result is missing."],
      ["Skipped", "The step does not apply to this client, so the run left it out."],
      ["Not gathered, by ruling", "A person tried and found that the data of this step cannot be had. The audit goes on without it, and the report says that it was not gathered."],
      ["Report", "The written audit for the client. It is written when the last check of the run is done."],
      ["Engine part", "One kind of work the audit can do, for example the Maps check. A part that is off does not run for this client."],
    ]],
    ["The results", [
      ["Starting point", "The numbers of the client's present site, read before our site is live. Later reads are compared with them."],
      ["Speed on a phone", "Google's speed test of the home page on a phone, from 0 to 100. 90 or more is good. Less than 50 is poor."],
      ["Time to main content", "The seconds until the largest part of the home page shows on a phone. 2.5 seconds or less is good."],
      ["Google Maps, first 3", "At how many test points the business is in the first 3 Maps results. A test point is one search from one place near the client's cities."],
      ["AI answers", "In how many test questions an AI assistant names the business. The assistants are ChatGPT, Perplexity, Copilot and Gemini."],
      ["Google reviews", "The star rating and the number of reviews on the client's Google Business Profile."],
      ["Search results", "Where the client's pages show in Google's results, and how many people click. This needs the client's Search Console."],
      ["Leads", "People who sent a form or called from the site."],
      ["Trend", "The change between the first read and the newest read. It needs 2 reads on different days."],
    ]],
    ["This tool", [
      ["Job", "One engine command that this tool started on this laptop. A job runs until it ends, also when you close its sheet."],
      ["Heavy job", "A job that uses much of the machine. Only one runs at a time."],
      ["Stopped step", "An audit step that ended as blocked, failed, partly done, or that waits for an answer."],
      ["Request", "One thing we asked the client for. It is open until the client answers."],
      ["Signed build", "A copy of the site that our deploy tool signed and sent to a project. It proves a deploy. It does not prove that the domain serves it."],
      ["Go-live date", "The day the client's domain first served our build. A person records it in this tool."],
      ["The difference we made", "The newest read after the go-live date, less the last read before it. It shows only when both reads are on file."],
    ]],
  ];
  const DEF = {}; for (const g of DEFS) for (const x of g[1]) DEF[x[0]] = x[1];
  const def = (k) => h("p", { class: "def", text: DEF[k] || k });
  const words = (keys) => h("dl", { class: "words" }, keys.map((k) => [h("dt", { text: k }), h("dd", { text: DEF[k] })]));
  const glossarySheet = () => openSheet(h("h2", { text: "What the words mean" }), h("p", { class: "muted", text: "Each word on this screen has one meaning." }),
    h("div", { class: "glossary" }, DEFS.map((g) => [h("h3", { text: g[0] }), h("dl", { class: "words" }, g[1].map((x) => [h("dt", { text: x[0] }), h("dd", { text: x[1] })]))])));
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const day = (s) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? Number(m[3]) + " " + MONTHS[Number(m[2]) - 1] + (m[1] === String(new Date().getFullYear()) ? "" : " " + m[1]) : ""; };
  const status = (word, tone) => h("span", { class: "status" }, h("i", { class: "dot " + (tone || "") }), word);
  const up1 = (s) => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  const bare = (u) => String(u || "").replace(/^https?:\/\//, "").replace(/\/$/, "");
  const out = (u, text) => h("a", { href: u, target: "_blank", rel: "noopener", text: text || bare(u) });

  // ---------- data ----------
  const load = async (host) => {
    if (!ST.cache[host]) { const u = "/api/client/" + enc(host); const r = await Promise.all(["", "/setup", "/site", "/perf", "/deploys", "/difference", "/alerts", "/requests", "/waiting", "/position", "/progress", "/intake"].map((x) => api(u + x))); ST.cache[host] = { c: r[0], s: r[1], site: r[2], perf: r[3], dep: r[4], diff: r[5], alerts: r[6] || [], req: r[7] || { rows: [] }, wait: r[8] || [], pos: r[9] || {}, prog: r[10] || null, intake: r[11] || { rows: [], open: 0 }, run: null, fam: {}, check: null, files: null, hist: null }; }
    return ST.cache[host];
  };
  // one rule for the next step, used by the client's header and by the list of all clients
  const nextFrom = (x) => {
    if (x.n != null && x.open) return { stage: "setup", id: "answerIntake", label: "Answer the business questions" };
    if (!x.facts) return { stage: "setup", id: "editFacts", label: "Give the business facts" };
    if (x.n == null) return { stage: "audit", id: "runAudit", label: "Run the first audit" };
    if (x.gatherable) return { stage: "data", id: "gatherMissing", label: "Gather the missing data" };
    if (!x.report) return x.n < x.N ? { stage: "audit", id: "resumeRun", label: "Resume the audit" } : { stage: "audit", id: "report", label: "Write the report" };
    if (x.site === "preview") return { stage: "site", id: "publish", label: "Go live" };
    if (x.site === "live" && !x.goLive) return { stage: "site", id: "deploy", label: "Record the go-live date" };
    if (x.site === "live" || x.site === "outside") return { stage: "results", id: "measure", label: "Measure now" };
    return { stage: "site", id: "pagePlan", label: "Write the page plan" };
  };
  const isReady = (r) => /^(ok|n\/a)$/i.test(r.state);
  const nextOf = (d) => nextFrom({ open: (d.intake && d.intake.open) || 0, facts: d.s.facts, n: d.c.steps.n, N: d.c.steps.N, gatherable: d.c.rows.filter((r) => !isReady(r) && ST.can.indexOf(r.id) >= 0).length, report: d.s.report, site: d.site.state, goLive: d.dep.goLive });
  const extraOf = (host) => (ST.extra && ST.extra[host]) || { diff: {}, gatherable: 0, alerts: 0, open: 0 };
  const nextRow = (o) => nextFrom({ facts: o.facts, n: o.steps.n, N: o.steps.N, gatherable: extraOf(o.host).gatherable, report: o.report, site: o.site.state, goLive: extraOf(o.host).diff.goLive });
  const siteWord = (s) => s.word + (s.paused ? ", paused" : "");
  const diffShort = (f, live) => f.goLive ? (f.compared ? f.better + " better, " + f.worse + " worse" + (f.same ? ", " + f.same + " the same" : "") : f.hasBefore ? "No read after go-live yet" : "No numbers from before go-live") : live ? "No go-live date recorded" : f.hasBefore ? "Starting point on file" : "No numbers yet";
  const stageState = (d) => ({
    home: !d.site.record ? ["No client record", ""] : d.site.phaseNow ? ["Open: " + d.site.phaseNow, "short"] : ["Every phase is done", "ok"],
    setup: !d.s.facts ? ["No business facts yet", ""] : (d.s.notes.length ? [d.s.notes.length + " facts missing, " + partsOn(d) + " parts on", "short"] : [partsOn(d) + " of " + d.s.parts.length + " engine parts on", "ok"]),
    data: [d.c.score.atFloor + " of " + d.c.score.of + " data families ready", d.c.score.atFloor >= d.c.score.of ? "ok" : d.c.score.pct > 0 ? "short" : ""],
    audit: d.prog && d.prog.live ? ["Running: " + (d.prog.counts.done + d.prog.counts.partial) + " of " + d.prog.total + " steps done", "run"] : d.c.steps.n == null ? ["No run yet", ""] : [d.c.steps.n + " of " + d.c.steps.N + " steps, " + (d.s.report ? "report done" : "no report"), d.s.report ? "ok" : "short"],
    site: [siteWord(d.site), d.site.tone],
    results: [diffShort(d.diff, d.site.state === "live" || d.site.state === "outside"), d.diff.goLive && d.diff.compared ? (d.diff.worse ? "short" : "ok") : (d.site.state === "live" || d.site.state === "outside") ? "short" : ""],
  });

  // ---------- rail ----------
  const rail = document.getElementById("rail"), main = document.getElementById("main");
  const runBox = h("div", { class: "running", "aria-live": "polite" });
  const drawRunning = () => runBox.replaceChildren(...ST.live.map((p) => h("button", { class: "runjob live", title: "Watch the run", onclick: () => go(p.host, "audit") }, h("i", { class: "spin" }), h("span", { class: "w" }, h("b", { text: "Audit: " + p.name }), h("span", { class: "small", text: p.now.length ? p.now[0].name : "Between two steps" }), progBar(p, true), h("span", { class: "small", text: (p.counts.done + p.counts.partial) + " of " + p.total + " steps done" })))), ...ST.jobs.filter((j) => j.state === "running" && !(j.heavy && ST.live.some((p) => p.host === j.host))).map((j) => h("button", { class: "runjob", onclick: () => jobSheet(j.id) }, h("i", { class: "spin" }), h("span", {}, h("b", { text: j.label }), h("span", { class: "small", text: (j.name ? j.name + ", " : "") + "started " + ago(j.startedAt) + " ago" })))));
  const SITE_GROUPS = [["live", "Live", (s) => s === "live" || s === "outside"], ["preview", "On a preview", (s) => s === "preview"], ["work", "Draft or planned", (s) => s === "draft" || s === "planned"], ["none", "No site of ours", () => true]];
  const navItem = (page, label, n) => h("button", { class: "nav", "aria-current": !ST.host && ST.page === page ? "page" : null, onclick: () => goPage(page) }, h("span", { text: label }), n != null ? h("span", { class: "count", text: String(n) }) : null);
  const drawRail = () => {
    const q = ST.find.trim().toLowerCase();
    let rest = ST.rail.filter((r) => !q || (r.name + " " + r.host).toLowerCase().includes(q));
    const any = rest.length, groups = [];
    for (const g of SITE_GROUPS) { const mine = rest.filter((r) => g[2](r.site.state)); rest = rest.filter((r) => !g[2](r.site.state)); if (mine.length) groups.push([g[0], g[1], mine]); }
    const one = (r) => h("button", { class: "client", "aria-current": r.host === ST.host ? "true" : null, onclick: () => go(r.host, ST.host ? ST.stage : "home") },
      h("b", { text: r.name }), h("span", { class: "small muted", text: r.noData ? "No audit data" : r.pct + "% of the data" }));
    const list = h("div", { class: "clients" },
      groups.map((g) => h("details", { class: "cgroup", open: q || ST.railOpen[g[0]] !== false ? true : null, ontoggle: (e) => { ST.railOpen[g[0]] = e.target.open; } }, h("summary", {}, g[1], h("span", { text: g[2].length })), g[2].map(one))),
      any ? null : h("p", { class: "small muted", style: "padding:8px 16px", text: "No client has that name." }));
    const find = h("input", { type: "search", placeholder: "Find a client", value: ST.find, "aria-label": "Find a client", oninput: (e) => { ST.find = e.target.value; const pos = e.target.selectionStart; drawRail(); const n = rail.querySelector(".find input"); n.focus(); n.setSelectionRange(pos, pos); } });
    rail.replaceChildren(h("div", { class: "brand" }, "Omnikom ", h("span", { text: "staff" })),
      h("nav", { class: "navgroup", "aria-label": "Work" }, navItem("today", "Today"), navItem("clients", "All clients", ST.rail.length), navItem("waiting", "Waiting list"), navItem("activity", "Activity")),
      runBox, h("p", { class: "navlabel", text: "Clients, by site status" }), h("div", { class: "find" }, find), list,
      h("nav", { class: "navgroup tool", "aria-label": "Tool" }, navItem("add", "Add a client"), navItem("engine", "Engine checks"),
        h("div", { class: "links" }, h("button", { class: "linkbtn", onclick: glossarySheet }, "What the words mean"), h("button", { class: "linkbtn", onclick: worksSheet }, "What works, what does not"))));
    drawRunning();
  };
  const worksSheet = () => {
    const groups = {};
    for (const a of Object.values(ACTIONS)) (groups[a.how] = groups[a.how] || []).push(a);
    openSheet(h("h2", { text: "What works, what does not" }), h("p", { class: "muted", text: "Every button of this tool, by how it runs." }),
      Object.keys(HOW).filter((k) => groups[k]).map((k) => h("div", { class: "block" }, h("h3", { class: HOW[k][1], text: HOW[k][0] + " (" + groups[k].length + ")" }),
        h("ul", { class: "list" }, groups[k].map((a) => h("li", {}, h("span", { class: "w", text: a.label }), h("span", { class: "small muted", text: a.stage })))))));
  };

  // ---------- forms ----------
  const needQ = async () => ST.q || (ST.q = await api("/api/questions"));
  const lab = (t, el, hint) => h("label", {}, t, el, hint ? (hint.nodeType ? hint : h("span", { class: "hint", text: hint })) : null);
  const sel = (opts, cur) => h("select", {}, opts.map((o) => h("option", { value: o[0], selected: String(o[0]) === String(cur == null ? "" : cur) ? true : null, text: o[1] })));
  const factsForm = (host, pos, q, isNew) => {
    pos = pos || {};
    const box = h("div", {}), F = {};
    F.host = h("input", { type: "text", placeholder: "example.com", required: isNew ? true : null });
    F.by = nameField();
    F.industry = sel([["", "Pick the industry"]].concat(q.industries.map((i) => [i.id, nice(i.id)])), pos.industry);
    F.type = h("select", {});
    const indHint = h("span", { class: "hint" });
    const fillType = () => { const i = q.industries.filter((x) => x.id === F.industry.value)[0]; indHint.textContent = i ? i.title + "." : "The list holds each industry that has a rules file. A business outside the list cannot be saved yet."; F.type.replaceChildren(...(i && i.types ? i.types.map((x) => h("option", { value: x, selected: x === pos.type ? true : null, text: x })) : [h("option", { value: "not decided yet", text: "Not decided yet" })])); };
    F.industry.addEventListener("change", fillType); fillType();
    F.hasSite = sel([["yes", "It has a website"], ["none", "It has no website"]], pos.site === "none" ? "none" : "yes");
    F.site = h("input", { type: "text", value: pos.site && pos.site !== "none" ? pos.site : (host ? "https://" + host + "/" : ""), placeholder: "https://example.com/" });
    F.reach = sel([["", "Pick one"]].concat(q.reach.map((x) => [x.value, up1(x.label)])), pos.reach);
    F.states = h("input", { type: "text", value: (pos.states || []).join(", "), placeholder: "CA, NV" });
    F.cities = h("input", { type: "text", value: (pos.cities || []).join(", "), placeholder: "Sacramento, Reno" });
    F.serves = q.serves.map((x) => [h("input", { type: "checkbox", value: x.value, checked: (pos.serves || []).indexOf(x.value) >= 0 ? true : null }), up1(x.label)]);
    F.shows = sel([["", "Not known"], ["yes", "Yes"], ["no", "No"]], pos.showsAddress === true ? "yes" : pos.showsAddress === false ? "no" : "");
    const places = h("div", { class: "places" });
    const addPlace = (p) => {
      p = p || {};
      const kind = sel([["served", "A city it serves"], ["branch", "A branch with an address"]], p.kind || "served"), city = h("input", { type: "text", value: p.city || "", placeholder: "City", "aria-label": "City" }), state = h("input", { type: "text", value: p.state || "", placeholder: "State, 2 letters", maxlength: "2", "aria-label": "State" });
      const address = h("input", { type: "text", value: p.address || "", placeholder: "Street address (a branch only)", "aria-label": "Address" }), profile = h("input", { type: "text", value: p.profile || "unknown", placeholder: "Google profile: a link, none or unknown", "aria-label": "Google profile" });
      const row = h("div", { class: "place" }, kind, h("div", { class: "row2" }, city, state), address, profile, h("button", { type: "button", class: "linkbtn", onclick: () => row.remove() }, "Remove this place"));
      row.read = () => ({ kind: kind.value, city: city.value, state: state.value, address: address.value, profile: profile.value || "unknown" });
      places.append(row);
    };
    (pos.places || []).forEach(addPlace);
    F.source = sel([["told", "The client told us"], ["found-on-them", "We read it on the client's own pages"]], "told");
    F.evidence = h("input", { type: "text", placeholder: "The link where we read it" });
    const send = h("button", { class: "btn primary", type: "submit" }, isNew ? "Add the client" : "Save the facts");
    return h("form", { class: "form", onsubmit: async (e) => {
      e.preventDefault(); keepName(F.by.value); send.disabled = true; say(box, "");
      const x = { host: isNew ? F.host.value : host, industry: F.industry.value, type: F.type.value, site: F.hasSite.value === "none" ? "none" : F.site.value.trim(), reach: F.reach.value, states: F.states.value, cities: F.cities.value, serves: F.serves.filter((c) => c[0].checked).map((c) => c[0].value), showsAddress: F.shows.value === "yes" ? true : F.shows.value === "no" ? false : null, places: Array.prototype.map.call(places.children, (r) => r.read()), source: F.source.value, evidence: F.evidence.value };
      try { const r = await post(isNew ? "addClient" : "facts", isNew ? null : host, x); if (r.job.heavy && r.job.host) { closeSheet(); ST.cache = {}; pollJobs(); go(r.job.host, "audit"); } else { pollJobs(); jobSheet(r.job.id); } } catch (er) { say(box, er.message); }
      send.disabled = false;
    } },
      isNew ? lab("Website", F.host, "The domain only. It names the client in this tool.") : null,
      lab("Industry", F.industry, indHint), lab("Type of business", F.type),
      h("div", { class: "row2" }, lab("Website", F.hasSite), lab("Its address", F.site)),
      lab("How far it sells", F.reach), h("div", { class: "row2" }, lab("States", F.states, "Two letters each. For one state or more."), lab("Cities that stand for its area", F.cities)),
      h("fieldset", {}, h("legend", { text: "How it serves customers" }), h("div", { class: "checks" }, F.serves.map((c) => h("label", {}, c[0], c[1])))),
      lab("Does it show its address to the public?", F.shows),
      h("fieldset", {}, h("legend", { text: "Its places" }), h("p", { class: "hint", text: "For a local business: each branch, and each city it serves." }), places, h("button", { type: "button", class: "btn slim", onclick: () => addPlace() }, "Add a place")),
      h("div", { class: "row2" }, lab("Where the facts come from", F.source), lab("Proof, when we read it ourselves", F.evidence)),
      lab("Your name", F.by), box, h("div", { class: "acts" }, send, h("span", { class: "hint", text: "The engine checks each answer. A wrong answer is refused and nothing is saved." })));
  };
  const FORMS = {
    addClient: () => goPage("add"),
    editFacts: async (d) => {
      openSheet(h("h2", { text: "The business facts of " + nm(d) }), h("p", { class: "muted", text: "Reading..." }));
      let q, pos; try { q = await needQ(); pos = await api("/api/client/" + enc(d.c.host) + "/position"); } catch (e) { return openSheet(h("h2", { text: "The business facts" }), h("p", { class: "note bad", text: e.message })); }
      openSheet(h("h2", { text: "The business facts of " + nm(d) }), h("p", { class: "muted", text: "These facts decide which engine parts run for the client. Saving them again replaces the earlier facts." }), factsForm(d.c.host, pos, q, false));
    },
    answerIntake: (d) => {
      const I = d.intake || { rows: [] }, box = h("div", {}), by = nameField(), F = {};
      const val = (r) => (r.answer ? r.answer.value : r.found);
      const lines = (s) => String(s || "").split(/\n/).map((x) => x.trim()).filter(Boolean);
      const area = (v) => { const t = h("textarea", { rows: "4" }); t.value = Array.isArray(v) ? v.join("\n") : ""; return t; };
      const flat = (a) => a.reduce((x, y) => x.concat(y), []).filter(Boolean);
      const make = (r) => {
        const v = val(r);
        const hint = (extra) => { const k = [r.hint ? h("span", { class: "hint", text: r.hint }) : null, extra || null, r.why ? h("span", { class: "hint warn", text: "The engine refused the last answer: " + r.why }) : null].filter(Boolean); return k.length ? h("span", { class: "hints" }, k) : null; };
        if (r.type === "kind") {
          const opts = [["", "Pick one"]].concat(r.options.map((o) => [o.value, nice(o.value) + (o.note ? " (" + o.note + ")" : "")]));
          const listed = v && r.options.some((o) => o.value === v);
          const s = sel(opts, listed ? v : ""), other = h("input", { type: "text", maxlength: "60", placeholder: "such as b2b-staffing-service", value: v && !listed ? String(v) : "" });
          F[r.field] = () => other.value.trim() || s.value || undefined;
          return [lab(r.label, s, hint()), lab("Another kind, when the list has no fit", other, "Small letters and hyphens. The engine has rules only for the kinds in the list.")];
        }
        if (r.type === "text") {
          const i = h("input", { type: "text", maxlength: String(r.max || 300), value: v == null ? "" : String(v) });
          const picks = (r.site ? [["Use the site's own line", r.site]] : []).concat(r.options.map((o) => [o.value, o.value]));
          F[r.field] = () => i.value.trim() || undefined;
          return [lab(r.label, i, hint(r.site ? h("span", { class: "hint", text: "The site says: " + r.site }) : null)), picks.length ? h("div", { class: "picks" }, picks.map((p) => h("button", { type: "button", class: "btn slim", onclick: () => { i.value = p[1]; } }, p[0]))) : null];
        }
        if (r.type === "country") { const i = h("input", { type: "text", maxlength: "2", value: v == null ? "" : String(v), style: "max-width:120px;text-transform:uppercase" }); F[r.field] = () => i.value.trim().toUpperCase() || undefined; return lab(r.label, i, hint()); }
        if (r.type === "places") {
          const p = Array.isArray(v) ? v[0] || {} : v || {};
          const name = h("input", { type: "text", maxlength: "120", value: p.name || "" }), areas = area(p.serviceArea || []);
          F[r.field] = () => (name.value.trim() ? { name: name.value.trim(), areas: lines(areas.value) } : undefined);
          return [lab(r.label, name, hint()), lab("Cities or areas it serves", areas, "One on each line.")];
        }
        if (r.type === "goals") {
          const cur = Array.isArray(v) ? v : [];
          const cs = [["leads", "Enquiries by form"], ["calls", "Phone calls"], ["bookings", "Booked appointments"], ["sales", "Sales on the site"]].map((g) => [h("input", { type: "checkbox", value: g[0], checked: cur.indexOf(g[0]) >= 0 ? true : null }), g[1]]);
          F[r.field] = () => { const p = cs.filter((c) => c[0].checked).map((c) => c[0].value); return p.length ? p : undefined; };
          return h("div", { class: "checks" }, cs.map((c) => h("label", {}, c[0], c[1])));
        }
        if (r.type === "list") {
          const t = area(v), none = r.noneOk ? h("input", { type: "checkbox", checked: r.answer && Array.isArray(v) && !v.length ? true : null }) : null;
          F[r.field] = () => { if (none && none.checked) return []; const l = lines(t.value); return l.length ? l : undefined; };
          return [lab(r.label, t, hint(r.site ? h("span", { class: "hint", text: "Words the home page repeats: " + r.site }) : null)), none ? h("div", { class: "checks" }, h("label", {}, none, r.noneLabel)) : null];
        }
        if (r.type === "bool") { const s = sel([["", "Not answered"], ["yes", "Yes"], ["no", "No"]], r.answer ? (v === true ? "yes" : v === false ? "no" : "") : ""); F[r.field] = () => (s.value === "yes" ? true : s.value === "no" ? false : undefined); return lab(r.label, s, hint()); }
        if (r.type === "link") {
          const s = sel([["", "Not answered"], ["none", "It has none, or we do not know"], ["has", "It has one"]], r.answer ? (v ? "has" : "none") : v ? "has" : ""), url = h("input", { type: "text", placeholder: "https://...", value: typeof v === "string" ? v : "" });
          F[r.field] = () => (s.value === "none" ? "none" : s.value === "has" ? url.value.trim() || undefined : undefined);
          return [lab(r.label, s, hint()), lab("Its link", url)];
        }
        return null;
      };
      const groups = [];
      I.rows.forEach((r) => { let g = groups.filter((x) => x[0] === r.group)[0]; if (!g) { g = [r.group, []]; groups.push(g); } g[1].push(make(r)); });
      const basis = sel([["", "Pick one"], ["told", "The client told us"], ["site", "We read it on the client's own site"], ["records", "From our records of the client"]], ""), note = h("input", { type: "text", maxlength: "200", placeholder: "Such as: home page and pricing page, read 6 Dec" });
      const send = h("button", { class: "btn primary", type: "submit" }, "Save the answers");
      openSheet(h("h2", { text: "Business questions: " + nm(d) }),
        h("p", { text: "The audit asks these questions about the business. Give the answers you know. An empty field keeps what is on file. When you save, the engine checks the answers; a wrong answer comes back with the reason." }),
        h("form", { class: "form", onsubmit: async (e) => {
          e.preventDefault(); keepName(by.value); send.disabled = true; say(box, "");
          const answers = {}; I.rows.forEach((r) => { const v = F[r.field] ? F[r.field]() : undefined; if (v !== undefined) answers[r.field] = v; });
          try { const r = await post("intakeAnswers", d.c.host, { answers: answers, basis: basis.value, note: note.value }); delete ST.cache[d.c.host]; if (r.job) { pollJobs(); jobSheet(r.job.id); } else { closeSheet(); refresh(d.c.host); } } catch (er) { say(box, er.message); }
          send.disabled = false;
        } },
          groups.map((g) => h("fieldset", {}, h("legend", { text: g[0] }), flat(g[1]))),
          h("fieldset", {}, h("legend", { text: "Where the answers come from" }), h("div", { class: "row2" }, lab("Source", basis), lab("Proof, in a few words", note)), lab("Your name", by)),
          box, h("div", { class: "acts" }, send, h("button", { class: "btn", type: "button", onclick: closeSheet }, "Not now"))));
    },
    switchPart: (d, x) => {
      const box = h("div", {}), mode = sel([["on", "On"], ["off", "Off"], ["auto", "Follow the rule"]], x.by === "manager" ? (x.on ? "on" : "off") : "auto"), reason = h("input", { type: "text", maxlength: "200", placeholder: "3 to 200 characters" }), by = nameField();
      openSheet(h("h2", { text: "Engine part: " + x.label }), h("p", { text: "Now: " + (x.on ? "on" : "off") + ", set by " + (x.by === "manager" ? "a manager" : "the rule") + ". A switch holds from the next run of " + nm(d) + "." }),
        h("form", { class: "form", onsubmit: async (e) => { e.preventDefault(); keepName(by.value); try { await post("switchPart", d.c.host, { part: x.id, mode: mode.value, reason: reason.value }); closeSheet(); refresh(d.c.host); } catch (er) { say(box, er.message); } } },
          lab("Set this part to", mode), lab("The reason", reason, "Not needed for \"Follow the rule\"."), lab("Your name", by), box, h("div", { class: "acts" }, h("button", { class: "btn primary", type: "submit" }, "Save the switch"), h("button", { class: "btn", type: "button", onclick: closeSheet }, "Not now"))));
    },
    ruleStep: (d, x) => {
      const box = h("div", {}), why = h("textarea", { rows: "4", minlength: "20", maxlength: "300", required: true, placeholder: "What was tried, and why this data cannot be had" }), by = nameField();
      openSheet(h("h2", { text: "Rule as not gathered: " + x.name }), h("p", { text: "Use this when the data of this step cannot be had for " + nm(d) + ", and you have tried. The step keeps its state. The audit then goes on without this data, and the report says that it was not gathered. The ruling stops counting when the step ends in another way." }),
        h("form", { class: "form", onsubmit: async (e) => { e.preventDefault(); keepName(by.value); try { const r = await post("rule", d.c.host, { step: x.step, why: why.value }); pollJobs(); jobSheet(r.job.id); } catch (er) { say(box, er.message); } } },
          lab("Why it cannot be had", why), lab("Your name", by), box, h("div", { class: "acts" }, h("button", { class: "btn primary", type: "submit" }, "Record the ruling"), h("button", { class: "btn", type: "button", onclick: closeSheet }, "Not now"))));
    },
    deploy: (d) => {
      const box = h("div", {}), stage = sel([["preview", "A preview"], ["live", "Live on the client's domain"]], d.site.state === "preview" ? "live" : "preview"), date = h("input", { type: "date", value: new Date().toISOString().slice(0, 10), required: true }), url = h("input", { type: "text", placeholder: "https://..." }), note = h("input", { type: "text", maxlength: "300", placeholder: "What changed, in a few words" }), by = nameField();
      openSheet(h("h2", { text: "Record a deploy of " + nm(d) }), h("p", { text: "This writes one dated line in this tool. It deploys nothing. Record \"Live\" on the day the client's domain first serves our build: that date starts the after-go-live numbers." }),
        h("form", { class: "form", onsubmit: async (e) => { e.preventDefault(); keepName(by.value); try { await post("deploy", d.c.host, { stage: stage.value, date: date.value, url: url.value, note: note.value }); closeSheet(); refresh(d.c.host); } catch (er) { say(box, er.message); } } },
          lab("Where it went", stage), lab("The date", date), lab("The address", url), lab("Note", note), lab("Your name", by), box, h("div", { class: "acts" }, h("button", { class: "btn primary", type: "submit" }, "Record it"), h("button", { class: "btn", type: "button", onclick: closeSheet }, "Not now"))));
    },
  };

  // ---------- stages ----------
  const panel = (title, sub, actions, body) => h("section", { class: "panel" }, h("div", { class: "phead" }, h("div", {}, h("h2", { text: title }), sub ? h("p", { text: sub }) : null), actions ? h("div", { class: "acts" }, actions) : null), body);

  const viewSetup = (d) => {
    const s = d.s;
    const facts = s.facts ? h("dl", { class: "kv" },
      h("dt", { text: "Name" }), h("dd", { text: s.name || d.c.host }),
      h("dt", { text: "Website" }), h("dd", { text: s.domain || d.c.host }),
      h("dt", { text: "Industry" }), h("dd", { text: (s.industry || d.pos.industry) ? nice(s.industry || d.pos.industry) : "Not given" }),
      s.kind && s.kind !== s.industry ? [h("dt", { text: "Type" }), h("dd", { text: nice(s.kind) })] : null,
      h("dt", { text: "What it sells" }), h("dd", { text: s.offer || "Not given" }),
      h("dt", { text: "Who buys" }), h("dd", { text: s.audience || "Not given" }),
      s.notOffer ? [h("dt", { text: "Does not sell" }), h("dd", { text: s.notOffer })] : null,
      h("dt", { text: "Search phrases" }), h("dd", {}, s.phrases && s.phrases.length ? h("details", {}, h("summary", { text: s.phrases.length + " phrases that buyers type into a search engine" }), h("span", { class: "muted", text: s.phrases.join(", ") })) : h("span", { text: "None given" })),
      h("dt", { text: "Places" }), h("dd", { text: s.places.length ? s.places.join(", ") : "None given" }),
      d.pos.reach ? [h("dt", { text: "How far it sells" }), h("dd", { text: up1(String(d.pos.reach).replace(/-/g, " ")) }), h("dt", { text: "States and cities" }), h("dd", { text: [].concat(d.pos.states || [], d.pos.cities || []).join(", ") || "None given" })] : null)
      : h("p", { class: "muted", text: "This laptop holds no business facts for this client. Give them first; the engine parts and every later stage start from them." });
    const I = d.intake || { rows: [], open: 0 };
    const IN_WORD = { ok: ["Answered", "ok"], site: ["Read from the site", "ok"], open: ["Not answered", "short"], unchecked: ["Given, not checked yet", ""], empty: ["Not given, not needed", ""] };
    const shortTxt = (s) => (s.length > 220 ? s.slice(0, 217) + "..." : s);
    const showVal = (r) => { const v = r.answer ? r.answer.value : r.found; if (v == null || v === "") return r.answer ? "None" : ""; if (r.type === "places") { const p = Array.isArray(v) ? v[0] || {} : v; return [p.name].concat(p.serviceArea && p.serviceArea.length ? ["serves " + p.serviceArea.join(", ")] : []).filter(Boolean).join("; "); } if (Array.isArray(v)) return v.length ? v.join(", ") : "None"; if (v === true) return "Yes"; if (v === false) return "No"; return String(v); };
    const inSay = I.open ? (I.open === 1 ? "1 answer is missing." : I.open + " answers are missing.") + " The audit cannot go past its first steps without them." : I.unchecked ? "The answers are saved. The engine has not checked them yet." : I.signed ? "The engine has the answers, and the business record is signed." : I.asked ? "The engine has the answers." : "";
    const answers = I.asked || I.rows.some((r) => r.answer)
      ? h("ul", { class: "list answers" }, I.rows.map((r) => h("li", {}, h("span", { class: "w" }, r.label, h("span", { class: "small muted", style: "display:block", text: shortTxt(showVal(r) || (r.why ? "Refused: " + r.why : "")) })), pill(IN_WORD[r.state] || IN_WORD.empty))))
      : h("p", { class: "muted", text: "The audit asks its questions about the business after its first steps. Run the audit first." });
    const notes = s.notes.map((n) => h("p", { class: "note", text: NOTE[n] || n }));
    const parts = s.parts.length ? h("ul", { class: "list" }, s.parts.map((p) => h("li", {},
      h("span", { class: "w" }, p.label, p.reason ? h("span", { class: "small muted", style: "display:block", text: p.reason }) : null),
      h("span", { style: "display:flex;gap:14px;align-items:center" }, h("span", { class: p.on ? "on" : "off", text: p.on ? "On" : "Off" }), act("switchPart", d, { cls: "slim", x: { id: p.id, by: p.by, label: p.label, on: p.on, title: (p.on ? "Turn off: " : "Turn on: ") + p.label } })))))
      : h("p", { class: "muted", text: s.partsError || "No parts to show." });
    return panel("Set up", "Who the client is, and which parts of the engine run for it. An engine part is one kind of work the audit can do. A part that is off does not run for this client.", [act("findProfile", d), act("answerIntake", d, I.open ? { cls: "primary" } : {}), act("editFacts", d, I.open ? {} : { cls: "primary" })],
      h("div", { class: "cols", style: "grid-template-columns:minmax(0,1fr) minmax(0,1.3fr)" },
        h("div", {}, h("h3", { text: "Business facts" }), facts, notes, h("h3", { style: "margin-top:var(--s6)", text: "Answers for the audit" }), inSay ? h("p", { class: "small muted", text: inSay }) : null, answers),
        h("div", {}, h("div", { style: "display:flex;justify-content:space-between;align-items:center;margin-bottom:6px" }, h("h3", { style: "margin:0", text: "Engine parts" })), parts)));
  };

  const famDetail = (d, r, td) => {
    const show = (f) => {
      const items = (f && f.items) || [];
      if (!items.length) return td.replaceChildren(h("p", { class: "small muted", text: "Nothing collected for this family yet." }));
      const cell = (v) => Array.isArray(v) ? v.join(", ") : v == null ? "" : String(v);
      const keys = Object.keys(items[0]).filter((k) => { const v = items[0][k]; return v == null || typeof v !== "object" || Array.isArray(v); }).filter((k) => items.some((it) => cell(it[k]) !== "")).slice(0, 6);
      td.replaceChildren(h("table", {}, h("thead", {}, h("tr", {}, keys.map((k) => h("th", { text: k.charAt(0).toUpperCase() + k.slice(1) })))),
        h("tbody", {}, items.slice(0, 25).map((it) => h("tr", {}, keys.map((k) => h("td", { text: cell(it[k]) })))))),
        items.length > 25 ? h("p", { class: "small muted", style: "margin-top:8px", text: "The first 25 of " + items.length + "." }) : null);
    };
    if (d.fam[r.id]) return show(d.fam[r.id]);
    td.replaceChildren(h("p", { class: "small muted", text: "Reading..." }));
    api("/api/client/" + enc(d.c.host) + "/family/" + enc(r.id)).then((f) => { d.fam[r.id] = f; show(f); }).catch((e) => td.replaceChildren(h("p", { class: "small muted", text: "Could not read this family: " + e.message })));
  };
  const FAM_GROUPS = [["Search demand", ["demand", "trends", "site-phrases"]], ["Where it ranks", ["serp", "bing", "index"]], ["Local", ["maps", "reviews"]], ["Rivals and authority", ["competitors", "authority", "ads"]], ["AI and social", ["ai", "social"]], ["Speed", ["speed"]], ["Other", null]];
  const viewData = (d) => {
    const c = d.c, key = c.host + "/", seen = {};
    const line = (r) => {
      const open = ST.open[key + r.id], w = stateOf(r.state), can = ST.can.indexOf(r.id) >= 0;
      const tr = h("tr", { class: "row", title: "Show what was collected", onclick: () => { ST.open[key + r.id] = !open; draw(); } },
        h("td", {}, h("b", { text: up1(r.family) })),
        h("td", {}, pill(w)),
        h("td", { class: "num" }, String(r.have), r.example ? h("span", { class: "ex", style: "font-weight:400", text: "For example: " + r.example }) : null),
        h("td", { text: needsOf(r) }),
        can ? h("td", {}, act("gatherOne", d, { cls: "slim", label: isReady(r) ? "Gather again" : "Gather", x: { family: r.id, label: r.family, title: "Gather: " + r.family } })) : h("td", { class: "why", text: isReady(r) ? "" : plainReason(r.gather && r.gather.reason) || "This laptop cannot gather this family yet." }));
      if (!open) return [tr];
      const td = h("td", { colspan: "5" }); famDetail(d, r, td);
      return [tr, h("tr", { class: "detail" }, td)];
    };
    const groups = FAM_GROUPS.map((g) => {
      const rows = c.rows.filter((r) => g[1] ? g[1].indexOf(r.id) >= 0 : !seen[r.id]); rows.forEach((r) => { seen[r.id] = 1; });
      if (!rows.length) return null;
      const ok = rows.filter(isReady).length, gk = key + "g:" + g[0], open = ST.open[gk] == null ? ok < rows.length : ST.open[gk];
      return h("details", { class: "fold", open: open ? true : null, ontoggle: (e) => { ST.open[gk] = e.target.open; } },
        h("summary", {}, g[0], h("span", { class: ok === rows.length ? "on" : "", text: ok + " of " + rows.length + " ready" })),
        h("table", { class: "fams" }, h("thead", {}, h("tr", {}, ["Family", "State", "We have", "It needs", "Gather"].map((x) => h("th", { text: x })))), h("tbody", {}, rows.flatMap(line))));
    });
    const n = (re) => c.rows.filter((r) => re.test(r.state)).length;
    const sum = c.score.atFloor + " of " + c.score.of + " families are ready. " + n(/^gap$/i) + " are short, " + n(/^not collected$/i) + " have nothing yet" + (n(/^not built$/i) ? ", " + n(/^not built$/i) + " cannot be checked yet" : "") + "." + (c.readOn ? " Last read " + c.readOn + "." : "") + " A group that is ready stays closed.";
    return panel("Data", sum, [act("gatherMissing", d)],
      [groups, h("div", { class: "pbody" }, words(["Data family", "Data collected", "Ready", "Short", "Nothing yet", "Not needed"]))]);
  };

  const alertItem = (a) => h("li", {}, h("span", { class: "w" }, h("b", { text: up1(a.step || "Job") }), h("span", { style: "display:block", text: up1(a.what || "") }), a.unblocks ? h("span", { class: "small muted", style: "display:block", text: "To go on: " + a.unblocks }) : null), pill(STEP_WORD[a.state] || [up1(String(a.state || "")), a.level || ""]));
  // ---------- the live run: what runs now, the parts of the audit, each step in plain words ----------
  STEP_WORD.RUNNING = ["Running now", "run"]; STEP_WORD.NOEND = ["No end on record", "bad"]; STEP_WORD.NONE = ["Not started", ""];
  const PART_STATE = { running: ["Running now", "run"], done: ["Done", "ok"], skipped: ["Skipped", ""], stopped: ["Stopped", "short"], failed: ["Failed", "bad"], waiting: ["Waits for an earlier part", ""], started: ["Started", ""], none: ["Not started", ""] };
  const EMPTY_RUN = { hasRun: false, live: false, total: 0, ended: 0, counts: {}, now: [], next: null, parts: [], stops: [], job: null, sig: "" };
  const since = (iso) => h("span", { "data-since": iso, text: ago(iso) });
  const clock = (iso) => (iso ? day(iso) + ", " + new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "");
  const progBar = (p, slim) => {
    const c = p.counts, seg = (n, cls, word) => (n ? h("i", { class: cls, style: "width:" + (100 * n / p.total) + "%", title: n + " " + word }) : null);
    return h("span", { class: "progbar" + (slim ? " slim" : ""), role: "img", "aria-label": (c.done + c.partial) + " of " + p.total + " steps are done" }, seg(c.done, "ok", "done"), seg(c.partial, "part", "partly done"), seg(c.skipped, "skip", "skipped"), seg(c.failed, "fail", "failed"), seg(c.stopped - c.behind, "stop", "stopped"), seg(c.behind, "behind", "waiting for another step"), seg(c.running, "runs", "running now"));
  };
  const stripKids = (p, withName) => [h("i", { class: "spin" }), h("span", { class: "w" }, h("b", { text: (withName ? p.name + ": " : "The audit is running: ") + (p.now.length ? p.now.map((s) => s.name).join(", and ") : "between two steps") }), h("span", { class: "small muted", text: (p.now.length ? "Part: " + p.now[0].partName + ". " : "") + (p.counts.done + p.counts.partial) + " of " + p.total + " steps are done." })), progBar(p, true), h("span", { class: "btn slim", text: "Watch the run" })];
  const liveStrip = (p, withName) => h("button", { class: "livestrip", "data-live-host": p.host, "data-with-name": withName ? "1" : null, onclick: () => go(p.host, "audit") }, stripKids(p, withName));
  const paintStrips = () => main.querySelectorAll("[data-live-host]").forEach((el) => { const p = ST.live.filter((x) => x.host === el.getAttribute("data-live-host"))[0]; if (p) el.replaceChildren(...stripKids(p, el.hasAttribute("data-with-name"))); });
  let curD = null;
  const stepRow = (s) => {
    const ruled = s.ruled && s.ruled.counts, w = ruled ? ["Not gathered, by ruling", ""] : s.behind ? ["Waits for another step", ""] : (STEP_WORD[s.state] || [s.state, ""]), ended = s.state === "RUN" || s.state === "PARTIAL" || s.state === "FAILED";
    return h("li", { class: "step " + s.state.toLowerCase() }, h("span", { class: "w" }, h("b", { text: s.name }), s.does && (s.state === "RUNNING" || s.state === "NONE" || !s.what) ? h("span", { class: "small", text: s.does }) : null, s.what ? h("span", { class: "said", text: up1(s.what) }) : null, s.unblocks && !s.behind && !ruled ? h("span", { class: "small", text: "To go on: " + s.unblocks }) : null, s.ruled ? h("span", { class: "small", text: (ruled ? "Ruled as not gathered" : "An older ruling, which does not count now") + (s.ruled.by ? " by " + s.ruled.by : "") + (s.ruled.at ? " on " + String(s.ruled.at).slice(0, 10) : "") + ": " + s.ruled.why }) : null),
      h("span", { class: "sstate" }, pill(w), s.canRule && !ruled && curD ? act("ruleStep", curD, { cls: "slim", x: { step: s.id, name: s.name } }) : null, s.state === "RUNNING" ? h("span", { class: "small" }, "for ", since(s.startedAt)) : ended && s.startedAt && s.endedAt ? h("span", { class: "small", text: "took " + ago(s.startedAt, s.endedAt) }) : null));
  };
  const partRow = (pt, host) => {
    const key = host + "/" + pt.id, open = ST.partOpen[key] != null ? ST.partOpen[key] : (pt.state === "running" || pt.state === "stopped" || pt.state === "failed");
    return h("details", { class: "part " + pt.state, open: open ? true : null, ontoggle: (e) => { ST.partOpen[key] = e.target.open; } },
      h("summary", {}, h("span", { class: "pname" }, h("b", { text: pt.name }), h("span", { class: "small", text: pt.finds })), h("span", { class: "pstate" }, pill(PART_STATE[pt.state] || [pt.state, ""]), h("span", { class: "small", text: pt.steps.filter((s) => s.state === "RUN" || s.state === "PARTIAL").length + " of " + pt.total + " steps done" }))),
      h("ol", { class: "steps" }, pt.steps.map(stepRow)));
  };
  const partsBlock = (p) => (!p.parts.length ? null : h("div", { class: "partsblock" }, h("div", { class: "partshead" }, h("h3", { text: "The " + p.parts.length + " parts of the audit" }), h("p", { class: "small muted", text: "Each part answers one question about the business. Open a part to see its steps and what each step found." })), p.parts.map((pt) => partRow(pt, p.host))));
  const nowBand = (p) => {
    if (!p.hasRun && !p.live) return h("div", { class: "pbody" }, h("p", { class: "muted", text: "No audit has run for this client. When one runs, this page shows the step that runs, what it does, and what each part found." }));
    const c = p.counts, bad = (s) => s.state === "FAILED" || s.state === "NOEND";
    let left;
    if (p.live) left = [h("span", { class: "lbl", text: p.now.length > 1 ? "Running now: " + p.now.length + " steps at the same time" : "Running now" }),
      p.now.length ? p.now.map((s) => h("div", { class: "nowstep" }, h("i", { class: "spin" }), h("div", {}, h("b", { text: s.name }), h("p", { text: s.does }), h("p", { class: "small muted" }, "Part: " + s.partName + ". Running for ", since(s.startedAt), "." + (s.limit ? " The engine stops this step at " + s.limit + " minutes." : "")))))
        : h("div", { class: "nowstep" }, h("i", { class: "spin" }), h("div", {}, h("b", { text: "Between two steps" }), h("p", { text: "The run is starting, or it goes from one step to the next. If other heavy work runs on this laptop, the run waits for it." }))),
      p.next ? h("p", { class: "after" }, "First in line after that: ", h("b", { text: p.next.name }), " (" + p.next.partName + ").") : null];
    else if (p.stops.length) left = [h("span", { class: "lbl", text: p.stops.length === 1 ? "What stops the run" : "What stops the run: " + p.stops.length + " steps" }),
      p.stops.slice(0, 4).map((s) => h("div", { class: "nowstep" }, h("i", { class: "dot " + (bad(s) ? "bad" : "short") }), h("div", {}, h("b", { text: s.name }), h("p", { text: up1(s.what) }), s.unblocks ? h("p", { class: "small muted", text: "To go on: " + s.unblocks }) : null))),
      p.stops.length > 4 || c.behind ? h("p", { class: "after", text: (p.stops.length > 4 ? "And " + (p.stops.length - 4) + " more in the parts below. " : "") + (c.behind ? c.behind + " other steps wait behind these. They start when these are done." : "") }) : null];
    else left = [h("span", { class: "lbl", text: "The run" }), h("div", { class: "nowstep" }, h("i", { class: "dot " + (c.none ? "" : "ok") }), h("div", {}, h("b", { text: c.none ? "Not running" : "Ran to its end" }), h("p", { text: c.none ? c.none + " steps have not started. Resume the audit to go on." : "Every step is done or skipped." })))];
    const row = (n, word) => (n ? [h("dt", { text: String(n) }), h("dd", { text: word })] : null);
    return h("div", { class: "nowband" }, h("div", {}, left),
      h("div", { class: "howmuch" }, h("span", { class: "lbl", text: "How far the run is" }), h("b", { class: "num", text: (c.done + c.partial) + " of " + p.total }), h("span", { class: "small muted", text: "steps are done" }), progBar(p),
        h("dl", { class: "counts" }, row(c.running, "running now"), row(c.done, "done"), row(c.partial, "partly done"), row(c.skipped, "skipped: not needed, or the source is not connected"), row(c.stopped - c.behind, "stopped: each needs something first"), row(c.behind, "wait for another step"), row(c.failed, "failed"), row(c.none, "not started")),
        p.startedAt ? h("p", { class: "small muted", style: "margin-top:12px", text: "Started " + clock(p.startedAt) + "." + (p.updatedAt ? " Last change " + clock(p.updatedAt) + "." : "") }) : null));
  };
  let progTimer = null;
  const watchRun = (d, box, paint) => {
    clearTimeout(progTimer);
    let sig = d.prog ? d.prog.sig : "";
    const live = !!(d.prog && d.prog.live), host = d.c.host;
    const tick = async () => {
      if (!box.isConnected) return; // another page shows now
      let p = null; try { p = await api("/api/client/" + enc(host) + "/progress"); } catch (e) { /* the tool is not there for a moment */ }
      if (!box.isConnected) return;
      if (p && p.live !== live) return refresh(host); // the run started or ended: read the whole client again
      if (p && p.sig !== sig) { sig = p.sig; d.prog = p; paint(p); }
      box.querySelectorAll("[data-since]").forEach((el) => { el.textContent = ago(el.getAttribute("data-since")); });
      progTimer = setTimeout(tick, live ? 3000 : 15000);
    };
    progTimer = setTimeout(tick, live ? 3000 : 15000);
  };
  const viewAudit = (d) => {
    const host = d.c.host;
    if (!d.run && !d.runAsked) { d.runAsked = true; api("/api/client/" + enc(host) + "/run").then((r) => { d.run = r; }).catch((e) => { d.run = { steps: [], dry: ["Could not read the run: " + e.message], docs: [] }; }).then(() => { if (ST.host === host && ST.stage === "audit") draw(); }); }
    const run = d.run || { steps: [], dry: [], docs: [] }, p = d.prog || EMPTY_RUN, c = p.counts, roots = p.stops.length;
    const box = h("div", { class: "runlive" }), paint = (q) => box.replaceChildren(...[nowBand(q), partsBlock(q)].filter(Boolean));
    paint(p); watchRun(d, box, paint);
    const groups = {};
    for (const n of run.docs) { const g = n.includes("/") ? n.split("/")[0] : ""; (groups[g] = groups[g] || []).push(n); }
    const docs = !d.run ? h("p", { class: "muted", text: "Reading the files of the run..." }) : run.docs.length ? Object.keys(groups).sort((a, b) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b))).map((g) => h("details", {}, h("summary", {}, DOC_GROUP[g] || up1(g), h("span", { text: groups[g].length })),
      h("ul", { class: "list" }, groups[g].map((n) => h("li", {}, h("a", { class: "w", href: "/api/client/" + enc(host) + "/doc?name=" + enc(n), target: "_blank", rel: "noopener", text: n.split("/").slice(g ? 1 : 0).join(" / ").replace(/\.(json|md)$/, "").replace(/[-_]+/g, " ") }))))))
      : h("p", { class: "muted", text: "No files yet." });
    const hasRun = d.c.steps.n != null;
    const rep = [d.s.report ? [h("p", { text: d.s.report.shortAnswer || "The report is written." }), h("p", { class: "small muted", style: "margin-top:6px", text: d.s.report.writtenAt ? "Written " + day(d.s.report.writtenAt) + "." : "" })] : h("p", { class: "muted", text: "No report yet. The report is written from the data on file." }),
      hasRun ? h("div", { class: "acts", style: "margin-top:12px" }, run.docs.includes("report.md") ? h("a", { class: "btn slim", href: "/api/client/" + enc(host) + "/doc?name=report.md", target: "_blank", rel: "noopener" }, "Open the report") : null, act("report", d, { cls: "slim", label: d.s.report ? "Write it again" : "Write the report" }), act("pdf", d, { cls: "slim" })) : null];
    const last = run.dry.length ? run.dry[run.dry.length - 1] : null;
    const imp = last ? h("details", {}, h("summary", {}, "Held on this laptop, not on staging"), h("p", { class: "small muted", text: "What an import to staging would send. Nothing is sent from here." }), h("p", { style: "margin-top:4px", text: up1(last.replace(/^import: /, "")) + "." }),
      h("pre", { text: run.dry.slice(0, -1).join("\n") }), h("div", { style: "margin:12px 0" }, act("importHeld", d, { cls: "slim" }))) : null;
    const sub = !p.hasRun && !p.live ? "No audit has run for this client." : p.live ? "The audit is running on this laptop. This page follows it. You do not need to reload."
      : !c.none && !roots && !c.failed ? "The audit ran to its end. Every step is done or skipped."
      : roots ? "The audit is not running. " + (roots === 1 ? "One step stops it" : roots + " steps stop it") + (c.behind ? ", and " + c.behind + " more wait behind." : ".") : "The audit is not running. " + c.none + " steps have not started.";
    curD = p.live ? null : d;
    const acts = p.live ? (p.job ? [h("button", { class: "btn", onclick: () => jobSheet(p.job.id) }, "Show the engine's output")] : null) : p.hasRun ? [act("resumeRun", d), act("runAudit", d, { label: "Run it again from the start" })] : [act("runAudit", d)];
    return panel("Audit", sub, acts, [box,
      h("div", { class: "cols under" }, h("div", {}, h("div", { class: "block" }, h("h3", { text: "The report" }), rep)), h("div", {}, h("div", { class: "block" }, h("h3", { text: "Files of the run" }), docs), imp ? h("div", { class: "block" }, imp) : null))]);
  };

  // ---------- overview of one client ----------
  const WHO = { owner: "You", client: "The client", team: "Our team", other: "Someone else" };
  const waitItem = (w, withClient) => h("li", {}, h("span", { class: "w" }, withClient ? h("b", { text: w.name + ": " }) : null, w.what, h("span", { class: "small muted", style: "display:block", text: [w.source, w.since ? "since " + w.since : "", w.note].filter(Boolean).join(". ") })), withClient ? h("button", { class: "btn slim", onclick: () => go(w.host, "requests") }, "Open") : null);
  const stat = (label, value, sub, key) => h("div", { class: "stat" }, h("span", { class: "lbl", text: label }), h("b", { text: String(value) }), sub ? h("span", { class: "small", text: sub }) : null, h("p", { class: "def", text: DEF[key || label] || key }));
  const viewHome = (d) => {
    const c = d.c, s = d.site, live = s.state === "live" || s.state === "outside";
    const stats = h("div", { class: "stats c4" },
      stat("Site", siteWord(s), d.dep.goLive ? "Live since " + day(d.dep.goLive) : s.preview ? bare(s.preview) : null, s.word),
      stat("Data collected", c.score.pct + "%", c.score.atFloor + " of " + c.score.of + " data families ready"),
      stat("Audit steps", c.steps.n == null ? "No run" : c.steps.n + " of " + c.steps.N, c.steps.n == null ? null : "steps done", "Audit step"),
      stat("Report", d.s.report ? "Written" : "None", d.s.report && d.s.report.writtenAt ? day(d.s.report.writtenAt) : null));
    const mine = d.wait.filter((w) => w.who === "owner"), theirs = d.wait.filter((w) => w.who === "client");
    const more = (n, shown, stage, word) => n > shown ? h("button", { class: "linkbtn", onclick: () => go(c.host, stage) }, "All " + n + " " + word) : null;
    const col = (title, body, foot) => h("div", {}, h("h3", { text: title }), body, foot);
    const open = h("div", { class: "cols3" },
      col("Waits on you (" + mine.length + ")", mine.length ? h("ul", { class: "list" }, mine.slice(0, 3).map((w) => waitItem(w))) : h("p", { class: "muted", text: "Nothing in the client record waits on you." }), more(d.wait.length, 0, "requests", "waiting items")),
      col("Waits on the client (" + theirs.length + ")", theirs.length ? h("ul", { class: "list" }, theirs.slice(0, 3).map((w) => waitItem(w))) : h("p", { class: "muted", text: "No open request to the client is on file." }), more(theirs.length, 3, "requests", "requests")),
      col("Stopped audit steps (" + d.alerts.length + ")", d.alerts.length ? h("ul", { class: "list" }, d.alerts.slice(0, 3).map(alertItem)) : h("p", { class: "muted", text: c.steps.n == null ? "No audit has run yet." : "No step is stopped." }), more(d.alerts.length, 3, "audit", "stopped steps")));
    const f = d.diff, made = h("div", { class: "pbody madeline" }, h("div", {}, h("h3", { text: "The difference we made" }), h("p", { text: f.goLive && f.compared ? "Since go-live on " + day(f.goLive) + ": " + diffShort(f, live) + "." : diffShort(f, live) + "." }), h("p", { class: "def", text: DEF["The difference we made"] })), h("button", { class: "btn slim", onclick: () => go(c.host, "results") }, "Open Results"));
    const phases = s.phases.length ? h("details", { class: "fold" }, h("summary", {}, "The " + s.phases.length + " phases of the client record", h("span", { text: s.phaseNow ? "Open: " + s.phaseNow : "All done" })),
      h("table", { class: "phases" }, h("thead", {}, h("tr", {}, ["Phase", "State", "Waits on"].map((x) => h("th", { text: x })))),
        h("tbody", {}, s.phases.map((p) => h("tr", {}, h("td", {}, h("b", { text: p.phase })), h("td", {}, pill([p.state, p.tone]), p.detail ? h("span", { class: "ex", text: p.detail }) : null), h("td", { class: "why", text: up1(p.waits) || "" }))))),
      h("p", { class: "small muted", style: "padding:12px 28px 20px", text: "From the client record" + (s.recordDate ? ", last changed " + day(s.recordDate) : "") + ". A person wrote it; this tool does not change it." }))
      : h("div", { class: "empty" }, h("h2", { text: "No client record" }), h("p", { text: "We keep no hand-written record for this client yet. The audit data on this laptop is all we hold for it. The 8 phases show here when the record is written." }));
    const pr = d.prog || EMPTY_RUN;
    const inner = /\.json|\bS5G\b|\bmaster\b|worktree|\bbranch\b|\bCI\b/i.test(s.oneLine || "");
    const stand = "Site status: " + siteWord(s) + ". " + (c.steps.n == null ? "No audit has run yet." : "The audit has " + c.steps.n + " of " + c.steps.N + " steps done" + (pr.stops.length ? ". " + (pr.stops.length === 1 ? "One step stops it" : pr.stops.length + " steps stop it") + (pr.counts.behind ? ", and " + pr.counts.behind + " more wait behind." : ".") : ".")) + " " + (d.s.report ? "The report is written." : "No report is written yet.") + (d.perf && d.perf.searchRead && d.perf.searchRead.cur.clicks != null ? " Google sent " + d.perf.searchRead.cur.clicks + " visits in the last 28 days" + (d.perf.searchRead.prev.clicks != null ? ", and " + d.perf.searchRead.prev.clicks + " in the 28 days before." : ".") : "") + (s.oneLine && !inner ? " Note in the client record: " + s.oneLine : "") + (s.record ? "" : " We keep no hand-written record for this client.");
    return [panel("Where this client stands", stand, null, [stats, made]),
      panel("Open now", "What waits, and on whom. The client record and the audit run give these lines.", null, open),
      h("section", { class: "panel" }, phases)];
  };

  // ---------- site ----------
  const checkLine = (k) => {
    if (k.error) return h("li", {}, h("span", { class: "w" }, h("b", { text: k.what }), h("span", { class: "small muted", style: "display:block", text: bare(k.url) })), pill([k.error, "bad"]));
    const facts = [k.answers ? "It answers." : "It does not answer (code " + k.code + ").", k.hidden ? "Search engines are told to stay out." : "Search engines may list it.", k.namesUs ? "The page carries our \"Powered by Omnikom\" line." : "The page does not carry our \"Powered by Omnikom\" line."];
    return h("li", {}, h("span", { class: "w" }, h("b", { text: k.what }), h("span", { class: "small muted", style: "display:block", text: bare(k.url) + (k.endedAt && bare(k.url).indexOf(k.endedAt) < 0 ? ", which sends on to " + k.endedAt : "") }), h("span", { style: "display:block;margin-top:4px", text: facts.join(" ") })), pill(k.answers ? ["Answers", "ok"] : ["No answer", "bad"]));
  };
  const viewSite = (d) => {
    const s = d.site, host = d.c.host, order = ["planned", "draft", "preview", "live"], at = s.state === "outside" ? 3 : order.indexOf(s.state);
    const ladder = h("ol", { class: "ladder" }, [["Planned", "Planned"], ["Draft", "Draft on this laptop"], ["Preview", "Preview"], ["Live", s.state === "outside" ? "Live, not by our launch" : "Live"]].map((x, i) => h("li", { class: i < at ? "past" : i === at ? "now" : "", "aria-current": i === at ? "step" : null }, h("span", { class: "small", text: i < at ? "Done" : i === at ? "Now" : "Not yet" }), h("b", { text: x[0] }), h("span", { class: "def", text: DEF[x[1]] }))));
    const runCheck = () => { d.check = "wait"; draw(); api("/api/client/" + enc(host) + "/sitecheck").then((r) => { d.check = r; }).catch((e) => { d.check = { checks: [], error: e.message }; }).then(() => { if (ST.host === host && ST.stage === "site") draw(); }); };
    const dom = d.check && d.check.checks ? d.check.checks.filter((k) => k.what === "Client's domain")[0] : null;
    const drift = dom && dom.namesUs && s.state !== "live" && s.state !== "outside" ? h("p", { class: "note", text: "The client record says \"" + siteWord(s) + "\", but the client's domain carries our line. The record can be out of date. Look at the domain before you act." }) : null;
    const canCheck = s.preview || host.indexOf(".") > 0;
    const check = h("div", { class: "block" }, h("h3", { text: "What the addresses answer now" }),
      d.check === "wait" ? h("p", { class: "muted", text: "Reading the addresses. This takes up to 9 seconds." })
        : d.check ? [d.check.checks.length ? h("ul", { class: "list" }, d.check.checks.map(checkLine)) : h("p", { class: "muted", text: d.check.error || "There is no address to read." }), drift, h("p", { class: "small muted", style: "margin-top:8px", text: "Read " + new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) + ". One page each. This check cannot see who holds the domain's settings." })]
        : [h("p", { class: "muted", text: canCheck ? "The status above comes from the client record. This reads the preview address and the client's domain once, now." : "This client has no address on record." }), canCheck ? h("div", { style: "margin-top:12px" }, h("button", { class: "btn slim", onclick: runCheck }, "Check the addresses now")) : null]);
    const dep = d.dep, rec = dep.recorded || [], sg = dep.signed && dep.signed.count ? dep.signed : null;
    const deploys = h("div", { class: "block" }, h("div", { class: "blockhead" }, h("h3", { text: "Deploys and go-live" }), act("deploy", d, { cls: "slim" })),
      h("dl", { class: "kv" }, h("dt", { text: "Go-live date" }), h("dd", { text: dep.goLive ? day(dep.goLive) : "Not recorded" }),
        sg ? [h("dt", { text: "Signed builds" }), h("dd", { text: sg.count + ", from " + day(sg.first) + " to " + day(sg.last) + ". The last went to " + (sg.lastStage === "live" ? "the live project" : "a preview") + "." })] : null),
      rec.length ? h("ul", { class: "list" }, rec.slice().reverse().map((r) => h("li", {}, h("span", { class: "w" }, h("b", { text: day(r.date) + ": " + (r.stage === "live" ? "Live" : "Preview") }), h("span", { class: "small muted", style: "display:block", text: [r.note, r.url ? bare(r.url) : "", r.by ? "Recorded by " + r.by : ""].filter(Boolean).join(". ") })))))
        : h("p", { class: "small muted", style: "margin-top:8px", text: "No deploy is recorded in this tool yet." + (sg ? " " + DEF["Signed build"] : "") }));
    const sites = s.sites.length ? s.sites.map((x) => h("div", { class: "block" }, h("h3", { text: x.title }), h("dl", { class: "kv" },
      x.statusText ? [h("dt", { text: "Status" }), h("dd", { text: x.statusText })] : null,
      x.domain ? [h("dt", { text: "Domain" }), h("dd", { text: x.domain })] : null,
      x.preview ? [h("dt", { text: "Preview" }), h("dd", {}, out(x.preview))] : null)))
      : h("div", { class: "block" }, h("h3", { text: "The record" }), h("p", { class: "muted", text: s.record ? "The client record names no site yet." : "We keep no client record for this client, so no site is on record." }));
    const built = s.built ? h("p", { class: "note", text: "A built copy is on this laptop: " + s.built.pages + " pages, newest file " + day(s.built.newest) + "." }) : null;
    const warn = s.state === "outside" ? h("p", { class: "note", text: DEF["Live, not by our launch"] + " The client record has the details." }) : null;
    const plan = h("div", { class: "block" }, h("h3", { text: "The page plan" }), h("p", { class: "muted", text: "The audit writes the page plan from its data: each planned page with its search phrase. You approve the list before a site is built." }),
      h("div", { class: "acts", style: "margin-top:12px" }, act("pagePlan", d, { cls: "slim" }), act("approvePlan", d, { cls: "slim" }), act("buildSite", d, { cls: "slim" }), act("publish", d, { cls: "slim" })));
    return panel("Site", "Status: " + siteWord(s) + ". " + DEF[s.word] + (s.recordDate ? " Record last changed " + day(s.recordDate) + "." : ""), null,
      [ladder, h("div", { class: "cols" }, h("div", {}, warn, built, sites, plan), h("div", {}, deploys, check))]);
  };

  // ---------- results ----------
  const spark = (vals) => {
    if (vals.length < 2) return null;
    const NS = "http://www.w3.org/2000/svg", W = 120, H = 32, lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), sp = hi - lo || 1;
    const pts = vals.map((v, i) => (4 + i * (W - 8) / (vals.length - 1)).toFixed(1) + "," + (H - 4 - (hi === lo ? (H - 8) / 2 : (v - lo) * (H - 8) / sp)).toFixed(1)).join(" ");
    const s = document.createElementNS(NS, "svg"), l = document.createElementNS(NS, "polyline");
    s.setAttribute("class", "spark"); s.setAttribute("viewBox", "0 0 " + W + " " + H); s.setAttribute("width", W); s.setAttribute("height", H); s.setAttribute("aria-hidden", "true");
    l.setAttribute("points", pts); l.setAttribute("fill", "none"); l.setAttribute("stroke", "currentColor"); l.setAttribute("stroke-width", "2"); l.setAttribute("stroke-linecap", "round"); l.setAttribute("stroke-linejoin", "round");
    s.append(l); return s;
  };
  const trend = (rows, get, better, unit) => {
    const v = rows.map((x) => ({ date: x.date, v: get(x) })).filter((x) => x.v != null);
    if (!v.length) return null;
    if (v.length < 2 || v[0].date === v[v.length - 1].date) return h("span", { class: "trend none", text: "One read so far. A trend needs 2." });
    const a = v[0], b = v[v.length - 1], dl = Math.round((b.v - a.v) * 10) / 10;
    if (!dl || Math.abs(b.v - a.v) < Math.abs(a.v) * 0.02) return [h("span", { class: "trend none", text: "No real change since " + day(a.date) })];
    const good = better === "up" ? dl > 0 : dl < 0;
    return [h("span", { class: "trend " + (good ? "up" : "down"), text: (good ? "Better: " : "Worse: ") + (dl > 0 ? "+" : "−") + Math.abs(dl) + (unit || "") + " since " + day(a.date) }), spark(v.map((x) => x.v))];
  };
  const MEAS_NAME = { gsc: "Clicks and positions from Search Console", index: "Pages that Google holds", bing: "Clicks and pages from Bing", crux: "Speed that real visitors had", rankings: "Rank of the target phrases", ai: "Citations in AI answers", authority: "Links from other sites", conversions: "Leads from the site" };
  const measWhy = (id, t) => {
    t = String(t || "");
    if (id === "gsc") return "The site is not in our Search Console account, or our access has run out.";
    if (id === "index") return /planned pages|targets\.json/.test(t) ? "The audit has not made the list of planned pages yet." : "This needs Search Console first.";
    if (/analytics access/.test(t)) return "We have no access to the analytics of the site.";
    if (/BING_WEBMASTER_KEY/.test(t)) return "We hold no Bing Webmaster key for this site. The site must be verified at Bing first.";
    if (/CRUX_API_KEY/.test(t)) return "The key for this Google data is not in the key file.";
    if (/targets\.json/.test(t)) return "The audit has not made the list of target phrases yet.";
    if (/Gemini terms/.test(t)) return "The owner has not confirmed the Gemini terms in writing.";
    if (/authority\.json/.test(t)) return "The link read has not run yet. It takes 15 to 30 minutes.";
    if (id === "conversions") return "No lead numbers were imported.";
    return "This source gave no data.";
  };
  const viewResults = (d) => {
    const p = d.perf, s = d.site, f = d.diff, last = (a) => a.length ? a[a.length - 1] : null, live = s.state === "live" || s.state === "outside";
    const SERIES = { "Speed on a phone": p.speed.map((x) => x.mobile), "Time to main content": p.speed.map((x) => x.lcp), "Google Maps, first 3": p.maps.map((x) => x.points ? x.first3 / x.points : null), "AI answers": p.ai.map((x) => x.asked ? x.named / x.asked : null), "Google reviews": p.reviews.map((x) => x.count) };
    const VERD = { better: ["Better", "up"], worse: ["Worse", "down"], same: ["No change", "none"] };
    const side = (x, none) => x ? [h("b", { text: x.text }), h("span", { class: "ex", text: "Read " + day(x.date) })] : h("span", { class: "muted", text: none });
    const rows = f.rows.map((r) => {
      const v = r.verdict ? VERD[r.verdict] : null, vals = (SERIES[r.key] || []).filter((x) => x != null);
      const dif = v ? [h("span", { class: "trend " + v[1], text: v[0] + (r.delta ? ": " + (r.delta > 0 ? "+" : "−") + Math.abs(r.delta) + " " + r.unit : "") }), spark(vals)]
        : h("span", { class: "muted", text: !r.before && !r.now ? "Nothing to compare" : !r.now ? (f.goLive ? "No read after go-live yet" : "One read so far. A difference needs 2.") : "No read from before go-live" });
      return h("tr", {}, h("td", {}, h("b", { text: r.key }), def(r.key)), h("td", { class: "val" }, side(r.before, "No read")), h("td", { class: "val" }, side(r.now, r.before ? "Not read again yet" : "No read")), h("td", { class: "tr" }, dif));
    });
    const sub = f.goLive ? "Our build went live on " + day(f.goLive) + ". " + (f.compared ? "Of the " + f.compared + " measures that have a read before and a read after: " + f.better + " are better, " + f.worse + " are worse, " + f.same + " did not change."
        : f.hasBefore ? "The numbers from before are on file. No read was made after go-live yet. Press \"Measure now\"." : "No numbers from before go-live are on file, so this page cannot show a difference.")
      : live ? "The site is live, but no go-live date is recorded. Record it under Site. Then this page puts the numbers from before our work beside the numbers after it."
      : f.hasBefore ? "Not live yet. These numbers are the starting point: the client's present site. After go-live, each new read is put beside them and the difference shows here." : "Not live yet, and no numbers are on file. The first audit run reads the starting point.";
    const heads = f.goLive ? ["What we measure", "Before us", "Now", "The difference we made"] : ["What we measure", "First read", "Newest read", "Change since the first read"];
    const ai = p.aiSum, cap = (x) => x === "chatgpt" ? "ChatGPT" : up1(x), reads = p.reads || [], rd = last(reads), sr = p.searchRead;
    const n1 = (v) => v == null ? "No read" : String(Math.round(v * 10) / 10);
    const chg = (b, n, lowerBetter) => { if (b == null || n == null) return h("span", { class: "muted", text: "Nothing to compare" }); const dl = Math.round((n - b) * 10) / 10; if (!dl) return h("span", { class: "trend none", text: "No change" }); const good = lowerBetter ? dl < 0 : dl > 0; return h("span", { class: "trend " + (good ? "up" : "down"), text: (good ? "Better" : "Worse") + ": " + (dl > 0 ? "+" : "−") + Math.abs(dl) }); };
    const sRow = (name, what, b, n, low) => h("tr", {}, h("td", {}, h("b", { text: name }), h("span", { class: "ex", text: what })), h("td", { class: "val" }, h("b", { text: n1(b) })), h("td", { class: "val" }, h("b", { text: n1(n) })), h("td", { class: "tr" }, chg(b, n, low)));
    const sTable = (heads2, list, path) => h("table", { class: "fams" }, h("thead", {}, h("tr", {}, heads2.map((x) => h("th", { text: x })))), h("tbody", {}, list.map((x) => h("tr", {}, h("td", { colspan: "2", style: "overflow-wrap:anywhere", text: path ? (x.key.replace(/^https?:\/\/[^\/]+/, "") || "/") : x.key }), h("td", { class: "num", text: n1(x.clicks) }), h("td", { class: "num", text: n1(x.shown) }), h("td", { class: "num", text: n1(x.position) })))));
    const search = sr ? [h("div", { class: "pbody" }, h("h3", { text: "Search on Google" }), h("p", { class: "small muted", text: "From our Search Console account, read " + day(sr.date) + ". The last 28 days end on " + day(sr.cur.end) + ", because Google gives final numbers 3 days late. This compares 28 days with the 28 days before. It does not show the difference from our work until a go-live date is recorded." })),
      h("table", { class: "metrics four" }, h("thead", {}, h("tr", {}, ["What we measure", "The 28 days before", "The last 28 days", "Change"].map((x) => h("th", { text: x })))), h("tbody", {},
        sRow("Visits from Google", "The times a person clicked a result of this site on Google.", sr.prev.clicks, sr.cur.clicks, false),
        sRow("Times shown on Google", "The times a page of this site was in the results that a person saw.", sr.prev.shown, sr.cur.shown, false),
        sRow("Average position", "The average place of the site in those results. Place 1 is the top, so a smaller number is better.", sr.prev.position, sr.cur.position, true))),
      sr.phrases.length ? h("details", { class: "fold" }, h("summary", {}, "Search phrases that showed the site", h("span", { text: "The first " + sr.phrases.length + " of " + sr.nPhrases })), sTable(["Search phrase", "", "Visits", "Times shown", "Average position"], sr.phrases, false)) : null,
      sr.pages.length ? h("details", { class: "fold" }, h("summary", {}, "Pages that Google showed", h("span", { text: "The first " + sr.pages.length + " of " + sr.nPages })), sTable(["Page", "", "Visits", "Times shown", "Average position"], sr.pages, true)) : null] : null;
    const notes = h("dl", { class: "kv wide" },
      ai && ai.asked ? [h("dt", { text: "AI answers" }), h("dd", { text: "Named in " + ai.named + " of " + ai.asked + " questions. Read from " + ai.engines.map(cap).join(", ") + "." + (ai.blocked.length ? " Not read: " + ai.blocked.map(cap).join(", ") + "." : "") })] : null,
      h("dt", { text: "Search results" }), h("dd", { text: (sr ? "The numbers above come from our Search Console account." : p.search.console === "connected" ? "The Search Console is connected, but no read is on file." : "No Search Console read is on file. Press \"Measure now\" to read it.") + (p.search.pagesSaved ? " " + p.search.pagesSaved + " result pages are saved for the audit." : "") }),
      h("dt", { text: "Leads" }), h("dd", { text: "Leads are kept in the platform, not on this laptop. They show here when this tool reads the platform." }),
      h("dt", { text: "Monthly reads" }), h("dd", {}, rd ? (reads.length === 1 ? "1 measurement read is on file, of " : reads.length + " measurement reads are on file. The newest is of ") + day(rd.date) + ". It got data from " + rd.got.length + " of " + rd.of + " sources." + (rd.got.length ? " With data: " + rd.got.map((k) => MEAS_NAME[k] || k).join(", ") + "." : "") : (p.measureSetUp ? "The measurement is set up. No read is on file. Press \"Measure now\" each month." : "No measurement read is on file. \"Set up the measurement\" one time, then \"Measure now\" each month."),
        rd ? rd.missing.map((x) => h("span", { class: "small muted", style: "display:block", text: "No data: " + (MEAS_NAME[x.id] || x.id) + ". " + measWhy(x.id, x.why) })) : null));
    return panel("Results", sub, p.measureSetUp ? [act("measure", d)] : [act("measureInit", d), act("measure", d)], [h("table", { class: "metrics four" }, h("thead", {}, h("tr", {}, heads.map((x) => h("th", { text: x })))), h("tbody", {}, rows)), search,
      h("div", { class: "pbody" }, h("h3", { text: "Not in the table yet" }), notes, words(["Starting point", "Go-live date", "The difference we made"]))]);
  };

  // ---------- the three records of one client ----------
  const REQ_WORD = { open: ["Waits on us", "short"], sent: ["Waits on the client", "short"], answered: ["Answered", "ok"], unknown: ["State not clear", ""] };
  const viewRequests = (d) => {
    const R = d.req.rows || [], n = (k) => R.filter((r) => r.state === k).length, byWho = {};
    for (const w of d.wait) (byWho[w.who] = byWho[w.who] || []).push(w);
    const table = R.length ? h("table", { class: "reqs" }, h("thead", {}, h("tr", {}, ["", "What we asked", "Why we need it", "State"].map((x) => h("th", { text: x })))),
      h("tbody", {}, R.map((r) => h("tr", {}, h("td", { class: "num", text: r.id }), h("td", {}, r.request, r.answer ? h("span", { class: "ex", text: "Answer: " + r.answer }) : null), h("td", { class: "why", text: r.why }), h("td", {}, pill(REQ_WORD[r.state] || REQ_WORD.unknown), r.sent ? h("span", { class: "ex", text: "Sent " + r.sent }) : null)))))
      : h("div", { class: "empty" }, h("h2", { text: "No request list" }), h("p", { text: "No list of requests is on file for this client. A person keeps that list by hand. When one exists, each thing we asked the client for shows here with its state." }));
    const waits = Object.keys(WHO).filter((k) => byWho[k]).map((k) => h("details", { class: "fold", open: k === "owner" ? true : null }, h("summary", {}, WHO[k], h("span", { text: byWho[k].length })), h("ul", { class: "list pad" }, byWho[k].map((w) => waitItem(w)))));
    return [panel("Requests to the client", R.length ? R.length + " requests: " + n("sent") + " wait on the client, " + n("open") + " wait on us, " + n("answered") + " are answered." + (d.req.changed ? " The list was last changed " + day(d.req.changed) + "." : "") : "", null, table),
      panel("Who we wait for", d.wait.length ? d.wait.length + " open items, from the requests and the client record, by who must act." : "Nothing is open in the client record.", null, waits.length ? waits : null)];
  };
  const lazy = (d, key, path, stage, title) => { if (d[key]) return null; api("/api/client/" + enc(d.c.host) + path).then((r) => { d[key] = r || []; }).catch(() => { d[key] = []; }).then(() => { if (ST.host === d.c.host && ST.stage === stage) draw(); }); return panel(title, "Reading...", null, h("div", { class: "pbody muted", text: "One moment." })); };
  const viewFiles = (d) => {
    const wait = lazy(d, "files", "/files", "files", "Files"); if (wait) return wait;
    const groups = {}; for (const f of d.files) (groups[f.group] = groups[f.group] || []).push(f);
    const body = d.files.length ? Object.keys(groups).map((g) => h("details", { class: "fold", open: true }, h("summary", {}, g, h("span", { text: groups[g].length })),
      h("ul", { class: "list pad" }, groups[g].map((f) => h("li", {}, h("a", { class: "w", href: "/api/client/" + enc(d.c.host) + "/file?id=" + enc(f.id), target: "_blank", rel: "noopener", text: f.name }), h("span", { class: "small muted", text: String(f.ext || "").toUpperCase() + ", " + f.kb + " KB, " + day(f.changed) }))))))
      : h("div", { class: "empty" }, h("h2", { text: "No files yet" }), h("p", { text: "The report, the client PDF and the page plan show here when the audit has written them." }));
    return panel("Files", d.files.length ? (d.files.length === 1 ? "1 file" : d.files.length + " files") + " you can open or send. Files for our own use only are marked. Nothing is sent from this tool." : "", d.c.steps.n != null ? [act("report", d), act("pdf", d)] : null, body);
  };
  const eventList = (rows, withClient) => h("ul", { class: "events" }, rows.map((e) => h("li", {}, h("span", { class: "at", text: day(e.at) + (/T\d\d:\d\d/.test(e.at) ? ", " + new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "") }), h("span", { class: "src", text: (withClient && e.name ? e.name + ". " : "") + e.src }), h("span", { text: e.text }))));
  const viewHistory = (d) => {
    const wait = lazy(d, "hist", "/history", "history", "History"); if (wait) return wait;
    return panel("History", d.hist.length ? "What happened for this client, newest first: audit runs, signed deploys, changes of the client record, and what was done in this tool." : "", null,
      d.hist.length ? eventList(d.hist) : h("div", { class: "empty" }, h("h2", { text: "Nothing yet" }), h("p", { text: "No run, deploy or record change is on file for this client." })));
  };

  const VIEWS = { home: viewHome, setup: viewSetup, data: viewData, audit: viewAudit, site: viewSite, results: viewResults, requests: viewRequests, files: viewFiles, history: viewHistory };

  // ---------- the work pages ----------
  const pageHead = (title, sub, right) => h("header", { class: "head" }, h("div", {}, h("h1", { text: title }), h("p", { class: "meta", text: sub })), right ? h("div", { class: "next" }, right) : null);
  const jobRow = (j) => { const w = JOB_WORD[j.state] || [j.state, ""]; return h("tr", { class: "row", title: "Show the output", onclick: () => jobSheet(j.id) }, h("td", {}, h("b", { text: j.label }), j.name ? h("span", { class: "ex", text: j.name }) : null), h("td", {}, pill(w)), h("td", { class: "why", text: j.said || j.last || "" }), h("td", { text: day(j.startedAt) + ", " + new Date(j.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }), h("td", { text: j.by || "" })); };
  const jobTable = (jobs) => h("table", { class: "jobs" }, h("thead", {}, h("tr", {}, ["Job", "State", "What it said", "Started", "By"].map((x) => h("th", { text: x })))), h("tbody", {}, jobs.map(jobRow)));
  const viewToday = () => {
    const T = ST.today, mine = T.waiting.filter((w) => w.who === "owner"), byHost = {}, names = {};
    for (const a of T.alerts) { const k = a.host || ""; (byHost[k] = byHost[k] || []).push(a); names[k] = a.name || "This tool"; }
    const hosts = Object.keys(byHost).sort((a, b) => byHost[b].length - byHost[a].length);
    return h("div", { class: "wrap" }, pageHead("Today", new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }) + ". What needs a person, across all clients."),
      ST.live.length ? panel("Running now", "The audits that run on this laptop at this moment. Press one to watch it.", null, h("div", { class: "pbody" }, ST.live.map((p) => liveStrip(p, true)))) : null,
      panel(mine.length ? mine.length + " things wait on you" : "Nothing waits on you", "From the open items and the open phases of each client record. A person wrote those lines.", [h("button", { class: "btn", onclick: () => goPage("waiting") }, "The full waiting list")],
        mine.length ? h("ul", { class: "list pad" }, mine.slice(0, 8).map((w) => waitItem(w, true)), mine.length > 8 ? h("li", {}, h("span", { class: "muted", text: "And " + (mine.length - 8) + " more on the waiting list." })) : null) : null),
      panel("Stopped audit steps", T.alerts.length ? T.alerts.length + " steps in " + hosts.length + " clients ended as blocked, failed or partly done. Each line says what stopped it and what unblocks it." : "No audit step is stopped.", null,
        hosts.map((k) => h("details", { class: "fold" }, h("summary", {}, names[k], h("span", { text: byHost[k].length })), h("ul", { class: "list pad" }, byHost[k].map(alertItem)), k ? h("p", { style: "padding:0 28px 16px" }, h("button", { class: "btn slim", onclick: () => go(k, "audit") }, "Open the audit")) : null))),
      panel("Jobs of this tool", T.jobs.length ? "The newest jobs. Press a line to see its output." : "No job has run yet. A job starts when you press a button that runs the engine.", [h("button", { class: "btn", onclick: () => goPage("activity") }, "All activity")], T.jobs.length ? jobTable(T.jobs.slice(0, 6)) : null));
  };
  const viewAll = () => {
    const R = ST.rail, n = (f) => R.filter(f).length, stopped = (o) => (o.blocked + o.failed) > 0 && !o.report, isLive = (o) => o.site.state === "live" || o.site.state === "outside";
    const st = (label, value, text) => h("div", { class: "stat" }, h("span", { class: "lbl", text: label }), h("b", { text: String(value) }), h("p", { class: "def", text: text }));
    const stats = h("div", { class: "stats c5" },
      st("Clients", R.length, "Every business that has audit data or a client record on this laptop."),
      st("Live", n((o) => o.site.state === "live"), DEF["Live"]),
      st("On a preview", n((o) => o.site.state === "preview"), "Our build is on a private test address. The client's domain still shows its old site."),
      st("Report written", n((o) => o.report), "The written audit for the client is on file."),
      st("Audit stopped", n(stopped), "The run has blocked or failed steps, and no report yet."));
    const rank = (o) => (o.noData && !o.site.record ? 2 : 0) + (o.noData ? 1 : 0);
    const rows = R.slice().sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)).map((o) => {
      const lv = ST.live.filter((p) => p.host === o.host)[0];
      const audit = lv ? "Audit running now: " + (lv.now.length ? lv.now[0].name : "between two steps") + ". " + (lv.counts.done + lv.counts.partial) + " of " + lv.total + " steps are done." : o.noData ? "No audit data yet" : o.pct + "% of the data, " + o.steps.n + " of " + o.steps.N + " steps" + (o.report ? ". Report written " + day(o.report) + "." : stopped(o) ? ". " + (o.blocked + o.failed) + " steps stopped, no report." : ". No report yet.");
      return h("tr", { class: "row", title: "Open " + o.name, onclick: () => go(o.host, "home") },
        h("td", {}, h("b", { text: o.name }), o.name !== o.host ? h("span", { class: "ex", text: o.host }) : null),
        h("td", {}, status(siteWord(o.site), o.site.tone), o.site.preview && o.site.state === "preview" ? h("span", { class: "ex", text: bare(o.site.preview) }) : null),
        h("td", { class: "audit" }, h("div", { class: "bar" }, h("i", { style: "width:" + o.pct + "%" })), h("span", { class: "ex", text: audit })),
        h("td", { class: "why", text: diffShort(extraOf(o.host).diff, isLive(o)) }),
        h("td", { class: "why", text: up1(o.waits) || (o.site.record ? "Nothing" : "No client record") }),
        h("td", {}, h("span", { class: "nextstep", text: nextRow(o).label })));
    });
    return h("div", { class: "wrap" },
      pageHead("All clients", "One line for each client: its site, its audit, the difference we made, who we wait for and the next step.", h("button", { class: "btn primary big", onclick: () => goPage("add") }, "Add a client")),
      h("section", { class: "panel" }, stats),
      h("section", { class: "panel" }, h("table", { class: "overview" }, h("thead", {}, h("tr", {}, ["Client", "Site", "Audit", "Difference we made", "Waits on", "Next step"].map((x) => h("th", { text: x })))), h("tbody", {}, rows)),
        h("div", { class: "pbody" }, words(["The difference we made", "Waits on", "Next step"]), h("p", { class: "small muted", style: "margin-top:12px", text: "The site status comes from the client record, which a person writes. Open a client and press \"Check the addresses now\" on its Site step to read the addresses." }))));
  };
  const viewWaiting = () => {
    const W = ST.waitAll, by = {}; for (const w of W) (by[w.who] = by[w.who] || []).push(w);
    return h("div", { class: "wrap" }, pageHead("Waiting list", W.length + " open items across all clients, by who must act. They come from the request lists and the client records."),
      Object.keys(WHO).filter((k) => by[k]).map((k) => h("section", { class: "panel" }, h("details", { class: "fold", open: k === "owner" ? true : null }, h("summary", {}, WHO[k], h("span", { text: by[k].length })), h("ul", { class: "list pad" }, by[k].map((w) => waitItem(w, true)))))),
      h("p", { class: "small muted", style: "margin-top:16px", text: "This tool sorts each line by its words. A line under \"Someone else\" names no clear holder." }));
  };
  const viewActivity = () => {
    const A = ST.activity;
    return h("div", { class: "wrap" }, pageHead("Activity", "What this tool ran, and what happened for each client."),
      panel("Jobs of this tool", A.jobs.length ? A.jobs.length + " jobs, newest first. Press a line to see its output." : "No job has run yet.", null, A.jobs.length ? jobTable(A.jobs.slice(0, 40)) : null),
      panel("What happened for the clients", "Audit runs, signed deploys and changes of the client records, newest first.", null, A.records.length ? eventList(A.records, true) : null));
  };
  const viewAdd = () => h("div", { class: "wrap" }, pageHead("Add a client", "Give the website and the business facts. The engine checks them, then makes the client's folder for audit data on this laptop."),
    h("section", { class: "panel" }, h("div", { class: "formpage" }, factsForm(null, {}, ST.q, true))));
  const viewEngine = () => {
    const lastOf = (kind) => ST.jobs.filter((j) => j.kind === kind)[0];
    const PLAIN_END = { vantage: "the browser that reads Google from the United States is not running. The Google steps will end as blocked.", recordCheck: "it found faults in the client records. Open the job under Activity to read them.", skillCheck: "the engine on this laptop differs from the main copy. The audit will refuse to start." };
    const one = (id, why) => { const j = lastOf(ACTIONS[id].kind), w = j ? JOB_WORD[j.state] || [j.state, ""] : null; return h("li", {}, h("span", { class: "w" }, h("b", { text: ACTIONS[id].label }), h("span", { style: "display:block", class: "small muted", text: why }), j ? h("span", { style: "display:block;margin-top:4px", text: "Last check " + day(j.startedAt) + ": " + (j.state === "done" ? "it passed." : j.state === "running" ? "it runs now." : (PLAIN_END[id] || "it did not pass.")) }) : null, j && j.state !== "done" && (j.said || j.last) ? h("span", { class: "small muted", style: "display:block", text: j.said || ("Its last line: " + j.last) }) : null), h("span", { class: "acts" }, j ? pill(w) : null, act(id, null, { cls: "slim", label: j ? "Check again" : "Check" }))); };
    return h("div", { class: "wrap" }, pageHead("Engine checks", "Is this laptop ready to run the audit? Each check reads only. It changes nothing."),
      panel("Checks", "Run these before the first audit of the day.", null, h("ul", { class: "list pad" },
        one("skillCheck", "The audit refuses to start when the engine on this laptop differs from the main copy."),
        one("vantage", "The Google steps need the browser that reads Google from the United States."),
        one("recordCheck", "Each client folder needs its five record files."))),
      panel("What this laptop can gather", "Only these data families have a gather step that runs here. The other families wait for the Google reader or are not built.", null, h("div", { class: "pbody" }, h("p", { text: ST.can.length ? ST.can.map((x) => ({ bing: "Bing", maps: "Google Maps", reviews: "Google reviews", ai: "AI answers", speed: "Speed" })[x] || up1(x)).join(", ") + "." : "None." }))),
      panel("What this tool never does", "", null, h("div", { class: "pbody" }, h("ul", { class: "plain" }, ["It sends nothing to a client.", "It publishes no site and changes no domain.", "It writes nothing to staging or to production.", "It shows no key.", "It starts no paid AI agent."].map((x) => h("li", { text: x }))))));
  };
  const PAGE_VIEW = {
    today: async () => { if (!ST.today) ST.today = await api("/api/today"); return viewToday(); },
    clients: async () => viewAll(),
    waiting: async () => { if (!ST.waitAll) ST.waitAll = await api("/api/waiting"); return viewWaiting(); },
    activity: async () => { if (!ST.activity) ST.activity = await api("/api/activity"); return viewActivity(); },
    add: async () => { await needQ(); return viewAdd(); },
    engine: async () => viewEngine(),
  };

  // ---------- main ----------
  let drawSeq = 0;
  const fail = (title, e) => main.replaceChildren(h("div", { class: "wrap" }, h("div", { class: "panel empty" }, h("h2", { text: title }), h("p", { text: e.message }))));
  const draw = async () => {
    const seq = ++drawSeq; drawRail();
    if (!ST.extra) { try { ST.extra = await api("/api/extras"); } catch (e) { ST.extra = {}; } }
    if (!ST.host) {
      let view; try { view = await PAGE_VIEW[ST.page](); } catch (e) { return seq === drawSeq ? fail("Could not read this page", e) : null; }
      if (seq !== drawSeq) return;
      main.replaceChildren(view); document.title = PAGES[ST.page] + " | Omnikom staff tool"; return;
    }
    let d;
    try { d = await load(ST.host); } catch (e) { return seq === drawSeq ? fail("Could not read this client", e) : null; }
    if (seq !== drawSeq) return;
    const nx = nextOf(d), ss = stageState(d), isSite = d.c.host.includes("."), host = ST.host;
    const meta = [isSite ? out("https://" + d.c.host, d.c.host) : d.c.host, d.s.industry ? " · " + nice(d.s.industry) : "", d.s.places.length ? " · " + d.s.places.slice(0, 3).join(", ") + (d.s.places.length > 3 ? " and " + (d.s.places.length - 3) + " more" : "") : ""];
    const sitebar = h("p", { class: "sitebar" }, h("span", { class: "muted", text: "Site" }), status(siteWord(d.site), d.site.tone), d.dep.goLive ? h("span", { class: "muted", text: "live since " + day(d.dep.goLive) }) : null, d.site.preview && d.site.state !== "live" ? out(d.site.preview) : null);
    const hw = HOW[ACTIONS[nx.id].how];
    const nb = h("button", { class: "btn primary big", onclick: () => { ST.stage = nx.stage; history.replaceState(null, "", "#" + enc(host) + "/" + ST.stage); draw().then(() => confirmSheet(nx.id, d)); } }, nx.label);
    const openReq = (d.req.rows || []).filter((r) => r.state === "open" || r.state === "sent").length;
    const rcount = { requests: openReq ? openReq + " open" : d.wait.length ? d.wait.length + " waiting" : "", files: "", history: "" };
    main.replaceChildren(h("div", { class: "wrap" },
      h("header", { class: "head" }, h("div", {}, h("h1", { text: d.c.name || d.c.host }), h("p", { class: "meta" }, meta), sitebar),
        h("div", { class: "next" }, h("span", { class: "small", text: "Next step for this client" }), h("span", { class: "act" }, nb, h("span", { class: "small " + hw[1], text: hw[0] })))),
      d.prog && d.prog.live && ST.stage !== "audit" ? liveStrip(d.prog) : null,
      h("nav", { class: "track", role: "tablist", "aria-label": "Steps" }, STAGES.map((s, i) => h("button", { class: "stage", role: "tab", "aria-selected": ST.stage === s[0] ? "true" : "false", onclick: () => go(host, s[0]) },
        h("span", { class: "n", text: i ? String(i) : "" }), h("b", { text: s[1] }), h("span", { class: "s" }, h("i", { class: "dot " + ss[s[0]][1] }), ss[s[0]][0])))),
      h("nav", { class: "rtabs", role: "tablist", "aria-label": "Records" }, h("span", { class: "lbl", text: "Records" }), RECORDS.map((r) => h("button", { class: "rtab", role: "tab", "aria-selected": ST.stage === r[0] ? "true" : "false", onclick: () => go(host, r[0]) }, r[1], rcount[r[0]] ? h("span", { class: "count", text: rcount[r[0]] }) : null))),
      VIEWS[ST.stage](d)));
    document.title = (d.c.name || d.c.host) + " | Omnikom staff tool";
  };
  const go = (host, stage) => { if (!host) return goPage("clients"); ST.host = host; ST.stage = VIEWS[stage] ? stage : "home"; history.replaceState(null, "", "#" + enc(host) + "/" + ST.stage); main.scrollTop = 0; return draw(); };
  const goPage = (page) => { closeSheet(); ST.host = null; ST.page = PAGES[page] ? page : "today"; history.replaceState(null, "", "#!" + ST.page); main.scrollTop = 0; return draw(); };
  const fromHash = () => { const x = location.hash.slice(1); if (x.charAt(0) === "!") return { page: x.slice(1) }; const p = x.split("/"); return { host: p[0] ? decodeURIComponent(p[0]) : null, stage: p[1] }; };
  const route = () => { const w = fromHash(); if (w.host && ST.rail.some((r) => r.host === w.host)) return go(w.host, w.stage); return goPage(w.page || "today"); };

  (async () => {
    try { const r = await Promise.all([api("/api/overview"), api("/api/config"), api("/api/jobs")]); ST.rail = r[0]; ST.board = r[1].board; ST.token = r[1].token; ST.can = r[1].canGather || []; ST.jobs = r[2] || []; }
    catch (e) { return main.replaceChildren(h("div", { class: "panel empty" }, h("h2", { text: "The tool could not read its data" }), h("p", { text: e.message }))); }
    await route(); pollJobs();
  })();
  window.addEventListener("hashchange", () => { const w = fromHash(); if (w.page ? (ST.host || w.page !== ST.page) : (w.host !== ST.host || (w.stage && w.stage !== ST.stage))) route(); });
})();
