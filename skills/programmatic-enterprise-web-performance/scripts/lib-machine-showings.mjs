// lib-machine-showings.mjs: showings that look like a machine's, not people's (HEAD 2026-12-22; shared by RETURN-LOOP, PHRASE-WORTH and COLLECTOR).
// The rules and their numbers were drawn from ONE client's own export (the only one held), so nothing here is proven on another client.
// Take the place out of each phrase; look at a wording that comes with MIN_PLACES or more different places and 0 clicks in all of them.
// - Day and device held (byDay): it "looks automated" when DESKTOP_SHARE of its showings are on desktop and it is seen on DAYS_SHARE of the days from its
//   first to its last showing. Fewer than MIN_DAYS_JUDGED days count as MIN_DAYS_JUDGED, so a wording seen on a few days is never judged on those alone.
// - Only totals held: at least MIN_MIDDLE_SHOWINGS showings in the middle place, and counts so alike that ALIKE_SHARE of them lie within ALIKE_SPREAD of
//   it: people in places of very different size do not search the same number of times. This is the weaker sign and says so.
// Both are inferences, never a proof. Such showings are not proven demand: the caller keeps them in their own list, never deletes them, and never raises
// or lowers a page on them alone.
import { gazetteer } from "./lib-text.mjs";
import { US_STATE_CODES } from "./research-lib.mjs";

export const MIN_PLACES = 4;
export const MIN_MIDDLE_SHOWINGS = 10;
export const ALIKE_SHARE = 2 / 3; // at least 2 of 3 (3 of 4 lost the family to one more stray count)
export const ALIKE_SPREAD = 0.25; // within a quarter of the middle one
export const DESKTOP_SHARE = 0.95;
export const DAYS_SHARE = 0.5;
export const MIN_DAYS_JUDGED = 14; // the reviewer's floor, not an owner number: at least 7 days seen

const words = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/['’]/g, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const AROUND = new Set("north south east west northern southern central downtown greater point".split(" ")); // words that belong to the place after them
const AFTER = new Set("area county".split(" "));
const LEAD = new Set("in near".split(" "));

// a phrase taken apart: {wording, place}; place "" when it names none
export function splitPlace(phrase, { country = "US", locale = "en-US" } = {}) {
  const w = words(phrase), gaz = gazetteer(country, { locale }), codes = new Set(Object.values(US_STATE_CODES)), used = new Array(w.length).fill(false);
  for (let i = 0; i < w.length;) {
    let n = Math.min(gaz.max, w.length - i);
    for (; n >= 1; n--) { const k = w.slice(i, i + n).join(" "); if (gaz.set.has(k) || Object.hasOwn(US_STATE_CODES, k)) break; }
    if (!n) { i++; continue; }
    for (let k = i; k < i + n; k++) used[k] = true;
    i += n;
  }
  for (let i = w.length - 1; i > 0; i--) if (!used[i] && codes.has(w[i]) && used[i - 1]) used[i] = true; // "fresno ca"
  for (let i = w.length - 2; i >= 0; i--) if (!used[i] && used[i + 1] && AROUND.has(w[i])) used[i] = true;
  for (let i = 1; i < w.length; i++) if (!used[i] && used[i - 1] && AFTER.has(w[i])) used[i] = true;
  const place = w.filter((_, i) => used[i]).join(" ");
  const wording = w.filter((x, i) => !used[i] && !(place && LEAD.has(x) && used[i + 1])).join(" ");
  return { wording, place };
}

const median = (list) => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// byDay rows [{query, day, device, impressions, clicks}] -> wording -> {places, days, desktop, showings, clicks}
function daysByWording(byDay, split) {
  const out = new Map();
  for (const r of byDay) {
    const { wording, place } = split(r.query);
    if (!place || !wording || !(r.impressions > 0)) continue;
    const f = out.get(wording) || out.set(wording, { places: new Set(), days: new Set(), desktop: 0, showings: 0, clicks: 0 }).get(wording);
    f.places.add(place); f.days.add(r.day); f.showings += r.impressions; f.clicks += r.clicks || 0;
    if (String(r.device).toUpperCase() === "DESKTOP") f.desktop += r.impressions;
  }
  return out;
}

// rows [{query, impressions, clicks}] of one export, byDay: its rows by day and device, or null when only totals are held -> the families that look
// automated, biggest first: {wording, basis: "day and device" | "totals only", places: [{place, phrases, showings, clicks}], counts, showings, why, ...}
export function looksAutomated(rows, { byDay = null, ...opts } = {}) {
  const seen = new Map(), split = (q) => seen.get(q) || seen.set(q, splitPlace(q, opts)).get(q);
  const daily = byDay?.length ? daysByWording(byDay, split) : null;
  const families = new Map();
  for (const r of rows || []) {
    const { wording, place } = split(r.query);
    if (!place || !wording) continue;
    const places = families.get(wording) || families.set(wording, new Map()).get(wording);
    const p = places.get(place) || places.set(place, { place, phrases: [], showings: 0, clicks: 0 }).get(place);
    p.phrases.push(r.query); p.showings += r.impressions || 0; p.clicks += r.clicks || 0;
  }
  const out = [];
  for (const [wording, map] of families) {
    const places = [...map.values()].sort((a, b) => b.showings - a.showings || a.place.localeCompare(b.place));
    if (places.length < MIN_PLACES || places.some((p) => p.clicks > 0)) continue;
    const counts = places.map((p) => p.showings), middle = median(counts), showings = counts.reduce((a, b) => a + b, 0);
    if (daily) {
      const d = daily.get(wording);
      if (!d || d.places.size < MIN_PLACES || d.clicks > 0) continue;
      const days = [...d.days].sort(), span = Math.max(MIN_DAYS_JUDGED, Math.round((Date.parse(days.at(-1)) - Date.parse(days[0])) / 864e5) + 1), desktop = d.desktop / d.showings;
      if (desktop < DESKTOP_SHARE || days.length < span * DAYS_SHARE) continue;
      out.push({ wording, basis: "day and device", places, counts, showings, desktop, daysSeen: days.length, daysJudged: span,
        why: "looks automated, not proven: the same wording with " + counts.length + " different places, no click in any, " + Math.floor(desktop * 100) + "% on desktop, seen on " + days.length + " of " + span + " days" });
      continue;
    }
    const alike = counts.filter((n) => Math.abs(n - middle) <= middle * ALIKE_SPREAD).length;
    if (middle < MIN_MIDDLE_SHOWINGS || alike < counts.length * ALIKE_SHARE - 1e-9) continue;
    out.push({ wording, basis: "totals only", places, counts, showings, middle, alike,
      why: "looks automated, not proven: the same wording with " + counts.length + " different places, no click in any, " + alike + " of " + counts.length + " counts within " + ALIKE_SPREAD * 100 + "% of the middle count " + middle + " (weaker sign: totals only)" });
  }
  return out.sort((a, b) => b.showings - a.showings || a.wording.localeCompare(b.wording));
}
// the phrases of those families, to keep out of any sum
export const automatedPhrases = (families) => new Set(families.flatMap((f) => f.places.flatMap((p) => p.phrases)));
