# Where things stand

**NOW (owner, 2026-12-04): the internal beta first, on staging, with real clients; then a clean port to production. The internal clients dashboard is the core.**
Rewritten in place, under 60 lines; last 2026-12-05. Features: `docs/product/1-product.md`. Method: `docs/departments/README.md`. Back in: `resume\RESUME.md`.

## Now
- Product: 84 of 102 rows WORK, 18 PARTLY, 0 MISSING (checked by CI). CRM 26, 0, 0 of 26; dashboard 22, 5, 0 of 27;
  backend 15, 3, 0 of 18; factory 10, 0, 0 of 10; hardening 11, 10, 0 of 21.
- The states were read from the code on 2026-11-20; the readers ran no test, so a staging proof is the book's record.
  Production: `bring-up` ran 2026-11-21 (`BRING-UP OK: 37 changed`); no tables, data or functions yet, the first promote waits on him.
- The beta (owner, 2026-12-04) is internal; clients do not sign in. Staff add a client. Its position (industry and type, site or
  none, profile or none, where it sells, its places) turns each of the 20 engine parts on or off. A part that is off shows as a pill,
  never as missing; a manager can switch it. One button queues the run. The run ends with the audit PDF and the page plan.
- The beta's jobs: 1 the position in the engine (landed); 2 find and confirm the profile; 3 the page plan inside the run; 4 the tables (56 landed,
  57 pushed, none applied); 5 the writer and the job taker; 6 the dashboard screens; 7 one real client; 8 search phrases and the rivals list by a Claude step; 9 a button that gathers only missing data; 10 import of held data. In work: 2, 3, 5, 6, 8.
- After the beta: a clean port to production by the eleven clusters of 2026-11-20. The Harbor Pine order of 2026-11-30 (M352) stays with WEBSITES.
- The method stays: one hand-over per job, the test first and seen red, the least code, one builder per job; the
  team's reviewer runs the intake and pushes, its head reports DONE, one landing by `omnikom land` on a tree that passed CI. WORKS = a test or
  journey step shows it; what staging has not shown says UNPROVEN. A second lane runs the audits; product lands first.

## Landed since the build reopened (owner, 2026-11-12)
- 2026-11-12 to 2026-11-26: CRM, dashboard, backend and hardening rows (the book holds each row); migrations 52 and 53; site-sign (C54).
- The clean-up of 2026-12-04, five landing trains: reviewed branches joined (gather filter, content import, the first-page map, the
  client's own Business Profile read, `omnikom train`, `omnikom ci-watch`); six unused files removed; one process per seeded fault.
- The beta base, 2026-12-05: the business position and the 20 engine parts (`schemas/engine-parts.json`, `lib-position.mjs`); migration 56
  (five staff-only tables, `add_client`, `client_board`); migration 57 (`set_answer`, `confirm_answer`, `set_part`, `apply_plan`, `queue_run`).
- The truth keepers: CI checks the book and `work/map/` (rule 36); `omnikom truth` (drift report); `omnikom map` (the map).

## Not landed
- `check/platform/advisor-engine` (Harbor Pine in the engine, in work). Held out of it: the engine's one-word clarify rule (original commit c3243bd1 on `advisor/engine`), because it turns 5 good answers into clarifies (run-stress 538 of 547).
- `check/platform/ci-diet` (a shorter CI): carries the owner's pick of 2026-12-06 20:13 (rule 25: a landing runs the reached tests plus the changed files' mutants, target 15 minutes; the full mutant sweep runs on master once a night); waits on B2 and the rebase.

## Staging (read 2026-11-21; 54 to 57 added 2026-12-05)
- Reachable; every migration through 57 applied (2026-12-05 03:24, "DRY RUN: 0 pending of 47"; proof
  head-of-operations/drafts/hive/PLATFORM/jobs/BETA-TABLES/staging-proof.txt); 58 NOT applied; 32 functions
  deployed (2026-11-20). Set on 2026-11-20: `GOOGLE_SERVICE_ACCOUNT_JSON`,
  `RESEND_WEBHOOK_SECRET`, `GITHUB_DISPATCH_TOKEN_V2`. The nightly backup is ON (`BACKUP_ENABLED` = true, 2026-11-21); restore run done.

## Migrations
- An unlanded migration takes the next free number above every file in the tree and lands in number order (staging applies
  in file-name order); no number is promised ahead. In the tree: through 66 (no 24; no 33; no 34; no 35; no 36; no 37; no 38; no 39; no 40; no 51; 63 comes with another job).

## BLOCKED and UNPROVEN
- E21 on staging: the webhook exists, a real bounce through it is UNPROVEN. E9's new path: the token is set, a real publish is UNPROVEN.
- E13's timing at 50,000 leads: UNPROVEN, no number (stopped at 600 s). Production is empty: all of it UNPROVEN.

## Clients
- Each client's profile and go-live sheet are under `clients/<slug>/`. Domain switches wait for the owner's green light;
  nothing is changed at a client's domain, registrar or DNS before it, and no mail goes to a client from us. The newest
  client's search audit is final (its git-ignored `private` folder); the owner sends it himself.

## Machine
- One lock for every heavy local run (`~/.claude/scripts/heavy.mjs`); a run that waited it out is UNPROVEN. A test
  that depends on this machine is proven on the runner.
- Google from here: the IP is in Giza; captures only by desktop control in the owner's Edge. KNOWN-6: staging applied 15,
  18, 19, 17, 20, 16 (four rows inverted); repair = the order proof test + a narrow promote-check exception (ruling 2026-11-26).

## Open owner items
- Done: the sitting of 2026-11-20 and his list of 2026-11-21. Still his: the first promote, each client's domain switch, sign-offs: `work/map/owner.tsv`.