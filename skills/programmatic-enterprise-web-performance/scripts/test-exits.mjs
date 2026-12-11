// Usage: node test-exits.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]
// Proof of the exit registry (ENGINE-F21 commit A): collector/src/exits.mjs holds the five US exits (name, socksPort, expectIp) read once from OMNIKOM_EXIT_IPS;
// the gate passes on loc=US, checks an IP only where one is set, throws EngineError EXIT_NOT_US / EXIT_DOWN naming the exit, and runs once per exit per run.
// No network, no browser: curl is a stub. A mutant copy of scripts/ has no collector/ beside it: PEWP_EXITS names exits.mjs, and an exits.mjs mutant (exitsPatch)
// is applied by the scenarios to a temp copy of it and of errors.mjs.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isMain } from "./lib-main.mjs";
import { checker, main, mkTmp, rmTmp } from "./lib-test-kit.mjs";

const A = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const scriptsDir = path.resolve(A.includes("--scripts") ? A[A.indexOf("--scripts") + 1] : here);
const SRC = path.resolve(here, "..", "collector", "src");
const REAL_EXITS = path.join(SRC, "exits.mjs");
const NAMES = ["us", "us2", "us3", "us4", "us5"];
const trace = (loc, ip, log) => async (port, name) => { log?.push(name + ":" + port); return "ip=" + ip + "\nloc=" + loc + "\n"; };
const NOIP = /\b(?!127\.0\.0\.1\b)\d{1,3}(\.\d{1,3}){3}\b/;   // an IP literal other than loopback
const codeOf = async (p) => { try { await p; return null; } catch (e) { return e; } };

async function scenarios(dir, mu) {
  const results = [], check = checker(results);
  const tmp = mkTmp("exits");
  try {
    let exitsPath = process.env.PEWP_EXITS || REAL_EXITS;
    if (mu?.exitsPatch) {
      const src = fs.readFileSync(REAL_EXITS, "utf8");
      if (src.split(mu.exitsPatch.from).length - 1 !== 1) throw new Error("exitsPatch target not found exactly once");
      fs.copyFileSync(path.join(SRC, "errors.mjs"), path.join(tmp, "errors.mjs"));
      exitsPath = path.join(tmp, "exits.mjs");
      fs.writeFileSync(exitsPath, src.replace(mu.exitsPatch.from, () => mu.exitsPatch.to));
    }
    const X = await import(pathToFileURL(exitsPath).href + "?" + Math.random());
    const E = X.loadExits ? X.loadExits({ OMNIKOM_EXIT_IPS: '{"us":"9.9.9.9"}' }) : {};
    const D = X.loadExits ? X.loadExits({}) : {};
    check("registry: five exits us..us5 on ports 1081..1085, frozen", NAMES.every((n, i) => D[n]?.socksPort === 1081 + i) && Object.isFrozen(D) && Object.isFrozen(D.us), JSON.stringify(D));
    check("registry: default holds one IP, for us; the other four are null", !!D.us?.expectIp && NAMES.slice(1).every((n) => D[n]?.expectIp === null), JSON.stringify(Object.values(D).map((e) => e.expectIp)));
    const fp = path.join(tmp, "ips.json"); fs.writeFileSync(fp, '{"us":null,"us3":"8.8.4.4"}');
    const F = X.loadExits({ OMNIKOM_EXIT_IPS: fp });
    check("registry: OMNIKOM_EXIT_IPS may name a JSON file", F.us3?.expectIp === "8.8.4.4" && F.us?.expectIp === null, JSON.stringify(F.us3));
    // C1: a list without us is refused by name; an exit left out of a given list is refused before any connection
    const c1 = (() => { try { X.loadExits({ OMNIKOM_EXIT_IPS: '{"us2":"8.8.8.8"}' }); return null; } catch (e) { return e; } })();
    check("C1: OMNIKOM_EXIT_IPS without us throws EXIT_NOT_US naming us", c1?.code === "EXIT_NOT_US" && c1.exit === "us" && /OMNIKOM_EXIT_IPS/.test(c1.message), String(c1));
    const clog = [];
    const c1b = await codeOf(X.checkExit("us2", { exits: E, trace: trace("US", "7.7.7.7", clog), cache: new Map() }));
    check("C1: an exit left out of a given list is refused by name before any connection", c1b?.code === "EXIT_NOT_US" && c1b.exit === "us2" && clog.length === 0, String(c1b) + " calls " + clog.length);
    check("C1: a null entry is allowed (not measured) and its gate passes on loc=US", F.us?.expectIp === null && !F.us?.notListed, JSON.stringify(F.us));
    // A1
    const a1 = await X.checkExit?.("us", { exits: E, trace: trace("US", "9.9.9.9"), cache: new Map() }).catch((e) => e);
    check("A1: a changed IP for us passes the gate by config", a1?.ok === true, String(a1));
    const a1b = await codeOf(X.checkExit("us", { exits: E, trace: trace("US", "1.1.1.1"), cache: new Map() }));
    check("A1: an IP other than the configured one fails EXIT_NOT_US naming us", a1b?.code === "EXIT_NOT_US" && a1b.exit === "us", String(a1b));
    // A2
    const a2 = await codeOf(X.checkExit("us3", { exits: D, trace: trace("CA", "5.5.5.5"), cache: new Map() }));
    check("A2: loc=CA fails closed, EXIT_NOT_US, the exit named", a2?.code === "EXIT_NOT_US" && a2.exit === "us3" && /loc=CA/.test(a2.message), String(a2));
    // A3
    const a3 = await X.checkExit?.("us2", { exits: D, trace: trace("US", "7.7.7.7"), cache: new Map() }).catch((e) => e);
    check("A3: expectIp null and loc=US passes, whatever the IP", a3?.ok === true && a3.ip === "7.7.7.7", String(a3));
    const dn = await codeOf(X.checkExit("us4", { exits: D, trace: async () => { throw new Error("refused"); }, cache: new Map() }));
    check("down: a tunnel that does not answer is EXIT_DOWN naming the exit", dn?.code === "EXIT_DOWN" && dn.exit === "us4", String(dn));
    // A4
    const log = [], cache = new Map();
    for (let i = 0; i < 5; i++) await X.checkExit?.("us2", { exits: D, trace: trace("US", "7.7.7.7", log), cache }).catch(() => {});
    check("A4: five reads on one exit make one gate call", log.length === 1, JSON.stringify(log));
    await X.checkExit?.("us3", { exits: D, trace: trace("US", "7.7.7.7", log), cache }).catch(() => {});
    check("A4: another exit is its own gate call", log.length === 2 && log[1].startsWith("us3"), JSON.stringify(log));
    // A5
    const same = NAMES.every((n) => X.portForExit?.(n, D) === 1081 + NAMES.indexOf(n) && X.usEgress?.(n, D)?.proxy?.server === "socks5://127.0.0.1:" + X.portForExit(n, D));
    check("A5: portForExit and the engine's egress give the same port for every name", same && X.portForExit?.("us1", D) === 1081 && X.portForExit?.("geo", D) === null, String(same));
    // one source: the other files keep no port math or IP of their own
    const rd = (f) => fs.readFileSync(path.join(SRC, f), "utf8");
    const code = (f) => rd(f).replace(/(^|\s)\/\/.*$/gm, "$1");   // comments may name a port; code may not
    const PORTMATH = /1080\s*[+-]|[+-]\s*1080\b|['"]?\b108[1-5]\b/;   // exit port arithmetic or an exit port literal
    const own = [["net.mjs", PORTMATH], ["engine.mjs", PORTMATH], ["us-browser-reader.mjs", PORTMATH], ["us-browser-reader.mjs", NOIP]].filter(([f, re]) => re.test(code(f))).map(([f]) => f);
    const wb = fs.readFileSync(path.join(here, "work-browser.mjs"), "utf8");
    check("one source: net.mjs, engine.mjs, the reader and work-browser.mjs hold no port math or IP", !own.length && !NOIP.test(wb), JSON.stringify(own));
  } finally { rmTmp(tmp); }
  return results;
}

const MUTANTS = [
  { name: "the gate ignores loc", patches: [], exitsPatch: { from: "if (loc !== 'US') throw", to: "if (false) throw" }, expect: [/^A2:/] },
  { name: "the gate checks an IP when none is set", patches: [], exitsPatch: { from: "if (ex.expectIp && ip !== ex.expectIp)", to: "if (ip !== ex.expectIp)" }, expect: [/^A3:/] },
  { name: "a missing exit is defaulted, not refused", patches: [], exitsPatch: { from: "if (!Object.hasOwn(ips, 'us')) throw", to: "if (false) throw" }, expect: [/^C1: OMNIKOM_EXIT_IPS without us/] },
  { name: "the cache is keyed by run, not by exit", patches: [], exitsPatch: { from: "const key = ex.name;", to: "const key = 'run';" }, expect: [/^A4: another exit/] },
];

if (isMain(import.meta.url)) {
  if (A.includes("--help")) { console.log("usage: node test-exits.mjs [--scripts <dir>] [--no-mutants] [--mutant <name part>]"); process.exit(0); }
  process.env.PEWP_EXITS ??= REAL_EXITS;
  if (A.includes("--targets-only")) {
    const src = fs.readFileSync(REAL_EXITS, "utf8"), bad = MUTANTS.filter((m) => m.exitsPatch && src.split(m.exitsPatch.from).length - 1 !== 1);
    for (const m of bad) console.log("MUTANT TARGET MISSING: " + m.name + " (test-exits.mjs): ../collector/src/exits.mjs found " + (src.split(m.exitsPatch.from).length - 1) + " times");
    if (bad.length) { console.log("TARGETS-ONLY test-exits.mjs: " + MUTANTS.length + " mutants, " + bad.length + " missing"); process.exit(1); }
  }
  process.exit(await main({ label: "EXITS", scenarios, MUTANTS, scriptsDir, argv: A }));
}
