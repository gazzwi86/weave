// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

// TYPE LIFECYCLE ROUTES THROUGH PROPOSALS (decision 7B, this module's own header).
// `createType`/`updateType`/`extendType`/`deleteType` no longer write MAIN_GRAPH —
// they build the delta and hand it to `autoAttachProposal`/`addProposalChange`
// (store/proposals.ts). So the mocks below are `./proposals`, not `../db/quads` /
// `../sparql/sync` — mocking the old writers would prove nothing, since the
// implementation no longer imports them at all (confirmed: no `addQuads` or
// `projectWrite` reference anywhere in this module).
const autoAttachProposal = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ id: "proposal-1" })),
);
const addProposalChange = vi.hoisted(() =>
  vi.fn((_id: string, change: unknown) => Promise.resolve(change)),
);
vi.mock("./proposals", () => ({ autoAttachProposal, addProposalChange }));

const poolQuery = vi.hoisted(() =>
  vi.fn((): Promise<{ rows: unknown[]; rowCount: number | null }> =>
    Promise.resolve({ rows: [], rowCount: 0 }),
  ),
);
vi.mock("../db/pool", () => ({ getPool: () => ({ query: poolQuery }) }));

const matchQuads = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ rows: [] as unknown[] })),
);
vi.mock("../db/quads", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../db/quads")>();
  return { ...actual, matchQuads };
});

const {
  createType,
  deleteType,
  extendType,
  propertyTriples,
  typeId,
  typeTriples,
  updateType,
} = await import("./types");

const W = "https://weave.io/ontology/";
const B = "https://ont.bellbird.coffee/";
const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const OWL = "http://www.w3.org/2002/07/owl#";
const SKOS = "http://www.w3.org/2004/02/skos/core#";

describe("typeId", () => {
  it("camelCases a multi-word label", () => {
    expect(typeId("Roastery machine")).toBe("roasteryMachine");
  });

  it("lowercases a single word", () => {
    expect(typeId("Widget")).toBe("widget");
  });
});

describe("typeTriples", () => {
  const input = {
    label: "Roastery machine",
    stratum: "technology" as const,
    solid: "cube" as const,
    description: "A machine in the roastery.",
    properties: [
      { key: "serial", label: "Serial", kind: "text" as const, required: true },
    ],
  };

  it("writes the owl:Class / skos:Concept punning pattern kindTriples uses", () => {
    const id = typeId(input.label);
    const triples = typeTriples(id, input);
    const s = `${W}RoasteryMachine`;
    const by = (subject: string, p: string): string[] =>
      triples
        .filter((t) => t.s.value === subject && t.p.value === p)
        .map((t) => t.o.value);
    expect(by(s, `${RDF}type`)).toEqual([`${OWL}Class`, `${SKOS}Concept`]);
    expect(by(s, `${SKOS}prefLabel`)).toEqual(["Roastery machine"]);
    expect(by(s, `${W}kindId`)).toEqual(["roasteryMachine"]);
    expect(by(s, `${W}stratum`)).toEqual([`${W}TechnologyElement`]);
    expect(by(s, `${W}custom`)).toEqual(["true"]);
  });

  // `typeTriples` no longer folds in property triples itself (decision 7B split it
  // out so `createType`/`updateType` diff kind-triples and property-triples
  // separately) — callers concat `propertyTriples` alongside it, same as here.
  it("does not itself carry the property triples — callers concat propertyTriples", () => {
    const id = typeId(input.label);
    const triples = typeTriples(id, input);
    expect(triples.some((t) => t.s.value === `${B}serial`)).toBe(false);
    const combined = [...triples, ...propertyTriples(id, input.properties)];
    expect(
      combined.some(
        (t) => t.s.value === `${B}serial` && t.o.value === `${OWL}DatatypeProperty`,
      ),
    ).toBe(true);
  });
});

describe("propertyTriples", () => {
  it("domains a property on the kind's own IRI", () => {
    const triples = propertyTriples("widget", [
      { key: "sla", label: "SLA", kind: "number", required: false },
    ]);
    const domain = triples.find(
      (t) => t.p.value === "http://www.w3.org/2000/01/rdf-schema#domain",
    );
    expect(domain?.o.value).toBe(`${W}Widget`);
  });

  it("emits one weave:option triple per enum choice", () => {
    const triples = propertyTriples("widget", [
      {
        key: "tier",
        label: "Tier",
        kind: "enum",
        required: false,
        options: ["gold", "silver"],
      },
    ]);
    const options = triples
      .filter((t) => t.p.value === `${W}option`)
      .map((t) => t.o.value);
    expect(options).toEqual(["gold", "silver"]);
  });
});

beforeEach(() => {
  autoAttachProposal.mockClear();
  addProposalChange.mockClear();
  poolQuery.mockReset();
  poolQuery.mockResolvedValue({ rows: [], rowCount: 0 });
  matchQuads.mockReset();
  matchQuads.mockResolvedValue({ rows: [] });
});

const NEW_TYPE = {
  label: "Roastery machine",
  stratum: "technology" as const,
  solid: "cube" as const,
  description: "A machine in the roastery.",
  properties: [],
};

describe("createType", () => {
  it("returns null on a kind-id clash, without staging anything", async () => {
    poolQuery.mockResolvedValueOnce({ rows: [{}], rowCount: 1 });
    await expect(createType(NEW_TYPE, "gareth")).resolves.toBeNull();
    expect(autoAttachProposal).not.toHaveBeenCalled();
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("stages an ADD change on the auto-attach proposal, not MAIN_GRAPH, on success", async () => {
    const result = await createType(NEW_TYPE, "gareth");
    expect(autoAttachProposal).toHaveBeenCalledWith("gareth");
    expect(addProposalChange).toHaveBeenCalledTimes(1);
    const [proposalId, change] = addProposalChange.mock.calls[0] as [
      string,
      {
        kind: string;
        tag: string;
        triples: { op: string }[];
      },
    ];
    expect(proposalId).toBe("proposal-1");
    expect(change.kind).toBe("Type");
    expect(change.tag).toBe("ADD");
    expect(change.triples.every((t) => t.op === "add")).toBe(true);
    expect(result).toEqual(change);
  });
});

describe("extendType", () => {
  it("returns null when the type id does not exist", async () => {
    await expect(extendType("gone", { properties: [] }, "gareth")).resolves.toBeNull();
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("stages an additive MOD change when the type exists", async () => {
    poolQuery.mockResolvedValueOnce({
      rows: [{ kind: { label: "Widget", stratum: "technology", properties: [] } }],
      rowCount: 1,
    });
    const result = await extendType(
      "widget",
      { properties: [{ key: "sla", label: "SLA", kind: "number", required: false }] },
      "gareth",
    );
    expect(autoAttachProposal).toHaveBeenCalledWith("gareth");
    const [, change] = addProposalChange.mock.calls[0] as [string, { tag: string }];
    expect(change.tag).toBe("MOD");
    expect(result).toEqual(change);
  });
});

describe("updateType", () => {
  it("returns null when the type id does not exist", async () => {
    await expect(
      updateType("gone", { label: "New label" }, "gareth"),
    ).resolves.toBeNull();
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("returns null on a no-op edit (nothing actually changed)", async () => {
    poolQuery.mockResolvedValueOnce({
      rows: [
        {
          kind: {
            label: "Widget",
            stratum: "technology",
            description: "",
            properties: [],
          },
        },
      ],
      rowCount: 1,
    });
    await expect(updateType("widget", { label: "Widget" }, "gareth")).resolves.toBeNull();
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("diffs the label change into del+add triples, staged as one MOD change", async () => {
    poolQuery.mockResolvedValueOnce({
      rows: [
        {
          kind: {
            label: "Widget",
            stratum: "technology",
            description: "",
            properties: [],
          },
        },
      ],
      rowCount: 1,
    });
    const result = await updateType("widget", { label: "Widgets" }, "gareth");
    const [, change] = addProposalChange.mock.calls[0] as [
      string,
      {
        tag: string;
        triples: { op: string; o: { value: string } }[];
      },
    ];
    expect(change.tag).toBe("MOD");
    expect(change.triples.some((t) => t.op === "del" && t.o.value === "Widget")).toBe(
      true,
    );
    expect(change.triples.some((t) => t.op === "add" && t.o.value === "Widgets")).toBe(
      true,
    );
    expect(result).toEqual(change);
  });
});

describe("deleteType", () => {
  it("returns null when the type id does not exist", async () => {
    await expect(
      deleteType("gone", { entities: "delete" }, "gareth"),
    ).resolves.toBeNull();
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("rejects a reassign whose target is the type itself", async () => {
    poolQuery.mockResolvedValueOnce({
      rows: [{ kind: { label: "Widget", stratum: "technology", properties: [] } }],
      rowCount: 1,
    });
    await expect(
      deleteType("widget", { entities: "reassign", reassignTo: "widget" }, "gareth"),
    ).resolves.toBeNull();
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("rejects a reassign whose target type does not exist", async () => {
    poolQuery
      .mockResolvedValueOnce({
        rows: [{ kind: { label: "Widget", stratum: "technology", properties: [] } }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(
      deleteType("widget", { entities: "reassign", reassignTo: "gone" }, "gareth"),
    ).resolves.toBeNull();
    expect(addProposalChange).not.toHaveBeenCalled();
  });

  it("stages a DEL change with delete-resolution retraction triples for every entity of the kind", async () => {
    poolQuery.mockResolvedValueOnce({
      rows: [{ kind: { label: "Widget", stratum: "technology", properties: [] } }],
      rowCount: 1,
    });
    matchQuads
      .mockResolvedValueOnce({ rows: [{ s: { kind: "iri", value: `${W}Entity1` } }] }) // entitiesOfKind
      .mockResolvedValueOnce({
        rows: [
          {
            s: { kind: "iri", value: `${W}Entity1` },
            p: { kind: "iri", value: `${RDF}type` },
            o: { kind: "iri", value: `${W}Widget` },
          },
        ],
      }); // subjectTriples
    const result = await deleteType("widget", { entities: "delete" }, "gareth");
    const [, change] = addProposalChange.mock.calls[0] as [
      string,
      {
        tag: string;
        triples: { op: string }[];
      },
    ];
    expect(change.tag).toBe("DEL");
    expect(change.triples.every((t) => t.op === "del")).toBe(true);
    // The kind's own triples plus the one entity's whole retraction.
    expect(change.triples.length).toBeGreaterThan(1);
    expect(result).toEqual(change);
  });

  it("stages a DEL change with reassign triples (del old type, add new) when resolved by reassign", async () => {
    poolQuery
      .mockResolvedValueOnce({
        rows: [{ kind: { label: "Widget", stratum: "technology", properties: [] } }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({
        rows: [{ kind: { label: "Gadget", stratum: "technology", properties: [] } }],
        rowCount: 1,
      });
    matchQuads.mockResolvedValueOnce({
      rows: [{ s: { kind: "iri", value: `${W}Entity1` } }],
    });
    const result = await deleteType(
      "widget",
      { entities: "reassign", reassignTo: "gadget" },
      "gareth",
    );
    const [, change] = addProposalChange.mock.calls[0] as [
      string,
      {
        tag: string;
        triples: { op: string; o: { value: string } }[];
      },
    ];
    expect(change.tag).toBe("DEL");
    expect(change.triples.some((t) => t.op === "add" && t.o.value === `${W}Gadget`)).toBe(
      true,
    );
    expect(result).toEqual(change);
  });
});
