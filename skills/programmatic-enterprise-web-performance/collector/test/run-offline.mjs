// The collector tests that need no installed package (no patchright, no browser, no network): CI group audit, step "Collector tests".
// Each file runs as its own child (a file may call process.exit); one red file makes this exit 1, and every file still runs.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
let red = 0;
for (const f of [
  join(HERE, "..", "src", "collect-to-captures.test.mjs"),
  join(HERE, "..", "src", "mapsList.test.mjs"),
  join(HERE, "..", "src", "socks-http-bridge.test.mjs"),
  join(HERE, "collect-import-closure.test.mjs"),
  join(HERE, "transport.test.mjs"),
  join(HERE, "us-browser-reader.test.mjs"),
  join(HERE, "us-browser-reader-lanes.test.mjs"),
  join(HERE, "trends-net.test.mjs"),
  join(HERE, "..", "src", "stage2.test.mjs"),
]) {
  const r = spawnSync(process.execPath, [f], { cwd: join(HERE, ".."), stdio: "inherit", timeout: 120000 });
  console.log(`${r.status === 0 ? "ok  " : "FAIL"} ${f}`);
  if (r.status !== 0) red++;
}
console.log(red ? `collector tests: ${red} red` : "collector tests: all green");
process.exit(red ? 1 : 0);
