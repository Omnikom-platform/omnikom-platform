// The shape check of rules/phrase-families/<trade>.json (SELLING-PHRASES, part 1). Pure: no file, no network. Test: test-phrase-families.mjs.
// A family: id, need (a key of the trade's intents table, or its own label where the trade has none; a label the table does not hold is
// listed in the file's ownNeeds, so a typing slip fails), who (one line), town (every form
// has {place}, or none has), near (now, choosing, learning), forms [{text, source, off}]: a form with no source yet carries
// "off": true and is never asked until its source is checked (HEAD 2026-12-22); optional audience (a second audience, "recruit") and
// serviceEnds (ask it only for a {service} that ends in that word). No volume and no number about demand anywhere: unknown keys fail.
import crypto from "node:crypto";

export const NEAR = ["now", "choosing", "learning"];
export const OWN_READING = "own reading, no source yet";
export const SOURCE = /^(own reading, no source yet|(held suggestions|held results page|search console) of a client run, \d{4}-\d{2}-\d{2})$/;
// National brands of the three trades: a family never names a rival.
export const RIVALS = ["zillow", "redfin", "opendoor", "offerpad", "homevestors", "we buy ugly houses", "compass", "keller williams", "coldwell banker", "century 21", "re/max", "remax", "exp realty", "sotheby", "berkshire hathaway", "state farm", "allstate", "geico", "progressive", "northwestern mutual", "new york life", "primerica", "globe life", "mutual of omaha", "prudential", "metlife", "transamerica"];
// Gazetteer names that are ordinary words in a phrase (a hit on any of these is not a town).
const ORDINARY = new Set(["and", "day", "home", "sells", "top", "worth"]);
const KEYS = { file: ["trade", "note", "ownNeeds", "families"], family: ["id", "need", "who", "town", "near", "forms", "audience", "serviceEnds"], form: ["text", "source", "off"] };

export function townFinder(gazetteer) {
  const names = new Set(gazetteer.map((n) => String(n).toLowerCase()));
  return (text) => {
    for (const part of String(text).split(/\{[a-z]+\}/)) {
      const w = part.match(/[a-z']+/g) || [];
      for (let n = 3; n >= 1; n--) for (let i = 0; i + n <= w.length; i++) {
        const g = w.slice(i, i + n).join(" ");
        if (g.length > 2 && names.has(g) && !ORDINARY.has(g)) return g;
      }
    }
    return null;
  };
}

// The same keyed hashes as test-client-names.mjs (client-names-guard.json). null when there is no key or it does not match the list.
export function nameFinder(key, guard) {
  const hmac = (w) => crypto.createHmac("sha256", key).update(w).digest("hex");
  if (!key || hmac("guardcheckword") !== guard.check) return null;
  const names = new Set(guard.names);
  return (text) => (String(text).toLowerCase().match(/\p{L}{3,}/gu) || []).some((w) => names.has(hmac(w)));
}

const oneLine = (s) => typeof s === "string" && s.length >= 10 && s.length <= 140 && !/\n/.test(s) && !/(?!^)\b(?!I\b)[A-Z]/.test(s);

// ctx: { trade (the file name), needs (the trade's intents keys, or null), town (townFinder), isName (nameFinder, or null) }
export function problems(doc, ctx) {
  const out = [];
  const bad = (rule, at, text = "") => out.push({ rule, at, text });
  const keys = (o, level, at) => {
    const extra = Object.keys(o || {}).filter((k) => !KEYS[level].includes(k));
    if (extra.length) bad("key", at, "unknown " + extra.join(","));
  };
  keys(doc, "file", "file");
  if (doc.trade !== ctx.trade) bad("trade", "file", String(doc.trade));
  if (!Array.isArray(doc.families) || !doc.families.length) { bad("forms", "file", "no family"); return out; }
  const ids = new Set(), seen = new Set();
  for (const f of doc.families) {
    const at = f.id || "?";
    keys(f, "family", at);
    if (ids.has(f.id)) bad("family-id", at, "twice");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.id || "")) bad("family-id", at, "not a plain id");
    ids.add(f.id);
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(f.need || "")) bad("need", at, "no need label");
    if (ctx.needs && !ctx.needs.includes(f.need) && !(doc.ownNeeds || []).includes(f.need)) bad("need", at, "not in the trade's table: " + f.need);
    if (!oneLine(f.who)) bad("who", at, "one plain line");
    if (!NEAR.includes(f.near)) bad("near", at, String(f.near));
    if (ctx.isName?.(f.who)) bad("client-name", at, "in who");
    const forms = Array.isArray(f.forms) ? f.forms : [];
    if (forms.length < 1 || forms.length > 4) bad("forms", at, forms.length + " forms");
    for (const x of forms) {
      if (typeof x?.text !== "string" || !x.text.trim()) { bad("forms", at, "a form with no text"); continue; }
      keys(x, "form", at);
      if (x.text.includes("{place}") !== f.town) bad("town", at, x.text);
      const bare = x.text.replace(/\{(service|place)\}/g, " ");
      if (/[{}]/.test(bare)) bad("placeholder", at, x.text);
      if (x.text.length > 80) bad("length", at, x.text);
      const norm = x.text.toLowerCase().replace(/\s+/g, " ").trim();
      if (seen.has(norm)) bad("twice", at, x.text);
      seen.add(norm);
      if (!SOURCE.test(x.source || "")) bad("source", at, x.text);
      if (x.source === OWN_READING && x.off !== true) bad("off", at, "on without a source: " + x.text);
      if (/\breplace(ment)?\b/.test(x.text) && f.serviceEnds !== "repair") bad("repair", at, "only for a service that ends in repair: " + x.text);
      if ("off" in x && x.off !== true) bad("off", at, "off is true or not there: " + x.text);
      if (x.text !== x.text.toLowerCase()) bad("lowercase", at, x.text);
      const town = ctx.town(x.text.toLowerCase());
      if (town) bad("town-name", at, town);
      const rival = RIVALS.find((r) => (" " + norm + " ").includes(" " + r + " "));
      if (rival) bad("rival", at, rival);
      if (ctx.isName?.(bare)) bad("client-name", at, "in a form");
    }
  }
  return out;
}
