# Home page sections

Generated from `sections.json` by `node tools/make-sections-md.mjs`; do not edit it by hand (`test/sections.test.mjs` fails when it differs). Line numbers are found from anchor text in the code, so they are current.

## Signal home page

The hero is first and the closing call is last; the others move with `"home": {"order": [...]}` in pack.json (every movable section named once). A variant is chosen with `"home": {"variants": {"<section>": "<variant>"}}`. A variant has the same job as its section, reads the same pack data, keeps its links, form and data attributes, and takes every colour, font, radius and shadow from the kit tokens, so every recipe and own look drives it.

| # | section | id | written by (build.mjs) | style unit | pack data it reads | moves | variants (from) |
|---|---|---|---|---|---|---|---|
| 1 | hero | #hero | build.mjs:417; src/v4/partials/hero.html | src/v4/site.css:184 | hero.heading (page /); hero.image (page /); hero.eyebrowFull; hero.eyebrowShort; hero.cityExample; homeSearchUrl; route cities (name, homes link) | no, first: the first screen and the search form | default (signal), cinema (cinema) |
| 2 | trust | #trust | build.mjs:418; src/v4/partials/trust.html | src/v4/site.css:311 | page / sections.trust.items[0..1] label and value; settings licence holder and number; name.short; trust.reach | yes | default (signal) |
| 3 | three-ways | #three-ways | build.mjs:419; src/v4/partials/three-ways.html | src/v4/site.css:358 | page / sections.three-ways.heading; page / sections.three-ways.cards[0..2] title, text, linkLabel, linkTo; photos.lake.file | yes | default (signal), cinema (cinema) |
| 4 | home-value | #home-value | build.mjs:420; src/v4/partials/home-value.html | src/v4/site.css:419 | page / sections.home-value.heading; page / sections.home-value.lead; page / sections.home-value.points[0..3] text; hvCityDefault; consent text | yes | default (signal) |
| 5 | how-we-sell | #how-we-sell | build.mjs:421; src/v4/partials/how-we-sell.html | src/v4/site.css:504 | page / sections.how-we-sell.heading; page / sections.how-we-sell.steps[0..4] title and text | yes | default (signal) |
| 6 | areas | #areas | build.mjs:422; src/v4/partials/areas.html | src/v4/site.css:601 | areasHome eyebrow, heading, lead; areas.roads; route cities (name, homes, realtor, sell links); fragments/areas-map.html | yes | default (signal) |
| 7 | our-listings | #listings | build.mjs:423; src/v4/partials/listings.html | src/v4/site.css:717 | listing rows placed on page / (our-listings); homeSearchUrl; route cities; consent text (home finder) | yes | default (signal) |
| 8 | recently-sold | #recently-sold | build.mjs:424; src/pages/cards-section.html | src/pages/pages.css:52 | listing rows placed on page / (recently-sold); no row means no section; homeSearchUrl | yes | default (signal) |
| 9 | about-team | #about-team | build.mjs:425; src/v4/partials/about-team.html | src/v4/site.css:821 | page / sections.about-team.heading and body; team rows fed to page / (team-grid); photos.hills (file, alt, credit) | yes | default (signal) |
| 10 | partners | #partners | build.mjs:426; build.mjs partnersHtml | src/pages/pages.css:295 | partners (items, background) | yes | default (signal) |
| 11 | closing-cta | #closing-cta | build.mjs:427; src/v4/partials/closing-cta.html | src/v4/site.css:896 | page / sections.closing-cta.heading and lead; contact topics; consent text; photos.stone (credit); phone | no, last: the page's last form, directly above the footer (site.js binds it) | default (signal) |

## Variants

| section | variant | from | harvested from | partial | style sheet (only on a page that wears it) |
|---|---|---|---|---|---|
| hero | cinema | cinema | heroFilm | src/variants/hero-cinema.html | src/variants/hero-cinema.css |
| three-ways | cinema | cinema | purpose (paths) | src/variants/three-ways-cinema.html | src/variants/three-ways-cinema.css |

## Cinema home page (the source of the ported variants)

Read from `factory/kits/cinema/build.mjs` (home page, in the order it prints) and `src/style.css`. Nothing of the cinema kit is edited or copied: only the composition is ported.

| # | cinema section | written by | style unit | nearest signal section | how the composition differs | ported as |
|---|---|---|---|---|---|---|
| 1 | heroFilm | build.mjs:613 (defined), 638 | src/style.css:293 | hero | Full-height film still, one centred stack (rule-flanked eyebrow, wide uppercase serif name, one line, two buttons) and a foot row with caption, scroll cue and pause. Signal: a 90svh photo, heading left-aligned, the search card as the main action. | variant hero/cinema |
| 2 | purpose | build.mjs:640 | src/style.css:384 | three-ways | A centred statement, then three photo tiles in a 12-column collage: one tall tile of seven columns over two rows, two of five columns. Signal: three equal accordion cards over one dark photo. | variant three-ways/cinema |
| 3 | proof | build.mjs:653 | src/style.css:401 | trust | A tall night band, centred heading and five large numerals in ruled columns over a map line pattern. Signal: a slim strip of two figures. Not ported: the signal pack holds two figures, the band needs five. | not ported |
| 4 | meet | build.mjs:660 | src/style.css:417 | about-team | An editorial split: a full-height portrait on one half, serif lede and body on a stone panel on the other. Signal: heading and body on one side, a landscape photo on the other, then a team grid. | not ported |
| 5 | featured | build.mjs:532 (defined), 673 | src/style.css:1406 | our-listings | One listing as a full-bleed photograph with price, address and one button over a gradient. Signal: a home finder form and a card grid. | not ported |
| 6 | homes | build.mjs:675 | src/style.css:427 | our-listings | A centred head and a horizontal rail of listing cards with a progress bar and arrows. Signal: the same cards in a three-column grid. | not ported |
| 7 | valleys | build.mjs:563 (defined), 680 | src/style.css:2378 | areas | A night band: copy and grouped city lists on the left, a dark terrain map with glowing city marks on the right. Signal: a light map with a route line and a card listing every city. | not ported |
| 8 | words | build.mjs:682 | src/style.css:480 | none | A night quote slider with a side heading. Signal has no testimonial section on the home page. | not ported |
| 9 | value | build.mjs:689 | src/style.css:512 | home-value | A full-bleed photograph with a floating card: heading, three points, one button. Signal: a light two-column block with the address form and an estimate card. | not ported |
| 10 | accolades | build.mjs:694 | src/style.css:524 | partners | A thin ruled strip of credentials. Signal: a strip of partner logos over a photograph. | not ported |
| 11 | journal | build.mjs:698 | src/style.css:534 | none | A feature post and two side posts on a stone ground. Signal has no blog block on the home page. | not ported |
| 12 | cta-band | build.mjs:706 | src/style.css:570 | closing-cta | A centred call over a film still with two buttons. Signal: a split with a photograph and the contact form. | not ported |
