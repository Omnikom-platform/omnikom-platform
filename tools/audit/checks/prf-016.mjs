// PRF-016 (P2, printed as a WARN): server response time per page against speed.ttfbMs. The spec's number is the median of 5 warm requests.
// The server is never judged from one cold call: a snapshot's one cold request (response.json) says nothing. The page's own later call stands:
// the real-Chrome run of the same snapshot (pages/<slug>/browser-mobile.json vitals.ttfbMs, less the delay that run adds: conditions.latency).
// No later call: SKIP. Over the budget on the later call is a WARN, never a FAIL. Folder mode has no response time: no lines at all.
import { mk } from "../lib/check.mjs";

export const id = "PRF-016";
export const severity = "P2";
export const source = "checklist/performance.md PRF-016";
export const notCovered = ["the median of 5 warm requests (a snapshot holds one later request per page at most)", "route groups (the check judges each snapshot page)", "folder mode: every part (a built folder has no server)"];
const f = mk(id);

export const subjects = (site) => (site.mode === "snapshot" ? site.pageList.map((p) => p.path) : []);

function laterCall(site, p) {
  const run = p.slug ? site.readJson(`pages/${p.slug}/browser-mobile.json`) : null, ms = run?.vitals?.ttfbMs;
  return Number.isFinite(ms) ? Math.max(0, ms - (Number(run.conditions?.latency) || 0)) : null;
}

export function run(site) {
  if (site.mode !== "snapshot") return [];
  const out = [];
  const limit = site.config.speed.ttfbMs;
  for (const p of site.pageList) {
    const ms = laterCall(site, p);
    if (ms === null) { out.push(f.skip(p.path, "not measured: no later call of the page (the server time is never judged from one cold call)")); continue; }
    if (ms > limit) out.push(f.warn(p.path, 1, `budget-exceeded: TTFB ${ms} ms > ${limit} ms on a later call of the page (one later call; the spec number is the median of 5 warm requests)`));
  }
  return out;
}
