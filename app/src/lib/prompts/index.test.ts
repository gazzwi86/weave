// @vitest-environment node
/**
 * The loader's whole job is failing loudly (a prompt that renders `undefined`
 * into a model call is the worst bug to chase), so most cases here are the
 * failure modes. Real prompt files double as fixtures: every shipped asset must
 * parse, and its declared inputs must render.
 */
import { readdir } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearPromptCache,
  loadPrompt,
  parsePrompt,
  PromptMetaSchema,
  renderPrompt,
} from "./index";

/** A minimal well-formed asset whose only interesting field is `tools:`. */
const asset = (tools: string): string =>
  `---\nname: t\nversion: 1\ntier: fast\neval_model: m\ninputs: []\noutputs: y\neval: t\ntools: ${tools}\n---\nbody\n`;

afterEach(() => {
  vi.unstubAllEnvs();
  clearPromptCache();
});

describe("loadPrompt", () => {
  it("parses every shipped prompt asset", async () => {
    const files = (await readdir("prompts")).filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThan(10);
    for (const file of files) {
      if (file === "README.md") continue;
      const name = file.replace(/\.md$/, "");
      const { meta, body } = await loadPrompt(name);
      expect(meta.name).toBe(name);
      // Every asset declares a TIER, not a model id: the model is whatever
      // Settings → Models selected for that tier at call time.
      expect(["high", "fast", "none"]).toContain(meta.tier);
      expect(body.length).toBeGreaterThan(0);
    }
  });

  it("refuses a tier the router cannot resolve", () => {
    const meta = {
      name: "x",
      version: 1,
      tier: "cheap",
      eval_model: "claude-sonnet-5",
      inputs: [],
      outputs: "y",
      eval: "x",
    };
    expect(PromptMetaSchema.safeParse(meta).success).toBe(false);
    expect(PromptMetaSchema.safeParse({ ...meta, tier: "fast" }).success).toBe(true);
  });

  it("throws on a prompt that does not exist", async () => {
    await expect(loadPrompt("no.such.prompt")).rejects.toThrow(/no\.such\.prompt/);
  });

  it("reads the tools a prompt declares, and defaults to none", async () => {
    const withTools = await loadPrompt("nl2sparql.generate");
    expect(withTools.meta.tools).toContain("search");
    const without = await loadPrompt("mcp.tools");
    expect(without.meta.tools).toEqual([]);
  });

  it("keeps axiom.propose toolless — a decision, not an omission", async () => {
    // It already gets `ontologySlice` (retrieval seeded by the session's own
    // confirmed entities), runs buffered where a lookup reports to nobody, and
    // runs inside the checkpoint ahead of the SME's next reply.
    // This catches tools being ADDED, not the `tools: []` line being deleted —
    // absent already means none. The written line is the argument; this is the
    // tripwire on someone changing it without making one.
    const axioms = await loadPrompt("axiom.propose");
    expect(axioms.meta.tools).toEqual([]);
  });

  it("refuses a declared tool that does not exist", () => {
    expect(() => parsePrompt("t", asset("[search, no_such_tool]"))).toThrow(
      /No such graph tool: 'no_such_tool'/,
    );
  });

  it("refuses a declared WRITE tool — a prompt cannot acquire staging power", () => {
    expect(() => parsePrompt("t", asset("[open_proposal]"))).toThrow(/write tool/);
  });
});

describe("renderPrompt", () => {
  const FULL = {
    question: "Which systems have no owner?",
    ontology_index: "(classes)",
    prefixes: "(prefixes)",
  };

  it("substitutes every declared input", async () => {
    const { meta, text } = await renderPrompt("nl2sparql.generate", FULL);
    expect(meta.tier).toBe("fast");
    expect(text).toContain("Which systems have no owner?");
    expect(text).not.toMatch(/\{\{\w+\}\}/);
  });

  it("throws on an input the prompt does not declare", async () => {
    await expect(
      renderPrompt("nl2sparql.generate", { ...FULL, bogus: "x" }),
    ).rejects.toThrow(/no input 'bogus'/);
  });

  it("throws on a missing declared input", async () => {
    await expect(renderPrompt("nl2sparql.generate", { question: "q" })).rejects.toThrow(
      /missing inputs: ontology_index, prefixes/,
    );
  });

  it("caches in production and re-reads in development", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const first = await loadPrompt("nl2sparql.generate");
    const again = await loadPrompt("nl2sparql.generate");
    expect(again).toBe(first);
    vi.stubEnv("NODE_ENV", "development");
    const dev = await loadPrompt("nl2sparql.generate");
    expect(dev).not.toBe(first);
    expect(dev).toEqual(first);
  });
});
