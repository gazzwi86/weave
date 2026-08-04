// @vitest-environment node
/**
 * `executeRun` against the live database. Like `ingest/extract.test.ts`, this
 * CANNOT run inside a rolled-back transaction — `executeRun` opens its own
 * connection via `withTransaction`/`getPool()`, and `provenance` is
 * append-only besides. Every row a test creates is namespaced under a
 * per-test random id and deleted in `afterEach` (except the provenance rows,
 * which never can be — scoped by that same namespace in assertions instead).
 */
import { randomUUID } from "node:crypto";

import { afterEach, describe, expect, it } from "vitest";

import { addQuads, matchQuads } from "../db/quads";
import { getPool } from "../db/pool";
import { MAIN_GRAPH } from "../store/triples";

import { DERIVED_GRAPH, getRunWithFacts, insertRun } from "./store";
import { executeRun } from "./run";

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const RDFS_SUBCLASS = "http://www.w3.org/2000/01/rdf-schema#subClassOf";

describe.skipIf(!process.env.DATABASE_URL)("executeRun (Postgres)", () => {
  // Deletion is scoped to (graph, subject-prefix) pairs, never a whole graph:
  // MAIN_GRAPH/DERIVED_GRAPH can carry other data (this repo's dev seed, a
  // concurrently-running test) that a blanket `DELETE ... WHERE g = ...`
  // would destroy.
  const scoped: { graph: string; nsPrefix: string }[] = [];
  const axiomIris: string[] = [];
  const runIds: string[] = [];

  afterEach(async () => {
    const pool = getPool();
    for (const { graph, nsPrefix } of scoped.splice(0)) {
      await pool.query(
        `DELETE FROM quad
         WHERE g IN (SELECT id FROM term WHERE lexical = $1)
           AND s IN (SELECT id FROM term WHERE lexical LIKE $2)`,
        [graph, `${nsPrefix}%`],
      );
    }
    for (const iri of axiomIris.splice(0)) {
      await pool.query(`DELETE FROM axiom WHERE iri = $1`, [iri]);
    }
    for (const id of runIds.splice(0)) {
      await pool.query(`DELETE FROM derivation_run WHERE id = $1`, [id]);
    }
  });

  it("records a reasoning activity row the runs page can derive", async () => {
    const id = randomUUID();
    const ns = `urn:weave:test:${id}`;
    scoped.push(
      { graph: MAIN_GRAPH, nsPrefix: ns },
      { graph: DERIVED_GRAPH, nsPrefix: ns },
    );
    await addQuads(getPool(), MAIN_GRAPH, [
      {
        s: { kind: "iri", value: `${ns}:A` },
        p: { kind: "iri", value: RDFS_SUBCLASS },
        o: { kind: "iri", value: `${ns}:B` },
      },
      {
        s: { kind: "iri", value: `${ns}:ind` },
        p: { kind: "iri", value: RDF_TYPE },
        o: { kind: "iri", value: `${ns}:A` },
      },
    ]);

    const runId = await insertRun(getPool(), MAIN_GRAPH, "steward-1");
    runIds.push(runId);
    await executeRun(runId, MAIN_GRAPH, "steward-1");

    const detail = await getRunWithFacts(runId);
    expect(detail?.status).toBe("done");
    expect(detail?.facts.length).toBeGreaterThan(0);

    const { rows } = await getPool().query<{
      actor_id: string;
      activity: string;
      payload: {
        label: string;
        used: string[];
        generated: string[];
        onBehalfOf?: string;
      };
    }>(`SELECT actor_id, activity, payload FROM provenance ORDER BY seq DESC LIMIT 1`);
    const row = rows[0];
    expect(row.activity).toBe("reasoning");
    // Same shape activityDerive.ts's deriveRuns already parses (see the
    // fixture row added to activityDerive.test.ts alongside THE LAW fix to
    // the stale comment above deriveRuns): label has a '·' separator, used[0]
    // is the scope, generated[0] leads with the count.
    expect(row.payload.label.split("·")[1]?.trim()).toBe(MAIN_GRAPH);
    expect(row.payload.used).toEqual([MAIN_GRAPH]);
    expect(Number.parseInt(row.payload.generated[0] ?? "", 10)).toBe(
      detail?.facts.length,
    );
    expect(row.payload.onBehalfOf).toBe("steward-1");

    // Main-graph run: derived facts also land in DERIVED_GRAPH.
    const derived = await matchQuads(
      getPool(),
      {
        g: { kind: "iri", value: DERIVED_GRAPH },
        s: { kind: "iri", value: `${ns}:ind` },
      },
      { limit: 50, offset: 0 },
    );
    expect(derived.rows.length).toBeGreaterThan(0);
  });

  it("marks the run degraded and names the rule that failed the gate", async () => {
    const id = randomUUID();
    const axiomIri = `urn:weave:axiom:bad-${id}`;
    const policyGraph = `urn:weave:policy:test-${id}`;
    axiomIris.push(axiomIri);
    scoped.push({ graph: policyGraph, nsPrefix: axiomIri });

    await getPool().query(
      `INSERT INTO axiom (iri, kind, label, graph, enabled, created_by)
       VALUES ($1, 'derivation', 'bad rule', $2, TRUE, 'test')`,
      [axiomIri, policyGraph],
    );
    const SHACL = "http://www.w3.org/ns/shacl#";
    await addQuads(getPool(), policyGraph, [
      {
        s: { kind: "iri", value: axiomIri },
        p: { kind: "iri", value: `${SHACL}rule` },
        o: { kind: "iri", value: `${axiomIri}:rule` },
      },
      {
        s: { kind: "iri", value: `${axiomIri}:rule` },
        p: { kind: "iri", value: `${SHACL}construct` },
        o: { kind: "literal", value: "not sparql at all" },
      },
    ]);

    const runId = await insertRun(getPool(), MAIN_GRAPH, "steward-1");
    runIds.push(runId);
    await executeRun(runId, MAIN_GRAPH, "steward-1");

    const detail = await getRunWithFacts(runId);
    expect(detail?.status).toBe("degraded");
    expect(detail?.detail).toContain(axiomIri);
  });

  it("persists a branch run as preview rows without touching the derived graph", async () => {
    const id = randomUUID();
    const ns = `urn:weave:test:${id}`;
    const branch = `urn:weave:branch:${id}`;
    scoped.push({ graph: branch, nsPrefix: ns }, { graph: DERIVED_GRAPH, nsPrefix: ns });
    await addQuads(getPool(), branch, [
      {
        s: { kind: "iri", value: `${ns}:A` },
        p: { kind: "iri", value: RDFS_SUBCLASS },
        o: { kind: "iri", value: `${ns}:B` },
      },
      {
        s: { kind: "iri", value: `${ns}:ind` },
        p: { kind: "iri", value: RDF_TYPE },
        o: { kind: "iri", value: `${ns}:A` },
      },
    ]);

    const runId = await insertRun(getPool(), branch, "steward-1");
    runIds.push(runId);
    await executeRun(runId, branch, "steward-1");

    const detail = await getRunWithFacts(runId);
    expect(detail?.status).toBe("done");
    expect(detail?.facts.length).toBeGreaterThan(0);

    const derived = await matchQuads(
      getPool(),
      {
        g: { kind: "iri", value: DERIVED_GRAPH },
        s: { kind: "iri", value: `${ns}:ind` },
      },
      { limit: 50, offset: 0 },
    );
    expect(derived.rows).toHaveLength(0);
  });
});
