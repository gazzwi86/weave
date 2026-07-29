import { describe, expect, it } from "vitest";

import type { Activity } from "@/lib/schemas/activity";
import type { Claim } from "@/lib/schemas/interviews";
import type { Term } from "@/lib/schemas/terms";

import { confidenceFor, provenanceFor } from "./termProvenance";

const activity = (over: Partial<Activity>): Activity => ({
  id: "act-000",
  activity: "",
  type: "term",
  agent: "Weave agent",
  when: "Today 08:30",
  date: "2026-07-23",
  day: 6,
  dayFraction: 0.35,
  used: [],
  generated: [],
  ...over,
});

const term = (over: Partial<Term>): Term => ({
  term: "Par level",
  definition: "",
  aka: [],
  broader: "",
  narrower: [],
  related: [],
  entities: [],
  status: "published",
  ...over,
});

const NAMED = activity({
  id: "act-010",
  activity: "Term confirmed: “Par level”",
  generated: ["term: Par level"],
});
const BATCH = activity({
  id: "act-008",
  type: "ai",
  activity: "AI drafted 3 glossary terms",
  generated: ["3 terms (unconfirmed)"],
  plan: "Scan graph entities with no matching glossary term.",
});

describe("provenanceFor", () => {
  it("matches a record that names the term in prov:generated", () => {
    const found = provenanceFor(term({}), [BATCH, NAMED]);
    expect(found?.id).toBe("act-010");
    expect(found?.approximate).toBe(false);
  });

  it("matches a record that names the term in its label", () => {
    const found = provenanceFor(term({ term: "Cold brew" }), [
      activity({ id: "act-007", activity: "Drafted glossary term “Cold brew” via MCP" }),
    ]);
    expect(found?.id).toBe("act-007");
  });

  it("falls back to the batch draft run for an unconfirmed term, flagged as such", () => {
    const found = provenanceFor(term({ term: "Day dot", status: "unconfirmed" }), [
      BATCH,
    ]);
    expect(found?.id).toBe("act-008");
    expect(found?.approximate).toBe(true);
    expect(found?.plan).toMatch(/Scan graph entities/);
  });

  it("does NOT attribute a published term to a batch run it isn't named in", () => {
    expect(provenanceFor(term({ term: "Day dot" }), [BATCH])).toBeUndefined();
  });

  it("returns nothing when the ledger is empty", () => {
    expect(provenanceFor(term({}), [])).toBeUndefined();
  });
});

describe("confidenceFor", () => {
  const claims: Claim[] = [
    {
      text: "Par levels are reviewed monthly.",
      confidence: 95,
      technique: "Teach-back",
      utterance: "b5",
      mutation: { tag: "MOD", label: "Par level (term) — review cadence" },
    },
    {
      text: "Base par formula.",
      confidence: 93,
      technique: "Scenario walkthrough",
      utterance: "b1",
      mutation: { tag: "MOD", label: "PAR sheet — formula recorded" },
    },
  ];

  it("finds the score on a claim targeting that term", () => {
    expect(confidenceFor("Par level", claims)).toBe(95);
  });

  it("is undefined where no claim mentions the term — never a made-up number", () => {
    expect(confidenceFor("Day dot", claims)).toBeUndefined();
    expect(confidenceFor("PAR sheet", claims)).toBeUndefined();
  });
});
