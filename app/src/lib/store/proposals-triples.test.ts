// @vitest-environment node
/**
 * The P5 staging grammar: a change carrying explicit `triples` writes exactly that
 * delta — adds into the branch graph, dels into its tombstone graph — with no
 * label/kind derivation, and the payload keeps the triples for review. Same
 * rolled-back-transaction discipline as roundtrip.test.ts, for the same reasons.
 */
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { matchQuads } from "../db/quads";
import { internTerm } from "../db/terms";
import { delGraph } from "../sparql/branch";

import { addProposalChange } from "./proposals";
import { iri, MAIN_GRAPH } from "./triples";

const ID = "explicit-triples-probe";
const BRANCH = `urn:weave:branch:${ID}`;
const S = "https://ont.bellbird.coffee/system/espresso-machine";
const OWNS = "https://weave.io/ontology/owns";
const ALL = { limit: 100, offset: 0 };

describe.skipIf(!process.env.DATABASE_URL)("explicit-triple staging (Postgres)", () => {
  let tx: PoolClient;

  beforeAll(async () => {
    tx = await getPool().connect();
    await tx.query("BEGIN");
    const graphId = await internTerm(tx, iri(BRANCH));
    await tx.query(
      `INSERT INTO proposal (id, graph_id, title, author_id, intent, opened_label)
       VALUES ($1, $2, 'Explicit triples probe', 'Rod Sampera', 'Prove QUAD grammar', 'today')`,
      [ID, graphId],
    );
  });
  afterAll(async () => {
    await tx.query("ROLLBACK");
    tx.release();
    await getPool().end();
  });

  it("writes the stated delta verbatim: adds to the branch, dels to the tombstone", async () => {
    const staged = await addProposalChange(
      ID,
      {
        entity: "Espresso machine",
        kind: "system",
        tag: "ADD",
        note: "Bellbird owns the espresso machine",
        triples: [
          { op: "add", s: S, p: OWNS, o: { type: "iri", value: `${S}/grinder` } },
          {
            op: "add",
            s: S,
            p: "http://www.w3.org/2000/01/rdf-schema#comment",
            o: { type: "literal", value: "counter unit", lang: "en" },
          },
          { op: "del", s: S, p: OWNS, o: { type: "iri", value: `${S}/old-grinder` } },
        ],
      },
      tx,
    );
    expect(staged).not.toBeNull();

    const branch = await matchQuads(tx, { g: iri(BRANCH) }, ALL);
    expect(branch.total).toBe(2);
    const texts = branch.rows.map((q) => `${q.s.value} ${q.p.value} ${q.o.value}`);
    expect(texts).toContain(`${S} ${OWNS} ${S}/grinder`);
    const langTerm = branch.rows.find((q) => q.o.kind === "literal")?.o;
    expect(langTerm).toMatchObject({ value: "counter unit", lang: "en" });

    const tombstones = await matchQuads(tx, { g: iri(delGraph(BRANCH)) }, ALL);
    expect(tombstones.total).toBe(1);
    expect(tombstones.rows[0].o.value).toBe(`${S}/old-grinder`);

    // No derivation happened: nothing about the display label reached any graph.
    const derived = await matchQuads(
      tx,
      {
        g: iri(MAIN_GRAPH),
        s: iri("https://ont.bellbird.coffee/system/espresso-machine-probe"),
      },
      ALL,
    );
    expect(derived.total).toBe(0);

    const { rows } = await tx.query<{ payload: { triples?: unknown[] } }>(
      "SELECT payload FROM proposal_change WHERE proposal_id = $1",
      [ID],
    );
    expect(rows[0].payload.triples).toHaveLength(3);
  });
});
