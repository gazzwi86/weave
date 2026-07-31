// @vitest-environment node
import { describe, expect, it } from "vitest";

import type { ProposalChange } from "../schemas/proposals";

import { changeTriples, reviewNotification } from "./proposals";
import { iri } from "./triples";

const S = iri("https://ont.bellbird.coffee/dimension/menu-items");
const CLS = "https://weave.io/ontology/Dimension";
const change = {
  entity: "Menu items",
  kind: "Dimension",
  note: "allergen link now required",
} as const;

const shape = (tag: "ADD" | "MOD" | "DEL" | "PAGE", cls: string | null = CLS): string[] =>
  changeTriples({ ...change, tag }, S, cls).map((t) => `${t.p.value} ${t.o.value}`);

describe("changeTriples", () => {
  it("asserts type, label and the note as a comment for an ADD", () => {
    expect(shape("ADD")).toEqual([
      `http://www.w3.org/1999/02/22-rdf-syntax-ns#type ${CLS}`,
      "http://www.w3.org/2000/01/rdf-schema#label Menu items",
      "http://www.w3.org/2000/01/rdf-schema#comment allergen link now required",
    ]);
  });

  it("stages only the note for a MOD — the entity already has its type", () => {
    expect(shape("MOD")).toEqual([
      "http://www.w3.org/2000/01/rdf-schema#comment allergen link now required",
    ]);
  });

  it("skips rdf:type when main defines no class for the kind", () => {
    expect(shape("ADD", null)).toHaveLength(2);
  });

  it("emits no quads for DEL (tombstones) or PAGE (not a triple)", () => {
    expect(shape("DEL")).toEqual([]);
    expect(shape("PAGE")).toEqual([]);
  });
});

const CHANGE: ProposalChange = {
  entity: "Menu items",
  kind: "Dimension",
  tag: "MOD",
  note: "allergen link now required",
};

describe("reviewNotification", () => {
  it("names the actor and proposal for an accepted change", () => {
    const n = reviewNotification(
      "Menu revamp",
      CHANGE,
      "accepted",
      "Rod Sampera",
      undefined,
    );
    expect(n.title).toBe("Your change “Menu items” was accepted");
    expect(n.body).toBe("Rod Sampera accepted it in “Menu revamp”.");
  });

  it("includes the review note and actionable wording for a rejected change", () => {
    const n = reviewNotification(
      "Menu revamp",
      CHANGE,
      "rejected",
      "Rod Sampera",
      "Missing allergen source",
    );
    expect(n.body).toContain("Rod Sampera rejected it");
    expect(n.body).toContain("Missing allergen source");
    expect(n.body).toContain("Revise and resubmit.");
  });

  it("falls back to 'no reason given' when a rejection carries no note", () => {
    const n = reviewNotification(
      "Menu revamp",
      CHANGE,
      "rejected",
      "Rod Sampera",
      undefined,
    );
    expect(n.body).toContain("no reason given");
  });
});
