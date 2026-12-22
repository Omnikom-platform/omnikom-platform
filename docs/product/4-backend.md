# Backend

Everything server-side: the Supabase Edge Functions, the database functions they call (`3-database.md`), the publish and media
runners on GitHub Actions, and the secrets. Heavy work never runs in an Edge Function (2 s CPU, 256 MB, 150 s idle limit); it
runs in the GitHub runner.

## How a call is checked

Every function is wrapped in one frame (`supabase/functions/_shared/dashboard.ts`, `_shared/http.ts`):
- **User calls** carry the Supabase JWT; the frame verifies it and passes the claims to the database, which checks the
  workspace against membership.
- **Machine calls** (runner, site, cron) run with `verify_jwt = false` and verify their own signature first: header
  `t=<unix>,v1=<hex>`, HMAC-SHA256 over `t \n METHOD \n path?query \n body`, accepted for 300 s
  (`_shared/signature.ts`). Method, path and query are signed, so a signature for one job is useless for another. A verified signature is accepted once: the first copy claims its `v1` value in `private.signature_seen` (`service.claim_signature`, migration 53, kept 11 minutes); a second copy is refused 401 `REPLAY` by the runner and cron frame and answered 202 with nothing stored by `capture-lead`, which takes the claim in the transaction that stores the lead. `mail-outbox` (a lease and Resend's idempotency key) and `mail-events` (Resend retries one id) are left out. `capture-lead` refuses, before any database work, a header that is missing or malformed, a time outside the 300 s and a body over 16 KiB (counted in bytes); only a well-formed signature costs the key lookup.
- **Beta only:** take connects with the staging owner URL; the production port replaces it with a signed machine call (`omnikom seo take --target staging`, `tools/omnikom-cli/commands/take.mjs`: it takes a queued audit run with `service.run_take`, runs `seo run profile:<slug>`, beats every minute and ends the run done or failed; any other target is refused).
- CORS answers only a fixed list of dashboard origins. Every refusal that reaches the database writes a `security_events` row (the refusals of `capture-lead` above write none). Errors come back as a
  code plus plain words (`_shared/problems`); the dashboard shows the words.
- Shared validation imports `contracts/validate.mjs`, so the browser, the functions and the build run the same rules.

## The Edge Functions (32 in `supabase/functions/`)

| Function | Caller | Does |
|---|---|---|
| `save` | dashboard, user JWT | `contract_for` first (404 for non-members before any field name can leak), validate the draft, `save_as` |
| `drafts` | dashboard | lists the changes waiting to publish; a live item deleted or taken off waits as a removal (B12) |
| `publish` | dashboard | validate exactly the given versions, `start_publish` pins them, GitHub dispatch to `publish.yml` (`workflow_dispatch`; `repository_dispatch` while only the old token is set); `{ site, preview: true }` (owners and staff, book row B15): `start_preview` takes the saved changes that pass the publish-ready wall, at their newest version, into a preview job that publishes nothing (built by B15-b3), and names the rest; none ready: 422; a preview counts toward the day's publish limit (409 `S-LIMIT`); rows and versions both empty publish only the waiting removals (B12) |
| `upload-start` | dashboard | a signed upload URL under `media/<workspace_id>/` (jpg, png, webp; 25 MB) |
| `upload-finish` | dashboard | records the media row, the rights tick and alt text, dispatches `media.yml` |
| `media-manage` | dashboard (owner or staff) | the media library (M44 `replace_media`, `delete_media`): `{media, action: 'replace', with}` gives every item whose newest version uses the file a new version with another file of the workspace, after the save's own checks on each (422 `VALIDATION`, nothing changed; 200 `{versions}`), the old file kept; `{media, action: 'delete'}` deletes a file nothing uses (409 `S-MEDIA-IN-USE` while an item's newest or live version or a running publish uses it) together with its original and three sizes in Storage: the delete commits only once Storage removed them within 10 s, else nothing changes (502 `STORAGE`); 200 `{deleted}`; 404 for anyone else, a member too |
| `media-export` | runner, signed | hands the runner one original to process |
| `media-process-callback` | runner, signed | sets width, height, `exif_stripped`, `processed`; a file deleted meanwhile (404) first has its 3 sizes removed (B25) |
| `export-published` | runner, signed | `freeze_snapshot` then the frozen rows, the contract, the media list and the site's Pages project |
| `job-callback` | runner, signed | `set_job_state` (409 on an illegal move); the gate report (at most 64 KiB) carries `audit`, the audit summary version 1, for a pass and a fail |
| `capture-lead` | the site's `/api/lead`, signed with that site's key (the signed path carries the visitor's hash) | stores the lead (`5-crm.md`), counts the visitor and refuses one past 5 leads an hour (M30 `count_visitor`, 429), queues the new-lead alert (M29 `queue_lead_alert`: one `mail_outbox` row per alert address, none for a lead already alerted); last, caught and bounded to 3 s, the visit: `firstPage` (a published path) and `source` (one word of a closed list; `visitor-refused` after a refusal on the cookie banner, then no page) (M74 `lead_visit`), a bad value dropped |
| `mail-outbox` | pg_cron every minute through pg_net (`service.mail_outbox_tick`), signed `X-Cron-Signature` (`MAIL_OUTBOX_KEY`) | E4 (M29): sends the queued new-lead alerts by Resend, at most 10 a run, one at a time, each with a 10 s timeout and the message id as Resend's idempotency key (`outbox_claim`, `outbox_done`); a failed try is tried again 5, 10 ... 25 minutes later and the sixth fails the message; a capped alert goes the next day; a suppressed address is dropped and its lead's timeline gets an alert-failed event (M50); 200 `{ claimed, sent, failed }` |
| `mail-events` | Resend's webhook, signed the Svix way (`svix-id`, `svix-timestamp`, `svix-signature`; `RESEND_WEBHOOK_SECRET`; a timestamp more than 300 s off is refused) | E21 (M31): a permanent `email.bounced` suppresses the address the email went to for the whole platform, an `email.complained` for the message's workspace (`mail_event`: the address comes from our own `messages` row that `data.email_id` names, never from the payload); any other signed event is 200 `{ handled: false }`; 200 `{ handled: true, suppressed }`; a bad signature is 401 and a security event; no secret, or one that is not base64, is 500 `CONFIG` |
| `add-lead` | dashboard | a lead entered by hand, consent tick required |
| `lead-update` | dashboard | status, owner, unassign, note, mark read; `fields` edits any core or editable industry field (M14 `lead_set_fields`), 200 `{changed}`; `follow_up` (work order 18: an ISO date-time with an offset, or null to clear) sets the follow-up date (M22 `lead_follow_up`), 204; `outcome` (won, lost or null) with `won_amount` (M74 `lead_outcome`, staff only); work order 20 (M23): `status` is a key of the business's own list (400 `I-ANSWER status` otherwise), with `status_date` (a day; needed when the list says `needsDate`), `status_who` (a member; defaults to the caller) and `status_text` (up to 200); a note carries its author (`detail.author` kind and name; kind is `agent` only when the verified claims carry `app_metadata.actor = "agent"`, never a body field); a status change clears the date, person and line the old status carried |
| `lead-export` | dashboard | CSV of the leads the caller may see, one column per core and industry field in form order; one `exported` event per lead. With `template` (work order 02): the caller's CRM view (`lead_list`: search, filters, sort, and from work order 20 the view's `due` and `duplicates` ticks, each true or false, 400 otherwise) in the saved map's columns and order, at most 5000. With `conversions: true` and `site` (M74, staff only): `conversions.json`, leads, won leads and won money per first page, with two rows for no known page (refused, and every other) |
| `crm-map-propose` | dashboard (owner) | proposes how the client's CRM file maps to our core and industry fields (`tools/crm-map` proposeMap; headers and 20 sample rows, or a file of at most 1 MB); stores nothing |
| `crm-template-save` | dashboard (owner) | confirms the map (`validateTemplate`, every industry field on the forms) and saves it (M15 `save_crm_template`, one per name) |
| `lead-import` | dashboard (owner) | the client's file (CSV, at most 1 MB and 5000 rows, measured below) through a saved map (M15 `import_leads`): a dry run first; a real run needs the consent tick, all or nothing |
| `site-audit` | dashboard (owner) | a site's stored search check (M16 `site_audit`): `{ latest: { preview, production }, history }`, the newest audit summary per target and the last 10 publishes (date, state, pass, counts); 404 for a member, another workspace and a missing site; read by the dashboard's Overview (the site check headline) and its Search health page (`6-dashboard.md`) |
| `lead-list` | dashboard | the CRM list on the server (M14 `lead_list`): search, filter, sort, page of at most 200, typed columns in form order; 422 `S-QUERY` for a key that is not a column; work order 18: `due: true` (follow-up date or an open task's time has come) and `duplicates: true` (flagged leads), rows carry `follow_up`, `duplicate`, `duplicate_of`; work order 20: rows carry `lead_type`, `status_date`, `status_who`, `status_text`, the answer carries the business's `lead_types` and `statuses` (from the contract's `crm` block), the filters and sort take `lead_type`, `status`, `status_date`, a status sorts by its place in the list |
| `view-save` | dashboard | saves a CRM view, a `lead_list` query plus an ordered column list (M22 `view_save`): a member their own, shared only for an owner (403 `S-OWN-ONLY`); the query is refused by the code `lead_list` uses (422 `S-QUERY`), a column that is not a column is 400 naming it; 200 `{view}`. Views are listed by a plain select (RLS) |
| `view-delete` | dashboard | deletes a saved view (M22 `view_delete`): the caller's own, or an owner's for a shared one; 204 |
| `lead-task` | dashboard | `{lead, text, due?}` adds a task (201 `{task}`), `{task, done}` finishes or reopens it (200); each change is a `task` event on the lead (M22 `task_add`, `task_done`) |
| `leads-bulk` | dashboard | status, owner or delete for up to 500 leads, all or nothing (M14 `leads_bulk`); delete needs `confirm: true` (409 `S-CONFIRM`); a single delete is a bulk of one; work order 20: a status value is a key of the business's own list, and one that needs a date is 400 (one lead at a time); a bulk delete is `service.delete_lead` once per lead (one audit row each, the same erasure as a single delete) |
| `invite-member` | dashboard (owner) | finds the login or creates it (Auth admin `generate_link`, which sends nothing), adds the member (`set_member`), then asks Auth to send the mail: a new login gets the invite mail with the inviter's name and the business as user data (`POST /auth/v1/invite`, DP-email-08 to 12), an existing confirmed login the sign-in mail (`POST /auth/v1/otp`, `create_user` false; it cannot name either), one that never opened its invite the invite again, its user data set first (`PUT /auth/v1/admin/users/<id>`). `email_sent` is Auth's own answer; a mail that did not go does not undo the membership. The facts come from M17 `invite_context` |
| `team-list` | dashboard (owner) | the members of the workspace, owners first: user, email, role, team profile and name, joined date (M17 `list_members`); 404 for anyone else |
| `member-remove` | dashboard (owner) | takes a person out (`remove_member`): never the last owner (409 `S-LAST-OWNER`), audited, their rows stay. Open sessions are not ended: Supabase Auth has no admin logout by user id (`api.go`, `GoTrueAdminApi.ts`, read 2026-11-04); every request is checked against `members`, so their next request in the workspace is refused (T27 proves it with the claims the person had) |
| `unpublish` | dashboard (owner) | Delete on an item (B12): `service.unpublish` with delete; soft-deleted, off the site with the next publish, versions kept, one audit row `delete`; 404 for anyone but an owner or staff of the row's workspace; 204; `{ row, off: true }` takes it off (`off_site_at`), `{ row, back: true }` puts it back (`service.put_back`), either leaves the live site at the next publish (B12) |
| `settings-save` | dashboard (owner) | one site's lead alert addresses (up to 10) and "also email the assigned agent"; no CRM part (a `crm` key alone is 400) |
| `staff-beta` | dashboard (staff) | the staff tool's one door to the beta functions: `{ action, ...args }` with 10 actions, each one call of a `service` function with the login's claims: `add_client`, `client_board`, `remove_test_client`, `staff_open`, `staff_close`, `set_answer`, `confirm_answer`, `set_part`, `apply_plan`, `queue_run`; the wall (staff, aal2 and an open window) is in the database, so every refusal is 404 `S-NOT-FOUND` and a security event; bad input is 400 with the database's words, an unknown action 400 `BODY` |
| `metrics-pull` | pg_cron, signed `X-Cron-Signature` (`CRON_KEY`) | work order 44 (M27): the daily pull of one workspace's search numbers into `metrics_snapshots` by (workspace, source, day), one site per workspace (the live one, else the oldest preview one). `?workspace=<id>`: `search-console` (the Omnikom Search Console account reads the live site's domain as `sc-domain:<domain>`; a BLOCKED row when `GOOGLE_SERVICE_ACCOUNT_JSON` is absent or the account does not hold the domain; live UNPROVEN) and `bing`; `?workspace=<id>&source=pagespeed`: five pages from the site's sitemap on a phone plus CrUX, weekly. SEO's collectors (`tools/audit/metrics`) loaded through `_shared/metrics.ts`; keys by name `PSI_API_KEY`, `CRUX_API_KEY`, `BING_WEBMASTER_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON` (the base64 of the account's service-account key); a source with no key is a BLOCKED row and sends no request, a 429 or 403 stops that source; a source that throws writes no row. `ai-answers` has no writer (no model call in runtime code, DECISIONS 38): NOT DONE |
| `sitemap-submit` | head, signed `X-Cron-Signature`; the same code runs inside `job-callback` on `done` of a production job (best effort, never changes the 204) | work order 44: Search Console submit (as `metrics-pull`: BLOCKED when the account is not connected or does not hold the domain) and an IndexNow ping of the sitemap's addresses appended to the day's `bing` row; the ping is sent only when the site hosts a key file, and none does (the factory slice, work order 45): NOT DONE |

**The import's caps are measured** (work order 02, F6): parse + map in Deno, the functions' runtime (`supabase/functions/test/import-cpu.ts`,
2026-11-04, idle laptop, 3 runs of 5 each; the worst CPU of the 3 runs):

| Rows | File | Worst CPU |
|---|---|---|
| 1000 | 0.19 MB | 234 ms |
| 2000 | 0.39 MB | 109 ms |
| 5000 | 0.99 MB | 374 ms |
| 5000 | 5.00 MB | 3704 ms |

CPU follows file size, about 0.75 s per MB worst; cap 1 MB / 5000 rows, under 1 s of the 2 s CPU limit. A bigger file is refused whole
with plain words before it is parsed (413 `I-FILE` over 1 MB, 413 `I-ROWS` over 5000 rows), never cut short.

Functions the book needs that do not exist (states in `1-product.md`): field edit and bulk edit for leads, saved views, delete a lead,
metrics pull. There is no push function and none is to be built.

## Publishing a change

```mermaid
sequenceDiagram
  participant U as Business user
  participant DS as Dashboard
  participant E as save and publish functions
  participant D as Database
  participant R as Publish runner (publish.yml)
  participant S as Website (Pages project)
  U->>DS: edits a page
  DS->>E: save
  E->>D: new version, live site unchanged
  U->>DS: publish
  DS->>E: publish
  E->>D: start_publish pins the versions (ready wall checks fields, sources, placeholders)
  E->>R: workflow_dispatch {job_id, site_id}
  R->>E: export-published (signed)
  E->>D: freeze_snapshot, published_rows
  R->>R: build the site, run the gates
  alt every gate passes
    R->>S: wrangler pages deploy to the site's own project
    R->>R: smoke test (the deployment by content hash, then the site: 200, noindex on a preview, the home title), a live site that fails is rolled back
  else a gate fails
    R-->>E: failed, with the reason in plain words; nothing deployed
  end
  R->>E: job-callback (signed)
  E->>D: set_job_state; on done the rows go live at their snapshot versions
```

Rules of the pipeline:
- One build per site at a time (`concurrency: site-<site_id>`, queue max); different sites build in parallel.
- The snapshot is frozen when the build starts, so a rerun ships exactly the same content.
- The runner refuses when the export's site or Pages project differs from the job's.
- A failed job changes nothing live: a build that fails a gate is never deployed, and a live deploy that fails its smoke is rolled back to the deployment before it (a first live deploy has none); its versions are never shipped by a later job.
- `reap_stale_jobs` fails a job idle 30 minutes in building, gating or deploying, or 24 hours queued.
- Before deploying a site that has a lead form, the runner reads the site's Pages project settings and stops if `SITE_ID`,
  `SITE_SIGNING_KEY` or `PLATFORM_BASE` is missing.

## Photos

`upload-start` gives a signed URL; `upload-finish` records the row and dispatches `media.yml`. The runner downloads the
original, strips EXIF and GPS, writes WebP at 2400, 1600 and 800 px with `sharp`, and calls `media-process-callback`. Publish
refuses a photo with no alt text, below the slot's minimum width, without the rights tick, or not processed. The bucket is
private; a build copies only the media a snapshot row uses. The runner still receives, signs and downloads every processed photo
of the workspace (`export-published`, `factory/runner/publish.mjs` step 2), so a publish slows as the library grows (H2-2).

## GitHub Actions workflows

| Workflow | Runs | Does |
|---|---|---|
| `ci.yml` | every push and pull request | the checks (`11-rules.md`): gates, factory, functions, audit, cli, dashboard, departments, secrets, workflows |
| `publish.yml` | `workflow_dispatch` from `publish` (`repository_dispatch` publish while only the old token is set), or by hand | export, build, audit gate, Pages deploy, smoke, rollback of a failed live deploy, callback |
| `media.yml` | `workflow_dispatch` from `upload-finish` (`repository_dispatch` media while only the old token is set) | photo processing |
| `keepalive.yml` | Mondays 06:00 UTC | one read-only CLI `status` so the free staging project is not paused |
| `alerts.yml` | hourly | alert queries on staging, mailed to ALERTS_TO when its secrets are set; a manual run with `test_alert` = true sends one marked test mail (at most one a UTC day) |
| `backup.yml` | nightly | encrypted dump of staging to R2 (and to a second provider only when `BACKUP2_BUCKET` is set); skipped unless the variable `BACKUP_ENABLED` is `true`, which it is since 2026-11-21 |
| `key-rotation.yml` | monthly | red when an active key is over 90 days old or expires within 14 days |
| `flows.yml` | by hand only (`gh workflow run`, master or a `check/` branch), one at a time | one dashboard flow of `apps/dashboard/tests` against staging; the result line in the log and the job summary; the output sealed with `FLOWS_REPORT_KEY` for 7 days, no artifact without it. First runs 2026-11-13: 43362508531 (1 passed), 43363096511 (red with its seeded fault), two refusals (a flow that sends a lead with no signing key set; a grep outside the allowed letters), the seal opened with the key and refused a wrong one |

`.github/production/` holds `promote.yml`, the production backup and the production alerts, which run only in the separate production repository.

## Secrets

Values live only in Supabase Vault, a function's environment, a GitHub secret or a Pages project secret. Tables hold a hash or
a Vault name. A script reads a key by its variable name from the git-ignored `.env` files and never prints it.

| Secret | Lives in | Used by |
|---|---|---|
| Supabase secret key, per environment | function environment, GitHub secret (production's only in the production repository) | functions, CI |
| Database address through the transaction pooler (port 6543), per environment | function environment, as `DB_POOLER_URL` (set by the head from the env file's `STAGING_DB_URL`) | every function (`_shared/db.ts` `connect()`) |
| Supabase publishable key | dashboard build (public by design; RLS applies) | dashboard |
| Cloudflare deploy token, one for the account (Pages edit, DNS edit) | GitHub secret, held only by the runner | `publish.yml` |
| GitHub dispatch token (`GITHUB_DISPATCH_TOKEN_V2`, this repository, Actions: write; the old Contents token until retired; no expiration, the owner's pick 2026-11-20, rotation date not set: rotate by hand) | function environment | `publish`, `upload-finish` |
| Production's dispatch token (`PROD_GITHUB_DISPATCH_TOKEN_V2`, the production repository only, Actions read and write, no expiration, rotation date not set; the same value is also held as `PROD_GITHUB_DISPATCH_TOKEN`; proven 2026-11-20: reads the repository, a file write is refused 403) | the master env file, then the production function environment | production `publish`, `upload-finish` |
| Runner key | function environment and GitHub secret | runner calls |
| Cron key | function environment (`CRON_KEY`) and Vault (`metrics_cron_key`, with `project_url`) | the signature of `metrics-pull` and `sitemap-submit`; Vault is where pg_cron reads it |
| Site-backup guard: one line per host, the host regex, a bar, then the exclude path regex (env `SITE_BACKUP_GUARD`, where `;` also ends a line), or the git-ignored file `.secrets/site-backup-guard.txt` of the main checkout; the value is never written in the repository | the owner's laptop | `tools/site-backup/backup.mjs`: a host the guard names keeps its excluded pages out of the capture; with neither source present it prints a BLOCKED line and exits 3 before any fetch |
| PageSpeed, CrUX and Bing Webmaster keys | function environment | `metrics-pull` (a missing one is a BLOCKED row) |
| Omnikom Search Console service-account key (`GOOGLE_SERVICE_ACCOUNT_JSON`, one for staging and production) | function environment | `metrics-pull`, `sitemap-submit` (absent: the BLOCKED row "the Omnikom Search Console account is not connected") |
| Omnikom GCP universal controls key (`GCP_UNIVERSAL_SA_JSON`, base64 of an Owner service-account key for project omnikom-seo) | laptop only, `creds and accounts login/omnikom.env` | Compute exit machines (`us-vantage-1` to `us-vantage-5`); never in a function environment |
| Site signing key, one per site | the site's Pages project and Vault; hash in `api_keys` | `/api/lead` to `capture-lead`; `flows.yml` once the staging test site's is a GitHub secret (`omnikom lead send`; without it a flow that sends a lead stops before the browser) |
| Resend key, alert sender | function environment | lead alert, sign-in mail through Supabase Auth SMTP |
| Mail outbox key | function environment and Vault `mail_outbox_key` | pg_cron to `mail-outbox` |
| Resend webhook signing secret | function environment | `mail-events` |
| Backup bucket key (`R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`, `R2_BUCKET`; bucket `omnikom-backups`, private, location WNAM, on the work Cloudflare account; Object Read and Write on that bucket only, no expiry, 2026-11-20) | the master env file; the workflows read `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` as repository secrets (set 2026-11-21) and build the endpoint from `CLOUDFLARE_ACCOUNT_ID` | `backup.yml`; no second provider (`BACKUP2_*` unset) |
| Cloudflare admin token (`CLOUDFLARE_ADMIN_TOKEN`; the work account, full account and zone access, no expiry) | the head's laptop only; never a CI secret, never a function secret (CI keeps `CLOUDFLARE_PAGES_TOKEN` and `CLOUDFLARE_DNS_TOKEN`, both the work account's; the legacy DNS token is dead) | the head, for Omnikom platform V2 and omnikom.ai work |
| Flows report key (`FLOWS_REPORT_KEY`) | the master env file and, with the owner's yes, a GitHub secret | `flows.yml` seals its output with it (no artifact without it); the head opens it on the laptop |

Variable names a script expects: per environment with the prefix `STAGING_` or `PROD_` (`tools/omnikom-cli/lib/target.mjs`),
`<prefix>DB_URL`, `<prefix>SUPABASE_REF`, `<prefix>SUPABASE_SECRET_KEY`, `<prefix>SUPABASE_PUBLISHABLE_KEY`; for production the
bring-up (`supabase/ops/bring-up.mjs`) also reads `PROD_MAIL_FROM` (the platform's sender, the owner's pick), `PROD_GITHUB_REPO`
(the production repository), `PROD_RUNNER_KEY`, `PROD_ALERTS_TO` (optional) and `PROD_<NAME>` for every other function secret but
the shared `RESEND_API_KEY`, `PSI_API_KEY`, `CRUX_API_KEY`, `BING_WEBMASTER_KEY` and `GOOGLE_SERVICE_ACCOUNT_JSON`; then `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `RUNNER_KEY`,
`GITHUB_DISPATCH_TOKEN_V2`, `GITHUB_DISPATCH_TOKEN`, `CRON_KEY`, `PSI_API_KEY`, `CRUX_API_KEY`, `BING_WEBMASTER_KEY`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `RESEND_API_KEY`, `LEAD_ALERT_FROM`, `ALERTS_TO`, `DASHBOARD_URL`, `MAIL_OUTBOX_KEY`, `RESEND_WEBHOOK_SECRET`, `SITE_SIGNING_KEY_<SLUG>` (minted by
`tools/mint-site-key.mjs`), `PLATFORM_FUNCTIONS_BASE`, `CLOUDFLARE_PAGES_TOKEN`, `FLOWS_REPORT_KEY`. Production keys are used only with
`--i-mean-production`. The sender addresses are values of the repository, not secrets: the sign-in sender `login@notify.omnikom.ai` and the alert sender
`leads@notify.omnikom.ai` (`alerts_sender`) are in `supabase/auth-emails/emails.json`; for staging every script that sets `LEAD_ALERT_FROM` takes it from there
and never from an env file, production's comes from `PROD_MAIL_FROM`; `supabase/auth-emails/check.mjs` refuses the old sender domain in any file that runs.

Production, as stored on 2026-11-20 (names only; every value is in the git-ignored master env file): the Supabase project `omnikom-production`
(Free, us-west-2 like staging, Data API on, auto-grant and auto-RLS off, GitHub NOT connected: that would apply migrations on every push
and skip the promote safety) as `PROD_SUPABASE_REF`, `PROD_SUPABASE_URL`, `PROD_SUPABASE_REGION`, `PROD_DB_PASSWORD`, `PROD_DB_URL` (session pooler,
port 5432; `psql` proven), `PROD_DB_POOLER_URL` (transaction pooler, 6543, the functions' `DB_POOLER_URL`), `PROD_DB_URL_DIRECT`,
`PROD_SUPABASE_PUBLISHABLE_KEY`, `PROD_SUPABASE_SECRET_KEY`, `PROD_SUPABASE_ANON_KEY`, `PROD_SUPABASE_SERVICE_ROLE_KEY`, and new random
`PROD_RUNNER_KEY`, `PROD_CRON_KEY`, `PROD_MAIL_OUTBOX_KEY` (never staging's), `PROD_GITHUB_REPO`, `PROD_MAIL_FROM`, `PROD_RESEND_WEBHOOK_SECRET`.
`PROD_DB_URL_DIRECT` (`db.<ref>.supabase.co:5432`) is IPv6 only: it does not resolve from the laptop and GitHub's runners reach it;
from the laptop use `PROD_DB_URL` or `PROD_DB_POOLER_URL`.
Owner rules: CI never runs on the private production repository (Actions off, no minutes; the public CI is the proof); it gets a push
only of a tree that already passed the public CI, and its keys are filled in then (M177). Production is the real one and staging
tests: every production value is banked by name, and what staging proved is what is implemented on production (M181).

### Optional

Names the code or a workflow reads that may stay unset. `omnikom truth` counts them and lists none.

- `ALERTS_RED`: Actions variable, off by default; set to true it makes a firing alert fail the job (comment in `.github/workflows/alerts.yml`) (2026-12-21)
- `BACKUP2_ENDPOINT`: second backup provider, owner 2026-11-20 "none for now"; `backup.yml` skips it while `BACKUP2_BUCKET` is empty (2026-11-20)
- `BACKUP2_BUCKET`: same second provider, the switch that turns it on (2026-11-20)
- `BACKUP2_ACCESS_KEY_ID`: same second provider (2026-11-20)
- `BACKUP2_SECRET_ACCESS_KEY`: same second provider (2026-11-20)
- `CLOUDFLARE_API_TOKEN`: fallback behind `CLOUDFLARE_DNS_TOKEN_LEGACY` in `tools/client-infra/live.mjs`; Cloudflare work goes through `cf.mjs` with `CLOUDFLARE_ADMIN_TOKEN` (2026-12-21)
- `SITE_BACKUP_GUARD`: one of two sources of the guard, the other is `.secrets/site-backup-guard.txt` (`tools/site-backup/guard.mjs`) (2026-12-21)

### Banked for the production port

Stored on 2026-11-20 in the master env file for the production repository, which does not exist yet; no code here reads them (M177, M181).

- `PROD_GITHUB_DISPATCH_TOKEN`: banked for the production port (2026-11-20)
- `PROD_GITHUB_DISPATCH_TOKEN_V2`: banked for the production port (2026-11-20)
- `PROD_SUPABASE_URL`: banked for the production port (2026-11-20)
- `PROD_SUPABASE_REGION`: banked for the production port (2026-11-20)
- `PROD_DB_PASSWORD`: banked for the production port (2026-11-20)
- `PROD_DB_POOLER_URL`: banked for the production port (2026-11-20)
- `PROD_DB_URL_DIRECT`: banked for the production port (2026-11-20)
- `PROD_SUPABASE_PUBLISHABLE_KEY`: banked for the production port (2026-11-20)
- `PROD_SUPABASE_ANON_KEY`: banked for the production port (2026-11-20)
- `PROD_SUPABASE_SERVICE_ROLE_KEY`: banked for the production port (2026-11-20)
- `PROD_CRON_KEY`: banked for the production port (2026-11-20)
- `PROD_MAIL_OUTBOX_KEY`: banked for the production port (2026-11-20)
- `PROD_RESEND_WEBHOOK_SECRET`: banked for the production port (2026-11-20)

### Read outside the repo or by a computed name

Set in a local env file and read where the scan of tracked code cannot see it.

- `CLOUDFLARE_IO_ADMIN_TOKEN`: read by `cf.mjs` of the head's tools (`--account io`), outside the repository (2026-12-21)
- `GCP_UNIVERSAL_SA_JSON`: read by name by the head's run-book for the exit machines (outside the repository) to start, stop and make them; the tunnel keeper only passes the environment on (2026-12-21)
- `SITE_SIGNING_KEY_TEST_DEMO_B`: read through the computed name `SITE_SIGNING_KEY_<SLUG>` (`tools/omnikom-cli/lib/identity.mjs` siteVar) (2026-12-21)

## Deploying the backend

`tools/apply-staging.mjs` applies migrations to staging and keeps a ledger with each file's sha256; it refuses a migration whose
content changed after it was applied. `tools/deploy-functions.mjs` deploys the Edge Functions. Production receives only what
staging proved, through the owner-run `promote` workflow (`2-architecture.md`). Everything else a project needs (extensions,
Auth settings, function secrets, the dashboard, the production repository's secrets) is made by `supabase/ops/bring-up.mjs
--env staging|production`, which changes only what differs (`2-architecture.md`).
