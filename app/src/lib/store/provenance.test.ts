// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  activityRow,
  canonical,
  chainHash,
  nowPayload,
  provTriples,
  type ProvRow,
} from "./provenance";

describe("provTriples target", () => {
  // A bare id written as an IRI kills the projection bootstrap for the whole
  // workspace: oxigraph refuses it with "No scheme found in an absolute IRI" and
  // every graph stops being served. Seen in production data, not theorised.
  // Replay must survive history. A bad target already in the ledger cannot be
  // unwritten, and throwing here takes the whole projection down on bootstrap —
  // which is exactly the outage this guard was added to prevent. Skip it instead,
  // and refuse the same value at the write path, where it can still be stopped.
  it("skips a target that is not an absolute IRI rather than failing the replay", () => {
    const triples = provTriples({
      ...base,
      target: "c8bd10b3-a1c0-4cc8-bd69-632595b6148a",
    });
    expect(
      triples.some((t) => t.o.kind === "iri" && t.o.value.includes("c8bd10b3")),
    ).toBe(false);
    expect(triples.length).toBeGreaterThan(0);
  });

  it("refuses a bad target at the write path", () => {
    expect(() =>
      activityRow(
        "1",
        {
          actorId: "Weave agent",
          activity: "ai",
          target: "c8bd10b3-a1c0-4cc8-bd69-632595b6148a",
          label: "Insights run",
        },
        null,
        new Date("2026-07-25T09:12:00.000Z"),
      ),
    ).toThrow(/absolute IRI/);
  });

  it("accepts an absolute IRI target", () => {
    const triples = provTriples({ ...base, target: "urn:weave:insight-run:abc" });
    expect(
      triples.some(
        (t) => t.o.kind === "iri" && t.o.value === "urn:weave:insight-run:abc",
      ),
    ).toBe(true);
  });
});

const base: ProvRow = {
  externalId: "act-42",
  actorId: "Weave agent",
  activity: "edit",
  target: null,
  payload: {
    label: "Staged ADD",
    when: "Today 09:12",
    date: "2026-07-25",
    day: 6,
    dayFraction: 0.38,
    used: ["Dataset"],
    generated: ["a note"],
  },
  createdAt: "2026-07-25T09:12:00.000Z",
  agentType: "SoftwareAgent",
};

const found = (rows: ReturnType<typeof provTriples>, p: string): string[] =>
  rows.filter((t) => t.p.value.endsWith(p)).map((t) => t.o.value);

describe("provTriples", () => {
  it("types the activity, its agent and their qualified association", () => {
    const t = provTriples(base);
    expect(found(t, "#type")).toContain("http://www.w3.org/ns/prov#Activity");
    expect(found(t, "#type")).toContain("http://www.w3.org/ns/prov#Agent");
    expect(found(t, "#type")).toContain("http://www.w3.org/ns/prov#SoftwareAgent");
    expect(found(t, "#type")).toContain("http://www.w3.org/ns/prov#Association");
    expect(found(t, "qualifiedAssociation")).toEqual(["urn:weave:assoc:act-42"]);
  });

  it("records the start time as an xsd:dateTime, not a string", () => {
    const started = provTriples(base).find((t) => t.p.value.endsWith("startedAtTime"));
    expect(started?.o).toEqual({
      kind: "literal",
      value: "2026-07-25T09:12:00.000Z",
      datatype: "http://www.w3.org/2001/XMLSchema#dateTime",
    });
  });

  it("emits an absolute-IRI used/generated entry as an iri term, and the target as an IRI", () => {
    const t = provTriples({
      ...base,
      target: "urn:weave:entity:1",
      payload: {
        ...base.payload,
        used: ["urn:weave:run:1"],
        generated: ["urn:weave:branch:1"],
      },
    });
    expect(found(t, "#used")).toEqual(["urn:weave:run:1", "urn:weave:entity:1"]);
    expect(found(t, "generated")).toEqual(["urn:weave:branch:1"]);
    for (const p of ["#used", "generated"]) {
      for (const term of t.filter((x) => x.p.value.endsWith(p))) {
        expect(term.o.kind).toBe("iri");
      }
    }
  });

  // prov:used and prov:generated are owl:ObjectProperty with range prov:Entity — an
  // entry that is not an absolute IRI cannot be projected as one, and MUST NOT fall
  // back to a literal, because that is exactly what made the same predicate emit two
  // term kinds on one activity (the council's OWL-inconsistency finding). It is
  // skipped, the same way a bad `target` is skipped rather than replayed broken.
  it("drops a used/generated entry that is not an absolute IRI, rather than emitting it as a literal", () => {
    const t = provTriples({
      ...base,
      payload: { ...base.payload, used: ["Dataset"], generated: ["a note"] },
    });
    expect(found(t, "#used")).toEqual([]);
    expect(found(t, "generated")).toEqual([]);
    expect(
      t.some(
        (term) => term.p.value.endsWith("#used") || term.p.value.endsWith("generated"),
      ),
    ).toBe(false);
  });

  it("omits actedOnBehalfOf, hadPlan and the agent subtype when absent", () => {
    const t = provTriples({ ...base, agentType: null });
    expect(found(t, "actedOnBehalfOf")).toEqual([]);
    expect(found(t, "hadPlan")).toEqual([]);
    expect(found(t, "#type")).not.toContain("http://www.w3.org/ns/prov#SoftwareAgent");
  });

  it("links the AI to the human it acted for and the plan it followed", () => {
    const t = provTriples({
      ...base,
      payload: { ...base.payload, onBehalfOf: "Rod Sampera", plan: "the prompt" },
    });
    expect(found(t, "actedOnBehalfOf")).toEqual(["urn:weave:agent:rod-sampera"]);
    expect(found(t, "hadPlan")).toEqual(["urn:weave:plan:act-42"]);
    expect(found(t, "#comment")).toEqual(["the prompt"]);
    // Qualified, so the delegation is answerable PER ACTIVITY rather than globally.
    expect(found(t, "qualifiedDelegation")).toEqual(["urn:weave:delegation:act-42"]);
    expect(found(t, "hadActivity")).toEqual(["urn:weave:activity:act-42"]);
    expect(found(t, "#type")).toContain("http://www.w3.org/ns/prov#Delegation");
  });
});

describe("activityRow", () => {
  const now = new Date("2026-07-25T09:12:00.000Z");

  it("defaults the optional members and mints the external id from the seq", () => {
    expect(
      activityRow("7", { actorId: "a", activity: "merge", label: "L" }, null, now),
    ).toEqual({
      externalId: "act-7",
      actorId: "a",
      activity: "merge",
      target: null,
      createdAt: "2026-07-25T09:12:00.000Z",
      agentType: null,
      payload: {
        label: "L",
        used: [],
        generated: [],
        when: "Today 09:12",
        date: "2026-07-25",
        day: 6,
        dayFraction: 0.3833,
      },
    });
  });

  it("carries target, agent type, delegation and plan when given", () => {
    const row = activityRow(
      "8",
      {
        actorId: "a",
        activity: "edit",
        label: "L",
        target: "urn:t",
        used: ["u"],
        generated: ["g"],
        onBehalfOf: "H",
        plan: "p",
      },
      "SoftwareAgent",
      now,
    );
    expect(row.target).toBe("urn:t");
    expect(row.agentType).toBe("SoftwareAgent");
    expect(row.payload).toMatchObject({
      onBehalfOf: "H",
      plan: "p",
      used: ["u"],
      generated: ["g"],
    });
  });
});

describe("canonical", () => {
  it("sorts object keys and leaves arrays in order", () => {
    expect(canonical({ b: 1, a: [2, "x", null] })).toBe('{"a":[2,"x",null],"b":1}');
  });

  it("renders undefined as null rather than dropping it", () => {
    expect(canonical(undefined)).toBe("null");
  });
});

describe("chainHash", () => {
  const row = {
    seq: "1",
    prevHash: null,
    actorId: "a",
    activity: "merge",
    target: null,
    payload: base.payload,
    createdAt: base.createdAt,
  };

  it("is stable and 32 bytes", () => {
    expect(chainHash(row).toString("hex")).toBe(chainHash(row).toString("hex"));
    expect(chainHash(row)).toHaveLength(32);
  });

  it("changes when any chained field changes", () => {
    const hex = chainHash(row).toString("hex");
    expect(chainHash({ ...row, actorId: "b" }).toString("hex")).not.toBe(hex);
    expect(chainHash({ ...row, prevHash: "00" }).toString("hex")).not.toBe(hex);
  });
});

describe("nowPayload", () => {
  it("puts a fresh row on today's end of the 7-day axis", () => {
    expect(nowPayload(new Date("2026-07-25T06:00:00Z"))).toEqual({
      when: "Today 06:00",
      date: "2026-07-25",
      day: 6,
      dayFraction: 0.25,
    });
  });
});
