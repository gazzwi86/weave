// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { Executor } from "../db/pool";

import { renderClaimSentence } from "./readability";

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

  it("falls back to an arrow sentence when the predicate has no template", async () => {
    const x = executorWith([{ s: "b:serving", p: LABEL, o: "Serving" }]);
    expect(await renderClaimSentence(claim, x)).toBe("pos —Serving→ order");
  });

  it("uses IRI local names when nothing carries a label", async () => {
    expect(
      await renderClaimSentence(
        { s: "https://x/sys/pos", p: "https://x/ont/serving", o: "https://x/task/order" },
        executorWith([]),
      ),
    ).toBe("pos —serving→ order");
  });
});
