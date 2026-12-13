// The one "am I the script node was started with?" check for every CLI of this skill (scripts/, fixtures/, checks-builtin/).
// Usage: import { isMain } from "./lib-main.mjs";  if (isMain(import.meta.url)) main();
// Why one copy: started through a junction or a symlink (a linked skill folder), process.argv[1] keeps the LINK path while
// import.meta.url is the REAL file, so a plain === (also lower-cased, also after path.resolve) is false, main() never runs and the
// script exits 0 with no output: a gate run that way "passes" (measured: ~/.claude/reference/windows-scripting.md rule 21, probe p11).
// Real paths on BOTH sides (the script's own path is resolved too, in case it was itself loaded through a link), compared
// case-insensitively on Windows; only when realpath throws, the lower-cased path.resolve compare. scripts/test-main.mjs runs every
// CLI through a junction and fails if any file stops answering, or carries its own copy of this check.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const norm = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
export function isMain(importMetaUrl) {
  if (!process.argv[1]) return false;
  const me = fileURLToPath(importMetaUrl), arg = path.resolve(process.argv[1]);
  try { return norm(fs.realpathSync(arg)) === norm(fs.realpathSync(me)); }
  catch { return norm(arg) === norm(me); }
}

// SNAPWALL (kept in lib-main.mjs, not in lib-snapwall.mjs: live-target.mjs needs it and a protected test copies only a fixed list of helpers; lib-main has no imports, so no cycle): is a snapshot folder a WALLED one, and the BLOCKED line for it.
export const WALL_CODES = new Set([403, 429, 503]);
export const readJson = (p, fsx = fs) => { try { return JSON.parse(String(fsx.readFileSync(p, "utf8")).replace(/^﻿/, "")); } catch { return null; } };
export function snapshotWalled(dir, fsx = fs) {
  const site = readJson(path.join(dir, "_site.json"), fsx);
  if (!site) return null;
  if (site.walled) return { status: site.walled.status, text: site.walled.text || "", why: "_site.json says walled" };
  const first = (site.pages || []).find((p) => p.slug === "home") || (site.pages || [])[0];
  if (first && WALL_CODES.has(Number(first.status))) return { status: Number(first.status), text: "", why: "the home page was saved with status " + first.status };
  const resp = readJson(path.join(dir, "pages", "home", "response.json"), fsx);
  if (resp && WALL_CODES.has(Number(resp.status))) return { status: Number(resp.status), text: "", why: "pages/home/response.json has status " + resp.status };
  return null;
}
export const wallLine = (w, host, tried = []) => "BLOCKED: WALLED " + w.status + " " + host + ": " + String(w.text || w.kind || "").replace(/\s+/g, " ").slice(0, 80) + " (tried " + (tried.length ? tried.map((x) => x.path + " " + x.status).join(", ") : "nothing else") + ") | unblocks: read the site by the US exit and the real Edge, or ask the site's owner to allow our address";

// CHROME-SWAP (owner 2026-12-13 19:30): every audit browser is Google Chrome on a profile signed into no account. Kept here (no imports) for the same reason as above.
// chromeExe: CHROME_PATH, then the installed Chrome; never Edge. exists is a test seam.
export function chromeExe(env = process.env, exists = (p) => fs.existsSync(p)) {
  const local = env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe") : null;
  const found = [env.CHROME_PATH, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe", local]
    .filter((p) => p && !/msedge/i.test(p)).find((p) => exists(p));
  if (!found) throw new Error("chrome.exe not found (set CHROME_PATH): no browser opened");
  return found;
}
// seedPreferences: a fresh Chrome profile never lets the laptop's place leak: Default/Preferences blocks geolocation (2) before the first launch. An existing file is kept.
export function seedPreferences(dir) {
  const pf = path.join(dir, "Default", "Preferences");
  fs.mkdirSync(path.dirname(pf), { recursive: true });
  if (!fs.existsSync(pf)) fs.writeFileSync(pf, JSON.stringify({ profile: { default_content_setting_values: { geolocation: 2 } } }), "utf8");
}
// true when the profile folder's Local State shows a browser-level sign-in (an account name, a gaia id, an Edge account type or signed=true on any profile entry).
// It never returns or prints an account name.
export function signedInAccount(dir, fsx = fs) {
  const ls = readJson(path.join(dir, "Local State"), fsx);
  const cache = ls && ls.profile && ls.profile.info_cache;
  if (!cache || typeof cache !== "object") return false;
  return Object.values(cache).some((e) => !!e && typeof e === "object" && (!!e.user_name || !!e.gaia_id || e.edge_account_type !== undefined || e.signed === true));
}
