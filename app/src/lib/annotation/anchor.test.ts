import { describe, expect, it } from "vitest";

import { captureAnchor, reanchor } from "./anchor";

const DOC =
  "Square POS handles all orders at the front counter. Orders are placed by the " +
  "barista and routed to the kitchen display. The kitchen display shows every " +
  "open ticket in FIFO order.";

describe("captureAnchor", () => {
  it("captures the quote with 32 chars of context each side", () => {
    const anchor = captureAnchor(DOC, "routed to the kitchen display");
    expect(anchor).not.toBeNull();
    expect(anchor?.quote).toBe("routed to the kitchen display");
    expect(DOC.slice(0, DOC.indexOf(anchor?.quote ?? ""))).toContain(anchor?.prefix);
    expect(anchor?.prefix.length).toBeLessThanOrEqual(32);
    expect(anchor?.suffix.length).toBeLessThanOrEqual(32);
  });

  it("captures a quote at the very start of the text (short prefix)", () => {
    const anchor = captureAnchor(DOC, "Square POS");
    expect(anchor?.prefix).toBe("");
  });

  it("captures a quote at the very end of the text (short suffix)", () => {
    const anchor = captureAnchor(DOC, "FIFO order.");
    expect(anchor?.suffix).toBe("");
  });

  it("returns null when the quote is not in the text", () => {
    expect(captureAnchor(DOC, "something never said")).toBeNull();
  });

  it("finds a quote across a soft-wrapped newline when the model renders it as a space", () => {
    // Source markdown soft-wraps; the model naturally collapses the line break.
    const wrapped = "Square POS handles all orders at the front\ncounter. Orders follow.";
    const anchor = captureAnchor(wrapped, "front counter");
    expect(anchor).not.toBeNull();
    // The offsets must still point at the ORIGINAL text (with its \n), not the
    // normalised stand-in, so the UI highlight lands on the real passage.
    expect(anchor?.quote).toBe("front\ncounter");
    const start = wrapped.indexOf(anchor?.quote ?? "");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(wrapped.slice(start, start + (anchor?.quote.length ?? 0))).toBe(anchor?.quote);
  });

  it("still requires an exact (case-sensitive) match, only whitespace is forgiven", () => {
    expect(captureAnchor(DOC, "square pos")).toBeNull();
  });
});

describe("reanchor", () => {
  it("rebinds exactly when nothing changed", () => {
    const anchor = captureAnchor(DOC, "routed to the kitchen display");
    expect(anchor).not.toBeNull();
    if (anchor === null) return;
    const result = reanchor(anchor, DOC);
    expect(result).toEqual({ status: "exact", index: DOC.indexOf(anchor.quote) });
  });

  it("rebinds exactly when the quote is unchanged but the rest of the doc edited elsewhere", () => {
    const anchor = captureAnchor(DOC, "routed to the kitchen display");
    if (anchor === null) throw new Error("setup");
    const edited = `A new opening sentence. ${DOC}`;
    const result = reanchor(anchor, edited);
    expect(result).toEqual({ status: "exact", index: edited.indexOf(anchor.quote) });
  });

  it("disambiguates a quote that now appears twice, using its recorded context", () => {
    const doc = "The kitchen display is red. Later, the kitchen display is blue.";
    const anchor = captureAnchor(doc, "the kitchen display");
    if (anchor === null) throw new Error("setup");
    // Quote still occurs twice, but one occurrence keeps the exact recorded context.
    const result = reanchor(anchor, doc);
    expect(result).toEqual({ status: "exact", index: doc.indexOf(anchor.quote) });
  });

  it("marks 'moved' on a whitespace-only change", () => {
    const anchor = captureAnchor(DOC, "routed to the kitchen display");
    if (anchor === null) throw new Error("setup");
    const edited = DOC.replace(
      "routed to the kitchen display",
      "routed   to the   kitchen display",
    );
    const result = reanchor(anchor, edited);
    expect(result.status).toBe("moved");
    if (result.status !== "moved") return;
    expect(edited.slice(result.index, result.index + 7)).toBe("routed ");
  });

  it("marks 'moved' on a case-only change", () => {
    const anchor = captureAnchor(DOC, "routed to the kitchen display");
    if (anchor === null) throw new Error("setup");
    const edited = DOC.replace(
      "routed to the kitchen display",
      "Routed To The Kitchen Display",
    );
    const result = reanchor(anchor, edited);
    expect(result.status).toBe("moved");
    if (result.status !== "moved") return;
    expect(edited.startsWith("Routed", result.index)).toBe(true);
  });

  it("orphans when the quote is gone entirely", () => {
    const anchor = captureAnchor(DOC, "routed to the kitchen display");
    if (anchor === null) throw new Error("setup");
    const edited = DOC.replace("routed to the kitchen display", "sent somewhere else");
    expect(reanchor(anchor, edited)).toEqual({ status: "orphaned" });
  });

  it("orphans when the quote is still ambiguous even with its context", () => {
    const doc = "First. dog runs fast. Second. dog runs fast. Third. dog runs fast.";
    const anchor = captureAnchor(doc, "dog runs fast");
    if (anchor === null) throw new Error("setup");
    // Every occurrence's surrounding text shifted, so none matches the recorded
    // prefix/suffix — three equally-plausible exact matches, none disambiguated.
    const edited = "X. dog runs fast. Y. dog runs fast. Z. dog runs fast.";
    expect(reanchor(anchor, edited)).toEqual({ status: "orphaned" });
  });

  it("orphans on an empty document", () => {
    const anchor = captureAnchor(DOC, "Square POS");
    if (anchor === null) throw new Error("setup");
    expect(reanchor(anchor, "")).toEqual({ status: "orphaned" });
  });
});
