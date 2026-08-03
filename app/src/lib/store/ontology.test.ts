// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { Executor } from "../db/pool";

import { ontologySummary, PROMPT_PREFIXES } from "./ontology";

/** A fake executor: kinds query answers first, connectors second. */
function fakeExecutor(kinds: unknown[], connectors: unknown[]): Executor {
  return {
    query: (sql: string) =>
      Promise.resolve({ rows: sql.includes("connectorId") ? connectors : kinds }),
  } as unknown as Executor;
}

describe("ontologySummary", () => {
  it("renders kinds and connectors as prompt lines with domain → range", async () => {
    const x = fakeExecutor(
      [{ iri: "w:Actor", label: "Actor", note: "A person or team." }],
      [
        {
          iri: "b:serving",
          label: "Serving",
          note: "Provides a service.",
          domain: "Component",
          range: "Task",
        },
      ],
    );
    const text = await ontologySummary(x);
    expect(text).toContain('- <w:Actor> "Actor" — A person or team.');
    expect(text).toContain(
      '- <b:serving> "Serving" [Component → Task] — Provides a service.',
    );
  });

  it("copes with missing labels, notes and domain/range", async () => {
    const x = fakeExecutor(
      [{ iri: "w:X", label: null, note: null }],
      [{ iri: "b:y", label: "y", note: null, domain: null, range: "Task" }],
    );
    const text = await ontologySummary(x);
    expect(text).toContain('- <w:X> "w:X"');
    expect(text).toContain('- <b:y> "y" [? → Task]');
  });

  it("is pure PREFIX declarations — the ask route injects this verbatim into a query", () => {
    for (const line of PROMPT_PREFIXES.split("\n")) {
      expect(line).toMatch(/^PREFIX /);
    }
  });
});
