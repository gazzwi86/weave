// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import type { Executor } from "../db/pool";

import { lookupByLabel, resolveEntity } from "./resolve";

function fakeExecutor(rows: unknown[]): Executor {
  return { query: vi.fn().mockResolvedValue({ rows }) } as Executor;
}

describe("lookupByLabel", () => {
  it("resolves an existing label case-insensitively", async () => {
    const x = fakeExecutor([{ iri: "https://ont.bellbird.coffee/Roastery/riverside" }]);
    const iri = await lookupByLabel(x, "riverside roastery");
    expect(iri).toBe("https://ont.bellbird.coffee/Roastery/riverside");
  });

  it("returns null when nothing matches", async () => {
    const x = fakeExecutor([]);
    expect(await lookupByLabel(x, "nope")).toBeNull();
  });
});

describe("resolveEntity", () => {
  it("mints the proposals.ts IRI scheme for a new entity", async () => {
    const x = fakeExecutor([]);
    const iri = await resolveEntity(x, "Riverside Roastery", "Roastery");
    expect(iri).toBe("https://ont.bellbird.coffee/roastery/riverside-roastery");
  });

  it("reuses the existing IRI instead of minting a new one", async () => {
    const x = fakeExecutor([{ iri: "https://ont.bellbird.coffee/Roastery/riverside" }]);
    const iri = await resolveEntity(x, "Riverside Roastery", "Roastery");
    expect(iri).toBe("https://ont.bellbird.coffee/Roastery/riverside");
  });
});
