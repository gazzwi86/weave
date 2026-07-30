#!/usr/bin/env node
/**
 * CRAP score report — Change Risk Anti-Patterns (Savoia/Cunningham):
 *   CRAP(fn) = CC^2 * (1 - cov)^3 + CC
 * where CC = cyclomatic complexity, cov = statement coverage of the function.
 *
 * Everything is derived from vitest's istanbul-format coverage JSON
 * (coverage/coverage-final.json, written by `vitest run --coverage`):
 *   - CC       = 1 + branch-path count of branches located inside the function
 *   - coverage = covered statements inside the function / total statements
 *
 * ponytail: coverage-JSON-only complexity (no AST parse). Good enough to rank
 * risk; swap in a real complexity tool (e.g. escomplex) if precision matters.
 *
 * Fails (exit 1) if any function's CRAP exceeds the frozen threshold in
 * gate-thresholds.json (F6: thresholds live in a tracked file, not an env var).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const COVERAGE_JSON = path.join(ROOT, "coverage", "coverage-final.json");
const CRAP_MAX = JSON.parse(
  readFileSync(path.join(ROOT, "gate-thresholds.json"), "utf8"),
).crapMax;

if (!existsSync(COVERAGE_JSON)) {
  console.log("No coverage found — running `vitest run --coverage` first…\n");
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- dev tooling, pnpm comes from the dev's own PATH
  const r = spawnSync("pnpm", ["exec", "vitest", "run", "--coverage"], {
    cwd: ROOT,
    stdio: "inherit",
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const coverage = JSON.parse(readFileSync(COVERAGE_JSON, "utf8"));

const gte = (a, b) => a.line > b.line || (a.line === b.line && a.column >= b.column);
const lte = (a, b) => a.line < b.line || (a.line === b.line && a.column <= b.column);
const within = (loc, span) => gte(loc.start, span.start) && lte(loc.end, span.end);

const rows = [];
for (const [file, data] of Object.entries(coverage)) {
  const rel = path.relative(ROOT, file);
  for (const [fnId, fn] of Object.entries(data.fnMap)) {
    const span = fn.loc ?? fn.decl;
    // Cyclomatic complexity: 1 + one path per extra branch location in the fn.
    let cc = 1;
    for (const branch of Object.values(data.branchMap)) {
      if (within(branch.loc, span)) cc += Math.max(1, branch.locations.length - 1);
    }
    // Statement coverage inside the fn span.
    let total = 0;
    let covered = 0;
    for (const [stId, stLoc] of Object.entries(data.statementMap)) {
      if (!within(stLoc, span)) continue;
      total += 1;
      if (data.s[stId] > 0) covered += 1;
    }
    let cov;
    if (total === 0) cov = data.f[fnId] > 0 ? 1 : 0;
    else cov = covered / total;
    const crap = cc * cc * (1 - cov) ** 3 + cc;
    rows.push({ fn: fn.name, file: rel, line: span.start.line, cc, cov, crap });
  }
}

if (rows.length === 0) {
  console.log("CRAP report: no functions found in coverage data (nothing to score).");
  process.exit(0);
}

rows.sort((a, b) => b.crap - a.crap);

const pad = (s, n) => String(s).padEnd(n);
console.log(`\nCRAP report (threshold ${CRAP_MAX}) — CC² × (1 − coverage)³ + CC\n`);
console.log(pad("CRAP", 8) + pad("CC", 5) + pad("Cov", 7) + "Function @ file:line");
for (const r of rows) {
  const flag = r.crap > CRAP_MAX ? "  ✗ OVER THRESHOLD" : "";
  console.log(
    pad(r.crap.toFixed(1), 8) +
      pad(r.cc, 5) +
      pad(`${Math.round(r.cov * 100)}%`, 7) +
      `${r.fn} @ ${r.file}:${r.line}${flag}`,
  );
}

const offenders = rows.filter((r) => r.crap > CRAP_MAX);
console.log(
  `\n${rows.length} function(s) scored · worst ${rows[0].crap.toFixed(1)} · ${offenders.length} over threshold\n`,
);
process.exit(offenders.length > 0 ? 1 : 0);
