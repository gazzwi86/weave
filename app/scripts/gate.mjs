#!/usr/bin/env node
/**
 * The gate (.AGENT_HARDENING_SPEC.md §4): one command, ordered cheapest-first,
 * fails fast. Slow suites (e2e, visual, storybook, CRAP) stay in CI.
 *
 * On completion (pass or fail) writes ../.claude/last-gate.json with
 * {"ts": <epoch>, "exit": <code>} so the orchestrator can verify a gate ran.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const MARKER = path.join(ROOT, "..", ".claude", "last-gate.json");

const steps = [
  "format:check",
  "typecheck",
  "lint",
  "sast",
  "test:unit",
  "contract",
  "audit",
];

const run = (cmd, args) => spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit" });

let exit = 0;
for (const step of steps) {
  if (
    step === "sast" &&
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- dev tooling, semgrep comes from the dev's own PATH
    spawnSync("semgrep", ["--version"], { stdio: "ignore" }).error?.code === "ENOENT"
  ) {
    // ponytail: only a missing semgrep binary is tolerated — rule failures never are.
    console.error(
      "gate: semgrep binary not installed — sast step skipped locally; CI runs it.",
    );
    continue;
  }
  console.log(`\n=== gate: ${step} ===`);
  const r = run("pnpm", ["run", step]);
  if (r.status !== 0) {
    console.error(`\ngate: FAILED at ${step} (exit ${r.status ?? 1})`);
    exit = r.status ?? 1;
    break;
  }
}

mkdirSync(path.dirname(MARKER), { recursive: true });
writeFileSync(MARKER, JSON.stringify({ ts: Math.floor(Date.now() / 1000), exit }) + "\n");
if (exit === 0) console.log("\ngate: PASS");
process.exit(exit);
