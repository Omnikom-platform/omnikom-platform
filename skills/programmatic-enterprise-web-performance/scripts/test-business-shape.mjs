// Usage: node test-business-shape.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// The class rule behind RIVALS-LOCAL: the business record keeps its places in locations[].serviceArea, never at the top. Two steps once read a top-level
// serviceArea (always empty) and sent no place to the model. A third wrong reader must not come back, whatever the variable is called.
// Every line with the token serviceArea in a .mjs under the scripts folder it is given and under tools/ is a fault unless the list below holds its file, its line and
// the hash (first 8 hex of sha1) of the trimmed line text; the line number is kept for messages only, so a line that moves is still allowed. A changed text is a fault. The only reader is placesOf (research-lib.mjs);
// the two prompt lines (rivals.mjs, phrases-check.mjs) call it. The rest are the writer (intake.mjs), other readers of locations[].serviceArea, comments, fixtures.
// client-copy-data.mjs and plan-site.mjs read locations[0] only: a job of their own, listed here as they stand.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const REPO = path.resolve(here, "..", "..", "..");
const SELF = "test-business-shape.mjs";
const COUNT = 172;
const ALLOW = [
  ["intake.mjs",349,"63327812"],
  ["test-first-read.mjs",84,"45f5cfa1"],
  ["test-rivals-never-stop.mjs",30,"5b2991b3"],
  ["test-rivals-walk.mjs",14,"dc09445b"],
  ["ai-oneshot.mjs",83,"a2b3bb05"],
  ["ai-oneshot.mjs",92,"485baa1b"],
  ["authority-lib.mjs",365,"3454e8f4"],
  ["capture-collect.mjs",127,"53804576"],
  ["checker-rules.mjs",47,"5368e4cc"],
  ["classify-business.mjs",29,"7b57ee12"],
  ["client-copy-data.mjs",172,"8ea90ed1"],
  ["client-copy-data.mjs",173,"520a9960"],
  ["client-copy-data.mjs",178,"ad964e9d"],
  ["client-copy-data.mjs",179,"8eaf8869"],
  ["client-copy-data.mjs",689,"a5e0978c"],
  ["intake.mjs",126,"c7a26f4e"],
  ["intake.mjs",208,"9e2b1170"],
  ["intake.mjs",283,"11963e5d"],
  ["intake.mjs",333,"6816f1f5"],
  ["intake.mjs",337,"485ed625"],
  ["lib-board.mjs",158,"7246a369"],
  ["local-centres.mjs",6,"8508ae4a"],
  ["local-centres.mjs",58,"0fe77cbf"],
  ["local-grid.mjs",228,"b747a6ec"],
  ["local-profile.mjs",4,"bcc6d25a"],
  ["local-profile.mjs",43,"17a60ada"],
  ["local-profile.mjs",57,"21a521b3"],
  ["measure-google-reads.mjs",21,"84ed5881"],
  ["phrases-check.mjs",44,"fcd70267"],
  ["test-phrase-hand.mjs",14,"5dfe9a2e"],
  ["test-phrase-worth.mjs",18,"2a5177ff"],
  ["test-audit-writer.mjs",626,"a4f889f1"],
  ["test-audit-writer.mjs",752,"cf096ff4"],
  ["test-audit-writer.mjs",769,"5b1ff111"],
  ["lib-read-area.mjs",133,"38ed4a35"],
  ["test-report-truth.mjs",15,"40657ce2"],
  ["plan-site.mjs",184,"9b39f2e3"],
  ["plan-site.mjs",359,"681c8ad1"],
  ["profile-inputs.mjs",80,"baad70e6"],
  ["profile-inputs.mjs",92,"28fa0461"],
  ["research-lib.mjs",147,"73c157a5"],
  ["research-lib.mjs",157,"465fe0c9"],
  ["research-lib.mjs",175,"2f96e3d5"],
  ["research-seeds.mjs",11,"b4af1bbd"],
  ["rivals.mjs",39,"310dc618"],
  ["targets-validate.mjs",134,"bc68df10"],
  ["test-ai-oneshot-intents.mjs",17,"10d6a863"],
  ["test-ai-oneshot.mjs",16,"44bd586a"],
  ["test-ai-oneshot.mjs",65,"8925fdcf"],
  ["test-approve.mjs",51,"d637f0bc"],
  ["test-approve.mjs",216,"fd0516e7"],
  ["test-approve.mjs",258,"f9789a29"],
  ["test-approve.mjs",265,"a5ebc1c7"],
  ["test-approve.mjs",369,"2647493f"],
  ["test-approve.mjs",383,"2defe656"],
  ["test-approve.mjs",660,"122eb761"],
  ["test-checker-rules.mjs",158,"ac62ca69"],
  ["test-city-centres.mjs",28,"091688c4"],
  ["test-city-centres.mjs",92,"57abf3ea"],
  ["test-client-board.mjs",276,"09c104fc"],
  ["test-client-copy.mjs",307,"0f5d5472"],
  ["test-client-copy.mjs",544,"4c18d468"],
  ["test-client-copy.mjs",546,"220dbe6a"],
  ["test-client-copy.mjs",547,"b3590e7e"],
  ["test-client-copy.mjs",874,"44bd586a"],
  ["test-copy-design.mjs",326,"0f5d5472"],
  ["test-first-page-map.mjs",19,"9fd9a286"],
  ["test-gather-filter.mjs",55,"5291e9a3"],
  ["test-gather-filter.mjs",93,"4cc1778b"],
  ["test-gather-filter.mjs",452,"c5511eef"],
  ["test-gather-filter.mjs",455,"e7136d70"],
  ["test-gather-filter.mjs",564,"eb2b043e"],
  ["test-gather-filter.mjs",611,"39239ef2"],
  ["test-gbp-profile.mjs",42,"df1e08f0"],
  ["test-intake-contact.mjs",28,"0528d8e2"],
  ["test-intake-contact.mjs",63,"d5168a09"],
  ["test-intake-contact.mjs",132,"53758cd0"],
  ["test-measure.mjs",246,"8af6afcd"],
  ["test-measure.mjs",367,"ea8c16c6"],
  ["test-national-mode.mjs",16,"aa2d345a"],
  ["test-national-mode.mjs",18,"ba093d2c"],
  ["test-national-mode.mjs",66,"6f971cfd"],
  ["test-national-mode.mjs",96,"f8255c9d"],
  ["test-national-mode.mjs",92,"111b90e2"],
  ["test-national-mode.mjs",118,"f6aadfc3"],
  ["test-national-mode.mjs",126,"554a0c1a"],
  ["test-national-mode.mjs",153,"e809e0d5"],
  ["test-national-mode.mjs",156,"7999b5b4"],
  ["test-national-mode.mjs",164,"b7528cba"],
  ["test-national-mode.mjs",176,"c2b3029e"],
  ["test-national-mode.mjs",186,"c7ace060"],
  ["test-national-mode.mjs",189,"4937f2af"],
  ["test-national-mode.mjs",194,"e8f62474"],
  ["test-national-mode.mjs",239,"57fcd34e"],
  ["test-oneshot-country.mjs",13,"e1a49691"],
  ["test-oneshot-country.mjs",38,"38ee1331"],
  ["test-phrases-from-prep.mjs",20,"3972b6c5"],
  ["test-phrases.mjs",328,"b8a8f2a6"],
  ["test-phrases.mjs",333,"933e6f64"],
  ["test-phrases.mjs",331,"fbe0d1e4"],
  ["test-phrases.mjs",335,"a7e9cb7b"],
  ["test-phrases.mjs",336,"d880fdf8"],
  ["test-phrases.mjs",337,"af5e3389"],
  ["test-phrases.mjs",338,"9d4f8eba"],
  ["test-phrases.mjs",339,"922dd555"],
  ["test-phrases.mjs",340,"51a55fff"],
  ["test-phrases.mjs",414,"1efd2259"],
  ["test-phrases.mjs",415,"1497fe05"],
  ["test-phrases.mjs",420,"2e32c294"],
  ["test-research-market.mjs",48,"22f61c43"],
  ["test-research-demand.mjs",31,"ebad5a7b"],
  ["test-research-kwp.mjs",21,"476ccf2b"],
  ["test-research-kwp.mjs",101,"0dace381"],
  ["test-research-no-volume.mjs",38,"5e25f5a8"],
  ["test-research.mjs",93,"742b04fa"],
  ["test-research.mjs",103,"5c5d9831"],
  ["test-research.mjs",155,"d62e096b"],
  ["test-research.mjs",309,"70e489ac"],
  ["test-rivals.mjs",19,"df6b27c4"],
  ["test-rivals.mjs",64,"60e6172e"],
  ["test-rivals.mjs",240,"347c6ce5"],
  ["test-rivals.mjs",246,"503178e1"],
  ["test-rivals.mjs",247,"cf986a9e"],
  ["test-rivals.mjs",248,"ffe3d54b"],
  ["test-rivals.mjs",249,"db645b77"],
  ["test-rivals.mjs",250,"922dd555"],
  ["test-rivals.mjs",251,"f414cdd9"],
  ["test-rivals.mjs",253,"3de56afb"],
  ["test-rivals.mjs",254,"cacb8f77"],
  ["test-rivals.mjs",320,"7c6335dd"],
  ["test-rivals.mjs",321,"874d5b59"],
  ["test-rivals.mjs",322,"e4f2333f"],
  ["test-sign-by-rule.mjs",32,"d637f0bc"],
  ["test-step-contracts.mjs",62,"6d71d49b"],
  ["test-browse-readers.mjs",30,"a3f690e3"],
  ["test-step-contracts.mjs",66,"8bc1b80f"],
  ["test-step-contracts.mjs",161,"4015ddf3"],
  ["test-step-contracts.mjs",245,"007f7245"],
  ["test-topic-filter.mjs",17,"4d7e5549"],
  ["test-area5-reads.mjs",21,"36fc10c7"],
  ["test-area5-reads.mjs",39,"a5eebd96"],
  ["test-area5-reads.mjs",98,"36fc10c7"],
  ["test-phrase-sheet-shape.mjs",13,"ac281304"],
  ["test-phrase-sheet-shape.mjs",39,"a51ed7c8"],
  ["test-staff-chain.mjs",74,"3ec77743"],
  ["research-lib.mjs",168,"98601d96"],
  ["test-grid-url.mjs",19,"5d700cef"],
  ["test-grid-url.mjs",21,"d030b301"],
  ["test-research.mjs",104,"c8c7d559"],
  ["test-research.mjs",105,"82d1e4eb"],
  ["test-rivals-local-edge.mjs",13,"36fc10c7"],
  ["test-orphan-1748.mjs",29,"6e04714c"],
  ["test-orphan-1748.mjs",33,"80a72e03"],
  ["test-orphan-1748.mjs",72,"95e8fde8"],
  ["tools/omnikom-cli/commands/take.mjs",175,"1a504d91"],
  ["tools/omnikom-cli/commands/take.mjs",179,"5e102360"],
  ["tools/omnikom-cli/commands/take.mjs",180,"dfa26c71"],
  ["tools/omnikom-cli/commands/take.mjs",181,"4b67465e"],
  ["tools/omnikom-cli/test/mutate.mjs",1294,"886d00d9"],
  ["tools/omnikom-cli/test/take.mjs",125,"19cca13d"],
  ["tools/omnikom-cli/test/take.mjs",129,"a2ea04b7"],
  ["tools/omnikom-cli/test/take.mjs",132,"b5ad3a3a"],
  ["tools/omnikom-cli/test/take.mjs",133,"b9ef33f7"],
  ["sign-by-rule.mjs",134,"e2417098"],
  ["test-chain8.mjs",39,"cf6d1894"],
  ["test-web-read.mjs",78,"37f062fd"],
  // chain-13: readers of locations[].serviceArea (the right shape) and test fixtures that were not listed
  ["actions.mjs",31,"58d700c1"],
  ["lib-program-lines.mjs",26,"aea3ced6"],
  ["test-program-lines.mjs",12,"54f33796"],
  ["test-program-lines.mjs",85,"6d4b7435"],
  ["test-research-own-page.mjs",79,"2ab89e98"],
  ["test-writer-topics.mjs",32,"2e7a3f95"],
];

const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.name === "node_modules" ? [] : x.isDirectory() ? walk(path.join(d, x.name)) : x.name.endsWith(".mjs") ? [path.join(d, x.name)] : [])) : []);
const hash = (s) => crypto.createHash("sha1").update(s.trim()).digest("hex").slice(0, 8);
function hits(dir) {
  const out = [];
  for (const [root, pre] of [[dir, ""], [path.join(REPO, "tools"), "tools/"]]) for (const f of walk(root)) {
    const rel = pre + path.relative(root, f).split(path.sep).join("/");
    if (rel === SELF) continue;
    fs.readFileSync(f, "utf8").split(/\r?\n/).forEach((l, i) => { if (l.includes("serviceArea")) out.push({ rel, line: i + 1, h: hash(l) }); });
  }
  return out;
}

// key: file and text hash, counted (a text twice in one file needs two entries); the line number is for the message only
const compare = (found, allow) => {
  const key = (r, h) => r + ":" + h;
  const left = new Map();
  for (const e of allow) left.set(key(e[0], e[2]), (left.get(key(e[0], e[2])) || 0) + 1);
  const bad = [];
  for (const x of found) { const k = key(x.rel, x.h), n = left.get(k) || 0; if (n > 0) left.set(k, n - 1); else bad.push(x.rel + ":" + x.line); }
  const seen = new Map();
  for (const x of found) seen.set(key(x.rel, x.h), (seen.get(key(x.rel, x.h)) || 0) + 1);
  const stale = [];
  for (const e of allow) { const k = key(e[0], e[2]), n = seen.get(k) || 0; if (n > 0) seen.set(k, n - 1); else stale.push(e[0] + ":" + e[1]); }
  return { bad, stale };
};

async function scenarios(dir) {
  const results = [], check = checker(results);
  const found = hits(dir);
  const { bad, stale } = compare(found, ALLOW);
  check("a: every serviceArea line is on the allow list (file, line, text)", !bad.length, bad.slice(0, 10).join(" | "));
  const moved = compare(found.map((x) => ({ ...x, line: x.line + 1 })), ALLOW);
  check("c: the allow list matches a line by its text, so a line that moves down one place is still allowed", !moved.bad.length && !moved.stale.length, moved.bad.concat(moved.stale).slice(0, 10).join(" | "));
  check("b: the allow list holds " + COUNT + " entries, each one a line that is still there", ALLOW.length === COUNT && !stale.length, "entries " + ALLOW.length + " (want " + COUNT + "); found " + found.length + "; not there: " + stale.slice(0, 10).join(" | "));
  return results;
}

const MUTANTS = [
  { name: "rivals.mjs reads the top-level serviceArea again", patches: [{ file: "rivals.mjs", from: "serviceArea: placesOf(business),", to: "serviceArea: business.serviceArea ?? []," }], expect: [/^a:/] },
  { name: "phrases-check.mjs reads the top-level serviceArea again", patches: [{ file: "phrases-check.mjs", from: "serviceArea: placesOf(business),", to: "serviceArea: business.serviceArea ?? []," }], expect: [/^a:/] },
  { name: "a destructuring read of serviceArea is added to rivals.mjs", patches: [{ file: "rivals.mjs", from: "const MAPS_NAMES = 20;", to: "const MAPS_NAMES = 20;\nconst { serviceArea } = {};" }], expect: [/^a:/] },
  { name: "client-copy-data.mjs reads the top-level serviceArea for the no-grid city (line 689)", patches: [{ file: "client-copy-data.mjs", from: "`locations[0].serviceArea[cityName=${home}].city", to: "`serviceArea[cityName=${home}].city" }], expect: [/^a:/] },
  { name: "one allow entry is gone from the code", patches: [{ file: "research-lib.mjs", from: "// the places the writer saves: every business.locations[].serviceArea string", to: "// the places the writer saves: every business.locations[] area string" }], expect: [/^b:/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-business-shape.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "BUSINESS SHAPE", scenarios, MUTANTS, scriptsDir, argv: A }));
}
