// The engine's typed errors (ENGINE-ERR, owner order ENGINE-11-FIXES "Typed error codes"): one class, one frozen table of the owner's 14 codes.
// Each code has its meaning, whether a retry can help, its likely causes in order, an exact command that confirms a cause, and the fix. The runbook
// docs/product/runbook-audit.md is generated from CODES by scripts/runbook-audit.mjs, so a code cannot exist without a runbook row.
// Never cut error.cause or the stack out of the log file; shorten only what goes on screen.
const NET = "node skills/programmatic-enterprise-web-performance/collector/src/net.mjs status us us2 us3 us4 us5";
const row = (r) => Object.freeze({ ...r, causes: Object.freeze([...r.causes]) });

export const CODES = Object.freeze({
  EXIT_DOWN: row({ meaning: "The SOCKS tunnel of an exit does not answer.", retry: true, causes: ["The tunnel process stopped or never started.", "The exit's VM is off or has no network."], confirm: NET, fix: "Restart that exit's tunnel. If the VM is off, start it, then run the confirm command again." }),
  EXIT_NOT_US: row({ meaning: "The exit's loc or IP is wrong (not the US address the run needs).", retry: false, causes: ["The tunnel points at the wrong machine.", "The VM's IP changed."], confirm: NET, fix: "Restart that exit's tunnel, or update the exit registry if the IP changed." }),
  EDGE_LAUNCH: row({ meaning: "Chrome did not start, or it opened no DevTools port.", retry: true, causes: ["An old Chrome process holds the profile folder.", "The profile folder is locked or damaged.", "The DevTools port is already in use."], confirm: "tasklist /FI \"IMAGENAME eq chrome.exe\"", fix: "Close the old Chrome process of that profile, then start the step again. If the profile folder is damaged, make a fresh seeded profile." }),
  CDP_TIMEOUT: row({ meaning: "A browser call (DevTools protocol) hung until its timeout.", retry: true, causes: ["The tab is busy or frozen on a heavy page.", "The tab sits behind other windows and is throttled.", "The exit is slow."], confirm: NET, fix: "Restart the tab. If every call hangs, restart Chrome and the exit's tunnel." }),
  CDP_CLOSED: row({ meaning: "The DevTools connection dropped.", retry: true, causes: ["Chrome crashed or was closed.", "The tab was closed by the page or by a person."], confirm: "tasklist /FI \"IMAGENAME eq chrome.exe\"", fix: "Start Chrome again, then run the step again." }),
  NAV_TIMEOUT: row({ meaning: "The page did not load in time.", retry: true, causes: ["The exit is slow or its tunnel is half down.", "The site is slow or refuses the visit.", "The wait is set too short for this page."], confirm: NET, fix: "Run the read again once. If it repeats on one exit only, restart that exit's tunnel." }),
  WALL_HELD: row({ meaning: "The wall code ran and the wall stayed. The error carries the wall's kind (from wallKindOf in stage2.mjs).", retry: false, causes: ["A true image-grid or no-checkbox IP-reputation wall.", "The exit's address has a poor name with that site."], confirm: NET, fix: "Record BLOCKED with the kind. Use another exit; never try to solve the wall." }),
  RATE_LIMITED: row({ meaning: "The site answered 429, 403 or 503 and it stayed so after recovery.", retry: true, causes: ["Too many reads from one exit in a short time.", "The site blocks the exit's address."], confirm: NET, fix: "Let the exit rest (the cool-down inside the run), then read again from another exit." }),
  PARSE_EMPTY: row({ meaning: "The page loaded but the parser found no rows.", retry: false, causes: ["The search has no result.", "The page loaded only in part.", "The page shows a wall or a consent screen the parser does not read."], confirm: "Open the same page through the same exit and look for the result list.", fix: "If the page holds results, the parser is wrong: fix the parser. If it holds a wall, treat it as WALL_HELD." }),
  PARSE_CHANGED: row({ meaning: "Known page markers are missing, so the layout probably changed.", retry: false, causes: ["The site changed its layout.", "The page is a different kind of page than the parser expects."], confirm: "Open the same page through the same exit and compare it with the test fixture of that parser.", fix: "Update the parser and its fixture to the new layout, then run its test." }),
  INPUT_MISSING: row({ meaning: "An input file of the step is missing.", retry: false, causes: ["A step before it did not run or failed.", "The file was deleted or never written."], confirm: "Read the step's inputs in pipeline.json and check that each named file is in the run's folder.", fix: "Run the step that writes the file (see the step's inputs in pipeline.json), then run this step again." }),
  OUTPUT_INVALID: row({ meaning: "The step's output failed its schema.", retry: false, causes: ["The step wrote a field of the wrong shape.", "The schema changed and the step did not."], confirm: "Read the schema error in the step's log and open the file it names.", fix: "Fix the step that writes the file, or the schema, so they agree; then run the step again." }),
  AI_OFF: row({ meaning: "An AI step was skipped because the run setting is ai: off.", retry: false, causes: ["The run's position.json sets ai: off."], confirm: "Read the ai setting in position.json of the run.", fix: "None needed: the step took its program path. Set ai on and run the step again to use the AI path." }),
  AI_FAILED: row({ meaning: "An AI step failed. The error carries the kind from lib-model.mjs.", retry: true, causes: ["The model session failed or timed out.", "The model's answer did not pass its check."], confirm: "Read the model error kind in the step's log.", fix: "Run the step again once. If it fails again, set ai: off so the step takes its program path." }),
});

export class EngineError extends Error {
  constructor(code, detail, { cause, exit, step, host } = {}) {
    if (!Object.hasOwn(CODES, code)) throw new Error("EngineError: unknown code " + JSON.stringify(code));
    super(code + (detail ? ": " + detail : ""), cause === undefined ? undefined : { cause });
    this.name = "EngineError";
    this.code = code;
    this.detail = detail;
    this.exit = exit;
    this.step = step;
    this.host = host;
  }
}

// The owner's line: BLOCKED: EXIT_NOT_US us3 loc=CA | unblocks: restart the us3 tunnel
export function blockedLine(err, unblocks) {
  return "BLOCKED: " + [err.code, err.exit, err.detail].filter(Boolean).join(" ") + " | unblocks: " + unblocks;
}
