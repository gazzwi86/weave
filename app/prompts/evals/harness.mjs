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
 * A prompt that declares `tools:` is called through the tool loop and graded on
 * its transcript as well as its answer (lib/tools.mjs, lib/checks.mjs
 * runToolChecks). Tool results come from the committed fixture graph, never the
 * live one, for the same reason the sparql check does.
 *
 * mcp.tools cases drive a real model against the running app's /api/mcp and
 * are skipped loudly without WEAVE_MCP_TOKEN — see lib/session.mjs.
 */
import { execSync } from "node:child_process";
import { appendFile, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isGate, runChecks, runToolChecks } from "./lib/checks.mjs";
import { runJudge } from "./lib/judge.mjs";
import { complete, completeWithTools, resolveRoute, unfence } from "./lib/model.mjs";
import { loadPrompt, render } from "./lib/render.mjs";
import { runSession, sessionSkipReason } from "./lib/session.mjs";
import { runSparqlCheck } from "./lib/sparql.mjs";
import { fixtureTools, TOOL_SCHEMAS } from "./lib/tools.mjs";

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

// Named per-case, printed alongside PASS/FAIL/SKIP so a run mixing providers
// (an Ollama-connected workspace grading some cases against a pinned
// Anthropic judge, say) never reads as one undifferentiated run.
async function caseProvider(suite, kase) {
  if (kase.session) return "Anthropic (mcp.tools driver, hardcoded)";
  const prompt = await loadPrompt(kase.prompt ?? suite);
  const route = await resolveRoute(prompt.meta.tier, prompt.meta.eval_model);
  return route.provider;
}

/**
 * A prompt that declares `tools:` is graded through the tool loop, because that
 * is how the app calls it: grading it as a one-shot completion would measure a
 * call production never makes. Absent or empty means one-shot, exactly as before,
 * and the case's tool checks then abstain rather than pass.
 */
async function completeCase(prompt, rendered) {
  const names = prompt.meta.tools;
  if (!Array.isArray(names) || names.length === 0) {
    return {
      output: await complete(prompt.meta.tier, prompt.meta.eval_model, rendered),
      transcript: null,
    };
  }
  const transcript = await completeWithTools(
    prompt.meta.tier,
    prompt.meta.eval_model,
    rendered,
    await fixtureTools(names),
  );
  return {
    output: transcript.finalText,
    transcript: { ...transcript, schemas: TOOL_SCHEMAS },
  };
}

async function runOnce(suite, suiteDir, kase) {
  if (kase.session) {
    const transcript = await runSession(kase.session);
    const results = runToolChecks(kase.checks ?? {}, transcript);
    results.push(...runChecks(kase.checks ?? {}, transcript.finalText, {}, transcript));
    return results;
  }
  const prompt = await loadPrompt(kase.prompt ?? suite);
  const { output, transcript } = await completeCase(
    prompt,
    render(prompt, kase.vars ?? {}),
  );
  const checks = kase.checks ?? {};
  const results = runChecks(checks, output, kase.vars ?? {}, transcript);
  results.push(...runToolChecks(checks, transcript));
  if (checks.sparql) {
    results.push(
      ...(await runSparqlCheck(
        checks.sparql,
        unfence(output),
        path.join(suiteDir, checks.sparql.fixture),
      )),
    );
  }
  // An ABSTAIN (pass: null, from a tool check that could not run) is not a
  // failure, so it must not withhold the judge the way a real failure does.
  const deterministicOk = results.every((r) => r.pass !== false);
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
  (checks.judge ?? []).some((j) => j.gate === true && id === `judge:${j.dim}`);

function tally(perRun) {
  const byId = new Map();
  for (const run of perRun) {
    for (const result of run) {
      const entry = byId.get(result.id) ?? { passes: 0, abstains: 0, details: [] };
      // pass: null is a judge ABSTAIN — neither a pass nor a fail; it shrinks
      // the denominator instead (council 2026-07-30, M2). All-abstain fails.
      if (result.pass === null) entry.abstains += 1;
      else if (result.pass) entry.passes += 1;
      else entry.details.push(result.detail);
      byId.set(result.id, entry);
    }
  }
  return byId;
}

function aggregate(kase, perRun) {
  const failures = [];
  for (const [id, { passes, abstains, details }] of tally(perRun)) {
    const counted = perRun.length - abstains;
    if (counted === 0) {
      // Judges and tool checks both abstain now, so the message names neither:
      // what matters is that nothing decided, and an all-abstain case FAILS.
      failures.push(`${id} (abstained ${abstains}/${abstains}): nothing ever decided it`);
      continue;
    }
    const gate = isCaseGate(id, kase.checks ?? {});
    const needed = gate ? counted : Math.ceil((2 * counted) / 3);
    if (passes < needed) {
      const label = `${passes}/${counted}${gate ? ", gate" : ""}`;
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
  if (only !== undefined) {
    // A typo'd suite name must not report green having run nothing (C5).
    console.error(`evals: no suite named '${only}' under prompts/evals/cases/.`);
    process.exit(1);
  }
  console.log("evals: no suites under prompts/evals/cases/ — nothing to run.");
  console.log("evals: this is the scaffolded state; see prompts/evals/README.md.");
  process.exit(0);
}

// One JSON line per (case, check, run) so scores survive the run and drift is
// diffable later (council 2026-07-30, M3). Overwritten each run; CI uploads it.
const resultsPath = path.join(here, "results.jsonl");
const gitSha = (() => {
  try {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- results metadata only; git is the repo's own tooling
    return execSync("git rev-parse --short HEAD", { cwd: here }).toString().trim();
  } catch {
    return null;
  }
})();
await writeFile(resultsPath, "");
const recordRuns = async (suite, file, perRun) => {
  const ts = new Date().toISOString();
  const lines = perRun.flatMap((run, index) =>
    run.map((r) =>
      JSON.stringify({
        ts,
        sha: gitSha,
        suite,
        case: file,
        run: index,
        id: r.id,
        pass: r.pass,
        detail: r.detail ?? "",
      }),
    ),
  );
  await appendFile(resultsPath, lines.join("\n") + "\n");
};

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
    if (kase.session) {
      const reason = sessionSkipReason();
      if (reason) {
        console.log(`  SKIP ${file}: session case ${reason}`);
        skipped += 1;
        continue;
      }
    }
    const provider = await caseProvider(suite, kase);
    const runs = smoke ? 1 : (kase.runs ?? 3);
    const perRun = [];
    for (let i = 0; i < runs; i += 1) perRun.push(await runOnce(suite, suiteDir, kase));
    await recordRuns(suite, file, perRun);
    const failures = aggregate(kase, perRun);
    ran += 1;
    if (failures.length === 0) {
      console.log(`  PASS ${file} (${runs} run${runs === 1 ? "" : "s"}) [${provider}]`);
    } else {
      failed += 1;
      console.log(`  FAIL ${file} [${provider}]`);
      for (const failure of failures) console.log(`       ${failure}`);
    }
  }
}

const skipNote = skipped ? `, ${skipped} skipped` : "";
console.log(`\nevals: ${ran} case(s) ran, ${failed} failed${skipNote}.`);
process.exit(failed === 0 ? 0 : 1);
