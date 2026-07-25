// @vitest-environment node
import { describe, expect, it } from "vitest";

import { bundlePath, renderFrontmatter, renderPage } from "./okf";

describe("renderFrontmatter", () => {
  it("sorts keys, quotes strings and writes arrays in flow style", () => {
    expect(
      renderFrontmatter({ tags: ["a", "b"], title: "Espresso", type: "Entity" }),
    ).toBe('tags: ["a", "b"]\ntitle: "Espresso"\ntype: "Entity"');
    expect(renderFrontmatter({ b: 1, a: 2 })).toBe("a: 2\nb: 1");
  });

  it("quotes values YAML would otherwise coerce, and escapes quotes", () => {
    expect(renderFrontmatter({ a: "yes", b: "1.0", c: 'he said "hi"' })).toBe(
      'a: "yes"\nb: "1.0"\nc: "he said \\"hi\\""',
    );
  });

  it("keeps numbers and booleans bare, JSON-encodes anything else", () => {
    expect(renderFrontmatter({ n: 3, ok: true, nested: { x: 1 }, none: null })).toBe(
      'n: 3\nnested: "{\\"x\\":1}"\nnone: "null"\nok: true',
    );
  });

  it("is empty for empty frontmatter", () => {
    expect(renderFrontmatter({})).toBe("");
  });
});

describe("bundlePath", () => {
  it("normalises to a relative .md path", () => {
    expect(bundlePath("orientation/architecture")).toBe("orientation/architecture.md");
    expect(bundlePath("/a/b.md")).toBe("a/b.md");
    expect(bundlePath("../../etc/passwd")).toBe("etc/passwd.md");
  });

  it("rejects a path with nothing left in it", () => {
    expect(() => bundlePath("../..")).toThrow(/unusable/);
  });
});

describe("renderPage", () => {
  it("emits the OKF shape generate_graph.py parses: --- fence then body", () => {
    expect(
      renderPage({
        path: "espresso.md",
        body: "Body with a [[link]]",
        frontmatter: { type: "Entity" },
      }),
    ).toBe('---\ntype: "Entity"\n---\n\nBody with a [[link]]\n');
  });

  it("does not double the trailing newline", () => {
    expect(renderPage({ path: "a.md", body: "x\n", frontmatter: {} })).toBe(
      "---\n\n---\n\nx\n",
    );
  });
});
