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
<<FILES>>

## Keys of pack.json

"Needed" says what the removal run showed: "yes (the build stops)" is a stack trace in a raw build; "yes (the output changes)" is a build that runs and writes empty text, the word "undefined" or a missing link. check-pack faults every key that is "yes". The type and the required keys are in pack.schema.json. A key marked `[]` is a list entry.

| Key | Type | Needed | Where it shows | When absent | What it is |
|---|---|---|---|---|---|
<<KEYS>>

## Rows (rows.json) beyond the platform validator

The platform validator (contracts/validate.mjs) runs on every row. The build reads more than it checks, so check-pack also faults, per row:

Rows and fields the build reads:

<<NEEDS>>

Fields every row of a kind must hold:

<<FIELDS>>

- A page of type <<BODYTYPES>> must hold `sections.body` (an object); a service-page must also hold `title`.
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
