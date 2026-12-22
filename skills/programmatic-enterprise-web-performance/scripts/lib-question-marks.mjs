// lib-question-marks.mjs: the marks of what a measure run asked (job MONTHLY-RUN). Each run keeps one mark (a hash) per set of questions in
// measure/<date>/questions.json. When a month's marks differ from the last run's, the parts that hang on them are not compared: a difference made by other
// questions is never called a gain or a loss. Search Console's own tables and field speed do not hang on our questions and are compared as before.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { sittingDir } from "./lib-sitting.mjs";

export const MARKS_FILE = "questions.json";
const NAMES = { targets: "approved targets", seeds: "seeds", questions: "questions asked", promptMap: "prompt map", aiPrompt: "AI prompt", mapPoints: "map points" };
const WHEN_AND_WHO = /^(generatedAt|updatedAt|createdAt|approvedAt|approvedBy|fetchedAt|lockedAt|at|by)$/;
const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")); } catch { return null; } };
// the same content in another order, or approved again, is the same set of questions
const canon = (v) => {
  if (Array.isArray(v)) return "[" + v.map(canon).sort().join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).filter((k) => !WHEN_AND_WHO.test(k)).sort().map((k) => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  return JSON.stringify(v ?? null);
};
const mark = (v) => (v == null || (Array.isArray(v) && !v.length) ? null : crypto.createHash("sha256").update(canon(v), "utf8").digest("hex"));

export function marksOf(pewp, { targets = null, questions = [], promptMapSha = null } = {}) {
  return {
    targets: mark(targets?.present ? targets.clusters.map((c) => [c.primaryQuery, c.queries || [], c.location || null]) : null),
    seeds: mark(read(path.join(pewp, "approved", "seeds.json")) || read(path.join(pewp, "research", "seeds.json"))),
    questions: mark(questions.filter((q) => !q?.promptId).map((q) => (typeof q === "string" ? q : q.question || q))),   // a prompt-map row has its own mark
    promptMap: promptMapSha || null,
    aiPrompt: read(path.join(sittingDir(pewp), "prompt-lock.json"))?.promptHash || null,
    mapPoints: mark(read(path.join(pewp, "captures", "local", "grid", "requests.json"))),
  };
}

export const loadMarks = (runDir) => (runDir ? read(path.join(runDir, MARKS_FILE)) : null);
// the names of the marks that differ; null when the earlier run kept none, so nothing can be said. A set only one of the two runs had is not a change:
// nothing of it can be compared (a first grid, a first prompt map)
export const changedMarks = (before, now) => (before && now ? Object.keys(NAMES).filter((k) => before[k] && now[k] && before[k] !== now[k]) : null);

// the marks only one of the two runs kept: nothing says whether those questions were the same
export const unknownMarks = (before, now) => (before && now ? Object.keys(NAMES).filter((k) => !before[k] !== !now[k]) : []);
export const notSure = (changed, unknown = []) => changed === null || unknown.length > 0;
export const notReadLine = (list) => (list?.length ? `Not read this month, so not compared: ${[...new Set(list)].slice(0, 12).join("; ")}${list.length > 12 ? "; and more" : ""}.` : null);

// which comparisons hang on a changed mark
export function heldBy(changed) {
  const any = (...k) => (changed || []).some((c) => k.includes(c));
  return { rank: any("targets"), ai: any("questions", "aiPrompt"), prompts: any("promptMap", "aiPrompt"), grid: any("mapPoints") };   // new seeds change no question already asked
}

export function marksNote(changed, previousDate, unknown = []) {
  if (changed === null) return `The run of ${previousDate} kept no marks of its questions, so it is not known whether the questions were the same.`;
  const open = unknown.length ? `Only one of the two runs kept a mark of the ${unknown.map((c) => NAMES[c]).join(", ")}, so it is not known whether the questions were the same there.` : null;
  if (!changed.length) return open;
  const held = heldBy(changed), parts = [held.rank && "rank moves", held.ai && "AI answers", held.prompts && "the prompt map", held.grid && "the map grid"].filter(Boolean);
  const said = `Questions changed since ${previousDate} (${changed.map((c) => NAMES[c]).join(", ")}): ${parts.length ? `${parts.join(", ")} are not compared, so no difference there is called a gain or a loss` : "everything keeps being compared"}.`;
  return open ? said + " " + open : said;
}

// takes the held comparisons out of a diff (measure.mjs diffRuns) and says so in diff.questions
export function holdBack(diff, changed, previousDate, unknown = []) {
  const held = heldBy(changed);
  diff.questions = { previousDate, changed, unknown, note: marksNote(changed, previousDate, unknown) };
  if (held.rank) { diff.rankChanges = []; diff.rankGains = []; diff.rankLosses = []; }
  if (held.ai) { diff.aiChanges = []; diff.newCitations = []; diff.lostCitations = []; }
  if (held.prompts && diff.promptMap) diff.promptMap = { baseline: true, note: diff.questions.note };
  if (held.grid) diff.grid = null;
  return diff;
}
