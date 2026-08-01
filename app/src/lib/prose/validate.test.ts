import { describe, expect, it, vi } from "vitest";

import { completeProse, formatViolations, lintProse, STYLE_BLOCK } from "./validate";

const CLEAN =
  "The barista starts the batch brew at open. The par sheet names the amount.";
const DIRTY = "We delve into a seamless tapestry of workflows — truly robust.";

/** The router's return shape; only `.text` matters to the prose validator. */
const said = (text: string) => ({
  text,
  model: "test-model",
  provider: "Test",
  inputTokens: 0,
  outputTokens: 0,
});

describe("lintProse", () => {
  it("passes clean plain prose", () => {
    expect(lintProse(CLEAN)).toEqual([]);
  });

  it("flags slop vocabulary, marketing words and em dashes", () => {
    const rules = lintProse(DIRTY).map((v) => v.rule);
    expect(rules).toContain("slop");
    expect(rules).toContain("marketing");
    expect(rules).toContain("em_dash");
  });

  it("the STYLE_BLOCK itself is lint-clean", () => {
    expect(lintProse(STYLE_BLOCK)).toEqual([]);
  });
});

describe("completeProse", () => {
  it("returns a clean first draft without a retry", async () => {
    const fn = vi.fn().mockResolvedValue(said(CLEAN));
    const r = await completeProse("fast", "p", fn);
    expect(r).toEqual({ text: CLEAN, violations: [], repaired: false });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("repairs a dirty draft exactly once, feeding the violations back", async () => {
    const fn = vi
      .fn()
      .mockResolvedValueOnce(said(DIRTY))
      .mockResolvedValueOnce(said(CLEAN));
    const r = await completeProse("fast", "p", fn);
    expect(r.text).toBe(CLEAN);
    expect(r.repaired).toBe(true);
    expect(r.violations).toEqual([]);
    expect(fn).toHaveBeenCalledTimes(2);
    const repairPrompt = fn.mock.calls[1]?.[1] as string;
    expect(repairPrompt).toContain("slop");
    expect(repairPrompt).toContain(DIRTY);
  });

  it("returns the retry even when it is still dirty — one retry is the bound", async () => {
    const fn = vi.fn().mockResolvedValue(said(DIRTY));
    const r = await completeProse("fast", "p", fn);
    expect(r.repaired).toBe(true);
    expect(r.violations.length).toBeGreaterThan(0);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe("formatViolations", () => {
  it("renders one line per violation", () => {
    const lines = formatViolations(lintProse(DIRTY)).split("\n");
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]).toMatch(/^- \w+: /);
  });
});
