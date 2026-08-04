// @vitest-environment node
/**
 * The golden report fixture (Phase 1 task 1, axioms-and-reasoner.md §19.2).
 *
 * Pins the FULL `ValidationReport` the engine produces over the real seeded main
 * graph, captured BEFORE any behaviour change in this phase. Every later task in
 * the phase must leave this diff empty except for `sourceShape` becoming the shape
 * IRI and the new `applicable` field (§8.3) — that is what lets the SHACL engine
 * swap ship as one reviewable change instead of a side-by-side rewrite nobody can
 * review by eye.
 *
 * `UPDATE_GOLDEN=1 pnpm vitest run src/lib/shacl/golden.test.ts` regenerates the
 * fixture. Requires a seeded database (DATABASE_URL) — this is a CONTRACT test,
 * not a unit test, same reason `validateGraph against the seeded graph` in
 * validate.test.ts is `skipIf(!process.env.DATABASE_URL)`.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

import { Store } from "oxigraph";
import { afterAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { bootstrap } from "../sparql/projection";
import { validateGraph, type ValidationReport } from "./validate";

const MAIN = "urn:weave:graph:main";
const FIXTURE = path.join(import.meta.dirname, "__fixtures__/seeded-report.golden.json");

/**
 * Deterministic ordering so the task-7 diff is signal, not row-order noise:
 * shapes by id, results by (sourceShape, focusNode, resultPath).
 */
function sorted(report: ValidationReport): ValidationReport {
  return {
    ...report,
    shapes: [...report.shapes].sort((a, b) => a.id.localeCompare(b.id)),
    results: [...report.results].sort((a, b) => {
      const key = (r: (typeof report.results)[number]): string =>
        [r.sourceShape, r.focusNode, r.resultPath].join(" ");
      return key(a).localeCompare(key(b));
    }),
  };
}

describe.skipIf(!process.env.DATABASE_URL)("golden seeded report", () => {
  afterAll(async () => {
    await getPool().end();
  });

  it("matches the golden seeded report", async () => {
    const store = new Store();
    await bootstrap(getPool(), store);
    const report = sorted(await validateGraph(getPool(), store, MAIN));

    if (process.env.UPDATE_GOLDEN === "1") {
      writeFileSync(FIXTURE, JSON.stringify(report, null, 2) + "\n");
    }

    const imported: unknown = await import(FIXTURE, { with: { type: "json" } });
    const golden = (imported as { default: ValidationReport }).default;
    expect(report).toEqual(golden);
  });
});
