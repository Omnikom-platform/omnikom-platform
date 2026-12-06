// Part 4 of 6 of the research mutant rows (test-research.mjs --mutants-part 4/6); CI lists each part once (ci-tests.mjs:45).
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isMain } from "./lib-main.mjs";

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2);
  if (!args.includes("--mutants") || args.includes("--no-mutants")) {
    console.log("test-research-mut-4 usage: node test-research-mut-4.mjs --mutants (runs the research mutant rows, part 4 of 6; plain it starts nothing)");
    process.exit(0);
  }
  const here = path.dirname(fileURLToPath(import.meta.url));
  const r = spawnSync(process.execPath, [path.join(here, "test-research.mjs"), "--mutants-part", "4/6"], { stdio: "inherit", timeout: 1800000 });
  process.exit(r.status === null ? 1 : r.status);
}
