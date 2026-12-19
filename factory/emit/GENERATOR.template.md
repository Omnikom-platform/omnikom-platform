# This client's generator

This folder builds one client's website, and nothing else. It holds the kit's code, the looks, the platform's validators and the client's pack. It needs no file outside itself. You change the site by changing this folder, then you rebuild.

Cut from the {{KIT}} kit at factory commit {{COMMIT}}, on {{DATE}}. The look it wears: {{LOOK}}. The same facts are in `generator.json`.

## The rule

A built page is never edited: change the generator, run the check, rebuild.

A built page is a result. The next build overwrites it. If a page is wrong, find the one place below that makes it, change that place, and build again.

## The three commands

- `node check.mjs`: can the pack build? Exit 0 and one line, or one line per fault. Run it after every change to `pack/`.
- `node build.mjs --out <dir>`: builds the site into `<dir>` (a new or empty folder). It reads only this folder. The notes of the build go to `<dir>-meta` (or the folder of `--meta <dir>`). The legal pages carry the date of `generator.json` unless you give `--launch-date YYYY-MM-DD`.
- `node stamp.mjs`: after you change a template or a style of the kit (not after a change to the words), run it once. It refreshes the two freshness hashes in `pack/site-measure.json`. It does not measure anything: if a change moves which styles a page needs, the coverage in that file is out of date (UNPROVEN until the kit's Chromium measure is run).

Switches of the build (flags of `node build.mjs`): `--launch` writes the pages without noindex, for the launch gate only, never to be deployed; `--internal` shows the review markers and the home-search links; `--css-full` writes the one blocking stylesheet (not with a recipe or own look).

## Where each change is made

| You change | The one place | After it |
|---|---|---|
| A sentence, a heading, a list, a team member, a review, an FAQ, a redirect | `pack/rows.json`: find the row (a page is the row with id `page:<path>`, its words are under `data.sections`; the business is the row `settings`) and edit its `data` | `node check.mjs`, then build |
| The pages that exist (the list, the kinds) | `pack/contract.json` and the matching rows in `pack/rows.json` | check, build |
| A business value (name, phone, address line, origin, hero eyebrow, small texts, partners, routes) | `pack/pack.json`, the key named in the pack reference below | check, build |
| A picture, a logo, a team photo | the file in `pack/assets/` and the row or key that names it | check, build |
| The look (colours, type, shape, depth, density) | `pack/pack.json`, the key `look`: `{"v": 4}` is the kit's own look; `{"recipe": "<name>"}` takes a recipe of `factory/looks/recipes.json`; `{"own": {...}}` is a look made from the client's own colour (name, palette brand, second, ground, type, shape, depth, density; the ids are facets in `factory/looks/facets/` and `factory/looks/farm/facets/`) | check, build; look at the page |
| The home page's sections: their order, and which variant of a section it shows | `pack/pack.json`, the key `home`: `{"order": [...], "variants": {"<section>": "<variant>"}}`; the names, what each looks like and where it came from are in `factory/kits/signal/SECTIONS.md` | check, build; look at the page |
| Which sections another page has, and in what order | `factory/kits/signal/build.mjs`: one `case` per page kind | build |
| The markup of a section or a page kind | `factory/kits/signal/src/v4/partials/` (the sections of the home page, the header, the footer) and `factory/kits/signal/src/pages/` (the inner pages, the wizard) | `node stamp.mjs`, build |
| The styles | `factory/kits/signal/src/v4/site.css`, `factory/kits/signal/src/pages/pages.css`, `factory/kits/signal/design/foundations/base.css` | `node stamp.mjs`, build |
| The scripts of the page | `factory/kits/signal/src/v4/site.js`, `factory/kits/signal/src/pages/pages.js`, `factory/kits/signal/src/pages/wizard.js` | build |
| The rules the content must pass | `contracts/` (the platform's validator; do not loosen it to make a page build) | check, build |

Keep each change small and in one place. After a change, read the page it should show, and check that the pages you did not touch are the same.

## What not to do

- Do not edit a file of the built site. Do not copy a built page back into the pack.
- Do not add a file outside this folder, and do not point a file of this folder at one. Everything the build reads is in here.
- Do not put a client word in the kit's code. A client's words and values live in `pack/`. The kit's code reads them from the pack.
- The wording the kit fixes (state licence lines, three file names) is listed at the end of the pack reference. Change it in `factory/kits/signal/` if this client needs other wording.

## Pack reference

The text below is the kit's own `factory/kits/signal/PACK.md`, word for word. Its paths for code are relative to `factory/kits/signal/`; its paths for pack files are relative to `pack/`. Its commands run from `factory/kits/signal/` there; in this folder use the three commands above.
