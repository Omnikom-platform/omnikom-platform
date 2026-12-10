// The collector tests that import patchright (engine.mjs): CI runs npm ci in the collector folder first (select.mjs step "Collector tests (installed packages)").
// Each file runs as its own child (a file may call process.exit); one red file makes this exit 1, and every file still runs.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
let red = 0;
for (const f of [
  join(HERE, "..", "src", "bing-local.test.mjs"),
]) {
  const r = spawnSync(process.execPath, [f], { cwd: join(HERE, ".."), stdio: "inherit", timeout: 120000 });
  console.log(`${r.status === 0 ? "ok  " : "FAIL"} ${f}`);
  if (r.status !== 0) red++;
}
console.log(red ? `collector tests: ${red} red` : "collector tests: all green");
process.exit(red ? 1 : 0);
