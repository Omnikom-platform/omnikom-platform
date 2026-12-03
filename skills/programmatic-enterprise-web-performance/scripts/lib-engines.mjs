// The engines the skill knows, with the host suffixes each one covers, and the base state directory.
// Split out when the 24 h stop was removed (owner 2026-12-02): the stop machinery and its
// per-engine stop files are gone (a wall is recovered in place by lib-wall-io, never a stop; pace is learned by
// lib-pace, never a cooldown). This registry and the state dir the guard still uses are all that remained.
// Built-ins only; it runs nothing and prints nothing. A host matches a suffix when it equals it or is a subdomain of it.
import os from "node:os";
import path from "node:path";

export const KNOWN_ENGINES = {
  google: ["google.com"],
  bing: ["bing.com"],
  commoncrawl: ["index.commoncrawl.org", "data.commoncrawl.org"],
  chatgpt: ["chatgpt.com"],
  perplexity: ["perplexity.ai"],
  copilot: ["copilot.microsoft.com"],
  linkedin: ["linkedin.com"],
  facebook: ["facebook.com", "fb.com"],
  reddit: ["reddit.com"],
  bbb: ["bbb.org"],
  trustpilot: ["trustpilot.com"],
};

// The base folder for the skill's own run state (the Google per-address guard lives under it). OMNIKOM_STATE_DIR or a
// `dir` argument overrides it; tests pass their own.
export const stateDir = (dir) => dir || process.env.OMNIKOM_STATE_DIR || path.join(os.homedir(), ".claude", "state", "omnikom");
