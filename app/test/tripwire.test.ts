/**
 * Tripwire (.SPEC.md §11): asserts the gate configuration
 * itself. Weakening a gate now requires editing this file too — a loud,
 * obvious diff instead of an invisible one.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

// Recorded baselines — update deliberately, in the same diff as the change.
const ESLINT_DISABLE_MAX = 9; // +1: gate.mjs semgrep probe; +1: prose-lint.mjs git ls-files probe — both dev-tooling PATH suppressions, justified inline
const TEST_FILE_MIN = 111;

const ROOT = path.resolve(__dirname, "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

// ponytail: hand-rolled glob — fs.globSync needs Node 22 types, @types/node is 20.
const filesUnder = (dirs: string[], match: RegExp) =>
  dirs.flatMap((dir) =>
    readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true })
      .filter(
        (d) => d.isFile() && match.test(d.name) && !d.parentPath.includes("node_modules"),
      )
      .map((d) => path.join(d.parentPath, d.name)),
  );

describe("gate tripwire", () => {
  it("freezes thresholds in gate-thresholds.json", () => {
    const t = JSON.parse(read("gate-thresholds.json"));
    expect(t.crapMax).toBe(30);
    for (const key of ["statements", "branches", "functions", "lines"]) {
      expect(t.coverage[key]).toBeGreaterThan(0);
    }
  });

  /*
   * The floors are quoted in prose, and prose drifts. `testing-ts.md` carried
   * three stale numbers after the 2026-08-07 ratchet, and the standards manifest
   * could not catch it: that check proves the NAMED COMMAND exists, never that
   * the sentence around it is true. §11 calls a claim without a gate a bug, so
   * this is the gate for that claim. Raising a floor now means editing the
   * document in the same commit, which is the loud diff the section asks for.
   */
  it("the documented coverage floors match the ones the build enforces", () => {
    const t = JSON.parse(read("gate-thresholds.json")) as {
      coverage: Record<string, number>;
    };
    const doc = readFileSync(
      path.join(ROOT, "..", "docs", "standards", "testing-ts.md"),
      "utf8",
    );
    for (const [key, value] of Object.entries(t.coverage)) {
      expect(
        doc.includes(`${key} ${String(value)}`),
        `docs/standards/testing-ts.md must state ${key} ${String(value)}`,
      ).toBe(true);
    }
  });

  it("crap.mjs no longer reads CRAP_MAX from the environment", () => {
    expect(read("scripts/crap.mjs")).not.toContain("process.env.CRAP_MAX");
  });

  it("eslint-disable count has not grown", () => {
    const files = filesUnder(["src", "scripts"], /\.(ts|tsx|mjs)$/);
    const count = files
      .map((f) => readFileSync(f, "utf8").match(/eslint-disable/g)?.length ?? 0)
      .reduce((a, b) => a + b, 0);
    expect(count).toBeLessThanOrEqual(ESLINT_DISABLE_MAX);
  });

  it("test file count has not dropped", () => {
    const files = filesUnder(["src", "test"], /\.test\.tsx?$/);
    expect(files.length).toBeGreaterThanOrEqual(TEST_FILE_MIN);
  });

  it("package.json has the ordered gate", () => {
    const pkg = JSON.parse(read("package.json"));
    expect(pkg.scripts.gate).toBe("node scripts/gate.mjs");
    const gate = read("scripts/gate.mjs");
    const order = [
      "format:check",
      "typecheck",
      "lint",
      "sast",
      "test:unit",
      "contract",
      "audit",
    ];
    for (const step of order) expect(pkg.scripts[step]).toBeDefined();
    let last = -1;
    for (const step of order) {
      const idx = gate.indexOf(`"${step}"`);
      expect(idx).toBeGreaterThan(last);
      last = idx;
    }
  });
});
