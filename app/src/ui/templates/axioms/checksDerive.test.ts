import { describe, expect, it } from "vitest";

import governanceJson from "@seed/data/governance.json";
import type { Rule } from "@/lib/schemas/governance";

import { applicabilityBadge, deriveCheckRows, groupChecks } from "./checksDerive";

const RULES = governanceJson.rules as unknown as readonly Rule[];

describe("applicabilityBadge", () => {
  it("maps applicability to its exact badge text", () => {
    // §8.4, verbatim — order matters: zero targets wins over the boolean.
    expect(applicabilityBadge(false, 0)).toBe("no targets yet");
    expect(applicabilityBadge(true, 0)).toBe("no targets yet");
    expect(applicabilityBadge(false, 3)).toBe(
      "checks nothing: the shape and the model do not share a vocabulary",
    );
    expect(applicabilityBadge(null, 3)).toBe("applicability unknown");
    expect(applicabilityBadge(true, 3)).toBeNull();
  });
});

describe("deriveCheckRows", () => {
  it("keys rows by axiom iri for the deep link", () => {
    const rows = deriveCheckRows(RULES);
    expect(rows.map((r) => r.axiomIri)).toEqual(RULES.map((r) => r.id));
  });

  it("carries targets/failures and a null badge for an applicable seeded shape", () => {
    const cardData = RULES.find((r) => r.id === "CardDataShape");
    if (cardData === undefined) throw new Error("fixture missing CardDataShape");
    const [row] = deriveCheckRows([{ ...cardData, applicable: true }]);
    expect(row).toMatchObject({
      axiomIri: "CardDataShape",
      severity: "violation",
      targets: 1,
      failures: 0,
      applicable: true,
      badge: null,
      document: "PCI-DSS SAQ-A §3.4",
    });
  });

  it("defaults a missing applicable field to unknown, badged as such", () => {
    const [row] = deriveCheckRows([RULES[0]]);
    expect(row.applicable).toBeNull();
    expect(row.badge).toBe("applicability unknown");
  });
});

describe("groupChecks", () => {
  it("groups checks by source document with failure and target counts", () => {
    const groups = groupChecks(deriveCheckRows(RULES));
    // ProcessOwnerShape and ServiceOwnerShape both seed a null source.
    const unsourced = groups.find((g) => g.document === "Hand-authored");
    expect(unsourced?.rows.map((r) => r.axiomIri).sort()).toEqual([
      "ProcessOwnerShape",
      "ServiceOwnerShape",
    ]);
    expect(unsourced?.failures).toBe(1);
    expect(unsourced?.targets).toBe(5);
    // Groups sort alphabetically by document.
    expect(groups.map((g) => g.document)).toEqual(
      [...groups.map((g) => g.document)].sort((a, b) => a.localeCompare(b)),
    );
  });

  it("puts a shape with no source in its own Hand-authored group", () => {
    const groups = groupChecks([
      {
        axiomIri: "a",
        label: "m",
        severity: "warning",
        targets: 1,
        failures: 0,
        applicable: true,
        badge: null,
        document: null,
      },
    ]);
    expect(groups).toEqual([
      {
        document: "Hand-authored",
        rows: expect.any(Array) as unknown[],
        targets: 1,
        failures: 0,
      },
    ]);
  });
});
