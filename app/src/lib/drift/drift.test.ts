// @vitest-environment node
/**
 * DB-gated: mechanical checks + drift_run/drift_finding store, against the real
 * seeded data, inside one rolled-back transaction (roundtrip.test.ts's pattern —
 * the dev database is shared, nothing here may leave a row behind).
 *
 * The exact counts asserted below were verified against the live seed before
 * writing checks.ts (see .notes-drift.md): 37 of 43 nodes carry no rdfs:comment,
 * and the business glossary has exactly one orphaned term (`term/cupping`).
 */
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { getPool } from "../db/pool";

import { checkNoDescription, checkOrphanedTerms, checkStale } from "./checks";
import { dismissFinding, finishRun, listRuns, startRun } from "./store";

describe.skipIf(!process.env.DATABASE_URL)("drift mechanical checks (Postgres)", () => {
  let tx: PoolClient;

  beforeAll(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
  });
  afterAll(async () => {
    await tx.query("ROLLBACK");
    tx.release();
    await getPool().end();
  });

  it("finds no stale nodes at the default 90-day threshold (seed dates are all recent)", async () => {
    // The seed's `weave:updated` values are calendar-relative ("Jul 10"), so this
    // only holds near the date the seed was written. Pin the clock there, or the
    // test rots ~90 days after every seed edit.
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-08-11T00:00:00Z") });
    try {
      const findings = await checkStale(90, tx);
      expect(findings).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("finds the 37 nodes seeded with no description", async () => {
    const findings = await checkNoDescription(tx);
    expect(findings).toHaveLength(37);
    expect(findings.every((f) => f.kind === "no-description")).toBe(true);
  });

  it("finds exactly the one orphaned glossary term", async () => {
    const findings = await checkOrphanedTerms(tx);
    expect(findings).toHaveLength(1);
    expect(findings[0].subjectIri).toBe("https://ont.bellbird.coffee/term/cupping");
  });

  it("writes a run and its findings, then lists and dismisses them", async () => {
    const runId = await startRun("Test Steward", tx);
    const findings = await checkNoDescription(tx);
    await finishRun(runId, "done", findings.slice(0, 2), null, tx);

    const runs = await listRuns(5, tx);
    const run = runs.find((r) => r.id === runId);
    expect(run).toBeDefined();
    if (run === undefined) return;
    expect(run.status).toBe("done");
    expect(run.findings).toHaveLength(2);
    expect(run.findings.every((f) => f.dismissedAt === null)).toBe(true);

    const dismissed = await dismissFinding(run.findings[0].id, tx);
    expect(dismissed?.dismissedAt).not.toBeNull();
  });
});
