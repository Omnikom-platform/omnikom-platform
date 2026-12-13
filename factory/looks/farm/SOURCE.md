# Source of factory/looks/farm/

- Repo: the Omnikom design farm, a git repo (on the laptop: C:/Users/DELL/Documents/Omnikom/design-farm). Read only.
- Commit: 96113ce5b28f6b3c2f6952b6ec1bd205c720cc1d (96113ce), committed 2026-11-23.
- Copied on: 2026-12-13, by job KIT-ROLES.
- What is here: `base.css` and `index.css` (the farm's tokens/base.css and tokens/index.css) and `facets/**` (the farm's tokens/facets/**), byte for byte, taken with `git show 96113ce:<path>`. The farm's working tree is never read. The farm's own `tokens/` folder is this folder, so the imports in `index.css` ("./base.css", "./facets/...") still resolve. No other farm file is here.
- Refresh: `node factory/looks/refresh-farm.mjs --farm <path of the farm repo> [--commit <sha>]`. Check without writing: add `--check` (exit 1 on a missing, extra or different file).
- Never edit a file here by hand. A look of our own goes in `factory/looks/facets/`, a role the farm lacks in `factory/looks/site-roles.css`.
