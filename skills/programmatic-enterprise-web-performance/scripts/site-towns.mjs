// site-towns.mjs: write <run folder>/site-towns.json, the towns of the client's current site, from a folder of its town pages or from a list
// (job PHRASE-WORTH; lib-phrase-worth.mjs uses it instead of the form's towns when it is newer than the form's approval).
//   node site-towns.mjs <.pewp> --folder <dir> | --list <file: "City, ST", page address or page name per line> [--at YYYY-MM-DD] [--source "..."] [--state CA]
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { gazetteer } from "./lib-text.mjs";
import { US_STATE_CODES, placesOf } from "./research-lib.mjs";

const CODES = new Set(Object.values(US_STATE_CODES));
const AREA_FOLDER = /area|town|cit(y|ies)|communit|neighbou?rhood|location/i;
const words = (s) => String(s ?? "").toLowerCase().replace(/['\u2019]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const title = (s) => s.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const jread = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return null; } };

// pages that may carry a town's name and are no town page: about, the team (people are called Madison), a blog
const NO_TOWN_FOLDER = /^(our-|the-)?(about|team|people|staff|authors?|blog|news|posts?|articles?|stories|insights|tags?|categor(y|ies)|testimonials?|reviews?)(-us)?$/i;

const parted = (name) => { const w = words(name); return w.length > 1 && CODES.has(w[w.length - 1]) ? { w: w.slice(0, -1), state: w[w.length - 1] } : { w, state: null }; };
// the town a page name ends with -> { city, state | null } | null. trail: the folders above it, areas: it sits in a folder of towns. Without a state code a
// gazetteer name alone is not enough: the form must name the town, or the words before it say a place ("in", "near"), or it is the whole name in a folder of towns.
function townOfName(name, { known, gaz, trail, areas }) {
  const { w, state } = parted(name), trailed = [...trail, name], noTown = trailed.some((x) => NO_TOWN_FOLDER.test(x)) || /^\d/.test(w[0] || "");
  for (let i = 0; i < w.length; i++) {
    const city = w.slice(i).join(" ");
    if (known.has(city) || (!noTown && gaz.set.has(city) && (state || ["in", "near"].includes(w[i - 1]) || (i === 0 && areas)))) return { city, state };
  }
  return null;
}
// pages: [{ trail: [folder names], time }], a page's own name last. A folder of towns: it is called so ("areas"), or two or more of its pages and more than half
// of them are named after a town ("/buy/visalia/", "/sell/visalia/"), whatever the folder is called.
function townsOfPages(pages, { known, gaz }) {
  const under = new Map(); // folder -> the names in it
  for (const { trail } of pages) trail.forEach((name, i) => { const dir = trail.slice(0, i).join("/"); under.set(dir, (under.get(dir) || new Set()).add(name)); });
  const townFolders = new Set([...under].filter(([, names]) => { const n = [...names].filter((x) => { const c = parted(x).w.join(" "); return known.has(c) || gaz.set.has(c); }).length; return n >= 2 && n > names.size / 2; }).map(([dir]) => dir));
  return pages.flatMap(({ trail, time }) => trail.map((name, i) => {
    const above = trail.slice(0, i), dir = above.join("/");
    return { town: townOfName(name, { known, gaz, trail: above, areas: townFolders.has(dir) || AREA_FOLDER.test(above.at(-1) || "") }), time };
  }));
}
// a saved snapshot names a page's folder by its whole address: "buy__visalia" is /buy/visalia/
function walk(dir, depth = 0, out = [], above = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name.startsWith("_") || e.name === "node_modules") continue;
    const full = path.join(dir, e.name), name = e.isDirectory() ? e.name : e.name.replace(/\.[a-z0-9]+$/i, "");
    const trail = [...above, ...name.split("__").filter(Boolean)];
    if (name !== "index") out.push({ full, trail });
    if (e.isDirectory() && depth < 4) walk(full, depth + 1, out, trail);
  }
  return out;
}

export function writeSiteTowns(pewp, { folder = null, list = null, at = null, source = null, state = null } = {}) {
  if (!folder === !list) throw new Error("give one of --folder and --list");
  const business = jread(path.join(pewp, "approved", "business.json")) || jread(path.join(pewp, "business.json")) || {};
  const form = placesOf(business).map((p) => String(p).split(",").map((x) => x.trim()));
  const known = new Set(form.map(([c]) => words(c).join(" ")));
  const home = String(state || form.find(([, s]) => s)?.[1] || "").toLowerCase() || null;
  const gaz = gazetteer("US", { locale: "en-US" });
  const found = new Map(); // "City, ST" -> newest time of a page that names it
  const add = (t, time) => { if (!t) return; const st = t.state || home, label = title(t.city) + (st ? ", " + st.toUpperCase() : ""); found.set(label, Math.max(found.get(label) || 0, time)); };
  let pages = [];
  if (folder) { const top = path.basename(path.resolve(folder)); pages = walk(folder).map((p) => ({ trail: AREA_FOLDER.test(top) ? [top, ...p.trail] : p.trail, time: fs.statSync(p.full).mtimeMs })); }
  else {
    const time = fs.statSync(list).mtimeMs;
    for (const line of fs.readFileSync(list, "utf8").split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
      const pair = /^([^/]+?),\s*([A-Za-z]{2})$/.exec(line);
      if (pair) add({ city: words(pair[1]).join(" "), state: pair[2].toLowerCase() }, time);
      else pages.push({ trail: line.replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/)[0].split("/").filter(Boolean).map((part) => part.replace(/\.[a-z0-9]+$/i, "")), time });
    }
  }
  for (const p of townsOfPages(pages, { known, gaz })) add(p.town, p.time);
  if (!found.size) throw new Error("no town page found in " + (folder || list) + ": site-towns.json is not written");
  const doc = { at: at || day(Math.max(...found.values())), source: source || (folder ? "town pages in the folder " + path.basename(folder) : "the list " + path.basename(list)), towns: [...found.keys()].sort() };
  fs.mkdirSync(pewp, { recursive: true });
  fs.writeFileSync(path.join(pewp, "site-towns.json"), JSON.stringify(doc, null, 1) + "\n");
  return doc;
}

if (isMain(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k) => (a.includes(k) ? a[a.indexOf(k) + 1] : null);
  if (!a[0] || a[0].startsWith("--") || a.includes("--help")) { console.log('usage: node site-towns.mjs <run folder: .pewp> --folder <dir> | --list <file> [--at YYYY-MM-DD] [--source "..."] [--state CA]'); process.exit(a.includes("--help") ? 0 : 2); }
  try {
    const d = writeSiteTowns(path.resolve(a[0]), { folder: opt("--folder"), list: opt("--list"), at: opt("--at"), source: opt("--source"), state: opt("--state") });
    console.log("SITE TOWNS: " + d.towns.length + " towns (" + d.source + ", " + d.at + "): " + d.towns.join("; "));
  } catch (e) { console.log("BLOCKED site-towns: " + e.message); process.exit(1); }
}
