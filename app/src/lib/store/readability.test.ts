// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { Executor } from "../db/pool";

import { PREDICATE_SENTENCES, renderClaimSentence } from "./readability";
import { VOCAB_SENTENCES } from "@/ui/templates/axioms/vocabularyDerive";

const TEMPLATE = "https://weave.io/ontology/sentenceTemplate";
const LABEL = "http://www.w3.org/2000/01/rdf-schema#label";

const executorWith = (rows: { s: string; p: string; o: string }[]): Executor =>
  ({ query: () => Promise.resolve({ rows }) }) as unknown as Executor;

describe("renderClaimSentence", () => {
  const claim = { s: "b:sys/pos", p: "b:serving", o: "b:task/order" };

  it("renders through the connector's sentence template with real labels", async () => {
    const x = executorWith([
      { s: "b:serving", p: TEMPLATE, o: "{A} provides its functionality to {B}" },
      { s: "b:sys/pos", p: LABEL, o: "Square POS" },
      { s: "b:task/order", p: LABEL, o: "Order placed" },
    ]);
    expect(await renderClaimSentence(claim, x)).toBe(
      "Square POS provides its functionality to Order placed",
    );
  });

  it("falls back to plain subject-verb-object words, never arrow notation, when the predicate has no template", async () => {
    const x = executorWith([{ s: "b:serving", p: LABEL, o: "Serving" }]);
    const sentence = await renderClaimSentence(claim, x);
    expect(sentence).toBe("pos Serving order");
    expect(sentence).not.toMatch(/[—→]/);
  });

  it("uses IRI local names when nothing carries a label, still with no arrow notation", async () => {
    const sentence = await renderClaimSentence(
      { s: "https://x/sys/pos", p: "https://x/ont/serving", o: "https://x/task/order" },
      executorWith([]),
    );
    expect(sentence).toBe("pos serving order");
    expect(sentence).not.toMatch(/[—→]/);
  });

  it("renders reasoner predicates (subClassOf) via PREDICATE_SENTENCES when no connector template exists", async () => {
    const x = executorWith([
      { s: "http://www.w3.org/1999/02/22-rdf-syntax-ns#type", p: LABEL, o: "type" },
      { s: "b:type/Barista", p: LABEL, o: "Barista" },
      { s: "b:type/Employee", p: LABEL, o: "Employee" },
    ]);
    expect(
      await renderClaimSentence(
        {
          s: "b:type/Barista",
          p: "http://www.w3.org/2000/01/rdf-schema#subClassOf",
          o: "b:type/Employee",
        },
        x,
      ),
    ).toBe("Every Barista is a Employee.");
  });

  it("prefers the connector's own template over PREDICATE_SENTENCES when both exist", async () => {
    const x = executorWith([
      {
        s: "http://www.w3.org/2000/01/rdf-schema#subClassOf",
        p: TEMPLATE,
        o: "{A} specialises {B}",
      },
      { s: "b:type/Barista", p: LABEL, o: "Barista" },
      { s: "b:type/Employee", p: LABEL, o: "Employee" },
    ]);
    expect(
      await renderClaimSentence(
        {
          s: "b:type/Barista",
          p: "http://www.w3.org/2000/01/rdf-schema#subClassOf",
          o: "b:type/Employee",
        },
        x,
      ),
    ).toBe("Barista specialises Employee");
  });

  it("keeps the four shared owl/rdfs sentences byte-identical to VOCAB_SENTENCES on the vocabulary tab", () => {
    expect(PREDICATE_SENTENCES["http://www.w3.org/2000/01/rdf-schema#subClassOf"]).toBe(
      VOCAB_SENTENCES.subClassOf,
    );
    expect(PREDICATE_SENTENCES["http://www.w3.org/2002/07/owl#disjointWith"]).toBe(
      VOCAB_SENTENCES.disjointWith,
    );
    expect(PREDICATE_SENTENCES["http://www.w3.org/2002/07/owl#inverseOf"]).toBe(
      VOCAB_SENTENCES.inverseOf,
    );
    expect(PREDICATE_SENTENCES["http://www.w3.org/2002/07/owl#equivalentClass"]).toBe(
      VOCAB_SENTENCES.equivalentClass,
    );
  });

  it("falls back to plain words, never notation, for a predicate PREDICATE_SENTENCES does not cover", async () => {
    const x = executorWith([{ s: "b:custom/likes", p: LABEL, o: "Likes" }]);
    const sentence = await renderClaimSentence(
      { s: "b:person/a", p: "b:custom/likes", o: "b:person/b" },
      x,
    );
    expect(sentence).toBe("a Likes b");
    expect(sentence).not.toMatch(/[—→]/);
  });
});
