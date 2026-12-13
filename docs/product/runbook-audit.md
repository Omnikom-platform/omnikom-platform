# Audit engine runbook

This file is generated from CODES in skills/programmatic-enterprise-web-performance/collector/src/errors.mjs by scripts/runbook-audit.mjs --write. Do not edit it by hand: edit the table, then run --write. A test fails if a code has no row here or a row has no code.

## EXIT_DOWN

Meaning: The SOCKS tunnel of an exit does not answer.

Retry can help: yes

Likely causes, in order:
1. The tunnel process stopped or never started.
2. The exit's VM is off or has no network.

Confirm: node skills/programmatic-enterprise-web-performance/collector/src/net.mjs status us us2 us3 us4 us5

Fix: Restart that exit's tunnel. If the VM is off, start it, then run the confirm command again.

## EXIT_NOT_US

Meaning: The exit's loc or IP is wrong (not the US address the run needs).

Retry can help: no

Likely causes, in order:
1. The tunnel points at the wrong machine.
2. The VM's IP changed.

Confirm: node skills/programmatic-enterprise-web-performance/collector/src/net.mjs status us us2 us3 us4 us5

Fix: Restart that exit's tunnel, or update the exit registry if the IP changed.

## EDGE_LAUNCH

Meaning: Chrome did not start, or it opened no DevTools port.

Retry can help: yes

Likely causes, in order:
1. An old Chrome process holds the profile folder.
2. The profile folder is locked or damaged.
3. The DevTools port is already in use.

Confirm: tasklist /FI "IMAGENAME eq chrome.exe"

Fix: Close the old Chrome process of that profile, then start the step again. If the profile folder is damaged, make a fresh seeded profile.

## CDP_TIMEOUT

Meaning: A browser call (DevTools protocol) hung until its timeout.

Retry can help: yes

Likely causes, in order:
1. The tab is busy or frozen on a heavy page.
2. The tab sits behind other windows and is throttled.
3. The exit is slow.

Confirm: node skills/programmatic-enterprise-web-performance/collector/src/net.mjs status us us2 us3 us4 us5

Fix: Restart the tab. If every call hangs, restart Chrome and the exit's tunnel.

## CDP_CLOSED

Meaning: The DevTools connection dropped.

Retry can help: yes

Likely causes, in order:
1. Chrome crashed or was closed.
2. The tab was closed by the page or by a person.

Confirm: tasklist /FI "IMAGENAME eq chrome.exe"

Fix: Start Chrome again, then run the step again.

## NAV_TIMEOUT

Meaning: The page did not load in time.

Retry can help: yes

Likely causes, in order:
1. The exit is slow or its tunnel is half down.
2. The site is slow or refuses the visit.
3. The wait is set too short for this page.

Confirm: node skills/programmatic-enterprise-web-performance/collector/src/net.mjs status us us2 us3 us4 us5

Fix: Run the read again once. If it repeats on one exit only, restart that exit's tunnel.

## WALL_HELD

Meaning: The wall code ran and the wall stayed. The error carries the wall's kind (from wallKindOf in stage2.mjs).

Retry can help: no

Likely causes, in order:
1. A true image-grid or no-checkbox IP-reputation wall.
2. The exit's address has a poor name with that site.

Confirm: node skills/programmatic-enterprise-web-performance/collector/src/net.mjs status us us2 us3 us4 us5

Fix: Record BLOCKED with the kind. Use another exit; never try to solve the wall.

## RATE_LIMITED

Meaning: The site answered 429, 403 or 503 and it stayed so after recovery.

Retry can help: yes

Likely causes, in order:
1. Too many reads from one exit in a short time.
2. The site blocks the exit's address.

Confirm: node skills/programmatic-enterprise-web-performance/collector/src/net.mjs status us us2 us3 us4 us5

Fix: Let the exit rest (the cool-down inside the run), then read again from another exit.

## PARSE_EMPTY

Meaning: The page loaded but the parser found no rows.

Retry can help: no

Likely causes, in order:
1. The search has no result.
2. The page loaded only in part.
3. The page shows a wall or a consent screen the parser does not read.

Confirm: Open the same page through the same exit and look for the result list.

Fix: If the page holds results, the parser is wrong: fix the parser. If it holds a wall, treat it as WALL_HELD.

## PARSE_CHANGED

Meaning: Known page markers are missing, so the layout probably changed.

Retry can help: no

Likely causes, in order:
1. The site changed its layout.
2. The page is a different kind of page than the parser expects.

Confirm: Open the same page through the same exit and compare it with the test fixture of that parser.

Fix: Update the parser and its fixture to the new layout, then run its test.

## INPUT_MISSING

Meaning: An input file of the step is missing.

Retry can help: no

Likely causes, in order:
1. A step before it did not run or failed.
2. The file was deleted or never written.

Confirm: Read the step's inputs in pipeline.json and check that each named file is in the run's folder.

Fix: Run the step that writes the file (see the step's inputs in pipeline.json), then run this step again.

## OUTPUT_INVALID

Meaning: The step's output failed its schema.

Retry can help: no

Likely causes, in order:
1. The step wrote a field of the wrong shape.
2. The schema changed and the step did not.

Confirm: Read the schema error in the step's log and open the file it names.

Fix: Fix the step that writes the file, or the schema, so they agree; then run the step again.

## AI_OFF

Meaning: An AI step was skipped because the run setting is ai: off.

Retry can help: no

Likely causes, in order:
1. The run's position.json sets ai: off.

Confirm: Read the ai setting in position.json of the run.

Fix: None needed: the step took its program path. Set ai on and run the step again to use the AI path.

## AI_FAILED

Meaning: An AI step failed. The error carries the kind from lib-model.mjs.

Retry can help: yes

Likely causes, in order:
1. The model session failed or timed out.
2. The model's answer did not pass its check.

Confirm: Read the model error kind in the step's log.

Fix: Run the step again once. If it fails again, set ai: off so the step takes its program path.
