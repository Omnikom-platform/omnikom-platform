// Usage: node test-intake-contact.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the intake default found by work order 40 (gap list item 2): when the owner has not answered, intake takes the site's OWN contact block (name, address, phone)
// from the page as a labelled default, so the local suite (local-nap, local-grid) is not BLOCKED for want of an address and a phone. Every value carries
// "source": "the site, not confirmed by the owner" in business.json's contact block and a `defaulted` row in intake-facts.json; the owner's answers still win, and nothing is
// invented when the page has no contact block. Fixtures only: small home pages in a repo-style folder (index.html), complete owner answers for everything else; no network.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { isDeepStrictEqual } from "node:util";
import { runner, J, W, mkTmp, rmTmp, checker, main } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SITE_LABEL = "the site, not confirmed by the owner";
const ADDR = "100 Main St, Sacramento, CA 95814", PHONE = "(916) 555-0100";

const page = (head, body) => `<!doctype html><html lang="en"><head><title>Contact Test Lending</title><meta name="description" content="Loans for investors"><meta property="og:site_name" content="Contact Test Lending">${head}</head><body>${body}</body></html>`;
const LD = (extra = {}) => `<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "RealEstateAgent", name: "Contact Test Lending", telephone: PHONE, address: { "@type": "PostalAddress", streetAddress: "100 Main St", addressLocality: "Sacramento", addressRegion: "CA", postalCode: "95814", addressCountry: "US" }, ...extra })}</script>`;
const PAGES = {
  jsonld: page(LD(), "<h1>Contact Test Lending</h1><p>Hard money loans.</p>"),
  tel_address: page("", `<header><a href="tel:+19165550100">Call us ${PHONE}</a></header><h1>Contact Test Lending</h1><footer><address>100 Main St<br>Sacramento, CA 95814</address></footer>`),
  visible: page("", `<h1>Contact Test Lending</h1><footer><p>Visit us at ${ADDR} or call ${PHONE}.</p></footer>`),
  none: page("", "<h1>Contact Test Lending</h1><p>Loans for investors. Ask us anything.</p>"),
  two_phones: page(LD(), `<header><a href="tel:+18885550199">Call (888) 555-0199</a></header><h1>Contact Test Lending</h1>`),
};
const ANSWERS = { domain: "contact-test.test", kind: "lender", offer: "hard money loans", audience: "investors", market: { country: "US", language: "en" }, locations: [{ name: "Sacramento, CA", serviceArea: ["Elk Grove, CA"] }], goals: ["leads"], competitors: [], brand: { constraints: [] }, existing: { searchConsole: false, site: null, businessProfile: null }, launchState: "preview" };

async function scenarios(dir) {
  const results = [], check = checker(results);
  const tmp = mkTmp("intake-contact"), home = path.join(tmp, "home"), netLog = path.join(tmp, "net.log");
  fs.mkdirSync(home);
  const run = runner(dir, home, netLog);
  const lib = await import(pathToFileURL(path.join(dir, "local-lib.mjs")).href + "?" + Math.random());
  let n = 0;
  const intake = async (pageKey, answers = ANSWERS) => {
    const folder = path.join(tmp, `s${n++}`);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "index.html"), PAGES[pageKey]);
    W(path.join(folder, ".pewp", "intake-answers.json"), answers);
    const r = await run("intake.mjs", [folder, "--cwd", tmp]);
    const bf = path.join(folder, ".pewp", "business.json"), ff = path.join(folder, ".pewp", "intake-facts.json");
    return { r, b: fs.existsSync(bf) ? J(bf) : null, facts: fs.existsSync(ff) ? J(ff) : null };
  };
  try {
    // 1. JSON-LD
    let x = await intake("jsonld");
    check("contact: from the page's JSON-LD (telephone, address) intake fills business.phone and locations[0].address when the owner gave neither, and the run is complete (exit 0)", x.r.code === 0 && x.b?.phone === PHONE && x.b?.locations?.[0]?.address === ADDR, `exit ${x.r.code} ${x.r.out.slice(-400)} ${JSON.stringify([x.b?.phone, x.b?.locations])}`);
    check(`contact: business.contact says where each value came from: phone, address and name each carry "source": "${SITE_LABEL}" and where on the page it was read`, x.b?.contact?.phone?.source === SITE_LABEL && x.b.contact.address?.source === SITE_LABEL && x.b.contact.name?.source === SITE_LABEL && /JSON-LD/.test(x.b.contact.phone.from || "") && x.b.contact.phone.value === PHONE && x.b.contact.address.value === ADDR, JSON.stringify(x.b?.contact));
    check("contact: intake-facts.json lists phone and locations.address under `defaulted` with the reason, and the provenance of phone is 'default' (never 'owner')", (x.facts?.defaulted || []).some((d) => d.field === "phone" && d.value === PHONE && /not confirmed by the owner/.test(d.why)) && (x.facts?.defaulted || []).some((d) => d.field === "locations.address" && /not confirmed by the owner/.test(d.why)) && x.b?.provenance?.phone === "default", JSON.stringify([x.facts?.defaulted, x.b?.provenance]));
    const firstB = x.b;
    const canon = lib.canonicalNap(x.b);
    check("contact: with it the local suite has what it needs: canonicalNap (name, address, phone) is ok, not BLOCKED", canon.ok === true && canon.nap.phone === PHONE && canon.nap.address === ADDR, JSON.stringify(canon));
    check("contact: the run's last output names the defaults (a line 'default  phone: ...')", /^\s*default\s+phone: /m.test(x.r.so) && /^\s*default\s+locations\.address: /m.test(x.r.so), x.r.so.slice(-600));
    // 2. a tel: link and an <address> element
    x = await intake("tel_address");
    check("contact: without JSON-LD the phone is read from the page's tel: link and the address from its <address> element (the 'from' says tel: link and address element)", x.b?.phone === PHONE && x.b?.locations?.[0]?.address === ADDR && /tel: link/.test(x.b?.contact?.phone?.from || "") && /address element/.test(x.b?.contact?.address?.from || ""), JSON.stringify([x.b?.phone, x.b?.locations, x.b?.contact]));
    // 3. visible text only
    x = await intake("visible");
    check("contact: with neither, a street address ('100 Main St, Sacramento, CA 95814') and a phone in the visible text are read, said to be from the visible text", x.b?.phone === PHONE && x.b?.locations?.[0]?.address === ADDR && /visible text/.test(x.b?.contact?.phone?.from || "") && /visible text/.test(x.b?.contact?.address?.from || ""), JSON.stringify([x.b?.phone, x.b?.locations, x.b?.contact]));
    // 4. the owner's answers win
    x = await intake("jsonld", { ...ANSWERS, name: "Contact Test Lending", phone: "(916) 555-0999", locations: [{ name: "Sacramento, CA", address: "9 Other Rd, Sacramento, CA 95815", serviceArea: ["Elk Grove, CA"] }] });
    check("contact: the owner's answers win: the phone and the address the owner gave are used, their source is 'the owner' (not the site's), and there is no `defaulted` row for them", x.b?.phone === "(916) 555-0999" && x.b?.locations?.[0]?.address === "9 Other Rd, Sacramento, CA 95815" && x.b?.contact?.phone?.source === "the owner" && x.b?.contact?.address?.source === "the owner" && x.b?.contact?.name?.source === "the owner" && !(x.facts?.defaulted || []).some((d) => d.field === "phone" || d.field === "locations.address"), JSON.stringify([x.b?.phone, x.b?.locations, x.b?.contact, x.facts?.defaulted]));
    x = await intake("jsonld", { ...ANSWERS, phone: "(916) 555-0999" });
    check("contact: answering only the phone: the phone is the owner's, the address still comes from the site as a labelled default", x.b?.phone === "(916) 555-0999" && x.b?.contact?.phone?.source === "the owner" && x.b?.locations?.[0]?.address === ADDR && x.b?.contact?.address?.source === SITE_LABEL, JSON.stringify([x.b?.phone, x.b?.locations, x.b?.contact]));
    // 5. nothing invented
    x = await intake("none");
    check("contact: a page with no contact block gives no phone and no address (nothing is invented), no contact entry for them, no `defaulted` row, and the address stays null", x.r.code === 0 && x.b && !("phone" in x.b) && x.b.locations[0].address === null && !x.b.contact?.phone && !x.b.contact?.address && !(x.facts?.defaulted || []).some((d) => d.field === "phone" || d.field === "locations.address") && lib.canonicalNap(x.b).ok === false, JSON.stringify([x.b?.phone, x.b?.locations, x.b?.contact]));
    // 6. two phones: the JSON-LD one wins, the other is listed
    x = await intake("two_phones");
    check("contact: with two phones on the page the business's own JSON-LD number wins over a tel: link and the other number is listed under 'others' (a tracking number is not taken)", x.b?.phone === PHONE && (x.b?.contact?.phone?.others || []).some((o) => /888.*555.*0199/.test(o)), JSON.stringify([x.b?.phone, x.b?.contact?.phone]));
    // 6b. topicFilter in the answers reaches business.json (INTAKE-FLAGS)
    x = await intake("none", { ...ANSWERS, topicFilter: "vocabulary" });
    check("topicFilter: an answer topicFilter \"vocabulary\" is written to business.json (lib-industry topicSetting reads it there)", x.r.code === 0 && x.b?.topicFilter === "vocabulary", JSON.stringify([x.r.code, x.b?.topicFilter]));
    x = await intake("none");
    check("topicFilter: with no answer business.json has no topicFilter (the pack or the default decides)", x.r.code === 0 && x.b && !("topicFilter" in x.b), JSON.stringify(x.b?.topicFilter));
    x = await intake("none", { ...ANSWERS, topicFilter: "banana" });
    check("topicFilter: a value other than vocabulary or off is refused (exit 3, no business.json), never written", x.r.code !== 0 && x.b === null, JSON.stringify([x.r.code, x.b?.topicFilter]));
    // 6c. the need list and the question table come from schemas/profile-inputs.json (BETA-POSITION B3)
    {
      const schemaFile = path.resolve(here, "..", "schemas", "profile-inputs.json"), rows = J(schemaFile).rows.filter((r) => r.id);
      const intakeLib = await import(pathToFileURL(path.join(dir, "intake.mjs")).href + "?" + Math.random());
      const gold = J(path.join(here, "fixtures", "profile-inputs", "questions-golden.json")); // captured from the hard-coded table before B3; only the domain option value changed on purpose (null -> "not decided yet")
      const ALL = ["name", "domain", "kind", "offer", "audience", "market.country", "market.language", "locations", "goals", "competitors", "brand.constraints", "existing.searchConsole", "existing.site", "existing.businessProfile", "launchState", "vocabulary", "notOffer", "related"];
      const got = { bare: intakeLib.questionsFor(ALL, [], [], {}, []), withFacts: intakeLib.questionsFor(ALL.slice(0, 16), [{ field: "goals", why: "x not in leads|calls|bookings|sales" }], gold.facts, { domain: "invented.test" }, ["notOffer"]), kindSame: intakeLib.questionsFor(["kind"], [], [{ field: "kind", value: "local-service" }], {}, []), noFactLoc: intakeLib.questionsFor(["locations"], [], [{ field: "locations.name", value: "Solo, CA" }], {}, []) };
      for (const k of Object.keys(gold.out)) check("questions: " + k + ": the 18 question objects built from the JSON rows equal the old hard-coded table's (text, options, values)", isDeepStrictEqual(got[k], gold.out[k]), k + " " + JSON.stringify(got[k]).slice(0, 300));
      const src = fs.readFileSync(path.join(dir, "intake.mjs"), "utf8"), seen = rows.flatMap((r) => [r.question?.question, r.question?.header]).filter(Boolean).filter((t) => src.includes('"' + t + '"') || src.includes("`" + t + "`"));
      check("questions: no question text of the JSON is left in intake.mjs", seen.length === 0, seen.join(" | "));
      const extra = { id: "extra.fact", group: "seed", check: "present", who: "client", requiredAt: ["intake", "plan"], question: { header: "Extra", question: "What is the invented extra fact?", options: [{ label: "None", description: "nothing", value: "none" }] } };
      const withExtra = J(schemaFile); withExtra.rows.push(extra);
      const cf = path.join(tmp, "contract-extra.json"); W(cf, withExtra);
      const folder = path.join(tmp, "s-contract"); fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(path.join(folder, "index.html"), PAGES.none); W(path.join(folder, ".pewp", "intake-answers.json"), ANSWERS);
      const r = await run("intake.mjs", [folder, "--cwd", tmp], { env: { PEWP_PROFILE_INPUTS: cf } });
      const ff = path.join(folder, ".pewp", "intake-facts.json"), qs = fs.existsSync(ff) ? J(ff).questions : [], eq = qs.find((q) => q.field === "extra.fact");
      check("contract: a row added to the JSON (extra.fact) is asked: exit 3 exactly, no business.json, and the question object is the row's text and options", r.code === 3 && !fs.existsSync(path.join(folder, ".pewp", "business.json")) && eq?.question === extra.question.question && eq?.header === "Extra" && eq?.options?.[0]?.value === "none", JSON.stringify([r.code, eq]));
      const noText = J(schemaFile); noText.rows.push({ ...extra, question: undefined }); const cf2 = path.join(tmp, "contract-notext.json"); W(cf2, noText);
      const r2 = await run("intake.mjs", [folder, "--cwd", tmp, "--refresh"], { env: { PEWP_PROFILE_INPUTS: cf2 } });
      check("contract: a row with no question text stops intake loudly (not exit 0 or 3), naming the row", r2.code !== 0 && r2.code !== 3 && /extra\.fact/.test(r2.out) && /question/.test(r2.out), r2.code + " " + r2.out.slice(-300));
      const thr = (rows) => { try { intakeLib.questionsFor(["extra.fact"], [], [], {}, [], { rows }); return ""; } catch (e) { return String(e.message); } };
      check("questions: a missing field whose row has no text (or no row at all) throws, naming the field (it is no longer dropped)", /extra\.fact/.test(thr([{ ...extra, question: undefined }])) && /extra\.fact/.test(thr([])), thr([]) + " | " + thr([{ ...extra, question: undefined }]));
      x = await intake("none", { ...ANSWERS, domain: "not decided yet" });
      check("domain: \"not decided yet\" is a valid answer for a business with no site: exit 0, business.json.domain says so", x.r.code === 0 && x.b?.domain === "not decided yet", JSON.stringify([x.r.code, x.b?.domain, x.r.out.slice(-200)]));
      x = await intake("none", { ...ANSWERS, domain: undefined });
      check("domain: with no domain answer at all intake still asks (exit 3, domain in the missing list)", x.r.code === 3 && x.facts?.missing?.includes("domain"), JSON.stringify([x.r.code, x.facts?.missing]));
      x = await intake("none");
      check("position: business.json holds the pointer \"position\": \"position.json\" and no copy of the position", x.b?.position === "position.json" && !("places" in x.b) && !("reach" in x.b), JSON.stringify(x.b?.position));
    }
    // 6d. staff answers in position.json (STAFFANSWERS): intake takes each as answered (owner, told) and asks only what is truly missing; every value here is invented (TEST)
    {
      const row = (question, value, item = "") => ({ item, value, source: "told", question, confirmed_at: null, confirmed_by: null, confirmed_by_name: null });
      const place = (id, o) => row("position.place", o, id);
      const PLACES = [{ id: "p1", city: "Testville", state: "TS", kind: "served", profile: "unknown" }, { id: "p2", city: "Sampleton", state: "TS", kind: "branch", address: "1 Test Way, Sampleton, TS 00000", profile: "unknown" }];
      const POSITION = { name: "TEST Staff Answers Co", position: { type: "business", site: "none", reach: "local", states: [], cities: [], serves: [], showsAddress: null, licenceStates: [], country: "US", language: "en", places: PLACES },
        answers: [row("audience", "TEST buyers"), row("brand.constraints", ["TEST no hype"]), row("competitors", ["TEST Rival One", "TEST Rival Two"]), row("existing.searchConsole", false), row("goals", ["leads"]), row("kind", "lender"), row("launchState", "live"), row("offer", "TEST loans"),
          place("p1", PLACES[0]), place("p2", PLACES[1]), row("position.profile", "unknown"), row("position.reach", "local"), row("position.site", "none"), row("position.type", "business")] };
      let m = 0;
      const withPos = async (pos, answers = null) => {
        const folder = path.join(tmp, "sp" + m++);
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, "index.html"), PAGES.none);
        W(path.join(folder, ".pewp", "position.json"), pos);
        if (answers) W(path.join(folder, ".pewp", "intake-answers.json"), answers);
        const r = await run("intake.mjs", [folder, "--cwd", tmp]);
        const df = path.join(folder, ".pewp", "business.draft.json"), ff = path.join(folder, ".pewp", "intake-facts.json");
        return { r, b: fs.existsSync(df) ? J(df) : null, facts: fs.existsSync(ff) ? J(ff) : null };
      };
      x = await withPos(POSITION);
      const sb = x.b || {}, sp = sb.provenance || {};
      check("staff answers: each plain answer in position.json (audience, offer, kind, goals, competitors, brand.constraints, existing.searchConsole, launchState) lands in the business, answered by the owner, not asked", sb.audience === "TEST buyers" && sb.offer === "TEST loans" && sb.kind === "lender" && isDeepStrictEqual(sb.goals, ["leads"]) && isDeepStrictEqual(sb.competitors, ["TEST Rival One", "TEST Rival Two"]) && isDeepStrictEqual(sb.brand?.constraints, ["TEST no hype"]) && sb.existing?.searchConsole === false && sb.launchState === "live" && ["audience", "offer", "kind", "goals", "competitors", "brand.constraints", "existing.searchConsole", "launchState"].every((f) => sp[f] === "owner") && !(x.facts?.missing || []).some((f) => ["audience", "offer", "kind", "goals", "competitors", "brand.constraints", "existing.searchConsole", "launchState"].includes(f)), JSON.stringify([sb, sp, x.facts?.missing]));
      check("staff answers: market.country and market.language come from position.country and position.language", sb.market?.country === "US" && sb.market?.language === "en" && !(x.facts?.missing || []).some((f) => f.startsWith("market")), JSON.stringify([sb.market, x.facts?.missing]));
      check("staff answers: locations come from position.places (city, state; the address only on the branch row), in the business.json locations shape", isDeepStrictEqual(sb.locations, [{ name: "Testville, TS", address: null, serviceArea: [] }, { name: "Sampleton, TS", address: "1 Test Way, Sampleton, TS 00000", serviceArea: [] }]) && !(x.facts?.missing || []).includes("locations"), JSON.stringify(sb.locations));
      check("staff answers: existing.businessProfile with position.profile \"unknown\" is answered as null, not asked", sb.existing?.businessProfile === null && !(x.facts?.missing || []).includes("existing.businessProfile"), JSON.stringify([sb.existing, x.facts?.missing]));
      check("staff answers: the name comes from the top-level name in position.json, and the only fields still asked are the two a folder target cannot give (domain, existing.site)", sb.name === "TEST Staff Answers Co" && sp.name === "owner" && isDeepStrictEqual(x.facts?.missing, ["domain", "existing.site"]), JSON.stringify([sb.name, x.facts?.missing]));
      x = await withPos(POSITION, { offer: "TEST other loans", market: { country: "GB" } });
      check("staff answers: an intake-answers.json answer wins over the position answer for the same field; the other position fields stay", x.b?.offer === "TEST other loans" && x.b?.market?.country === "GB" && x.b?.market?.language === "en" && x.b?.audience === "TEST buyers", JSON.stringify([x.b?.offer, x.b?.market, x.b?.audience]));
      x = await withPos({ ...POSITION, answers: POSITION.answers.filter((a) => a.question !== "offer" && a.question !== "audience") });
      check("staff answers: a field neither the position nor the answers file holds is still asked (offer, audience)", x.r.code === 3 && ["offer", "audience"].every((f) => x.facts?.missing?.includes(f)) && !x.facts.missing.includes("kind"), JSON.stringify([x.r.code, x.facts?.missing]));
    }
    // 6e. the answer rule (UNIFY f-pickanswer, HEAD 13:44 "intake's present behaviour is the truth"): when a person's answer beats the collector's value, field by field.
    // Each branch is pinned both ways: the person's answer wins, and the answer that counts as empty lets the site's value in. Invented values only (TEST).
    {
      const GBP = "https://maps.app.goo.gl/TestPin123", FB = "https://www.facebook.com/contacttest";
      PAGES.pin = page(LD({ sameAs: [FB, GBP] }), "<h1>Contact Test Lending</h1>");
      const base = { ...ANSWERS }; delete base.locations; delete base.market;
      const acc = (x) => (x.facts?.accepted || []).map((a) => a.field);
      const draft = (folder) => { const f = path.join(folder, ".pewp", "business.draft.json"); return fs.existsSync(f) ? J(f) : null; };
      const pin = async (answers) => { const k = n; const y = await intake("pin", answers); return { ...y, d: draft(path.join(tmp, "s" + k)) }; };
      // repo target: name, market.country, market.language, locations, existing.socials, existing.businessProfile
      x = await pin({ ...base, existing: { searchConsole: false, site: null } });
      check("answer rule: with no answer for name, market, locations, socials or Business Profile the site's value is taken and listed as accepted", x.d?.name === "Contact Test Lending" && x.d?.market?.country === "US" && x.d?.market?.language === "en" && x.d?.locations?.[0]?.name === "Sacramento, CA" && isDeepStrictEqual(x.d?.existing?.socials, [FB]) && x.d?.existing?.businessProfile === GBP && ["name", "market.country", "market.language", "locations", "existing.socials", "existing.businessProfile"].every((f) => acc(x).includes(f)), JSON.stringify([x.d?.name, x.d?.market, x.d?.locations, x.d?.existing, acc(x)]));
      x = await pin({ ...base, name: "", market: { country: "", language: "" }, locations: null, existing: { searchConsole: false, site: null, socials: [], businessProfile: null } });
      check("answer rule: an empty answer (\"\" for name and market, null for locations, [] for socials) lets the site's value in", x.d?.name === "Contact Test Lending" && x.d?.market?.country === "US" && x.d?.market?.language === "en" && x.d?.locations?.[0]?.name === "Sacramento, CA" && isDeepStrictEqual(x.d?.existing?.socials, [FB]) && ["name", "market.country", "market.language", "locations", "existing.socials"].every((f) => acc(x).includes(f)), JSON.stringify([x.d?.name, x.d?.market, x.d?.locations, x.d?.existing, acc(x)]));
      check("answer rule: a Business Profile answer null (none) stays null against a profile link on the page, and is not accepted from the site", x.d?.existing?.businessProfile === null && !acc(x).includes("existing.businessProfile"), JSON.stringify([x.d?.existing, acc(x)]));
      x = await pin({ ...base, name: "TEST Owner Name", market: { country: "GB", language: "fr" }, locations: [{ name: "Leeds, GB" }], existing: { searchConsole: false, site: null, socials: ["https://www.instagram.com/owntest"], businessProfile: "https://g.page/owntest" } });
      check("answer rule: a person's answer wins over the site's value for name, market, locations, socials and Business Profile, and none of them is accepted from the site", x.d?.name === "TEST Owner Name" && x.d?.market?.country === "GB" && x.d?.market?.language === "fr" && x.d?.locations?.[0]?.name === "Leeds, GB" && isDeepStrictEqual(x.d?.existing?.socials, ["https://www.instagram.com/owntest"]) && x.d?.existing?.businessProfile === "https://g.page/owntest" && !["name", "market.country", "market.language", "locations", "existing.socials", "existing.businessProfile"].some((f) => acc(x).includes(f)), JSON.stringify([x.d?.name, x.d?.market, x.d?.locations, x.d?.existing, acc(x)]));
      x = await pin({ ...base, market: { country: "US", language: "en" }, locations: [], existing: { searchConsole: false, site: null } });
      check("answer rule: a locations answer [] is an answer (the site's place is not taken), so locations is still asked", !acc(x).includes("locations") && isDeepStrictEqual(x.d?.locations, []) && x.r.code === 3 && x.facts?.missing?.includes("locations"), JSON.stringify([x.r.code, x.d?.locations, acc(x), x.facts?.missing]));
      x = await pin({ ...base, domain: "", market: { country: "US", language: "en" }, locations: [{ name: "Sacramento, CA" }] });
      check("answer rule: on a folder target an empty domain answer is no domain (null, nothing accepted) and domain is asked", x.r.code === 3 && x.d?.domain === "" && !acc(x).includes("domain") && x.facts?.missing?.includes("domain"), JSON.stringify([x.r.code, x.d?.domain, acc(x), x.facts?.missing]));
      // url target from a snapshot: domain, existing.site and launchState come from the target when unanswered
      const SNAP = (host, html, k) => { const sd = path.join(tmp, "snap" + k); fs.mkdirSync(path.join(sd, "pages", "home"), { recursive: true }); fs.writeFileSync(path.join(sd, "pages", "home", "head.html"), html); W(path.join(sd, "_site.json"), { finishedAt: "2026-12-20T00:00:00Z", pages: [{ url: `https://${host}/`, slug: "home", noindex: false }] }); return sd; };
      let u = 0;
      const urlRun = async (host, answers) => {
        const k = u++, cwd = path.join(tmp, "u" + k); fs.mkdirSync(cwd, { recursive: true });
        const af = path.join(tmp, "ua" + k + ".json"); W(af, answers);
        const r = await run("intake.mjs", [`https://${host}/`, "--cwd", cwd, "--snapshot", SNAP(host, PAGES.pin, k), "--answers", af]);
        const find = (d, name) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { const f = find(p, name); if (f) return f; } else if (e.name === name) return p; } return null; };
        const df = find(cwd, "business.draft.json"), ff = find(cwd, "intake-facts.json");
        return { r, d: df ? J(df) : null, facts: ff ? J(ff) : null };
      };
      const urlBase = { ...ANSWERS, existing: { searchConsole: false, businessProfile: null } }; delete urlBase.domain; delete urlBase.launchState;
      x = await urlRun("contact-test.test", urlBase);
      check("answer rule: on a url target with no answer the domain, existing.site and launchState (live: a public, indexable host) come from the target, each accepted", x.d?.domain === "contact-test.test" && x.d?.existing?.site === "https://contact-test.test/" && x.d?.launchState === "live" && ["domain", "existing.site", "launchState"].every((f) => acc(x).includes(f)), JSON.stringify([x.r.code, x.d?.domain, x.d?.existing, x.d?.launchState, acc(x), x.r.out.slice(-300)]));
      x = await urlRun("contact-test.pages.dev", { ...urlBase, domain: "", launchState: "", existing: { searchConsole: false, businessProfile: null, site: null } });
      check("answer rule: on a url target an empty domain and launchState (\"\") let the target in (a preview host gives preview), and an existing.site answer null stays null", x.d?.domain === "contact-test.pages.dev" && x.d?.launchState === "preview" && x.d?.existing?.site === null && acc(x).includes("domain") && acc(x).includes("launchState") && !acc(x).includes("existing.site"), JSON.stringify([x.d?.domain, x.d?.existing, x.d?.launchState, acc(x)]));
      x = await urlRun("contact-test.test", { ...urlBase, domain: "own-test.test", launchState: "preview", existing: { searchConsole: false, businessProfile: null, site: "https://own-test.test/" } });
      check("answer rule: on a url target the person's domain, launchState and existing.site win over the target, none accepted", x.d?.domain === "own-test.test" && x.d?.launchState === "preview" && x.d?.existing?.site === "https://own-test.test/" && !["domain", "existing.site", "launchState"].some((f) => acc(x).includes(f)), JSON.stringify([x.d?.domain, x.d?.existing, x.d?.launchState, acc(x)]));
    }
    // 7. the business still passes its own shape check
    const tvLib = await import(pathToFileURL(path.join(dir, "targets-validate.mjs")).href + "?" + Math.random());
    const vb = tvLib.validateBusiness(firstB || {});
    check("contact: business.json with the contact block still passes the business shape check (B-001, targets-validate.validateBusiness)", vb.ok === true, JSON.stringify(vb.errors));
    const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, "utf8").trim() : "";
    check("contact: nothing in this suite left the machine (network guard log empty)", !net, net);
  } finally { rmTmp(tmp); }
  return results;
}

const IN = "intake.mjs";
const MUTANTS = [
  { name: "the site's contact block is not used", patches: [{ file: IN, from: "if (answers.phone === undefined && get(\"contact.phone\")) {", to: "if (false) {" }], expect: [/^contact: from the page's JSON-LD/, /^contact: business.contact says where/] },
  { name: "the site's number overrides the owner's answer", patches: [{ file: IN, from: "if (answers.phone === undefined && get(\"contact.phone\")) {", to: "if (get(\"contact.phone\")) {" }], expect: [/^contact: the owner's answers win/, /^contact: answering only the phone/] },
  { name: "the default is not labelled as unconfirmed", patches: [{ file: IN, from: "const SITE_UNCONFIRMED = \"the site, not confirmed by the owner\";", to: "const SITE_UNCONFIRMED = \"the site\";" }], expect: [/^contact: business.contact says where/, /^contact: answering only the phone/] },
  { name: "the tel: link is not read", patches: [{ file: IN, from: "const tel = [...h.matchAll(/<a\\b[^>]*\\bhref\\s*=\\s*[\"']tel:([^\"']+)[\"']/gi)]", to: "const tel = [...\"\".matchAll(/x/g)]" }], expect: [/^contact: without JSON-LD the phone is read from the page's tel: link/] },
  { name: "the <address> element is not read", patches: [{ file: IN, from: "const addrEl = h.match(/<address\\b[^>]*>([\\s\\S]*?)<\\/address>/i);", to: "const addrEl = null;" }], expect: [/^contact: without JSON-LD the phone is read/] },
  { name: "a street address in the visible text is not read", patches: [{ file: IN, from: "const streetRe =", to: "const streetRe0 = /$^/; const streetRe =" }, { file: IN, from: "visibleText(h).match(streetRe)", to: "null" }], expect: [/^contact: with neither, a street address/] },
  { name: "a tracking tel: link beats the JSON-LD number", patches: [{ file: IN, from: "const phone = ld.phone || tel[0] || visiblePhone;", to: "const phone = tel[0] || ld.phone || visiblePhone;" }], expect: [/^contact: with two phones on the page/] },
  { name: "an address is invented when the page has none", patches: [{ file: IN, from: "if (!l0.address && get(\"contact.address\")) {", to: "if (!l0.address) { cand.contact = { ...(cand.contact || {}) }; l0.address = ADDR_GUESS; } if (!l0.address && get(\"contact.address\")) {" }, { file: IN, from: "const SITE_UNCONFIRMED =", to: "const ADDR_GUESS = \"1 Unknown Way\"; const SITE_UNCONFIRMED =" }], expect: [/^contact: a page with no contact block gives no phone/] },,
  { name: "intake keeps its own need list and ignores the JSON", patches: [{ file: IN, from: "const rows = intakeNeed(contract || loadContract()),", to: "const rows = [].map((id) => ({ id })),", }], expect: [/^contract: a row added to the JSON/] },
  { name: "a required field with no row is dropped silently", patches: [{ file: IN, from: "if (!row && missing.includes(f)) throw new Error(", to: "if (false) throw new Error(" }], expect: [/^questions: a missing field whose row has no text/] },
  { name: "a row with no question text is dropped silently", patches: [{ file: IN, from: "if (row && !row.question?.question) throw new Error(", to: "if (false) throw new Error(" }], expect: [/^questions: a missing field whose row has no text/] },
  { name: "the domain answer not decided yet is refused", patches: [{ file: "profile-inputs.mjs", from: 'domainOrNotDecided: (v) => v === "not decided yet" || !!v,', to: "domainOrNotDecided: (v) => !!v && v !== \"not decided yet\"," }], expect: [/^domain: "not decided yet" is a valid answer/] },
  { name: "business.json has no position pointer", patches: [{ file: IN, from: 'b.position = "position.json";', to: "" }], expect: [/^position: business.json holds the pointer/] },
  { name: "staff answers in position.json are not read", patches: [{ file: IN, from: "export function answersFromPosition(pos) {", to: "export function answersFromPosition(pos) { return {};" }], expect: [/^staff answers: each plain answer/, /^staff answers: market\.country/, /^staff answers: locations come/, /^staff answers: existing\.businessProfile/, /^staff answers: the name comes/] },
  { name: "pickAnswer: the collector's value beats a person's answer", patches: [{ file: "profile-inputs.mjs", from: "if (!isEmpty(person, how)) return", to: "if (!isEmpty(person, how) && !collector) return" }], expect: [/^answer rule: a person's answer wins over the site's value/, /^answer rule: a Business Profile answer null/, /^answer rule: on a url target the person's domain/] },
  { name: "a question text is kept in the table of intake.mjs", patches: [{ file: IN, from: "q = rowQuestion(row, { facts, cand });", to: 'q = { ...rowQuestion(row, { facts, cand }), question: "What is the business called (the name customers know)?" };' }], expect: [/^contract: a row added to the JSON/, /^questions: bare/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-intake-contact.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.exit(await main({ label: "INTAKE CONTACT", scenarios, MUTANTS, scriptsDir, argv: A }));
}
