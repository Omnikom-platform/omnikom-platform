# staff tool

A local page for the head and the staff: client records, the engine's state, and the buttons that start engine jobs. It listens on 127.0.0.1 only.

Start: `node tools/staff-tool/serve.mjs --port 4540`

Config: `config.local.json` in this folder (git-ignored), or the file named by the environment variable `STAFF_TOOL_CONFIG`. No file means the defaults. Keys:
- `repo`: the repository path; empty means the repository that holds the tool.
- `envFile`: an env file of the repository, passed to engine jobs by name.
- `ledgers`, `registers`, `files`: per client host, the ledger, register and file folders to show.
`STAFF_TOOL_DATA` moves the tool's own data folder (default `data/`, git-ignored).

Walls (each is one check in `test/run.mjs` and one seeded fault in `test/mutate.mjs`):
1. It starts with no config file and `/api/rail` answers.
2. A Host header that is not loopback gets 403.
3. A POST with no Origin or a foreign Origin gets 403.
4. A wrong token gets 403; a content type other than JSON gets 415.
5. An unknown action kind is refused and starts no job.
6. No source, config, test or data file is served.
7. Only GET and the one POST are answered; other methods get 405.
8. `clean()` withholds database URLs, tokens and passwords, and shortens drive paths.
9. A child job gets no run id and no database URL in its environment.
10. The engine commands the tool may start are a fixed list; it may only shrink.
11. The server listens on 127.0.0.1 only.
