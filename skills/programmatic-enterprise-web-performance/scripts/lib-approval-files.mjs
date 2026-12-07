// The approval kinds a person signs, the file each signs (a path inside .pewp) and the pipeline step that waits for each. ONE copy: take.mjs reads it to sign an answer
// (the answer's sha256 must equal the sha256 of the file's raw bytes), and lib-run-writer.mjs reads it to send that same file to the run screen before the wait.
export const APPROVAL_FILE = { business: "business.json", seeds: "research/seeds.json", competitors: "research/competitors-proposed.json", "research-cost": "research/research-cost.json", targets: "targets.json", plan: "plan/sitemap.json" };
export const APPROVAL_STEP = { "approve-business": "business", "approve-seeds": "seeds", "approve-competitors": "competitors", "approve-cost": "research-cost", "approve-targets": "targets", "approve-plan": "plan" };
