// BROWSE-AREA3-STAFF: a competitor answer may be a NAME. Intake keeps it as typed, in order; competitors-discover resolves its site from an injected lookup, keeps every
// owner-named rival first in its own order, never replaces one by a portal, lists portals apart as "marketplaces", and keeps a name with no site (site null, a reason).
// Invented names only; no network. Usage: node test-competitors-named.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assemble } from "./intake.mjs";
import * as D from "./competitors-discover.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "comp-named-"));
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail: ok ? "" : String(detail).slice(0, 700) });
const NAMES = ["birchfield-team.test", "Jane Doe Brokerage", "Sam Lee KW", "Pat Roe Group", "Vorpal Quen & Co", "Nimbus Flarn Realty", "Glim Torv Team", "Wex Plond Homes", "Yarn Delk Estates", "Max Ray Properties"];
const SITES = { "Jane Doe Brokerage": { domain: "janedoe-homes.test", url: "https://janedoe-homes.test/about" }, "Sam Lee KW": { domain: "zillow.com", url: "https://www.zillow.com/profile/sam-lee" }, "Pat Roe Group": { domain: "patroe.test", url: "https://patroe.test/" } };
const lookup = async (name) => SITES[name] ?? null;
try {
  const base = { name: "X", domain: "x.test", kind: "real-estate-agent", offer: "o", audience: "a", market: { country: "US", language: "en" }, locations: [{ name: "Alderton, CA" }], goals: ["leads"], launchState: "live", existing: { site: "https://x.test/", searchConsole: false, businessProfile: null } };
  const { business } = assemble({ ...base, competitors: NAMES });
  check("1: intake keeps the ten answers as typed, in order (a name stays a name)", JSON.stringify(business.competitors) === JSON.stringify(["birchfield-team.test", ...NAMES.slice(1)]), JSON.stringify(business.competitors));

  const pewp = path.join(tmp, ".pewp"), rdir = path.join(pewp, "research");
  fs.mkdirSync(rdir, { recursive: true });
  fs.writeFileSync(path.join(rdir, "competitors-candidates.json"), JSON.stringify([
    { name: "Zillow", domain: "zillow.com", kind: "marketplace", evidenceUrl: "https://zillow.com/", closeness: 5 },
    { name: "Redfin", domain: "redfin.com", kind: "other", evidenceUrl: "https://redfin.com/", closeness: 5 },
    { name: "Compass", domain: "compass.com", kind: "brokerage-program", evidenceUrl: "https://compass.com/", closeness: 4 },
    { name: "Pat Roe Group site", domain: "patroe.test", kind: "other", evidenceUrl: "https://patroe.test/", closeness: 4 },
    { name: "Cove Agency", domain: "coveagency.test", kind: "agency", evidenceUrl: "https://coveagency.test/", closeness: 2 }]));
  const named = await D.ownerNamed(business.competitors, lookup);
  const r = D.run({ pewp, rdir, business, domain: "x.test" }, { named });
  const rows = r.doc.rows;
  check("2: the first ten rows are the owner's ten, in the owner's order, names as typed", NAMES.every((n, i) => rows[i]?.name === n && rows[i].ownerNamed === true), JSON.stringify(rows.slice(0, 10).map((x) => x.name)));
  check("3: none is dropped or replaced by a portal: the name whose lookup gave a portal has site null and a reason; the portal is in marketplaces", rows[2].site === null && /portal/i.test(rows[2].siteReason || "") && (r.doc.marketplaces || []).some((m) => m.domain === "zillow.com"), JSON.stringify([rows[2], r.doc.marketplaces]));
  check("4: a name with no site found stays with site null and a reason", rows[9].site === null && rows[9].domain === null && /no site/i.test(rows[9].siteReason || ""), JSON.stringify(rows[9]));
  check("5: a found site is on the row (site and domain)", rows[1].site === "janedoe-homes.test" && rows[1].domain === "janedoe-homes.test" && rows[0].site === "birchfield-team.test", JSON.stringify([rows[0], rows[1]]));
  check("6: zillow, redfin and compass are in marketplaces and in no row", ["zillow.com", "redfin.com", "compass.com"].every((d) => (r.doc.marketplaces || []).some((m) => m.domain === d)) && !rows.some((x) => ["zillow.com", "redfin.com", "compass.com"].includes(x.domain)), JSON.stringify([r.doc.marketplaces, rows.map((x) => x.domain)]));
  check("7: a discovered row on an owner-named rival's site is not a second row; other discovered rows follow the ten", rows.filter((x) => x.domain === "patroe.test").length === 1 && rows[10]?.domain === "coveagency.test" && rows.length === 11, JSON.stringify(rows.map((x) => x.name)));
  check("8: owner-named rows never block approval for want of an evidence URL", !r.doc.needsEvidence.some((n) => NAMES.includes(n)), JSON.stringify(r.doc.needsEvidence));
  check("9: the table names the marketplaces and the name with no site", /Marketplaces/.test(fs.readFileSync(path.join(rdir, "competitors-proposed.md"), "utf8")) && /Max Ray Properties/.test(fs.readFileSync(path.join(rdir, "competitors-proposed.md"), "utf8")));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
const bad = results.filter((r) => !r.ok);
for (const r of results) console.log((r.ok ? "ok " : "NOT OK ") + r.name + (r.ok ? "" : " :: " + r.detail));
console.log(`${results.length - bad.length} of ${results.length} passed`);
process.exit(bad.length ? 1 : 0);
