import { describe, expect, it } from "vitest";

import { luminance, readableOn } from "./readableOn";

/*
 * The three /import source chips axe flagged are the cases that matter: a light
 * brand carrying white text is the failure this exists to stop.
 */
describe("readableOn", () => {
  it("puts ink on the light brands that failed contrast with white", () => {
    expect(readableOn("#F38B00")).toBe("#0a0e14"); // Xero orange
    expect(readableOn("#13B5EA")).toBe("#0a0e14"); // Square cyan
  });

  it("keeps white on dark brands", () => {
    expect(readableOn("#4A4A55")).toBe("#ffffff");
    expect(readableOn("#6D28D9")).toBe("#ffffff");
  });

  it("handles both hex shorthands", () => {
    expect(readableOn("#fff")).toBe(readableOn("#ffffff"));
    expect(readableOn("#000")).toBe("#ffffff");
  });

  it("computes luminance at the ends of the range", () => {
    expect(luminance("#000000")).toBeCloseTo(0, 5);
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
  });
});
