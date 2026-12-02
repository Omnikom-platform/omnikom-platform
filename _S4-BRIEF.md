# S4 slice brief — AI lane on the new engine (Opus 4.8)
MODEL-REASON: owner order 2026-12-02 15:05 and 15:26 (relayed by HEAD-OF-OPERATIONS_Fable_2026-11-11): the OmniFrame slice-BUILD helpers run on Opus 4.8. This is a slice build, not a mechanical read.

FIRST LINE of your reply: your exact model id. It must be claude-opus-4-8; if not, say "WRONG MODEL: <id>" and STOP.

## Worktree (work ONLY here; do NOT push)
E:/Omnikom Platform/departments/seo-and-audits/builders/s4-ai-lane  (branch check/omniframe/s4-ai-lane, off S1.5 tip 9696ac60)

## Slice (OMNIFRAME-BUILD-LIST S4 + REPLACE-LIST S4)
Wire the ai-ask engine as the AI capture lane feeding ai-import. DONE = ai-ask produces captures the importer reads, proven on ONE live ask.
Contract (REPLACE-LIST S4): the ai-ask step runs skills/programmatic-enterprise-web-performance/scripts/ai-ask-engine.mjs on the "{key} --cwd {skill}" contract; then DELETE skills/programmatic-enterprise-web-performance/scripts/ask-assistants.mjs. Update the 3 step contracts (one is skills/programmatic-enterprise-web-performance/scripts/test-pipeline around line 428, find the other two) to point at ai-ask-engine; update test-ai-oneshot and test-work-browser.

## HARD SCOPE — never edit: the collector/ directory, pipeline.json structure beyond the ai-ask step wiring, scripts/capture-*.mjs. Stay in the ai-* and ask-* scripts + their tests + the 3 step contracts.

## Method
1. Read skills/programmatic-enterprise-web-performance/scripts/ai-ask-engine.mjs and ai-oneshot.mjs and ask-assistants.mjs to learn the engine + the old work-browser path you replace. Memory: ChatGPT ai-ask blocks *conversation-source-dil* and captures from the NDJSON network stream, NOT the DOM. The engine is a SCRIPTED collector path (CDP/network) — it is NOT Claude-in-Chrome and NOT the owner's Edge. NEVER use Claude-in-Chrome or the owner's browser.
2. Test FIRST, seen RED: update test-ai-oneshot / test-work-browser (and add one) to assert the ai-ask step runs ai-ask-engine.mjs and its output is a capture ai-import reads. Watch them fail for the right reason before you wire.
3. Wire the step to ai-ask-engine.mjs; delete ask-assistants.mjs; update the 3 step contracts. node --check everything.
4. The ONE live ask is heavy (a browser): queue it through  node "$HOME/.claude/scripts/heavy.mjs" --wait-min 120 --label s4-ai-live -- <your ai-ask-engine command> > <resultfile> 2>&1 , and STAY ALIVE with a Monitor until-loop on <resultfile> until it finishes. Read the real output; if the engine is bot-walled or 429s, record that honestly (BLOCKED + what unblocks) — do NOT bypass a wall. One 429 per host = stop that host.
5. STOP before any push. Report: model id, what you wired, the 3 contracts updated, tests + their output (red then green), the live-ask result pasted, git diff --stat.