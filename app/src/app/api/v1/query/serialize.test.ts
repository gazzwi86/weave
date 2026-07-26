import { describe, expect, it } from "vitest";

import { ROW_CAP, serializeResult } from "./serialize";

/** Minimal stand-ins for oxigraph's Term/Quad — only `.value` is read. */
const term = (value: string) => ({ value }) as never;
const quad = (s: string, p: string, o: string) =>
  ({ subject: term(s), predicate: term(p), object: term(o) }) as never;

describe("serializeResult", () => {
  it("turns SELECT Maps into plain rows — the bug Response.json() would hide", () => {
    const raw = [
      new Map([
        ["rel", term("https://ont.bellbird.coffee/serving")],
        ["target", term("Order placed")],
      ]),
    ] as never;
    const out = serializeResult("SELECT", raw, 4);
    // JSON.stringify on the raw Map gives `{}` — the whole reason this module exists.
    expect(JSON.parse(JSON.stringify(out.rows))).toEqual([
      { rel: "https://ont.bellbird.coffee/serving", target: "Order placed" },
    ]);
    expect(out.vars).toEqual(["rel", "target"]);
    expect(out.truncated).toBe(false);
  });

  it("caps rows and says so", () => {
    const raw = Array.from(
      { length: ROW_CAP + 5 },
      (_, i) => new Map([["s", term(String(i))]]),
    ) as never;
    const out = serializeResult("SELECT", raw, 1);
    expect(out.rows).toHaveLength(ROW_CAP);
    expect(out.truncated).toBe(true);
  });

  it("passes an ASK boolean straight through", () => {
    expect(serializeResult("ASK", true, 1).boolean).toBe(true);
    expect(serializeResult("ASK", false, 1).boolean).toBe(false);
  });

  it("flattens CONSTRUCT/DESCRIBE quads to s/p/o", () => {
    const out = serializeResult("DESCRIBE", [quad("a", "b", "c")] as never, 2);
    expect(out.triples).toEqual([{ s: "a", p: "b", o: "c" }]);
  });
});
