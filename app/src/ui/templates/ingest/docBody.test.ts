import { describe, expect, it } from "vitest";

import type { EntityRef } from "@ui/templates/axioms/axiomsDerive";

import type { Statement } from "@/lib/schemas/governance";

import { parseDocBody, plainText } from "./docBody";

/**
 * The governance document body parser — index-based scanning (no regex, per
 * the sonar super-linear-regex rule) over `{{stmt:…}}` / `{{ent:…}}` /
 * `[[path|label]]` tokens and `<tag>` stripping. Each branch below is one
 * malformed-or-well-formed shape the scanner has to tell apart.
 */

const STATEMENT: Statement = {
  name: "no-raw-card-data",
  document: "Payments policy",
  section: "3.2",
  quote: "Card numbers are never stored raw.",
  rfc: "MUST",
  shape: "shape:no-raw-card",
};

const ENTITIES: Readonly<Partial<Record<string, EntityRef>>> = {
  "cmp-square": { label: "Square POS", color: "#000" },
};

describe("plainText", () => {
  it("strips tags and decodes the mock's handful of entities", () => {
    expect(plainText("<b>Card&rsquo;s</b> numbers &amp; PANs")).toBe(
      "Card’s numbers & PANs",
    );
  });

  it("passes through text with no tags unchanged (aside from entities)", () => {
    expect(plainText("Plain text, no markup.")).toBe("Plain text, no markup.");
  });

  it("keeps an unterminated '<' literally instead of eating the rest of the string", () => {
    expect(plainText("5 < 10 and rising")).toBe("5 < 10 and rising");
  });
});

describe("parseDocBody", () => {
  it("turns a '## ' line into a heading block", () => {
    const blocks = parseDocBody(["## Card handling"], [], {});
    expect(blocks).toEqual([{ kind: "heading", spans: ["Card handling"] }]);
  });

  it("renders a plain paragraph with no tokens as one text span", () => {
    const blocks = parseDocBody(["Just a sentence."], [], {});
    expect(blocks).toEqual([{ kind: "paragraph", spans: ["Just a sentence."] }]);
  });

  it("resolves a known {{stmt:…}} token to an annotation span carrying the quote", () => {
    const blocks = parseDocBody(
      ["Rule: {{stmt:no-raw-card-data}} applies here."],
      [STATEMENT],
      {},
    );
    expect(blocks[0]).toEqual({
      kind: "paragraph",
      spans: [
        "Rule: ",
        {
          kind: "annotation",
          text: "Card numbers are never stored raw.",
          card: "no-raw-card-data — extracted statement (MUST). oa:Annotation · prov:wasQuotedFrom Payments policy 3.2",
        },
        " applies here.",
      ],
    });
  });

  it("falls back to italic text for an unresolvable {{stmt:…}} name", () => {
    const blocks = parseDocBody(["{{stmt:unknown-statement}}"], [], {});
    expect(blocks[0]).toEqual({
      kind: "paragraph",
      spans: [{ kind: "i", text: "unknown-statement" }],
    });
  });

  it("resolves a known {{ent:…}} token to an entity chip with its label/color", () => {
    const blocks = parseDocBody(["See {{ent:cmp-square}}."], [], ENTITIES);
    expect(blocks[0]).toEqual({
      kind: "paragraph",
      spans: [
        "See ",
        { kind: "entity", id: "cmp-square", label: "Square POS", color: "#000" },
        ".",
      ],
    });
  });

  it("falls back to the raw id for an unresolvable {{ent:…}} token", () => {
    const blocks = parseDocBody(["See {{ent:gone}}."], [], {});
    expect(blocks[0]).toEqual({
      kind: "paragraph",
      spans: [
        "See ",
        { kind: "entity", id: "gone", label: "gone", color: undefined },
        ".",
      ],
    });
  });

  it("ignores an unrecognized {{...}} tag body, leaving it as plain text", () => {
    const blocks = parseDocBody(["A {{mystery:x}} tag."], [], {});
    expect(blocks[0]).toEqual({ kind: "paragraph", spans: ["A {{mystery:x}} tag."] });
  });

  it("ignores an unterminated {{ with no closing }}", () => {
    const blocks = parseDocBody(["Broken {{stmt:oops"], [], {});
    expect(blocks[0]).toEqual({ kind: "paragraph", spans: ["Broken {{stmt:oops"] });
  });

  it("resolves a [[path|label]] wikilink", () => {
    const blocks = parseDocBody(["See [[domains/kitchen|Kitchen]] for detail."], [], {});
    expect(blocks[0]).toEqual({
      kind: "paragraph",
      spans: [
        "See ",
        { kind: "wikilink", path: "domains/kitchen", label: "Kitchen" },
        " for detail.",
      ],
    });
  });

  it("leaves a wikilink with no pipe as plain text (malformed)", () => {
    const blocks = parseDocBody(["A [[bare-link]] here."], [], {});
    expect(blocks[0]).toEqual({ kind: "paragraph", spans: ["A [[bare-link]] here."] });
  });

  it("leaves an unterminated [[ as plain text", () => {
    const blocks = parseDocBody(["Broken [[domains/kitchen|Kitchen"], [], {});
    expect(blocks[0]).toEqual({
      kind: "paragraph",
      spans: ["Broken [[domains/kitchen|Kitchen"],
    });
  });

  it("picks whichever token — {{…}} or [[…]] — starts earliest in the text", () => {
    const blocks = parseDocBody(
      ["[[domains/kitchen|Kitchen]] uses {{ent:cmp-square}}."],
      [],
      ENTITIES,
    );
    expect(blocks[0]).toEqual({
      kind: "paragraph",
      spans: [
        { kind: "wikilink", path: "domains/kitchen", label: "Kitchen" },
        " uses ",
        { kind: "entity", id: "cmp-square", label: "Square POS", color: "#000" },
        ".",
      ],
    });
  });

  it("handles multiple paragraphs independently", () => {
    const blocks = parseDocBody(["## Heading", "Body text."], [], {});
    expect(blocks).toEqual([
      { kind: "heading", spans: ["Heading"] },
      { kind: "paragraph", spans: ["Body text."] },
    ]);
  });
});
