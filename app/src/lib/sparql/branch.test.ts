// @vitest-environment node
import type { Quad } from "oxigraph";
import { describe, expect, it } from "vitest";

import { delGraph, unionQuads } from "./branch";
import type { ProjectedQuadRow } from "./terms";

const MAIN = "urn:weave:graph:main";
const BRANCH = "urn:weave:branch:x";

const row = (g: string, s: string, p: string, o: string): ProjectedQuadRow => ({
  g_kind: 0,
  g_lexical: g,
  s_kind: 0,
  s_lexical: s,
  p_lexical: p,
  o_kind: 0,
  o_lexical: o,
  o_datatype: null,
  o_lang: null,
});

const triples = (rows: readonly ProjectedQuadRow[], as = BRANCH): string[] =>
  unionQuads(rows, BRANCH, as).map(
    (q: Quad) => `${q.subject.value} ${q.predicate.value} ${q.object.value}`,
  );

describe("delGraph", () => {
  it("names the tombstone graph off the branch", () => {
    expect(delGraph(BRANCH)).toBe("urn:weave:branch:x:del");
  });
});

describe("unionQuads", () => {
  it("reads main plus the branch's adds, under one graph IRI", () => {
    const view = unionQuads(
      [row(MAIN, "urn:a", "urn:p", "urn:1"), row(BRANCH, "urn:b", "urn:p", "urn:2")],
      BRANCH,
      BRANCH,
    );
    expect(
      view.map((q: Quad) => q.subject.value).sort((a, b) => (a < b ? -1 : 1)),
    ).toEqual(["urn:a", "urn:b"]);
    expect(new Set(view.map((q: Quad) => q.graph.value))).toEqual(new Set([BRANCH]));
  });

  it("subtracts a tombstoned main quad", () => {
    expect(
      triples([
        row(MAIN, "urn:a", "urn:p", "urn:1"),
        row(MAIN, "urn:a", "urn:p", "urn:2"),
        row(delGraph(BRANCH), "urn:a", "urn:p", "urn:1"),
      ]),
    ).toEqual(["urn:a urn:p urn:2"]);
  });

  it("lets an add win over a tombstone of the same triple", () => {
    expect(
      triples([
        row(MAIN, "urn:a", "urn:p", "urn:1"),
        row(delGraph(BRANCH), "urn:a", "urn:p", "urn:1"),
        row(BRANCH, "urn:a", "urn:p", "urn:1"),
      ]),
    ).toEqual(["urn:a urn:p urn:1"]);
  });

  it("deduplicates a branch re-assertion of a quad main already has", () => {
    expect(
      triples([
        row(MAIN, "urn:a", "urn:p", "urn:1"),
        row(BRANCH, "urn:a", "urn:p", "urn:1"),
      ]),
    ).toEqual(["urn:a urn:p urn:1"]);
  });

  it("re-graphs onto the requested IRI — merge validates post-merge MAIN", () => {
    const view = unionQuads([row(BRANCH, "urn:b", "urn:p", "urn:2")], BRANCH, MAIN);
    expect(view.map((q: Quad) => q.graph.value)).toEqual([MAIN]);
  });

  it("treats literals differing only in datatype or language as different triples", () => {
    const lit = (g: string, datatype: string | null, lang: string | null) => ({
      ...row(g, "urn:a", "urn:p", "v"),
      o_kind: 2,
      o_datatype: datatype,
      o_lang: lang,
    });
    const view = unionQuads(
      [
        lit(MAIN, null, null),
        lit(MAIN, "urn:d", null),
        lit(MAIN, null, "en"),
        lit(delGraph(BRANCH), null, "en"),
      ],
      BRANCH,
      BRANCH,
    );
    expect(view).toHaveLength(2);
  });
});
