// @vitest-environment node
import { Store } from "oxigraph";
import { afterAll, describe, expect, it } from "vitest";

import { getPool } from "../db/pool";
import { addQuads } from "../db/quads";
import { toOxiQuad } from "../sparql/terms";
import { iri, MAIN_GRAPH, RDF } from "./triples";
import {
  assertCompetencyQuery,
  checkEnforceable,
  CompetencyQueryError,
  createQuestion,
  deleteQuestion,
  listQuestions,
  referencedIris,
  runQuestions,
  updateQuestion,
} from "./competency";

/**
 * competency.test.ts — Phase 3b task 4 (.claude/plans/axioms-and-reasoner.md §16.2,
 * §19.6, §8.6). Pure-logic tests run with no DATABASE_URL, same convention as
 * reason/monotonic.test.ts; the DB-contract block below is the reason/store.test.ts
 * transaction-per-test pattern.
 */

describe("assertCompetencyQuery", () => {
  it("accepts ASK and SELECT", () => {
    expect(() => assertCompetencyQuery("ASK { ?s ?p ?o }")).not.toThrow();
    expect(() => assertCompetencyQuery("SELECT ?s WHERE { ?s ?p ?o }")).not.toThrow();
  });

  it("refuses a CONSTRUCT competency question by form", () => {
    try {
      assertCompetencyQuery("CONSTRUCT { ?s ?p ?o } WHERE { ?s ?p ?o }");
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(CompetencyQueryError);
      expect((err as CompetencyQueryError).form).toBe("CONSTRUCT");
    }
  });
});

describe("referencedIris", () => {
  it("names every <iri> a query mentions, minus RDF/RDFS/OWL/weave structure", () => {
    const iris = referencedIris(
      `ASK { GRAPH <${MAIN_GRAPH}> { ?s a <https://weave.io/ontology/Goal> .
        ?s <https://ont.bellbird.coffee/owns> ?o } }`,
    );
    expect(iris).toEqual([
      "https://weave.io/ontology/Goal",
      "https://ont.bellbird.coffee/owns",
    ]);
  });
});

/** A small in-memory store with one type IRI, one property IRI and one entity IRI —
 *  enough to exercise all three tiers of §8.6's resolution order plus "none". */
function fixtureStore(): Store {
  const store = new Store();
  const g = MAIN_GRAPH;
  const add = (s: string, p: string, o: string, oKind: 0 | 2 = 0): void => {
    store.add(
      toOxiQuad({
        g_kind: 0,
        g_lexical: g,
        s_kind: 0,
        s_lexical: s,
        p_lexical: p,
        o_kind: oKind,
        o_lexical: o,
        o_datatype: null,
        o_lang: null,
      }),
    );
  };
  // urn:weave:goal is a type: something has rdf:type urn:weave:goal
  add("urn:x:instance", `${RDF}type`, "urn:weave:goal");
  // urn:weave:owns is a property: it appears in predicate position
  add("urn:x:a", "urn:weave:owns", "urn:x:b");
  // urn:x:entity is an entity: it appears in subject position with some predicate
  add("urn:x:entity", "urn:weave:label", "hi", 2);
  return store;
}

describe("checkEnforceable", () => {
  it("resolves a type IRI (tier 1)", () => {
    expect(checkEnforceable("ASK { ?s a <urn:weave:goal> }", fixtureStore())).toEqual({
      enforceable: true,
      missing: null,
    });
  });

  it("resolves a property IRI (tier 2)", () => {
    expect(checkEnforceable("ASK { ?s <urn:weave:owns> ?o }", fixtureStore())).toEqual({
      enforceable: true,
      missing: null,
    });
  });

  it("resolves an entity IRI (tier 3)", () => {
    expect(checkEnforceable("ASK { <urn:x:entity> ?p ?o }", fixtureStore())).toEqual({
      enforceable: true,
      missing: null,
    });
  });

  it("reports the first IRI with no word for it as missing", () => {
    expect(
      checkEnforceable("ASK { ?s <urn:weave:no-such-term> ?o }", fixtureStore()),
    ).toEqual({ enforceable: false, missing: "urn:weave:no-such-term" });
  });
});

describe.skipIf(!process.env.DATABASE_URL)("competency store (Postgres)", () => {
  afterAll(async () => {
    await getPool().end();
  });

  it("round-trips create/list/update/delete inside a rolled-back transaction", async () => {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      const created = await createQuestion(
        {
          question: "Does every task have an owner?",
          sparql: "ASK { ?s ?p ?o }",
          expectKind: "ask",
          expectValue: "true",
          source: null,
        },
        "test-user",
        client,
      );
      expect(created.question).toBe("Does every task have an owner?");

      const listed = await listQuestions(client);
      expect(listed.map((q) => q.id)).toContain(created.id);

      const updated = await updateQuestion(
        created.id,
        {
          question: "Does every task have a named owner?",
          sparql: "ASK { ?s ?p ?o }",
          expectKind: "ask",
          expectValue: "true",
          source: null,
          enabled: true,
        },
        client,
      );
      expect(updated?.question).toBe("Does every task have a named owner?");

      const deleted = await deleteQuestion(created.id, client);
      expect(deleted).toBe(true);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("marks an ask question failed when the boolean differs", async () => {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      // Enough graph content that both IRIs the question names resolve — admin
      // exists as an entity (it's a triple subject), Goal exists as a type
      // (something is asserted to have it) — so this must run, not go inert.
      await addQuads(client, MAIN_GRAPH, [
        {
          s: iri("https://ont.bellbird.coffee/domain/admin"),
          p: iri(`${RDF}type`),
          o: iri("https://weave.io/ontology/Domain"),
        },
        {
          s: iri("https://ont.bellbird.coffee/goal/example"),
          p: iri(`${RDF}type`),
          o: iri("https://weave.io/ontology/Goal"),
        },
      ]);
      await createQuestion(
        {
          question: "Is there a triple nobody has ever added?",
          sparql: `ASK { GRAPH <${MAIN_GRAPH}> {
            <https://ont.bellbird.coffee/domain/admin> a <https://weave.io/ontology/Goal> } }`,
          expectKind: "ask",
          expectValue: "true",
          source: null,
        },
        "test-user",
        client,
      );
      const { results } = await runQuestions(client);
      const row = results.find((r) => r.question.startsWith("Is there a triple"));
      expect(row?.passed).toBe(false);
      expect(row?.inert).toBe(false);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("saves inert when the query names a term the model has no word for", async () => {
    const client = await getPool().connect();
    try {
      await client.query("BEGIN");
      await createQuestion(
        {
          question: "Does the invented term hold?",
          sparql: "ASK { ?s <urn:weave:totally-invented-term> ?o }",
          expectKind: "ask",
          expectValue: "true",
          source: null,
        },
        "test-user",
        client,
      );
      const { results } = await runQuestions(client);
      const row = results.find((r) => r.question === "Does the invented term hold?");
      expect(row?.inert).toBe(true);
      expect(row?.passed).toBe(false);
      expect(row?.got).toContain("urn:weave:totally-invented-term");
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
});
