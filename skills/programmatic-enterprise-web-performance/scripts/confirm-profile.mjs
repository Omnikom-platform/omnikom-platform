// confirm-profile.mjs (PROFILE-CONFIRM, beta round 1 job 2): staff confirm, once per place, the Google business profile the collector found.
//   node confirm-profile.mjs <pewp> --check
//     the pipeline step confirm-profile (after collect-maps): reads position.json (the places) and approved/profile.json (the answers so far). Every place with no answer
//     gets one line "NEEDS-INPUT confirm-profile: place <id> ..." (the profile found, the question) and the step ends 3 (WAITING). All answered: exit 0, approved/profile.json is complete.
//     A business whose position already rules the listing out (rule profile-none) is asked nothing.
//   node confirm-profile.mjs <pewp> --place <id> --answer yes|no|none [--link <url>] --by <staff>
//     the staff answer: yes = the found profile is right; no = it is not (--link gives the right one; no link = the place has none); none = the place has no profile.
//     Writes approved/profile.json (the answer, who, when) and the place's profile in position.json (a link or none: the rules of lib-position.mjs read it).
//     Exit 2 with "REFUSED: <reason>" and nothing written: a missing --by, an unknown place, an answer that is not yes/no/none, a link that is not a Maps or profile link, a link with yes or none.
// Only the profile collect-maps already holds (captures/local/profile.json) is shown: nothing is fetched. The question text lives in schemas/profile-inputs.json (position.place, profileText).
import fs from "node:fs";
import path from "node:path";
import { isMain } from "./lib-main.mjs";
import { loadContract } from "./profile-inputs.mjs";
import { halvesOf } from "./lib-halves.mjs";

export const LINK = /^https:\/\/(www\.google\.com\/maps|maps\.google\.com|maps\.app\.goo\.gl|goo\.gl\/maps|g\.page|business\.google\.com)([/?#]|$)/;
class Refused extends Error {}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch { return null; } };
const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const t = f + ".tmp"; fs.writeFileSync(t, JSON.stringify(o, null, 1) + "\n"); fs.renameSync(t, f); };
const approvedFile = (pewp) => path.join(pewp, "approved", "profile.json");
const placesOf = (pos) => { const p = pos && typeof pos === "object" ? (pos.position && typeof pos.position === "object" ? pos.position : pos) : null; return p && Array.isArray(p.places) ? p.places.filter((x) => x && x.id) : []; };

// the profile the collector found, if it read one (state read); it is offered to a branch only
export function foundProfile(pewp) {
  const j = readJson(path.join(pewp, "captures", "local", "profile.json"));
  if (!j || (j.state && j.state !== "read") || !j.name) return null;
  return { name: j.name, address: j.address || null, link: j.profileUrl || null };
}
const offeredTo = (pewp, place) => (place.kind === "branch" && foundProfile(pewp) ? foundProfile(pewp) : null);

function questionText() {
  try { return String(loadContract().rows.find((r) => r.id === "position.place")?.question?.profileText || "Is this the right one?"); } catch { return "Is this the right one?"; }
}

function check(pewp) {
  const pos = readJson(path.join(pewp, "position.json")), places = placesOf(pos);
  if (!pos) { console.log("BLOCKED: position.json not found | unblocks: answer the position questions first"); return 3; }
  const done = { ...(readJson(approvedFile(pewp)) || {}), complete: true };
  done.answers = done.answers || {};
  if (!places.length) { writeJson(approvedFile(pewp), done); console.log("confirm-profile: no places in position.json, nothing to confirm"); return 0; }
  const hv = halvesOf(pewp, ["listing"]).halves.listing;
  if (!hv.on && !hv.blocked) { writeJson(approvedFile(pewp), done); console.log("confirm-profile: the listing half is off (" + hv.line + "), nothing to confirm"); return 0; }
  // no listing was read at all (the reader is off, or it was walled): there is nothing to confirm, nobody is asked and nothing is claimed (HEAD 2026-12-23 3:28 AM)
  const open = (p) => !done.answers[p.id] || done.answers[p.id].by === "rule";
  if (!foundProfile(pewp) && places.some(open)) {
    for (const p of places.filter(open)) done.answers[p.id] = { answer: "not sure", link: null, by: "rule", why: "no listing was read", at: new Date().toISOString() };
    writeJson(approvedFile(pewp), done); console.log("confirm-profile: not sure: no listing was read; no profile is claimed (" + places.length + " places)"); return 0;
  }
  const left = places.filter(open);
  if (!left.length) { writeJson(approvedFile(pewp), done); console.log("confirm-profile: every place has an answer (" + places.length + ")"); return 0; }
  const q = questionText().replace(/\s+/g, " ");
  for (const p of left) {
    const f = offeredTo(pewp, p), where = [p.kind, p.city + ", " + p.state, p.address].filter(Boolean).join(", ");
    const found = f ? "Profile found: " + [f.name, f.address, f.link || "no link"].filter(Boolean).join(", ") + "." : "No profile was found for this place.";
    console.log("NEEDS-INPUT confirm-profile: place " + p.id + " (" + where + "). " + found + " " + q + " Answer: node scripts/confirm-profile.mjs <pewp> --place " + p.id + " --answer yes|no|none [--link <url>] --by <name>");
  }
  return 3;
}

function answer(pewp, f) {
  const place = f.place, ans = f.answer, by = typeof f.by === "string" ? f.by.trim() : "", link = typeof f.link === "string" ? f.link.trim() : null;
  if (!place || place === true) throw new Refused("--place <id> is needed");
  if (!["yes", "no", "none"].includes(ans)) throw new Refused("--answer must be yes, no or none (got " + JSON.stringify(ans) + ")");
  if (!by) throw new Refused("--by <staff name> is needed: an answer without a name is not recorded");
  if (f.link !== undefined && !link) throw new Refused("--link needs a value");
  if (link && ans !== "no") throw new Refused("a link goes only with --answer no (the right profile when the found one is not)");
  if (link && !LINK.test(link)) throw new Refused("the link " + link + " is not a Google Maps or business profile link");
  const posFile = path.join(pewp, "position.json"), pos = readJson(posFile), places = placesOf(pos), row = places.find((p) => p.id === place);
  if (!row) throw new Refused("place " + place + " is not in position.json (" + (places.map((p) => p.id).join(", ") || "no places") + ")");
  const found = offeredTo(pewp, row);
  if (ans === "yes" && !(found && found.link)) throw new Refused("no profile with a link was found for place " + place + ": answer no with --link, or none");
  const profile = ans === "yes" ? found.link : ans === "no" && link ? link : "none";
  row.profile = profile;
  const ap = readJson(approvedFile(pewp)) || {};
  ap.answers = { ...(ap.answers || {}), [place]: { answer: ans, link: ans === "yes" ? found.link : link, offered: !!found, by, at: new Date().toISOString() } };
  delete ap.complete;
  writeJson(posFile, pos);
  writeJson(approvedFile(pewp), ap);
  console.log("ANSWER WRITTEN place " + place + ": " + ans + " (profile " + profile + ") by " + by);
  return 0;
}

function cli(argv) {
  if (argv.includes("--help")) { console.log("usage: node confirm-profile.mjs <pewp> --check | node confirm-profile.mjs <pewp> --place <id> --answer yes|no|none [--link <url>] --by <staff>"); return 0; }
  const f = {}; let pewp = null;
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a === "--check") f.check = true; else if (a.startsWith("--")) { const nx = argv[i + 1]; f[a.slice(2)] = nx === undefined || nx.startsWith("--") ? true : (i++, nx); } else if (!pewp) pewp = a; }
  if (!pewp) throw new Refused("the run folder (<pewp>) is needed first");
  return f.check ? check(pewp) : answer(pewp, f);
}

if (isMain(import.meta.url)) {
  try { process.exitCode = cli(process.argv.slice(2)); } catch (e) {
    if (e instanceof Refused) { console.log("REFUSED: " + e.message); process.exitCode = 2; } else { console.error(e.stack || String(e)); process.exitCode = 1; }
  }
}
