// lib-signals.mjs -- BROWSE-LIKE-A-PERSON: the four human signals of lib-reach-engine.mjs (rhythm, dwell, click, idle) are ON by default (HEAD 2026-12-12 13:51).
// PEWP_SIGNALS is a comma list of the ones to keep ("rhythm,click"), or "none" to switch every one off (R5 switches each one).
export const SIGNAL_NAMES = ["rhythm", "dwell", "click", "idle"];
const ALL = { rhythm: true, dwell: true, click: true, idle: true };
export function signalsFromEnv(env = process.env) {
  const v = env.PEWP_SIGNALS;
  if (v === undefined || v === "") return { ...ALL };
  const on = new Set(String(v).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  const out = {};
  for (const n of SIGNAL_NAMES) out[n] = on.has(n);
  return out;
}
