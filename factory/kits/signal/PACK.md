# The signal kit's pack: its written shape

A pack is the folder of one client's values. The kit (templates, styles, code) holds no client word; it reads the pack. This file lists every file of a pack and every key of pack.json: its type, whether a build needs it, where it shows on the site, and what happens when it is absent. It is written by tools/make-pack-md.mjs from pack.schema.json, the row rules of lib/pack-check.mjs and the file table of the tool. A test fails when this file is not what the tool would write.

Three commands:

- `node check-pack.mjs --pack <dir>`: exit 0 and one line when the pack can build. Otherwise exit 1 and one line per fault: the file, the key and what is wrong.
- `node build.mjs --pack <dir> --out <dir>`: runs the same check first and stops with those lines (and one more: "BUILD STOPPED: the pack does not pass check-pack (N faults)").
- `node tools/stamp-measure.mjs --pack <dir>`: writes the two freshness hashes into site-measure.json (see that file below).

A ready pack with neutral sample values is `packs/plain/` (no client word, number, photo or logo). Copy it and replace the values. It is written by `node tools/make-plain-pack.mjs [--out <dir>]` (test/plain-pack.test.mjs proves the committed pack is what the tool writes).

## How this was found

By reading build.mjs, lib/*.mjs and the templates, and by experiment on a scratch copy of the plain pack: every one of the 181 leaf keys of pack.json was removed in turn and the build run (110 stopped the build with a stack trace, 71 built; 12 of those 71 changed nothing in the output of the plain pack); a marker word was put into every string key to find the pages where it shows (78 string keys; 4 are in scripts or files and are set by hand in the table); and every field of 14 sample rows was removed in turn (252 builds; 138 stopped the build). Every one of the 138 + 110 removals that stopped the build is now caught by check-pack with a named fault before the build starts. Each of the 35 pack files was also taken out in turn, once with the check and once without it (the "raw build" in the file table). A key whose effect I could not determine says UNPROVEN.

## Files of a pack

| File | Type | Build needs it | Where it shows | When absent | Note |
|---|---|---|---|---|---|
| pack.json | JSON object | yes | every page | check-pack names the first fault; a raw build stops with a stack trace | every client value; the next table |
| rows.json | JSON array of { id, collection, data } | yes | every page: all text, the team, the areas, reviews, FAQs, notices, redirects | raw build: ENOENT stack trace | the rows the platform validates; fields the build reads beyond the validator are listed below |
| contract.json | JSON: the site contract (pages, page types, collections) | yes | the page list and every rule the rows are checked against | raw build: ENOENT stack trace | its path comes from pack.json files.contract |
| site-measure.json | JSON: inputs { css, markup }, css.templates, slots | yes | no page: which CSS each page loads and the picture sizes | raw build: "BUILD STOPPED: WG-2 src/site-measure.json is missing"; a stale one: "...is stale". Make it with tools/measure-site.mjs (not in this kit: UNPROVEN where it is); for a pack whose coverage you accept, tools/stamp-measure.mjs --pack <dir> | the hashes depend on the kit styles and on every pack value a template fills in |
| plan/sitemap.json | JSON: { links: [{ from, to, anchor, type }] } | yes | every page: the related-links list (build.mjs: PLAN.links filtered by page) | raw build: ENOENT stack trace | its path comes from pack.json files.plan |
| fragments/areas-map.html | HTML: the map of the cities | yes | home page and areas hub: the map in the areas band | raw build: ENOENT stack trace | a template says @@file:areas-map.html@@; the map base picture is /assets/code/corridor-base.jpg |
| assets/brand/<slug>-wordmark.svg, -wordmark-light.svg, -mark.svg, -mark-light.svg | SVG | yes | header (wordmark), footer (wordmark-light), page layout and closing band (mark, mark-light) | raw build: runs; the page shows a broken picture. check-pack stops | the file names are fixed in the kit templates; <slug> is pack.json slug |
| assets/brand/partners/*.svg | SVG | only the ones pack.json partners.items[].mark names | home page: the partners band | raw build: runs; broken picture. check-pack stops |  |
| assets/stock/home-hero.jpg (the file rows.json page:/ hero.image.asset names) | JPEG, at least 1600 px wide | yes | home page: hero picture | raw build: runs; no sized copies are made and the picture is broken. check-pack stops | width 1600 or more is a platform rule (I-MEDIA-SIZE); pictures of 700 px or more get WebP and AVIF copies made with ffmpeg |
| assets/stock/<area photo> (rows.json area heroImage.asset) | JPEG, at least 1200 px wide | one per area row | the city pages: hero picture | raw build: runs; no sized copies, broken picture. check-pack stops |  |
| assets/stock/<file> for pack.json heroPhotos.*.file, photos.hills/lake .file, og image, partners.bg | JPEG | yes, each named one | the page the key names (see the key table) | raw build: runs; broken picture. check-pack stops |  |
| assets/stock/home-stone-trees-crop.jpg | JPEG | yes (the name is fixed in src/v4/partials/closing-cta.html) | closing band | raw build: runs; broken picture. check-pack stops | a fixed name in the kit: see "What the kit fixes" |
| assets/stock/CREDITS.md | Markdown | yes, may hold only a header | no page: the credit table (the build deletes it from the output) | raw build: crash (readFileSync) |  |
| assets/team/<name>.jpg | JPEG, 160 x 160 or larger | one per team row that has photo.asset | team page and agent profile pages | raw build: runs; broken picture. check-pack stops. Only names that end .jpg are copied | the assets/team folder must exist |
| assets/code/home-value-value-card-v4.png | PNG | yes (fixed name in src/v4/partials/home-value.html) | home page home-value section: the card | raw build: runs; broken picture. check-pack stops |  |
| assets/code/corridor-base.jpg | JPEG | yes (named by fragments/areas-map.html and src/v4/partials/areas.html) | the map base | raw build: runs; broken picture. check-pack stops |  |
| assets/apple-touch-icon.png | PNG | yes | every page: the home-screen icon | raw build: crash (copyFile). check-pack stops |  |
| assets/listings/<slug>/<file> | JPEG | no | listing pages | the build skips the folder | the plain pack has none: the listing pages are UNPROVEN with plain data |
| assets/img-cache/ | cache folder | no | no page | the build makes its own cache under --meta |  |
| facts/cities/<city slug>.json | JSON: { facts: [{ source }] } | no | city pages: the source link of a Census sentence | the link is pack.json sourceLinks.censusDefault | path from pack.json files.factsCities |
| fx-rows.json | JSON array | no | no page: read only with --css-full --fx | no effect on a normal build | path from pack.json files.fxRows |

## Keys of pack.json

"Needed" says what the removal run showed: "yes (the build stops)" is a stack trace in a raw build; "yes (the output changes)" is a build that runs and writes empty text, the word "undefined" or a missing link. check-pack faults every key that is "yes". The type and the required keys are in pack.schema.json. A key marked `[]` is a list entry.

| Key | Type | Needed | Where it shows | When absent | What it is |
|---|---|---|---|---|---|
| `areas` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Values of the areas band |
| `areas.roads` | string | yes (the build stops) | areas-we-serve, home | the build stops with a stack trace (check-pack names the key first) | Road names shown on the home page areas band and the areas hub (the "roads" line) |
| `hero` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Home page hero text |
| `hero.eyebrowFull` | string | yes (the build stops) | home | the build stops with a stack trace (check-pack names the key first) | Small line above the home hero heading |
| `hero.cityExample` | string | yes (the build stops) | home | the build stops with a stack trace (check-pack names the key first) | Example city or ZIP shown in the home search box |
| `hero.eyebrowShort` | string | yes (the build stops) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build stops with a stack trace (check-pack names the key first) | Short region line used in the headers of inner pages |
| `trust` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Trust strip |
| `trust.reach` | string | yes (the build stops) | home | the build stops with a stack trace (check-pack names the key first) | Text of the reach figure in the trust strip |
| `homeSearchUrl` | string | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Full URL of the outside home-search site |
| `phone` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Business phone |
| `phone.display` | string | yes (the build stops) | every page with a form: the line "Not sent: please call <phone>." (src/pages/wizard.js); in running text the build links it to tel: | the build stops with a stack trace (check-pack names the key first) | Phone as shown on the page (the build links it in running text) |
| `phone.tel` | string | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 4 output file(s) | Phone for tel: links, with +country code |
| `demo` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Demo values |
| `demo.phone` | string | yes (the build stops) | home page closing band: the phone the demo button fills in (src/v4/site.js) | the build stops with a stack trace (check-pack names the key first) | Phone number the demo form shows when it fills a sample |
| `instagram` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Instagram |
| `instagram.handle` | string | yes (the build stops) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build stops with a stack trace (check-pack names the key first) | Handle with @, shown in the footer and the social line |
| `photos` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Named photos of the home page |
| `photos.hills` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Hills picture |
| `photos.hills.file` | string | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | File name under assets/stock |
| `photos.hills.alt` | string | yes (the build stops) | home | the build stops with a stack trace (check-pack names the key first) | Alt text |
| `photos.hills.credit` | string | yes (the build stops) | home | the build stops with a stack trace (check-pack names the key first) | Credit text |
| `photos.lake` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Lake picture |
| `photos.lake.file` | string | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | File name under assets/stock |
| `photos.stone` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Stone picture |
| `photos.stone.credit` | string | yes (the build stops) | agent-profile/sample-agent-five, agent-profile/sample-agent-four, agent-profile/sample-agent-one and 15 more pages (18 in all) | the build stops with a stack trace (check-pack names the key first) | Credit text |
| `name` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | The business name in three forms |
| `name.full` | string | yes (the build stops) | 404, accessibility-statement, agent-profile/sample-agent-five and 28 more pages (31 in all) | the build stops with a stack trace (check-pack names the key first) | Full name with the group word |
| `name.short` | string | yes (the build stops) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build stops with a stack trace (check-pack names the key first) | Short name |
| `name.noGroup` | string | yes (the build stops) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build stops with a stack trace (check-pack names the key first) | Name without the group word |
| `slug` | string | yes (the build stops) | the brand file names /assets/brand/<slug>-*.svg (header, footer, closing band, wizard) | the build stops with a stack trace (check-pack names the key first) | Short lowercase id of the business; names the /assets/brand/<slug>-*.svg files |
| `files` | object | yes (the build stops) | no page | the build stops with a stack trace (check-pack names the key first) | Where the pack keeps its data files (paths from the pack folder) |
| `files.plan` | string | yes (the build stops) | no page: where the pack keeps this file | the build stops with a stack trace (check-pack names the key first) | The page plan JSON (sitemap, internal links) |
| `files.measure` | string | yes (the build stops) | no page: where the pack keeps this file | the build stops with a stack trace (check-pack names the key first) | The site measure JSON (WG-2: the CSS each template needs) |
| `files.fxRows` | string | no | no page | no effect (read only with --css-full --fx) | Optional: effects rows, read only with --css-full --fx |
| `files.rows` | string | yes (the build stops) | no page: where the pack keeps this file | the build stops with a stack trace (check-pack names the key first) | The content rows JSON |
| `files.contract` | string | yes (the build stops) | no page: where the pack keeps this file | the build stops with a stack trace (check-pack names the key first) | The site contract (pages, collections) JSON |
| `files.factsCities` | string | no | city pages: the source link of a Census sentence | pages link sourceLinks.censusDefault | Optional: folder of facts per city (<slug>.json); a page without one links sourceLinks.censusDefault |
| `origin` | string | yes (the build stops) | every page: canonical link, sitemap, JSON-LD, security.txt | the build stops with a stack trace (check-pack names the key first) | Site origin: https:// then the host, with no trailing slash |
| `photoLicenceUrls` | object | no | photo credits: a credit that matches a key becomes a link to that licence (UNPROVEN: the plain pack has none) | UNPROVEN: read only when a photo credit matches a licence; no change on the plain pack | Photo credit text to licence URL; links a credit to its licence page |
| `site` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Two text lines of the site data |
| `site.brokerLineHtml` | string | yes (the build stops) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build stops with a stack trace (check-pack names the key first) | Footer broker line; {brokerNumber} is filled |
| `site.financingLineHtml` | string | yes (the build stops) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build stops with a stack trace (check-pack names the key first) | Footer financing line; {nmls} and {lender} are filled |
| `route` | array (at least 1) | yes (the build stops) | home page, areas hub and the finder forms: the city list and the map, in this order | the build stops with a stack trace (check-pack names the key first) | City slugs in the order of the corridor map; each must be an areas row slug |
| `partners` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | The partners band on the home page |
| `partners.items` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | The partner logos with their one-line text |
| `partners.items[]` | object | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) |  |
| `partners.items[].mark` | string | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | HTML of the logo image |
| `partners.items[].line` | string | yes (the build stops) | home | the build stops with a stack trace (check-pack names the key first) | One-line text under the logo |
| `partners.bg` | string | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Background picture of the band (an /assets/ path) |
| `partners.eyebrow` | string | yes (the output changes) | home | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Small line above the band |
| `partners.credit` | string | yes (the output changes) | home | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Credit line for that picture |
| `heroPhotos` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Hero picture of each page, keyed by page path, plus default and team |
| `heroPhotos.default` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Picture of every page with no entry of its own |
| `heroPhotos.default.file` | string | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 8 output file(s) |  |
| `heroPhotos.default.w` | number | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) |  |
| `heroPhotos.default.h` | number | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) |  |
| `heroPhotos.default.credit` | string | yes (the build stops) | 404, accessibility-statement, blog and 5 more pages (8 in all) | the build stops with a stack trace (check-pack names the key first) |  |
| `heroPhotos.default.alt` | string | yes (the build stops) | 404, accessibility-statement, blog and 5 more pages (8 in all) | the build stops with a stack trace (check-pack names the key first) |  |
| `heroPhotos.team` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Picture of the team page and the agent profile pages |
| `heroPhotos.team.file` | string | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 7 output file(s) |  |
| `heroPhotos.team.w` | number | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) |  |
| `heroPhotos.team.h` | number | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) |  |
| `heroPhotos.team.credit` | string | yes (the build stops) | agent-profile/sample-agent-five, agent-profile/sample-agent-four, agent-profile/sample-agent-one and 4 more pages (7 in all) | the build stops with a stack trace (check-pack names the key first) |  |
| `heroPhotos.team.alt` | string | yes (the build stops) | agent-profile/sample-agent-five, agent-profile/sample-agent-four, agent-profile/sample-agent-one and 4 more pages (7 in all) | the build stops with a stack trace (check-pack names the key first) |  |
| `heroPhotos.<page path>.file` | string | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | one entry for each page that has its own picture (this pack: /buying, /selling, /financing, /home_value, /connect, /areas-we-serve/) |
| `heroPhotos.<page path>.w` | number | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | one entry for each page that has its own picture (this pack: /buying, /selling, /financing, /home_value, /connect, /areas-we-serve/) |
| `heroPhotos.<page path>.h` | number | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | one entry for each page that has its own picture (this pack: /buying, /selling, /financing, /home_value, /connect, /areas-we-serve/) |
| `heroPhotos.<page path>.credit` | string | yes (the build stops) | buying | the build stops with a stack trace (check-pack names the key first) | one entry for each page that has its own picture (this pack: /buying, /selling, /financing, /home_value, /connect, /areas-we-serve/) |
| `heroPhotos.<page path>.alt` | string | yes (the build stops) | buying | the build stops with a stack trace (check-pack names the key first) | one entry for each page that has its own picture (this pack: /buying, /selling, /financing, /home_value, /connect, /areas-we-serve/) |
| `mega` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | The five mega-menu panels |
| `mega.buy` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Mega-menu panel Buy |
| `mega.buy.eyebrow` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Small line |
| `mega.buy.title` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel heading |
| `mega.buy.text` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel paragraph |
| `mega.buy.cta` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Button as [label, path, wizard id] |
| `mega.buy.primary` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Menu links as [label, path, note, wizard id] |
| `mega.buy.citiesTitle` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Heading of the city list |
| `mega.sell` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Mega-menu panel Sell |
| `mega.sell.eyebrow` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Small line |
| `mega.sell.title` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel heading |
| `mega.sell.text` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel paragraph |
| `mega.sell.cta` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Button as [label, path, wizard id] |
| `mega.sell.primary` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Menu links as [label, path, note, wizard id] |
| `mega.sell.citiesTitle` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Heading of the city list |
| `mega.areas` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Mega-menu panel Areas |
| `mega.areas.eyebrow` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Small line |
| `mega.areas.title` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel heading |
| `mega.areas.text` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel paragraph |
| `mega.areas.cta` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Button as [label, path, wizard id] |
| `mega.team` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Mega-menu panel Team |
| `mega.team.eyebrow` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Small line |
| `mega.team.title` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel heading |
| `mega.team.text` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel paragraph |
| `mega.team.cta` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Button as [label, path, wizard id] |
| `mega.about` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Mega-menu panel About |
| `mega.about.eyebrow` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Small line |
| `mega.about.title` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel heading |
| `mega.about.text` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Panel paragraph |
| `mega.about.cta` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Button as [label, path, wizard id] |
| `mega.about.primary` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Menu links as [label, path, note, wizard id] |
| `hvCityDefault` | string | yes (the build stops) | home_value, home | the build stops with a stack trace (check-pack names the key first) | City name the home-value form shows on pages with no city |
| `ogImage` | string | yes (the output changes) | every page: the share-picture meta tags | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Path of the social share picture (an /assets/ path) |
| `emptyLine` | string | yes (the build stops) | homes-for-sale-in-sample-city-1, homes-for-sale-in-sample-city-2, homes-for-sale-in-sample-city-3 and 5 more pages (8 in all) | the build stops with a stack trace (check-pack names the key first) | Line shown on a page that has no listings yet |
| `areasHome` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Heading block of the areas band on the home page |
| `areasHome.eyebrow` | string | yes (the build stops) | home | the build stops with a stack trace (check-pack names the key first) | Small line above the heading |
| `areasHome.heading` | string | yes (the output changes) | home | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Heading (use *word* for the emphasised word) |
| `areasHome.lead` | string | yes (the build stops) | home | the build stops with a stack trace (check-pack names the key first) | Paragraph under the heading |
| `areasHub` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Heading block of the /areas-we-serve/ page |
| `areasHub.eyebrow` | string | yes (the build stops) | areas-we-serve | the build stops with a stack trace (check-pack names the key first) | Small line above the heading |
| `areasHub.heading` | string | yes (the output changes) | areas-we-serve | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Heading |
| `areasHub.lead` | string | yes (the build stops) | areas-we-serve | the build stops with a stack trace (check-pack names the key first) | Paragraph under the heading |
| `orgLogo` | string | yes (the output changes) | every page: the logo of the business in the page data (JSON-LD) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Path of the organisation logo used in the JSON-LD (an /assets/ path) |
| `contentDate` | string | yes (the output changes) | sitemap.xml: lastmod of every page | the build runs; sitemap.xml lastmod is the word undefined | ISO date the content was written; the sitemap lastmod value |
| `teamGroups` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Groups of the team page; a team row joins the first group whose match pattern fits its group key |
| `teamGroups[]` | object | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) |  |
| `teamGroups[].key` | string | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Group key a team row carries |
| `teamGroups[].label` | string | yes (the build stops) | team | the build stops with a stack trace (check-pack names the key first) | Short label |
| `teamGroups[].title` | string | yes (the output changes) | team | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Heading of the group (*word* is emphasised) |
| `teamGroups[].match` | string or null | yes (the output changes) | - | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Regular expression a team row group key must match (null for the last group, which takes everyone else) |
| `brokerOf` | object | yes (the build stops) | agent profile pages: the broker of record | the build stops with a stack trace (check-pack names the key first) | Agent licence number to the licence number of the broker of record (must be a number held in the settings row licences) |
| `brokerName` | object | yes (the build stops) | agent profile pages: the broker company name | the build stops with a stack trace (check-pack names the key first) | Broker licence number to the broker company name |
| `t` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Small texts the templates use |
| `t.reviewsSource` | string | no | reviews page: the source line of a review that has no givenOn date | only reviews with no givenOn show the gap | Source line of a review that has no givenOn date |
| `t.teamNote` | string | yes (the output changes) | team | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Note under the team page |
| `t.postsNote` | string | yes (the output changes) | blog | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Note on the blog page |
| `t.listingsDesc` | string | yes (the build stops) | listings | the build stops with a stack trace (check-pack names the key first) | Meta description of the listings page |
| `agentsNote` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | The line on each city agent page naming the agents who serve the city |
| `agentsNote.text` | string | yes (the build stops) | realtor-in-sample-city-1, realtor-in-sample-city-2, realtor-in-sample-city-3 | the build stops with a stack trace (check-pack names the key first) | Template with {city}, {primary} and {extra} |
| `agentsNote.primary` | string | yes (the output changes) | realtor-in-sample-city-1, realtor-in-sample-city-2, realtor-in-sample-city-3 | the build runs; the text it fills is empty or the word undefined, on 3 output file(s) | Name of the agent who serves every city |
| `agentsNote.extraCities` | array (at least 1) | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | City slugs whose agent page gets agentsNote.extra |
| `agentsNote.extra` | string | yes (the output changes) | realtor-in-sample-city-2 | the build runs; the text it fills is empty or the word undefined, on 1 output file(s) | Text added after the primary name on the pages of the cities in extraCities (starts with a space) |
| `homeSearchHost` | string | yes (the build stops) | no page: the build stops when a link to this host is left in the client view | the build stops with a stack trace (check-pack names the key first) | Host name of the outside home-search site; the build stops if a link to it is left in the client view |
| `sourceLinks` | object | no | - | UNPROVEN: read only when page text cites Census, Homes.com or the DRE lookup; absent gives an undefined link | Link targets for source phrases in running text |
| `sourceLinks.agentProfile` | string | no | running text that says Homes.com: becomes a link | no change in the built output of the plain pack | Link for the text "Homes.com" |
| `sourceLinks.licenceLookup` | string | no | running text that says DRE public lookup: becomes a link | no change in the built output of the plain pack | Link for the text "DRE public lookup" |
| `sourceLinks.censusDefault` | string | no | running text that cites the Census when the city has no facts file: becomes a link | no change in the built output of the plain pack | Link for Census text on a page that has no facts file |
| `securityExpires` | string | yes (the output changes) | /.well-known/security.txt: the Expires line | the build runs; .well-known/security.txt reads "Expires: undefined" | Expiry date of /.well-known/security.txt |
| `wizard` | object | yes (the build stops) | - | the build stops with a stack trace (check-pack names the key first) | Wizard texts |
| `wizard.financingConsent` | string | yes (the output changes) | 404, accessibility-statement, agent-profile/sample-agent-five and 27 more pages (30 in all) | the build runs; the text it fills is empty or the word undefined, on 30 output file(s) | Label of the financing consent box in the wizards |
| `clientWords` | array | no | no page: test/no-client-words.test.mjs reads it | no effect on the build (a test reads it) | Words of this client that must never appear in kit code (test only; the no-client-words test reads it) |
| `widePattern` | string | no | UNPROVEN: the city view flag "wide" (a slug that matches); where a template reads it was not traced | UNPROVEN: absent makes an undefined pattern, which matches every slug; where the wide flag shows was not traced | Regular expression on a city slug; a match marks the city as wide in the city view |
| `look` | object or string | no (optional) | every page: colours and type | the build uses look v4 (today's look); --recipe <name> or --look <file.json> (an own look, wins over the pack) on the command line also picks a look | Optional: which look the build uses ({"v":4} is today; {"recipe":"<name>"} for a recipe of factory/looks; {"own":{"name":"<slug>","palette":{"brand":"#rrggbb","second":"#rrggbb","ground":"paper\|night"},"type":"<id>","shape":"<id>","depth":"<id>","density":"<id>"}} for a look made from the client's own colour, second is optional, the ids are facets of factory/looks; the page is marked data-look=<name>); no key means v4 |
| `home` | object | no (optional) | the home page: the order of its sections and their variants | the home page is today's page: the registry's section order and the default variant of every section | Optional: how the home page is put together ({"order":[...]} the movable sections in the order wanted, each named once, the hero stays first and the closing call and footer last; {"variants":{"hero":"cinema","three-ways":"cinema"}} a variant composition of a section); the names are in sections.json (SECTIONS.md); a wrong or repeated or missing name stops the build with one line |

## Rows (rows.json) beyond the platform validator

The platform validator (contracts/validate.mjs) runs on every row. The build reads more than it checks, so check-pack also faults, per row:

Rows and fields the build reads:

- `settings`: `businessName`, `phone`, `homeSearchUrl`, `address.street`, `address.city`, `address.region`, `address.postalCode`, `licences[0].authority`, `licences[0].number`, `licences[1].authority`, `licences[1].number`
- `page:/`: `sections.hero.image.asset`, `sections.hero.image.alt`, `sections.trust.items[0].label`, `sections.trust.items[0].value.value`, `sections.trust.items[1].label`, `sections.trust.items[1].value.value`, `sections.three-ways.heading`, `sections.three-ways.cards[0].title`, `sections.three-ways.cards[0].text`, `sections.three-ways.cards[0].linkLabel`, `sections.three-ways.cards[0].linkTo`, `sections.three-ways.cards[1].title`, `sections.three-ways.cards[1].text`, `sections.three-ways.cards[1].linkLabel`, `sections.three-ways.cards[1].linkTo`, `sections.three-ways.cards[2].title`, `sections.three-ways.cards[2].text`, `sections.three-ways.cards[2].linkLabel`, `sections.three-ways.cards[2].linkTo`, `sections.home-value.heading`, `sections.home-value.lead`, `sections.home-value.points[0].text`, `sections.home-value.points[1].text`, `sections.home-value.points[2].text`, `sections.home-value.points[3].text`, `sections.how-we-sell.heading`, `sections.how-we-sell.steps[0].title`, `sections.how-we-sell.steps[0].text`, `sections.how-we-sell.steps[1].title`, `sections.how-we-sell.steps[1].text`, `sections.how-we-sell.steps[2].title`, `sections.how-we-sell.steps[2].text`, `sections.how-we-sell.steps[3].title`, `sections.how-we-sell.steps[3].text`, `sections.how-we-sell.steps[4].title`, `sections.how-we-sell.steps[4].text`, `sections.about-team.heading`, `sections.about-team.body`, `sections.closing-cta.heading`, `sections.closing-cta.lead`

Fields every row of a kind must hold:

- `areas`: `name`, `slug`, `heroImage.alt`
- `faqs`: `question`
- `notices`: `slug`, `text`
- `redirects`: `from`, `to`
- `testimonials`: `author`
- `team`: `name`, `role`
- `pages`: `seo.title`, `seo.description`

- A page of type service-page, agent-in-area, sell-in-area must hold `sections.body` (an object); a service-page must also hold `title`.
- Every team licence needs `source`.
- Every picture (an object with `asset`) outside the team rows needs numbers `width` and `height`; area pictures also need `credit`.
- The settings row needs two licences, one whose authority starts with "NMLS", and an instagram entry in socials.
- Every `brokerOf` value must be a licence number in settings.licences and have a `brokerName`.
- `notice-form-consent` text must hold "Message and data rates may apply; reply STOP to opt out."
- Team photos must end in `.jpg` (only those are copied).
- Rich text takes only the tags of the platform allow-list, and an internal link must be a root path of lowercase words that ends in "/" (for example /areas-we-serve/). A link to /connect or /financing cannot be written in row text.

## What check-pack does not check

- Whether the pack's content is good, or whether the coverage ranges in site-measure.json fit the pack's text and pictures. The plain pack's ranges are copied from a measured pack: UNPROVEN for plain data until tools/measure-site.mjs (not in this kit) is run on it in a browser.
- Anything the plain pack does not use: listings and posts (the plain pack has none) are UNPROVEN with plain data.
- The effect of an absent widePattern, sourceLinks or photoLicenceUrls beyond what the table says (UNPROVEN).
- A new way to stop the build that is not in the list above: the build then stops with its own message. Tell the owner of the kit and add the rule here.

## What the kit fixes (not in the pack)

These are written in kit code or templates, not in the pack, so a pack cannot change them:

- State-specific wording: "CA DRE", "California DRE real estate salesperson licence", "California Department of Real Estate", "NMLS", and the ", CA" after a city name in the page data.
- File names: /assets/stock/home-stone-trees-crop.jpg, /assets/code/home-value-value-card-v4.png, /assets/code/corridor-base.jpg.
- The finder form says "Any of the ten cities" whatever the number of areas.
- The demo button fills the name "Jordan Lee" and a fixed mail address.
- The partners band picture is written with a fixed width of 1700 and a height of 1200.
