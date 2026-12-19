# The cinema pack: every file and every key

A pack is one folder. `node factory/kits/cinema/build.mjs --pack <dir> --out <dir> [--meta <dir>] [--deps <dir>]` (or env `CINEMA_PACK`, `CINEMA_OUT`, `CINEMA_META`, `CINEMA_DEPS`) builds that client's site. The kit holds no client value; all of it comes from the pack. The kit writes only into `--out` and `--meta`. Nothing in the pack is changed by a build.

"Absent" says what the code does when the file or key is missing, read from the code. Where no run proved it the line says UNPROVEN.
The proofs behind this file: `test/same-as-source.test.mjs` (the pack builds the source site byte for byte, both views), `test/no-client-words.test.mjs`, `test/identity.test.mjs`, `test/modules.test.mjs`.

## 1. The files of a pack

| File or folder | Type | Needed | Where it shows | Absent |
|---|---|---|---|---|
| `pack.json` | JSON | yes | everything: it names the media, the identity, the switches, the text and the data (section 2) | the build stops: "pack.json is missing" |
| `data.json` | JSON | yes | the client's content: bio, listings, blog, areas and the pages built from them (lib.mjs reads it as `D`) | the build stops (a failed read) |
| `media.json` | JSON | yes | the manifest of every picture and film of the site | the build stops; a file named in it and not in the media folder stops it too, with every missing name |
| `launch.json` | JSON | only for the launch view (`SITE_LAUNCH=1`) | launch facts: address, agent and broker lines, consent text, booking calendar, Turnstile key, "show" switches for the lists | the default view does not read it; the launch view stops on a failed read |
| `places.json` | JSON | yes | the cities, valleys and neighbours (places.mjs: `CITY`, `VALLEYS`, `NEARBY`) | the build stops (a failed read) |
| `tables.json` | JSON | yes | the sell, buy and cost tables of the pages (build.mjs) | the build reports the tool missing (`toolMissing('tables.mjs')`) |
| `map-stills.json` | JSON | only with the terrainMap switch on | the pins on the still pictures of the 3D map | with the switch on, the stills are made again; off, never read |
| `lastmod.json` | JSON | no | the sitemap ledger: the dates of pages that did not change; it starts the meta folder's ledger | the ledger starts empty and every page gets today's date. UNPROVEN as to the exact output |
| `schema-rules.json` | JSON | UNPROVEN (read by the schema lint) | the structured-data lint | UNPROVEN |
| `old-addresses.txt` | text, one address per line, `#` = comment | no | the redirects of the client's old addresses (`_redirects`) | no old-address redirects |
| `gsc-old-urls.txt` | text, one address per line | no | old addresses from Search Console that must answer a redirect or a 404 | none checked |
| `indexnow-key.txt` | text, one key | no | the IndexNow key file and ping | a key is made in the meta folder |
| `seo-pages/` | folders of `.md` pages: `buy`, `sell`, `guides`, `home-value`, `market`, `posts`, `questions`, `realtor`, and `_shared-words.json` | yes (the kind folders the pages use) | the city, guide, post and market pages. A `{{fact:path}}` token draws a figure from `data/market.json`; `{{src:...}}` a sourced figure | a page without its file is not built or stops the build. UNPROVEN per folder. With `modules.marketData` false, `market/` and `home-value/` are not read and every line with a fact token is not written |
| `data/` | JSON and tables | yes | `market.json` (the figures), `market-extra.json`, `market-months/<yyyy-mm>.json` (a monthly post's own snapshot), `census-cities.json`, `city-local.json`, `city-photos.json`, `osm-walk.json`, `sources.json` (source ids), `areas-2026-12/held-noindex.json`, `open-photos.tsv`, `open-photos-commons/`, `entries-11-sources.md` | a missing `market.json` stops the build when a fact token is drawn; with `modules.marketData` false it is not read. UNPROVEN for the other files |
| `fonts/` | `fonts.css` + `.woff2` | yes | the site's fonts, hashed into `assets/fonts` | the build stops: "site.css font url does not resolve" |
| `static/assets/` | files copied as they are | yes | `apple-touch-icon.png`, `favicon.svg`, `og/`, `v4/contours.svg`, `v4/contours-light.svg`, `v4/map-still-*.jpg` | with `terrainMap` on and `v4/contours.svg` missing: tool missing. The `map-still-*` files are copied only with `terrainMap` on |
| `src/terrain-data.js` | JS data | only with `terrainMap` on | the 3D valley map's terrain | with the switch on the build reports the tool missing; off, never read |
| `proof/fixtures/map-pack-b3.json` | JSON | only with `terrainMap` on | the map's pose fixture | UNPROVEN |
| `.deps/` | pinned libraries (about 165 MB) | yes | the bundler and map libraries (default `<pack>/.deps`, or `--deps`) | the build cannot bundle the scripts. UNPROVEN as to the message |
| the media folder | named by `pack.json` `mediaDir` | yes | every picture and film; the output's `assets/site-media` is a link to it | `mediaDir` must end in `assets/site-media`; else the build stops |

## 2. The top-level keys of `pack.json`

| Key | Type | Needed | Where it shows | Absent |
|---|---|---|---|---|
| `kit` | text, `"cinema"` | yes | names the kit the pack is for | not read by the build code. UNPROVEN whether a launcher reads it |
| `mediaDir` | text, a path (relative to the pack, or absolute) ending in `assets/site-media` | yes | the media of the whole site | the build stops: `mediaDir must end in assets/site-media` |
| `identity` | object (section 3) | yes | name, contact, licence and links of the client in every page, the schema and the footer | the named values below stop the build; `prefix` becomes empty |
| `modules` | object (section 4) | no | switches five parts of the site on or off | all five are on: the site is the source site, byte for byte |
| `clientWords` | list of text | no for the build; yes for `test/no-client-words.test.mjs` | not in the site. The test searches the kit for each word: the kit may hold none of them | the test checks only `identity.prefix` |
| `text` | object of texts | yes | the page words the kit does not hold: read by `T('page.part.key', ...)`. Top keys: `places`, `seo_core`, `city_photos`, `grade`, `lint`, `map_sources`, `open_photos`, `photo_credits`, `walk_block`, `client`, `lib`, `identity`, `home`, `properties`, `property`, `hub`, `valuation`, `guides`, `mortgage`, `intent`, `about`, `blog`, `contact`, `tail` | a text read by `T()` and missing stops the build: "the pack lacks text.<key>". A `text` value that is not a string stops it too |
| `look` | object `{"recipe": "<name>"}`, or `{"v": 4}` | no | the site wears a recipe of `factory/looks/recipes.json` (or `--recipe <name>` on the command line, which wins): one token block from `bridge.css`, the pages marked `data-look="<name>"`, the recipe's own fonts shipped with their licence texts. A recipe whose text pairs fail (`look.mjs` PAIRS) or whose font family is neither in `fonts/fonts.css` nor in `factory/looks/fonts` is refused by name, before anything is written | no key: today's build, byte for byte. An unknown recipe stops the build and lists the known ones |
| `data` | object | yes | `data.map.sideOverrides` (which side a city label sits on), `data.listings.lead` and `.disclose` (the lead picture and the AI-altered notice per listing), `data.build.typo`, `.postFix`, `.cityNote`, `.anchor` (build-time fixes of titles, descriptions and anchors) | the code reads each as `DATA.x.y`: a missing branch stops the build with a TypeError. UNPROVEN for each leaf |

## 3. `identity`, one by one

The kit reads these by name through `need('<name>')` (pack.mjs). A name the pack lacks stops the build with `cinema kit: the pack lacks identity.<name>`. The built bytes of the source pack are unchanged by the move (`test/same-as-source.test.mjs`, 2 of 2).

| Key | Type | Needed | Where it shows | Absent |
|---|---|---|---|---|
| `prefix` | text, short code | yes | the internal code of the output: class names, page globals, id stems; not shown in words | empty prefix. UNPROVEN whether the output then still works |
| `person.first`, `person.last`, `person.full` | text | yes | the agent's name in headings, bylines, the agent card, schema, the licence line | the build stops with a TypeError (`ID.person.first`) |
| `licence.prefix` | text, e.g. `"CA DRE #"` | yes in the launch view | the licence lines of the footer and the schema | the launch view stops. UNPROVEN for the default view |
| `licence.digits` | number | yes in the launch view | how many digits a licence number has (the licence line is parsed with it) | the launch view stops |
| `licence.agent` | text, digits | no | the agent's licence number: with it the launch footer line is made from `person.full` + `licence.prefix` + the number; without it the written line of `launch.json` `facts.agentLine` is used | the written line is used |
| `licence.broker.name`, `licence.broker.number` | text | no | the broker's name and licence number in the launch footer | the written line of `launch.json` `facts.brokerLine` is used |
| `brand.name`, `brand.suffix` | text | yes | the brand's name in the logo, titles and schema (`suffix` is the part set apart, e.g. `" Realty"`) | the build stops with a TypeError (`ID.brand.name`). UNPROVEN for `suffix` alone |
| `email` | text | yes | contact page, footer, schema, mailto links | stops: `the pack lacks identity.email` |
| `phone` | text, digits only | yes | the header, footer, tel links, schema and the page text (the page text is written `{{PHONE}}`-style in the seo-pages and filled from this) | stops: `the pack lacks identity.phone` |
| `hours` | text | yes | office hours on the contact page and in the schema | stops: `the pack lacks identity.hours` |
| `origin` | text, the site's web address with its scheme | yes | the canonical address, the sitemap, the social cards, the schema ids | stops: `the pack lacks identity.origin` |
| `social.instagram`, `social.facebook`, `social.youtube`, `social.tiktok` | text, URL | yes | the footer links and the schema `sameAs` (about page: instagram and facebook) | stops: `the pack lacks identity.social.<name>` |
| `hosts.mls` | text, a host name | yes | the links to the client's MLS search | stops: `the pack lacks identity.hosts.mls` |

## 4. `modules`, one by one

`"modules": {"terrainMap": true, "film": true, "marketData": true, "calculator": true, "chat": true}`.
Type: boolean for each. Needed: no. Absent key, or `true`: that part is in the site, and the site is the source site byte for byte (same-as-source, 2 of 2, checked with the key absent and with all five true). `false`: that part's pages, nav links, scripts, styles and assets are not written, and no link points to a removed page. A key that is not one of the five, or a value that is not true or false, stops the build (`modules.mjs`). Proof: one test per switch and one for all five off, default and launch views, in `test/modules.test.mjs`.

| Key | What it covers when false | What it does not cover |
|---|---|---|
| `terrainMap` | the 3D valleys map and its pins and stills: `map.js`, the `valleys` section of Home and the hub, `map-still-*` files, `map-stills.json` and `src/terrain-data.js` are not read | the Leaflet city maps, the relief tiles and `city-stills`, the relief hero pictures, `contours.svg` and the contour motif on the page heads stay: they are not the 3D map. UNPROVEN whether the owner wants them in this switch |
| `film` | the hero film and its caption and pause button, the band films, the About page's film section, the profile film; the check of the film files | the picture files of a film cannot leave the output: `assets/site-media` is a link to the whole media folder, so only the references leave. The credentials strip's pause button is not a film part and stays |
| `marketData` | the monthly market post (`seo-pages/market`), the home-valuation city pages (`home-valuation/<city>/`) and their nav chips, the "city in numbers" section of the city pages, every line of a seo-page that holds a `{{fact:}}` or `{{src:}}` token (a head left with no text goes too), the claims check of `market.json` | the figures typed by hand in `data.json` and the text pages without a fact token |
| `calculator` | the `/mortgage-calculator/` page (its old address answers 404 on purpose), the calculator blocks on the property, sell and buy pages, the nav, footer and chip links to it, and the calculator script and styles | a text mention in prose that has no link stays |
| `chat` | `chat.js`, the chat button and its styles, the chat's data block (the Turnstile key's block stays when the key is set), and the words "or the chat" of the cookie text | none known |

The "Lists" part of the owner's list of switches is already a launch switch: `launch.json` `show` (and env `CINEMA_EMPTY`). No `modules` key was added for it.
