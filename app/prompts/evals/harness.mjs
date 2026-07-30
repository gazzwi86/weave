#!/usr/bin/env node
/**
 * Eval runner skeleton. Discovers suites under cases/<suite>/, renders each case
 * against its prompt, calls the model, applies deterministic checks. Runs clean
 * with zero cases and says so — see README.md. Case execution lands when the
 * first cases are commissioned; the discovery/reporting contract is fixed now so
 * cases have a stable home.
 */
import { readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const casesDir = path.join(here, "cases");

const only = process.argv[2];

const entries = await readdir(casesDir, { withFileTypes: true });
const suites = entries
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .filter((name) => only === undefined || name === only);

if (suites.length === 0) {
  const scope = only === undefined ? "" : ` matching '${only}'`;
  console.log(`evals: no suites${scope} under prompts/evals/cases/ — nothing to run.`);
  console.log("evals: this is the scaffolded state; see prompts/evals/README.md.");
  process.exit(0);
}

let failures = 0;
for (const suite of suites) {
  const files = (await readdir(path.join(casesDir, suite))).filter((f) =>
    f.endsWith(".json"),
  );
  if (files.length === 0) {
    console.log(`suite ${suite}: no cases.`);
    continue;
  }
  // ponytail: execution unimplemented until the first real case exists — failing
  // loudly here beats pretending to have run something.
  console.error(`suite ${suite}: ${files.length} case(s) found but the executor is`);
  console.error("not implemented yet — implement harness.mjs case execution first.");
  failures += files.length;
}
process.exit(failures === 0 ? 0 : 1);
