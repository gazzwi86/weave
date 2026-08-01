import { describe, expect, it } from "vitest";

import type { ModelVersion } from "@/lib/schemas/graph";
import type { Proposal, TripleDiff } from "@/lib/schemas/proposals";

import type { Rule } from "@/lib/schemas/governance";

import {
  changeKinds,
  diffCounts,
  firstFailingRuleId,
  nextVersionId,
  pluralWord,
  shaclComplianceLine,
  subjectName,
  timelineVersions,
  versionNote,
} from "./versionsDerive";

/**
 * Versions & changes derivations — every displayed number/line is computed
 * from the BFF slice, never hardcoded. Covers the release-note fallback
 * chain (explicit note → derived from diff → "no diff recorded") and the
 * subject/change-kind formatting helpers.
 */

const diff = (over: Partial<TripleDiff> = {}): TripleDiff => ({
  label: "Loyalty accrual",
  groups: [
    {
      subject: "bellbird:task/accrue-loyalty-points",
      provenance: "prov:1",
      triples: [
        { op: "add", text: "a" },
        { op: "add", text: "b" },
        { op: "del", text: "c" },
      ],
    },
  ],
  ...over,
});

describe("diffCounts", () => {
  it("counts adds and deletes separately across every group", () => {
    expect(diffCounts(diff())).toEqual({ adds: 2, dels: 1 });
  });

  it("is {0, 0} for a diff with no triples", () => {
    expect(diffCounts(diff({ groups: [] }))).toEqual({ adds: 0, dels: 0 });
  });
});

describe("subjectName", () => {
  it("takes the last IRI segment and turns dashes into spaces", () => {
    expect(subjectName("bellbird:task/accrue-loyalty-points")).toBe(
      "accrue loyalty points",
    );
  });

  it("falls back to the whole string when there is no '/'", () => {
    expect(subjectName("no-slash-here")).toBe("no slash here");
  });
});

describe("versionNote", () => {
  it("prefers an explicit non-empty release note", () => {
    expect(versionNote("v14", {}, "Published the Q3 loyalty model.")).toBe(
      "Published the Q3 loyalty model.",
    );
  });

  it("falls through an empty-string release note to the diff", () => {
    const note = versionNote("v14", { v14: diff() }, "");
    expect(note).toContain("triple changes");
  });

  it("falls back to 'no diff recorded' when neither a note nor a diff exists", () => {
    expect(versionNote("v14", {})).toBe("Published version — no diff recorded.");
  });

  it("derives a note from the diff, omitting the deleted count when there are none", () => {
    const onlyAdds = diff({
      groups: [
        {
          subject: "bellbird:task/accrue-loyalty-points",
          provenance: "prov:1",
          triples: [{ op: "add", text: "a" }],
        },
      ],
    });
    expect(versionNote("v14", { v14: onlyAdds })).toBe(
      "1 triple changes (+1) across 1 entities — accrue loyalty points.",
    );
  });

  it("includes the deleted count when there are deletions", () => {
    expect(versionNote("v14", { v14: diff() })).toBe(
      "3 triple changes (+2 −1) across 1 entities — accrue loyalty points.",
    );
  });
});

describe("timelineVersions", () => {
  const versions: ModelVersion[] = [
    { id: "v15", publishedAt: "30 Jul", by: "Aroha", current: true },
    { id: "v14", publishedAt: "20 Jul", by: "Kai", current: false },
  ];

  it("diffs each version against the next-older one, latest has no diffVs successor issue", () => {
    const rows = timelineVersions(versions, {}, 2, 0);
    expect(rows[0].diffVs).toBe("v14");
    expect(rows[1].diffVs).toBeUndefined();
  });

  it("attaches a frozen compliance snapshot only on the current version", () => {
    const rows = timelineVersions(versions, {}, 3, 0);
    expect(rows[0].compliance).toEqual([
      "Rules pass (SHACL) · 3 warnings",
      "Provenance recorded",
    ]);
    expect(rows[1].compliance).toBeUndefined();
  });

  it("reports violations, not 'pass', when the live count has a violation", () => {
    const rows = timelineVersions(versions, {}, 3, 2);
    expect(rows[0].compliance?.[0]).toBe("Rules failing (SHACL) · 2 violations");
  });
});

describe("pluralWord", () => {
  it("is singular for exactly 1", () => {
    expect(pluralWord(1, "warning")).toBe("1 warning");
  });

  it("is plural for 0 and for >1", () => {
    expect(pluralWord(0, "warning")).toBe("0 warnings");
    expect(pluralWord(2, "warning")).toBe("2 warnings");
  });
});

describe("shaclComplianceLine", () => {
  it("says pass, with the warning count, when there are no violations", () => {
    expect(shaclComplianceLine(0, 1)).toBe("Rules pass (SHACL) · 1 warning");
  });

  it("never says pass when violations > 0, even with zero warnings", () => {
    expect(shaclComplianceLine(6, 0)).toBe("Rules failing (SHACL) · 6 violations");
  });

  it("is singular for exactly 1 violation", () => {
    expect(shaclComplianceLine(1, 0)).toBe("Rules failing (SHACL) · 1 violation");
  });
});

describe("firstFailingRuleId", () => {
  const rule = (over: Partial<Rule>): Rule => ({
    id: "r1",
    targetKind: "task",
    targetLabel: "Task",
    path: "bellbird:note",
    severity: "warning",
    targets: 1,
    constraint: "sh:minCount 1",
    message: "",
    fails: [],
    ...over,
  });

  it("prefers a failing violation-severity shape over a failing warning-severity one", () => {
    const rules = [
      rule({ id: "warn-1", severity: "warning", fails: [{} as Rule["fails"][number]] }),
      rule({ id: "viol-1", severity: "violation", fails: [{} as Rule["fails"][number]] }),
    ];
    expect(firstFailingRuleId(rules)).toBe("viol-1");
  });

  it("falls back to a failing warning-severity shape when no violation fails", () => {
    const rules = [rule({ id: "warn-1", fails: [{} as Rule["fails"][number]] })];
    expect(firstFailingRuleId(rules)).toBe("warn-1");
  });

  it("is undefined when no shape has a live fail", () => {
    expect(firstFailingRuleId([rule({ id: "clean" })])).toBeUndefined();
  });
});

describe("nextVersionId", () => {
  it("increments a well-formed version id", () => {
    expect(nextVersionId("v14")).toBe("v15");
  });

  it("falls back to 'next' when the id doesn't parse as v<N>", () => {
    expect(nextVersionId("not-a-version")).toBe("next");
  });
});

describe("changeKinds", () => {
  const proposal = (over: Partial<Proposal> = {}): Proposal => ({
    id: "p1",
    name: "Loyalty",
    status: "open",
    owner: "you",
    opened: "Just now",
    intent: "",
    approvals: 0,
    changes: [],
    conflicts: [],
    ...over,
  });

  it("collects the unique change kinds across every proposal, sorted", () => {
    const kinds = changeKinds([
      proposal({
        changes: [
          { kind: "dataset", entity: "e1", tag: "ADD", note: "" },
          { kind: "rule", entity: "e2", tag: "ADD", note: "" },
        ] as unknown as Proposal["changes"],
      }),
      proposal({
        changes: [
          { kind: "component", entity: "e3", tag: "ADD", note: "" },
        ] as unknown as Proposal["changes"],
      }),
    ]);
    expect(kinds).toEqual(["component", "dataset", "rule"]);
  });

  it("is empty when there are no proposals", () => {
    expect(changeKinds([])).toEqual([]);
  });
});
