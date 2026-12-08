// Usage: node domain-facts.mjs <snapshot dir | snapshots/latest.json> --out <dir> [--trust-key <key>] [--now <iso time>]
// Reads two facts the report needs from the snapshot the run already holds (pages/<slug>/body.html, the server's body as sent): the application
// form's fields (lead.json: { capturedAtUtc, source, formFields: { <group>: [labels] } }, a group ending Optional holds the fields that are not
// required) and the licence words on the home page (trust.json: { queriedAt, source, <key>: { licenceTermsInRenderedText: [words] } }).
// client-copy-data.mjs reads both files through the client file's handReads. No network. A fact the snapshot does not show is not written:
// the command prints NOT FOUND <fact> and the report says it did not read it.
// SPF, DKIM, DMARC, domain age (RDAP) and Wayback are NOT GATHERED by any step of the run, so nothing here reads them.
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";

const TERMS = [/\blicen[cs]e[ds]?\b/i, /\bNMLS\b/i, /\bDRE\b/i, /\bbonded\b/i, /\binsured\b/i];
const unent = (s) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ");
const squash = (s) => unent(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
const attr = (a, n) => { const m = new RegExp("(?:^|\\s)" + n + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i").exec(a); return m ? unent(m[1] ?? m[2] ?? m[3]).trim() || null : null; };
const body = (root, slug) => { const p = path.join(root, "pages", slug, "body.html"); return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null; };

function fieldsOf(html, labels) {
  const out = [];
  for (const m of html.matchAll(/<(input|select|textarea)\b([^>]*)>/gi)) {
    const a = m[2], type = (attr(a, "type") || "text").toLowerCase();
    if (m[1].toLowerCase() === "input" && /^(hidden|submit|button|image|reset)$/.test(type)) continue;
    const id = attr(a, "id");
    const name = (id && labels[id]) || attr(a, "aria-label") || attr(a, "placeholder") || attr(a, "name");
    if (name) out.push({ name, req: /(?:^|\s)required(?:[\s=]|$)/i.test(a) });
  }
  return out;
}

export function readLead(root, now) {
  const pagesDir = path.join(root, "pages");
  const slugs = fs.existsSync(pagesDir) ? fs.readdirSync(pagesDir).sort() : [];
  let best = null;
  for (const slug of slugs) {
    const html = body(root, slug);
    if (!html) continue;
    for (const fm of html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/gi)) {
      const labels = {};
      for (const l of fm[1].matchAll(/<label\b([^>]*)>([\s\S]*?)<\/label>/gi)) { const f = attr(l[1], "for"); if (f) labels[f] = squash(l[2]); }
      const groups = {}; let rest = fm[1];
      for (const fs_ of fm[1].matchAll(/<fieldset\b[^>]*>([\s\S]*?)<\/fieldset>/gi)) {
        rest = rest.replace(fs_[0], "");
        const lg = /<legend\b[^>]*>([\s\S]*?)<\/legend>/i.exec(fs_[1]);
        groups[lg ? squash(lg[1]) : "form"] = fieldsOf(fs_[1], labels);
      }
      const loose = fieldsOf(rest, labels);
      if (loose.length) groups.form = [...loose, ...(groups.form || [])];
      const total = Object.values(groups).flat().length;
      const f = { slug, groups, fields: Object.values(groups).flat() };
      if (total && (!best || f.fields.length > best.fields.length)) best = f;
    }
  }
  if (!best) return null;
  const formFields = {};
  for (const [g, list] of Object.entries(best.groups)) {
    for (const { name, req } of list) { const k = req ? g : g + "Optional"; (formFields[k] ||= []).push(name); }
  }
  return { capturedAtUtc: now, found: true, source: "pages/" + best.slug + "/body.html", formFields };
}

export function readTrust(root, key, now) {
  const rel = "pages/home/body.html", html = body(root, "home");
  if (!html) return null;
  const text = squash(html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " "));
  const words = [];
  for (const re of TERMS) { const m = re.exec(text); if (m && !words.includes(m[0].toLowerCase())) words.push(m[0].toLowerCase()); }
  return { queriedAt: now, source: rel, [key]: { licenceTermsInRenderedText: words } };
}

// analysis-copy.mjs (the client-copy step) calls this before it builds: <pewp>/../snapshots/latest.json names the snapshot, the lead file goes to <pewp>/domain-facts/.
// The step declares the file as an output, so it is ALWAYS written: found false with a reason and no fields when nothing is read (a reader treats found false as not read).
// Returns the lines to print.
export function writeFacts(pewp, now = new Date().toISOString()) {
  const lp = path.join(pewp, "..", "snapshots", "latest.json");
  let dir = null; try { dir = JSON.parse(fs.readFileSync(lp, "utf8")).dir; } catch {}
  const noSnap = !dir || !fs.existsSync(dir);
  const lead = noSnap ? null : readLead(dir, now);
  const wr = (o) => { fs.mkdirSync(path.join(pewp, "domain-facts"), { recursive: true }); fs.writeFileSync(path.join(pewp, "domain-facts", "lead.json"), JSON.stringify(o, null, 1)); };
  if (noSnap) { wr({ capturedAtUtc: now, found: false, reason: "no snapshot", formFields: [] }); return []; } // no snapshot: nothing is said, the file says why
  if (!lead) { wr({ capturedAtUtc: now, found: false, reason: "no form with a field", formFields: [] }); return ["NOT FOUND lead: no form with a field in the snapshot"]; }
  wr(lead);
  return ["WROTE domain-facts/lead.json from " + lead.source];
}

if (isMain(import.meta.url)) {
  const A = process.argv.slice(2), opt = (k) => (A.includes(k) ? A[A.indexOf(k) + 1] : null);
  let root = A[0]; const out = opt("--out"), now = opt("--now") || new Date().toISOString(), key = opt("--trust-key");
  if (root && root.endsWith(".json") && fs.existsSync(root)) { try { root = JSON.parse(fs.readFileSync(root, "utf8")).dir; } catch {} } // snapshots/latest.json names the snapshot this run handed on
  if (!root || root.startsWith("--") || !out) { console.error("usage: node domain-facts.mjs <snapshot dir> --out <dir> [--trust-key <key>] [--now <iso time>]"); process.exit(2); }
  if (root && !fs.existsSync(root)) { console.log("BLOCKED: no snapshot at " + root + " | unblocks: run the snapshot step"); process.exit(3); }
  fs.mkdirSync(out, { recursive: true });
  const lead = readLead(root, now);
  if (lead) { fs.writeFileSync(path.join(out, "lead.json"), JSON.stringify(lead, null, 1)); console.log("WROTE lead.json from " + lead.source); } else console.log("NOT FOUND lead: no form with a field in the snapshot");
  if (key) {
    const t = readTrust(root, key, now);
    if (t) { fs.writeFileSync(path.join(out, "trust.json"), JSON.stringify(t, null, 1)); console.log("WROTE trust.json from " + t.source); } else console.log("NOT FOUND trust: no home page in the snapshot");
  }
}
