// The draft-to-final rule of the client's report: a final copy is made only when a named member of staff has signed the draft it covers.
// The sign is the file <pewp>/approved/report-sign.json { by, at, draft, draftSha256 }. It is written only by a person who runs
// analysis-copy.mjs with --sign-by "<name>" after reading the draft; no pipeline step passes that flag, and nothing here signs for anyone.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
/** A report that is held or written again may not lie where it is sent from: the older copies of the run (html, pdf, numbers sheet) move from client-copy/ to internal/withdrawn/. Nothing is deleted. Returns the names that could not be moved. */
export function withdrawCopies(pewp) {
  const from = path.join(pewp, "client-copy"), to = path.join(pewp, "internal", "withdrawn"), stuck = [];
  let names = []; try { names = fs.readdirSync(from).filter((f) => /\.(html|pdf|tsv)$/i.test(f)); } catch { return stuck; }
  for (const f of names) { try { fs.mkdirSync(to, { recursive: true }); fs.renameSync(path.join(from, f), path.join(to, f)); } catch { stuck.push(f); } }
  return stuck;
}

export const signFile = (pewp) => path.join(pewp, "approved", "report-sign.json");

/** null when the name is on the fixed list <wordsDir>/signers.json (staff first names, nothing else), else the usage line that names the file. */
export function signerProblem(by, wordsDir) {
  let list; try { list = JSON.parse(fs.readFileSync(path.join(wordsDir, "signers.json"), "utf8").replace(/^\uFEFF/, "")).signers; } catch { return "client-copy/signers.json is missing or not JSON"; }
  if (!Array.isArray(list) || !list.length) return "client-copy/signers.json has no signers";
  return list.includes(String(by).trim()) ? null : "--sign-by takes a name from client-copy/signers.json (" + list.join(", ") + ")";
}

/** Writes the sign for this draft; returns the record. The name must be a text. */
export function writeSign(pewp, { by, draftName, draftHtml }) {
  const rec = { by: String(by).trim(), at: new Date().toISOString(), draft: draftName, draftSha256: sha256(draftHtml) };
  fs.mkdirSync(path.dirname(signFile(pewp)), { recursive: true });
  fs.writeFileSync(signFile(pewp), JSON.stringify(rec, null, 1) + "\n");
  return rec;
}

/** null when a staff sign covers exactly this draft, else the one STOP line. */
export function signProblem(pewp, draftHtml) {
  const f = signFile(pewp);
  if (!fs.existsSync(f)) return "STOP: no staff sign: a person reads the draft and runs analysis-copy.mjs with --sign-by \"<name>\" first";
  let s; try { s = JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch { return "STOP: the staff sign is not JSON"; }
  if (!s || typeof s.by !== "string" || !s.by.trim() || typeof s.draftSha256 !== "string") return "STOP: the staff sign has no name or no draft hash";
  if (s.draftSha256 !== sha256(draftHtml)) return "STOP: the staff sign does not cover this draft: the draft changed after it was signed";
  return null;
}
