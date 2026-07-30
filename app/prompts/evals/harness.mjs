#!/usr/bin/env node
/**
 * Eval runner. Discovers suites under cases/<suite>/, renders each case against
 * its prompt, calls the model, grades: deterministic checks first, SPARQL
 * execution against a fixture graph, LLM-judge dimensions last and only when
 * the deterministic layer passed (a judge is the expensive grader, never the
 * first one). Scoring policy (decided 2026-07-30, README §Scoring): every case
 * runs n=3 times; gate checks must pass every run, the rest pass >= 2 of 3.
 * `pnpm evals smoke` runs the smoke-tagged subset once per case.
 *
 * mcp.tools cases drive a real model against the running app's /api/mcp and
 * are skipped loudly without WEAVE_MCP_TOKEN — see lib/session.mjs.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isGate, runChecks } from "./lib/checks.mjs";
import { runJudge } from "./lib/judge.mjs";
import { complete, requireKey, unfence } from "./lib/model.mjs";
import { loadPrompt, render } from "./lib/render.mjs";
import {
  isSessionGate,
  runSession,
  runSessionChecks,
  sessionEnvReady,
} from "./lib/session.mjs";
import { runSparqlCheck } from "./lib/sparql.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const casesDir = path.join(here, "cases");

const arg = process.argv[2];
const smoke = arg === "smoke";
const only = smoke ? undefined : arg;

const resolveFiles = async (value, suiteDir) => {
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => resolveFiles(item, suiteDir)));
  }
  if (value !== null && typeof value === "object") {
    if (typeof value["@file"] === "string") {
      return readFile(path.join(suiteDir, value["@file"]), "utf8");
    }
    const out = {};
    for (const [key, entry] of Object.entries(value)) {
      out[key] = await resolveFiles(entry, suiteDir);
    }
    return out;
  }
  return value;
};

async function runOnce(suite, suiteDir, kase) {
  if (kase.session) {
    const transcript = await runSession(kase.session);
    const results = runSessionChecks(kase.checks ?? {}, transcript);
    results.push(...runChecks(kase.checks ?? {}, transcript.finalText));
    return results;
  }
  const prompt = await loadPrompt(kase.prompt ?? suite);
  const output = await complete(prompt.meta.model, render(prompt, kase.vars ?? {}));
  const checks = kase.checks ?? {};
  const results = runChecks(checks, output, kase.vars ?? {});
  if (checks.sparql) {
    results.push(
      ...(await runSparqlCheck(
        checks.sparql,
        unfence(output),
        path.join(suiteDir, checks.sparql.fixture),
      )),
    );
  }
  const deterministicOk = results.every((r) => r.pass);
  for (const judgeSpec of checks.judge ?? []) {
    if (!deterministicOk) {
      results.push({
        id: `judge:${judgeSpec.dim}`,
        pass: false,
        detail: "skipped: deterministic checks failed first",
      });
      continue;
    }
    results.push(await runJudge(judgeSpec, output, kase.judge_context));
  }
  return results;
}

const isCaseGate = (id, checks) =>
  isGate(id, checks) ||
  isSessionGate(id) ||
  (checks.judge ?? []).some((j) => j.gate === true && id === `judge:${j.dim}`);

function tally(perRun) {
  const byId = new Map();
  for (const run of perRun) {
    for (const result of run) {
      const entry = byId.get(result.id) ?? { passes: 0, details: [] };
      entry.passes += result.pass ? 1 : 0;
      if (!result.pass) entry.details.push(result.detail);
      byId.set(result.id, entry);
    }
  }
  return byId;
}

function aggregate(kase, perRun) {
  const n = perRun.length;
  const majority = Math.ceil((2 * n) / 3);
  const failures = [];
  for (const [id, { passes, details }] of tally(perRun)) {
    const gate = isCaseGate(id, kase.checks ?? {});
    if (passes < (gate ? n : majority)) {
      const label = gate ? `${passes}/${n}, gate` : `${passes}/${n}`;
      failures.push(`${id} (${label}): ${details[0] ?? ""}`);
    }
  }
  return failures;
}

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

let failed = 0;
let ran = 0;
let skipped = 0;
for (const suite of suites) {
  const suiteDir = path.join(casesDir, suite);
  const files = (await readdir(suiteDir)).filter((f) => f.endsWith(".json")).sort();
  const label = smoke ? `${suite} (smoke)` : suite;
  console.log(`\nsuite ${label}:`);
  for (const file of files) {
    const kase = await resolveFiles(
      JSON.parse(await readFile(path.join(suiteDir, file), "utf8")),
      suiteDir,
    );
    if (smoke && kase.smoke !== true) continue;
    if (kase.session && !sessionEnvReady()) {
      console.log(`  SKIP ${file}: session case needs WEAVE_MCP_TOKEN + a running app`);
      skipped += 1;
      continue;
    }
    requireKey();
    const runs = smoke ? 1 : (kase.runs ?? 3);
    const perRun = [];
    for (let i = 0; i < runs; i += 1) perRun.push(await runOnce(suite, suiteDir, kase));
    const failures = aggregate(kase, perRun);
    ran += 1;
    if (failures.length === 0) {
      console.log(`  PASS ${file} (${runs} run${runs === 1 ? "" : "s"})`);
    } else {
      failed += 1;
      console.log(`  FAIL ${file}`);
      for (const failure of failures) console.log(`       ${failure}`);
    }
  }
}

const skipNote = skipped ? `, ${skipped} skipped` : "";
console.log(`\nevals: ${ran} case(s) ran, ${failed} failed${skipNote}.`);
process.exit(failed === 0 ? 0 : 1);
