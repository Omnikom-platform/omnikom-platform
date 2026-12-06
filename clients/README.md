# Clients: the record of every client and prospect (Clients department, `docs/departments/clients.md`)

One record folder per client, five files each, in `<workspace>/clients/<client folder>/record/<slug>/` (the template is `clients/TEMPLATE/`):
`profile.md` (who they are, how we work with them, where their project folder is), `decisions.md` (every owner decision about
them, dated, in the owner's words), `sites.md` (what will be produced, per site: purpose, domain, pages, forms, add-ons, status),
`facts.md` (the facts ledger: each fact with its source, or a pointer at the file that holds it) and `status.md` (where the
client stands today and what waits on whom). The client's project folder outside this repo holds the evidence and the work;
the record folder holds the record. Nobody writes into a project folder from here.

Check: `node clients/check.mjs` (every client folder complete, every slug listed below with a status line, every facts row
sourced, no em dash, no private individual's name: those live only in the git-ignored `clients/<slug>/private/people.md`, whose
"## Names" list the check searches every other file for; and in every folder not on the dated list `clients/legacy-people.json`,
the rows built for people (profile "People" and "Contact used for the work", facts rows about a kind of person, the README row) say
unknown or none or point at that private file, with no capitalised name pair outside quotes. A check cannot recognise a name in
free text elsewhere; that is caught only when the name is listed in a `people.md`). Tests and mutants: `node clients/test/run.mjs`.

## Clients
No client rows are kept here. New records go to `<workspace>/clients/<client folder>/record/<slug>/`, copied from `clients/TEMPLATE/`.
This repository keeps `TEMPLATE/` and `test/` only; `node clients/check.mjs` fails on any other tracked folder under `clients/`.
